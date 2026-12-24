import { type FormEvent, useState } from 'react'
import type { VoiceChoice as Voice } from '../../../shared/types.ts'
import { GuideInAsl } from '../components/AslPanel.tsx'
import { Button, Field, LoadFailed, Notice, Working } from '../components/ui.tsx'
import { VoiceChoice } from '../components/VoiceChoice.tsx'
import { api } from '../lib/api.ts'
import { useAction, useLoaded, useTitle } from '../lib/hooks.ts'
import { go } from '../lib/router.tsx'

export function InvitePage({ token }: { token: string }) {
  useTitle('Your interview')
  const { state, refresh } = useLoaded(() => api.invite(token), token)
  const [name, setName] = useState('')
  const [spelledWords, setSpelledWords] = useState('')
  const [voice, setVoice] = useState<Voice>('default-female')
  const { busy, error, run } = useAction()

  if (state.status === 'loading')
    return (
      <main className="page narrow">
        <Working>Opening your interview…</Working>
      </main>
    )
  if (state.status === 'failed') return <LoadFailed error={state.error} retry={() => void refresh()} />

  const { interview, retentionDays } = state.value
  const count = interview.questions.length
  const begin = (event: FormEvent) => {
    event.preventDefault()
    void run(async () =>
      go((await api.joinInvite(token, { candidateName: name.trim(), spelledWords, voice })).answerPath),
    )
  }
  return (
    <main className="page narrow">
      <p className="over-title">{interview.company}</p>
      <h1>{interview.role}</h1>
      <p className="lead">
        {count === 1 ? 'One question' : `${count} questions`}, answered in ASL whenever it suits you. You check the
        English before {interview.company} sees anything.
      </p>
      <GuideInAsl guide="begin" label="How this interview works" />
      <form onSubmit={begin} className="form">
        <Field label="Your name" value={name} onChange={setName} maxLength={80} required autoComplete="name" />
        <Field
          label="Names or words you will fingerspell (you can skip this)"
          hint="For example a school, a past employer or a tool. It helps the translation spell them right."
          value={spelledWords}
          onChange={setSpelledWords}
          maxLength={200}
        />
        <VoiceChoice value={voice} onChange={setVoice} />
        <p className="hint">
          Your videos are deleted after {retentionDays} days, or sooner if you delete them. A person reads your answers.
          No computer scores them.
        </p>
        {error ? <Notice>{error}</Notice> : null}
        <Button type="submit" className="large" busy={busy}>
          Start
        </Button>
      </form>
    </main>
  )
}
