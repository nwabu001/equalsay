import { ArrowLeft, ArrowRight, Check, Send, Trash2 } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import type { AnswerState, QuestionView, TakeView } from '../../../shared/types.ts'
import { GuideInAsl } from '../components/AslPanel.tsx'
import { CheckEnglish } from '../components/CheckEnglish.tsx'
import { Recorder } from '../components/Recorder.tsx'
import { SignedText } from '../components/SignedText.tsx'
import { Button, LoadFailed, Notice, Working } from '../components/ui.tsx'
import { VoiceChoice } from '../components/VoiceChoice.tsx'
import { type AnswerApi, answerApi } from '../lib/api.ts'
import { useAction, useFocusOn, useLoaded, useTitle } from '../lib/hooks.ts'
import { needsNewVideo, takeError } from '../lib/messages.ts'
import { usePreferences } from '../lib/preferences.tsx'
import { Sent } from './Sent.tsx'

const isOpen = (status: string) => ['queued', 'uploading', 'translating'].includes(status)
const isDone = (take: TakeView | undefined) =>
  take?.status === 'ready' && take.sentences.length > 0 && take.sentences.every((sentence) => sentence.approved)

export function AnswerPage({ token }: { token: string }) {
  const answer = useMemo(() => answerApi(token), [token])
  const { state, setValue, refresh } = useLoaded(answer.load, token, (value) =>
    [...value.takes, ...value.resigns].some((take) => isOpen(take.status)),
  )
  useTitle(state.status === 'ready' ? `${state.value.interview.role} interview` : 'Your interview')

  if (state.status === 'loading')
    return (
      <main className="page">
        <Working>Opening your interview…</Working>
      </main>
    )
  if (state.status === 'failed') return <LoadFailed error={state.error} retry={() => void refresh()} />
  if (state.value.submittedAt) return <Sent state={state.value} answer={answer} refresh={refresh} />
  return <Workspace state={state.value} answer={answer} onChange={setValue} />
}

interface StepProps {
  state: AnswerState
  answer: AnswerApi
  onChange: (state: AnswerState) => void
}

function Workspace({ state, answer, onChange }: StepProps) {
  const { questions, role, company } = state.interview
  const takeFor = (question: QuestionView) => state.takes.find((take) => take.questionId === question.id)
  const [step, setStep] = useState(() => {
    const next = questions.findIndex((question) => !isDone(takeFor(question)))
    return next === -1 ? questions.length : next
  })
  const heading = useFocusOn(step)
  const question = questions[step]
  const allDone = questions.every((entry) => isDone(takeFor(entry)))

  return (
    <main className="page workspace">
      <header className="workspace-head">
        <p className="over-title">
          {role} at {company}
        </p>
        <nav aria-label="Questions" className="steps">
          {questions.map((entry, index) => {
            const done = isDone(takeFor(entry))
            return (
              <button
                key={entry.id}
                type="button"
                aria-current={index === step ? 'step' : undefined}
                className={done ? 'done' : ''}
                onClick={() => setStep(index)}
                aria-label={`Question ${index + 1}${done ? ', approved' : ''}`}
              >
                {done ? <Check size={17} aria-hidden="true" /> : index + 1}
              </button>
            )
          })}
          <button
            type="button"
            className="last"
            aria-current={step === questions.length ? 'step' : undefined}
            onClick={() => setStep(questions.length)}
          >
            Send
          </button>
        </nav>
      </header>

      {question ? (
        <QuestionStep
          key={question.id}
          heading={heading}
          question={question}
          take={takeFor(question)}
          number={step + 1}
          state={state}
          answer={answer}
          onChange={onChange}
          back={step > 0 ? () => setStep(step - 1) : null}
          next={() => setStep(step + 1)}
          isLast={step === questions.length - 1}
        />
      ) : (
        <SendStep
          heading={heading}
          state={state}
          answer={answer}
          onChange={onChange}
          allDone={allDone}
          openQuestion={(index) => setStep(index)}
        />
      )}
    </main>
  )
}

