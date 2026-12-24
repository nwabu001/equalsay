import { Check, Pencil, Play, Undo2, Video } from 'lucide-react'
import { useRef, useState } from 'react'
import type { AnswerState, SentenceView, TakeView } from '../../../shared/types.ts'
import { hasFacts } from '../../../shared/facts.ts'
import type { AnswerApi } from '../lib/api.ts'
import { useAction } from '../lib/hooks.ts'
import { needsNewVideo, takeError } from '../lib/messages.ts'
import { usePreferences } from '../lib/preferences.tsx'
import { AnswerPlayer, type AnswerPlayerHandle } from './AnswerPlayer.tsx'
import { English } from './English.tsx'
import { Recorder } from './Recorder.tsx'
import { SignedText } from './SignedText.tsx'
import { Button, Notice, Working } from './ui.tsx'

interface Props {
  take: TakeView
  state: AnswerState
  answer: AnswerApi
  onChange: (state: AnswerState) => void
}

/** The heart of EqualSay: the signer checks the English against their own signing before anyone reads it. */
export function CheckEnglish({ take, state, answer, onChange }: Props) {
  const player = useRef<AnswerPlayerHandle>(null)
  const [current, setCurrent] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const { busy, error, run } = useAction()

  const left = take.sentences.filter((sentence) => !sentence.approved).length
  return (
    <div className="check-layout">
      <div className="check-video">
        <AnswerPlayer ref={player} take={take} label="Your answer" onSentence={setCurrent} />
      </div>
      <div>
        <div className="check-head">
          <p role="status">
            {left === 0 ? 'Every sentence is approved.' : `${left} of ${take.sentences.length} to check`}
          </p>
          {left > 1 ? (
            <Button
              look="quiet"
              busy={busy}
              onClick={() => void run(async () => onChange(await answer.approveAll(take.id)))}
            >
              Approve all
            </Button>
          ) : null}
        </div>
        {error ? <Notice>{error}</Notice> : null}
        <ol className="sentences">
          {take.sentences.map((sentence) => (
            <SentenceCard
              key={sentence.id}
              sentence={sentence}
              isCurrent={current === sentence.id}
              isOpen={openId === sentence.id}
              setOpen={(open) => setOpenId(open ? sentence.id : null)}
              playMine={() => player.current?.play(sentence.start, sentence.end)}
              state={state}
              answer={answer}
              onChange={onChange}
            />
          ))}
        </ol>
        {take.sentences.some((sentence) => hasFacts(sentence.english.text)) ? (
          <p className="hint">
            <mark>Marked words</mark> are numbers, names, dates and words like “not”. A mistake there changes the most.
          </p>
        ) : null}
      </div>
    </div>
  )
}

function SentenceCard(props: {
  sentence: SentenceView
  isCurrent: boolean
  isOpen: boolean
  setOpen: (open: boolean) => void
  playMine: () => void
  state: AnswerState
  answer: AnswerApi
  onChange: (state: AnswerState) => void
}) {
  const { sentence, answer, state, onChange } = props
  const { config } = usePreferences()
  const [fixing, setFixing] = useState<'typing' | 'signing' | null>(null)
  const [draft, setDraft] = useState(sentence.english.text)
  const { busy, error, run } = useAction()
  const change = (next: Promise<AnswerState>) => run(async () => onChange(await next))
  const again = state.resigns.find((entry) => entry.sentenceId === sentence.id)

  const save = async (text: string, source: 'typed' | 'resigned') => {
    if (await change(answer.rewrite(sentence.id, text, source))) setFixing(null)
  }
  const approve = async (approved: boolean) => {
    if (await change(answer.approve(sentence.id, approved))) {
      setFixing(null)
      if (approved) props.setOpen(false)
    }
  }

  return (
    <li className={`sentence ${sentence.approved ? 'approved' : ''} ${props.isCurrent ? 'current' : ''}`}>
      <p className="english">
        <English text={sentence.english.text} mark={!sentence.approved} />
      </p>
      {sentence.firstRead && sentence.firstRead !== sentence.english.text ? (
        <p className="first-read">
          First read as: <s>{sentence.firstRead}</s>
        </p>
      ) : null}

      <div className="sentence-actions">
        {sentence.approved ? (
          <Button look="quiet" icon={<Undo2 size={17} aria-hidden="true" />} onClick={() => void approve(false)}>
            Change
          </Button>
        ) : (
          <Button icon={<Check size={18} aria-hidden="true" />} onClick={() => void approve(true)}>
            Approve
          </Button>
        )}
        <Button look="plain" icon={<Play size={16} aria-hidden="true" />} onClick={props.playMine}>
          My signing
        </Button>
        <Button look="plain" aria-expanded={props.isOpen} onClick={() => props.setOpen(!props.isOpen)}>
          {props.isOpen ? 'Hide ASL' : 'English in ASL'}
        </Button>
        {sentence.approved || fixing ? null : (
          <Button
            look="plain"
            icon={<Pencil size={16} aria-hidden="true" />}
            onClick={() => {
              setDraft(sentence.english.text)
              setFixing('typing')
            }}
          >
            Fix
          </Button>
        )}
      </div>

      {props.isOpen ? (
        <div className="read-back">
          <SignedText value={sentence.english} label="This English sentence" />
          <p className="hint">This is what the English says. If it is not what you meant, press Fix.</p>
        </div>
      ) : null}

      {fixing && !sentence.approved ? (
        <div className="fix">
          <div className="tabs" role="group" aria-label="How do you want to fix it?">
            <button
              type="button"
              className="chip"
              aria-pressed={fixing === 'typing'}
              onClick={() => setFixing('typing')}
            >
              <Pencil size={16} aria-hidden="true" /> Type it
            </button>
            <button
              type="button"
              className="chip"
              aria-pressed={fixing === 'signing'}
              onClick={() => setFixing('signing')}
            >
              <Video size={16} aria-hidden="true" /> Sign it again
            </button>
            <Button look="quiet" onClick={() => setFixing(null)}>
              Cancel
            </Button>
          </div>

          {fixing === 'typing' ? (
            <form
              onSubmit={(event) => {
                event.preventDefault()
                void save(draft, 'typed')
              }}
            >
              <label htmlFor={`fix-${sentence.id}`}>What did you mean?</label>
              <textarea
                id={`fix-${sentence.id}`}
                rows={3}
                maxLength={500}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
              />
              <Button type="submit" disabled={!draft.trim() || draft.trim() === sentence.english.text}>
                Save change
              </Button>
            </form>
          ) : again && again.status !== 'failed' ? (
            again.status === 'ready' && again.text ? (
              <div className="new-reading">
                <p>We read this now:</p>
                <p className="english">
                  <English text={again.text} />
                </p>
                <Button onClick={() => void save(again.text!, 'resigned')}>Use this sentence</Button>
              </div>
            ) : (
              <Working>Reading your sentence…</Working>
            )
          ) : (
            <>
              {again ? <Notice>{takeError(again.errorCode)}</Notice> : null}
              {again && !needsNewVideo(again.errorCode) ? (
                <Button busy={busy} onClick={() => void change(answer.retryTake(again.id))}>
                  Try again
                </Button>
              ) : (
                <Recorder
                  oneSentence
                  live={null}
                  maxSeconds={Math.min(30, config?.maxTakeSeconds ?? 30)}
                  sending={busy}
                  onUse={({ video, seconds }) => change(answer.signAgain(sentence.id, video, seconds))}
                />
              )}
            </>
          )}
        </div>
      ) : null}
      {error ? <Notice>{error}</Notice> : null}
    </li>
  )
}
