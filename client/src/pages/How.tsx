import { GuideInAsl } from '../components/AslPanel.tsx'
import { useTitle } from '../lib/hooks.ts'
import { usePreferences } from '../lib/preferences.tsx'

export function HowPage() {
  useTitle('How it works')
  const { config } = usePreferences()
  const days = config?.retentionDays ?? 30
  return (
    <main className="page narrow prose">
      <h1>How EqualSay works</h1>
      <GuideInAsl guide="begin" label="How an interview works" />

      <h2>For the candidate</h2>
      <ol>
        <li>Watch the question in ASL, or read it in English.</li>
        <li>Sign your answer. Recording can stop by itself when your hands rest.</li>
        <li>Check the English one sentence at a time, next to your own signing.</li>
        <li>Fix what is wrong by signing that sentence again or typing it.</li>
        <li>Send it. Until then, nobody else can see your answers.</li>
      </ol>

      <h2>For the hiring team</h2>
      <ol>
        <li>Watch the signing with the approved English as captions.</li>
        <li>Turn on the voice if you want to listen. The candidate chose it.</li>
        <li>Score each answer yourself, with the same guide for everyone.</li>
        <li>Reply in English. The candidate gets it in ASL too.</li>
      </ol>

      <h2>What it cannot do</h2>
      <ul>
        <li>
          It is not an interpreter. For a live interview, a job offer or anything legal, book a qualified ASL
          interpreter.
        </li>
        <li>
          Automatic translation makes mistakes, and the signing avatar can too. That is why the candidate’s own video is
          always included.
        </li>
        <li>It reads American Sign Language and writes English. Other sign languages are not supported yet.</li>
      </ul>

      <h2 id="privacy">Privacy</h2>
      <GuideInAsl guide="privacy" label="Privacy" />
      <ul>
        <li>Answers are deleted {days} days after the candidate starts, or as soon as they press delete.</li>
        <li>
          Videos are sent to Sign-Speak to be read. EqualSay deletes its upload there when the reading is finished.
        </li>
        <li>Corrections are shared with Sign-Speak only if the candidate turns that on.</li>
        <li>There are no accounts. A private link opens an interview, so share it with care.</li>
        <li>No computer scores, ranks or rejects anyone here.</li>
      </ul>
    </main>
  )
}
