import { useCallback, useEffect, useRef, useState } from 'react'
import { SCORE_GUIDE } from '../../../shared/questions.ts'
import { REPLY_KINDS } from '../../../shared/replies.ts'
import type { ReplyKind, ReplyView, ReviewState, ScoreView, TakeView } from '../../../shared/types.ts'
import { AnswerPlayer, type AnswerPlayerHandle } from '../components/AnswerPlayer.tsx'
import { AslButton } from '../components/AslPanel.tsx'
import { Button, LoadFailed, Notice, Working } from '../components/ui.tsx'
import { api } from '../lib/api.ts'
import { useAction, useLoaded, useTitle } from '../lib/hooks.ts'
import { formatDate } from '../lib/messages.ts'

export function ReviewPage({ token }: { token: string }) {
  const { state, refresh } = useLoaded(() => api.review(token), token)
  useTitle(state.status === 'ready' ? `${state.value.candidateName}, ${state.value.interview.role}` : 'Interview')
  if (state.status === 'loading')
    return (
      <main className="page">
        <Working>Opening the interview…</Working>
      </main>
    )
  if (state.status === 'failed') return <LoadFailed error={state.error} retry={() => void refresh()} />
  return <Review review={state.value} token={token} />
}

function Review({ review, token }: { review: ReviewState; token: string }) {
  const { interview } = review
  const [index, setIndex] = useState(0)
  const onServer = review.access === 'team'
  const [scores, setScores] = useState<Record<string, ScoreView>>(() =>
    Object.fromEntries((onServer ? review.scores : loadLocalScores(review)).map((score) => [score.questionId, score])),
  )
  const question = interview.questions[index]!
  const take = review.takes.find((entry) => entry.questionId === question.id)

  return (
    <main className="page review">
      <header className="review-head">
        <div>
          <p className="over-title">
            {interview.role} at {interview.company}
          </p>
          <h1>{review.candidateName}</h1>
        </div>
        <p className="hint">
          {review.isSample
            ? 'A sample. Sign-Speak’s avatar signed these answers.'
            : `Sent ${formatDate(review.submittedAt)}. Deleted on ${formatDate(review.deletesOn)}.`}
        </p>
      </header>

      <Notice tone="info">
        {review.isSample
          ? 'IRIS 5 read this English from the signing. In a real interview, the candidate approves every sentence first.'
          : `${review.candidateName} answered in American Sign Language. IRIS 5 wrote the English, and ${review.candidateName} approved every sentence.`}{' '}
        Judge the example, not the style of the English.
      </Notice>

      <nav className="review-tabs" aria-label="Questions">
        {interview.questions.map((entry, position) => (
          <button
            key={entry.id}
            type="button"
            aria-current={position === index ? 'true' : undefined}
            onClick={() => setIndex(position)}
          >
            Question {position + 1}
            {scores[entry.id]?.score ? <b>{scores[entry.id]!.score}</b> : null}
          </button>
        ))}
      </nav>

      <h2 className="review-question">{question.prompt.text}</h2>
      {take ? (
        <ReviewAnswer key={take.id} take={take} review={review} token={token} />
      ) : (
        <Notice>This answer is missing.</Notice>
      )}
      <ScoreCard
        key={question.id}
        value={scores[question.id] ?? { questionId: question.id, score: null, note: '' }}
        onChange={(score) => {
          const next = { ...scores, [question.id]: score }
          setScores(next)
          if (!onServer) saveLocalScores(review, Object.values(next))
        }}
        save={onServer ? (score) => api.saveScore(token, score) : null}
      />
      {review.canReply || review.isSample ? <Reply review={review} token={token} /> : null}
    </main>
  )
}

/** The candidate has this link too, so the hiring team's scores are kept on their own device. */
const localKey = (review: ReviewState) => `equalsay.scores.${review.interview.id}`

function loadLocalScores(review: ReviewState): ScoreView[] {
  try {
    return JSON.parse(localStorage.getItem(localKey(review)) ?? '[]') as ScoreView[]
  } catch {
    return []
  }
}

function saveLocalScores(review: ReviewState, scores: ScoreView[]): void {
  try {
    localStorage.setItem(localKey(review), JSON.stringify(scores))
  } catch {
    // Private windows may refuse storage. The score still shows until the page closes.
  }
}