function QuestionStep(
  props: StepProps & {
    heading: React.RefObject<HTMLHeadingElement | null>
    question: QuestionView
    take: TakeView | undefined
    number: number
    back: (() => void) | null
    next: () => void
    isLast: boolean
  },
) {
  const { question, take, state, answer, onChange } = props
  const { config } = usePreferences()
  const [again, setAgain] = useState(false)
  const { busy, error, run } = useAction()
  const onLiveEnded = useCallback((seconds: number) => void answer.liveEnded(seconds).catch(() => undefined), [answer])

  const act = (next: Promise<AnswerState>) =>
    run(async () => {
      onChange(await next)
      setAgain(false)
    })
  const recording = !take || again
  const checking = take?.status === 'ready' && !again
  const canUseSample = state.samples[question.id] === true

  return (
    <>
      <div className={`question-step ${checking ? '' : 'side-by-side'}`}>
        <section className={`question ${checking ? 'small' : ''}`}>
          <div className="question-words">
            <p className="count">
              Question {props.number} of {state.interview.questions.length}
            </p>
            <h1 ref={props.heading} tabIndex={-1}>
              {question.prompt.text}
            </h1>
          </div>
          {checking ? null : <SignedText value={question.prompt} label={`Question ${props.number}`} />}
        </section>

        {error ? <Notice>{error}</Notice> : null}

        {recording ? (
          <section className="answer-area" aria-label="Your answer">
            <div className="area-head">
              <h2>Your answer</h2>
              <GuideInAsl guide="record" label="How to record" />
            </div>
            <Recorder
              live={answer.live}
              onLiveEnded={onLiveEnded}
              maxSeconds={config?.maxTakeSeconds ?? 90}
              sending={busy}
              onUse={({ video, seconds }) => act(answer.sendAnswer(question.id, video, seconds))}
            />
            {canUseSample ? (
              <p className="hint sample-line">
                No camera, or you do not sign?{' '}
                <button
                  type="button"
                  className="text-link"
                  disabled={busy}
                  onClick={() => void act(answer.useSample(question.id))}
                >
                  Use a sample answer
                </button>{' '}
                signed by Sign-Speak’s avatar. IRIS 5 reads it like any other video.
              </p>
            ) : null}
            {again ? (
              <Button look="quiet" onClick={() => setAgain(false)}>
                Keep my first answer
              </Button>
            ) : null}
          </section>
        ) : take.status === 'failed' ? (
          <section className="answer-area">
            <Notice>{takeError(take.errorCode)}</Notice>
            <div className="row">
              {needsNewVideo(take.errorCode) ? null : (
                <Button busy={busy} onClick={() => void act(answer.retryTake(take.id))}>
                  Try again
                </Button>
              )}
              <Button look={needsNewVideo(take.errorCode) ? 'main' : 'plain'} onClick={() => setAgain(true)}>
                Sign my answer again
              </Button>
            </div>
          </section>
        ) : checking ? (
          <section className="answer-area" aria-label="Check the English">
            <div className="area-head">
              <h2>Does the English say what you signed?</h2>
              <GuideInAsl guide="check" label="How to check" />
            </div>
            <CheckEnglish key={take.id} take={take} state={state} answer={answer} onChange={onChange} />
            <Button look="quiet" onClick={() => setAgain(true)}>
              Sign the whole answer again
            </Button>
          </section>
        ) : (
          <section className="answer-area">
            <Working>
              <strong>
                {take.status === 'queued' || take.status === 'uploading'
                  ? 'Sending your video'
                  : 'IRIS 5 is reading your signing'}
              </strong>
              <p>This can take a minute. You can answer another question while you wait.</p>
            </Working>
          </section>
        )}
      </div>

      <div className="step-nav">
        {props.back ? (
          <Button look="plain" icon={<ArrowLeft size={18} aria-hidden="true" />} onClick={props.back}>
            Back
          </Button>
        ) : (
          <span />
        )}
        <Button look={isDone(take) ? 'main' : 'plain'} onClick={props.next}>
          {props.isLast ? 'Look it over and send' : 'Next question'} <ArrowRight size={18} aria-hidden="true" />
        </Button>
      </div>
    </>
  )
}

function SendStep(
  props: StepProps & {
    heading: React.RefObject<HTMLHeadingElement | null>
    allDone: boolean
    openQuestion: (index: number) => void
  },
) {
  const { state, answer, onChange, allDone } = props
  const { busy, error, run } = useAction()
  const update = (changes: Parameters<AnswerApi['update']>[0]) =>
    run(async () => onChange(await answer.update(changes)))

  return (
    <section className="send-step">
      <h1 ref={props.heading} tabIndex={-1}>
        Look it over, then send
      </h1>
      <GuideInAsl guide="send" label="What the hiring team will see" />
      <ol className="overview">
        {state.interview.questions.map((question, index) => {
          const take = state.takes.find((entry) => entry.questionId === question.id)
          const done = isDone(take)
          return (
            <li key={question.id}>
              <h2>{question.prompt.text}</h2>
              {done ? (
                <p>{take!.sentences.map((sentence) => sentence.english.text).join(' ')}</p>
              ) : (
                <p className="todo">{take ? 'Not approved yet' : 'No answer yet'}</p>
              )}
              <Button look="quiet" onClick={() => props.openQuestion(index)}>
                {done ? 'Change' : 'Open this question'}
              </Button>
            </li>
          )
        })}
      </ol>
      <VoiceChoice value={state.voice} onChange={(voice) => void update({ voice })} />
      <label className="check">
        <input
          type="checkbox"
          checked={state.shareCorrections}
          onChange={(event) => void update({ shareCorrections: event.target.checked })}
        />
        <span>Share the changes I type or sign from now on with Sign-Speak, to help it read ASL better</span>
      </label>
      {error ? <Notice>{error}</Notice> : null}
      <div className="row">
        <Button
          className="large"
          busy={busy}
          disabled={!allDone}
          icon={<Send size={18} aria-hidden="true" />}
          onClick={() => void run(async () => onChange(await answer.submit()))}
        >
          {state.interview.startedBy === 'candidate' ? 'Finish and get my link' : `Send to ${state.interview.company}`}
        </Button>
        <EraseButton answer={answer} />
      </div>
      {allDone ? null : <p className="hint">Approve every answer first. Then you can send.</p>}
    </section>
  )
}

export function EraseButton({ answer }: { answer: AnswerApi }) {
  const [asking, setAsking] = useState(false)
  const [gone, setGone] = useState(false)
  const { busy, error, run } = useAction()
  if (gone) {
    return <Notice tone="good">Your videos and answers are deleted. You can close this page.</Notice>
  }
  if (!asking) {
    return (
      <Button look="quiet" icon={<Trash2 size={17} aria-hidden="true" />} onClick={() => setAsking(true)}>
        Delete my answers
      </Button>
    )
  }
  return (
    <div className="confirm" role="group" aria-label="Delete my answers">
      <p>Delete every video and answer? This cannot be undone, and the hiring team’s link will stop working.</p>
      <div className="row">
        <Button look="danger" busy={busy} onClick={() => void run(async () => (await answer.erase(), setGone(true)))}>
          Delete everything
        </Button>
        <Button look="plain" onClick={() => setAsking(false)}>
          Keep them
        </Button>
      </div>
      {error ? <Notice>{error}</Notice> : null}
    </div>
  )
}
