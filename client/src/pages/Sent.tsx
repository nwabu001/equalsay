import type { AnswerState } from '../../../shared/types.ts'
import { SignedText } from '../components/SignedText.tsx'
import { Button, CopyBox } from '../components/ui.tsx'
import type { AnswerApi } from '../lib/api.ts'
import { formatDate } from '../lib/messages.ts'
import { Link } from '../lib/router.tsx'
import { EraseButton } from './Answer.tsx'

/** A short note the candidate can send with the link. It asks for access without apologising for it. */
export const noteFor = (state: AnswerState, link: string): string =>
  [
    'Hello,',
    '',
    `Thank you for inviting me to the recorded interview for the ${state.interview.role} job at ${state.interview.company}. I am Deaf and I use American Sign Language, so I answered your questions in ASL.`,
    '',
    `Here are my answers, with English captions that I checked myself: ${link}`,
    '',
    'Please use this in place of the spoken recording. If we meet live, please book a qualified ASL interpreter.',
    '',
    'Thank you,',
    state.candidateName,
  ].join('\n')

export function Sent({
  state,
  answer,
  refresh,
}: {
  state: AnswerState
  answer: AnswerApi
  refresh: () => Promise<void>
}) {
  const link = `${window.location.origin}${state.reviewPath}`
  const mine = state.interview.startedBy === 'candidate'
  return (
    <main className="page narrow">
      <h1>{mine ? 'Your interview is ready to share' : `Sent to ${state.interview.company}`}</h1>
      <p className="lead">
        {mine
          ? 'Send this link to the person who invited you. They do not need an account.'
          : 'The hiring team can watch your answers now. Their reply will show here, in ASL.'}
      </p>

      {state.replies.map((reply) => (
        <article className="reply" key={reply.id}>
          <h2>Message from {state.interview.company}</h2>
          <SignedText value={reply.message} label="The message" />
          <p>{reply.message.text}</p>
          <p className="hint">{formatDate(reply.createdAt)}</p>
        </article>
      ))}

      {mine ? (
        <>
          <CopyBox label="Link for the hiring team" value={link} />
          <NoteBox text={noteFor(state, link)} />
        </>
      ) : null}
      <CopyBox label="Your private link. Keep it to see replies or delete your answers." value={window.location.href} />
      <p className="hint">Everything here is deleted on {formatDate(state.deletesOn)}.</p>
      <div className="row">
        <Link className="button plain" href={state.reviewPath ?? '/'}>
          <span>See what they see</span>
        </Link>
        <Button look="plain" onClick={() => void refresh()}>
          Check for a reply
        </Button>
        <EraseButton answer={answer} />
      </div>
    </main>
  )
}

function NoteBox({ text }: { text: string }) {
  return (
    <details className="note-box">
      <summary>A note you can send with it</summary>
      <pre>{text}</pre>
      <Button look="plain" onClick={() => void navigator.clipboard?.writeText(text)}>
        Copy the note
      </Button>
    </details>
  )
}