function ReviewAnswer({ take, review, token }: { take: TakeView; review: ReviewState; token: string }) {
  const player = useRef<AnswerPlayerHandle>(null)
  const [current, setCurrent] = useState<string | null>(null)
  const [audioUrl, setAudioUrl] = useState<string | null>(null)
  const [voice, setVoice] = useState<'loading' | 'ready' | 'failed' | 'none'>(
    review.voice === 'none' ? 'none' : 'loading',
  )

  const loadVoice = useCallback(async () => {
    setVoice('loading')
    try {
      const result = await api.voice(token, take.id)
      setAudioUrl(result.audioUrl)
      setVoice(result.status === 'ready' ? 'ready' : result.status === 'none' ? 'none' : 'failed')
    } catch {
      setVoice('failed')
    }
  }, [token, take.id])
  useEffect(() => {
    if (review.voice !== 'none') void loadVoice()
  }, [loadVoice, review.voice])

  return (
    <div className="review-answer">
      <div className="check-video">
        <AnswerPlayer
          ref={player}
          take={take}
          label={`${review.candidateName}, signing`}
          audioUrl={audioUrl}
          onSentence={setCurrent}
        />
        <p className="hint" role="status">
          {voice === 'loading' ? 'Getting the voice ready…' : null}
          {voice === 'none' ? `${review.candidateName} chose signing and captions, with no voice.` : null}
          {voice === 'ready' ? `Press Voice to hear the English in the voice ${review.candidateName} chose.` : null}
          {voice === 'failed' ? (
            <>
              The voice did not load.{' '}
              <button type="button" className="text-link" onClick={() => void loadVoice()}>
                Try again
              </button>
            </>
          ) : null}
        </p>
      </div>
      <ol className="transcript">
        {take.sentences.map((sentence) => (
          <li key={sentence.id} className={current === sentence.id ? 'current' : ''}>
            <button type="button" onClick={() => player.current?.play(sentence.start)}>
              {sentence.english.text}
            </button>
            {sentence.source === 'signed' ? null : (
              <small>
                {sentence.source === 'typed' ? 'Corrected by the candidate' : 'Signed again by the candidate'}
              </small>
            )}
          </li>
        ))}
      </ol>
    </div>
  )
}

function ScoreCard(props: {
  value: ScoreView
  onChange: (score: ScoreView) => void
  /** Null on a link the candidate also holds. Those scores stay in this browser. */
  save: ((score: ScoreView) => Promise<unknown>) | null
}) {
  const [note, setNote] = useState(props.value.note)
  const [saved, setSaved] = useState(false)
  const { error, run } = useAction()

  const update = (next: ScoreView) => {
    props.onChange(next)
    setSaved(false)
    const { save } = props
    if (save) void run(async () => (await save(next), setSaved(true)))
  }
  return (
    <section className="score-card">
      <h2>Your score for this answer</h2>
      <div className="score-options" role="radiogroup" aria-label="Score">
        {SCORE_GUIDE.map((option) => (
          <label key={option.score}>
            <input
              type="radio"
              name={`score-${props.value.questionId}`}
              checked={props.value.score === option.score}
              onChange={() => update({ ...props.value, note, score: option.score })}
            />
            <span>
              <b>
                {option.score}. {option.label}
              </b>
              <small>{option.detail}</small>
            </span>
          </label>
        ))}
      </div>
      <label htmlFor="score-note">Notes for your team</label>
      <textarea
        id="score-note"
        rows={2}
        maxLength={2000}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        onBlur={() => note !== props.value.note && update({ ...props.value, note })}
      />
      <p className="hint" role="status">
        {props.save === null
          ? 'Scores and notes stay in this browser. Nobody else sees them.'
          : saved
            ? 'Saved. The candidate does not see scores or notes.'
            : 'The candidate does not see scores or notes.'}
      </p>
      {error ? <Notice>{error}</Notice> : null}
    </section>
  )
}

function Reply({ review, token }: { review: ReviewState; token: string }) {
  const [kind, setKind] = useState<ReplyKind | null>(null)
  const [text, setText] = useState('')
  const [replies, setReplies] = useState<ReplyView[]>(review.replies)
  const { busy, error, run } = useAction()
  const choose = (next: ReplyKind) => {
    setKind(next)
    setText(REPLY_KINDS.find((entry) => entry.kind === next)!.starter(review.interview.company))
  }
  return (
    <section className="reply-box">
      <h2>Reply to {review.candidateName}</h2>
      <p className="hint">Write in English. It shows on their private page in English and in ASL.</p>
      {replies.map((reply) => (
        <article key={reply.id} className="sent-reply">
          <p>{reply.message.text}</p>
          <div className="row">
            <span className="hint">Sent {formatDate(reply.createdAt)}</span>
            <AslButton value={reply.message} label="Your reply" />
          </div>
        </article>
      ))}
      <div className="row" role="group" aria-label="Kind of reply">
        {REPLY_KINDS.map((entry) => (
          <button
            key={entry.kind}
            type="button"
            className="chip"
            aria-pressed={kind === entry.kind}
            onClick={() => choose(entry.kind)}
          >
            {entry.label}
          </button>
        ))}
      </div>
      {kind ? (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void run(async () => {
              setReplies((await api.reply(token, kind, text.trim())).replies)
              setKind(null)
            })
          }}
        >
          <label htmlFor="reply-text">Your message</label>
          <textarea
            id="reply-text"
            rows={4}
            maxLength={800}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          {review.isSample ? (
            <p className="hint">This is a sample, so there is nobody to send it to.</p>
          ) : (
            <Button type="submit" busy={busy} disabled={!text.trim()}>
              Send reply
            </Button>
          )}
        </form>
      ) : null}
      {error ? <Notice>{error}</Notice> : null}
    </section>
  )
}
