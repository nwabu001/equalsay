import { AslButton } from '../components/AslPanel.tsx'
import { Button, CopyBox, LoadFailed, Working } from '../components/ui.tsx'
import { api } from '../lib/api.ts'
import { useLoaded, useTitle } from '../lib/hooks.ts'
import { formatDate } from '../lib/messages.ts'
import { Link } from '../lib/router.tsx'

export function ManagePage({ token }: { token: string }) {
  const { state, refresh } = useLoaded(() => api.manage(token), token)
  useTitle(state.status === 'ready' ? state.value.interview.role : 'Interview')
  if (state.status === 'loading')
    return (
      <main className="page">
        <Working>Opening the interview…</Working>
      </main>
    )
  if (state.status === 'failed') return <LoadFailed error={state.error} retry={() => void refresh()} />

  const { interview, invitePath, responses, inProgress } = state.value
  const total = interview.questions.length
  return (
    <main className="page narrow">
      <p className="over-title">{interview.company}</p>
      <h1>{interview.role}</h1>
      <CopyBox label="Send this link to candidates" value={`${window.location.origin}${invitePath}`} />
      <CopyBox label="Keep this page’s link. It is the only way back here." value={window.location.href} />

      <section>
        <div className="area-head">
          <h2>Answers</h2>
          <Button look="quiet" onClick={() => void refresh()}>
            Refresh
          </Button>
        </div>
        {responses.length === 0 ? (
          <div className="empty">
            <p>No finished interviews yet.</p>
            <p className="hint">
              {inProgress > 0
                ? `${inProgress} ${inProgress === 1 ? 'person has' : 'people have'} started. You will see answers once they send them.`
                : 'Send candidates the link above. Their answers will show here.'}
            </p>
          </div>
        ) : (
          <ul className="response-list">
            {responses.map((response) => (
              <li key={response.id}>
                <Link href={response.reviewPath}>
                  <strong>{response.candidateName}</strong>
                  <span>Sent {formatDate(response.submittedAt)}</span>
                  <span>
                    {response.scored === 0
                      ? 'Not scored'
                      : `${response.scored} of ${total} scored${response.average ? `, average ${response.average.toFixed(1)} of 4` : ''}`}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {responses.length > 0 && inProgress > 0 ? <p className="hint">{inProgress} more in progress.</p> : null}
      </section>

      <section>
        <h2>Your questions</h2>
        <ol className="question-list">
          {interview.questions.map((question) => (
            <li key={question.id}>
              <span>{question.prompt.text}</span>
              <AslButton value={question.prompt} label={`Question ${question.position + 1}`} />
            </li>
          ))}
        </ol>
      </section>
    </main>
  )
}
