import { ArrowRight, Check } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import type { ReviewState } from '../../../shared/types.ts'
import { AnswerPlayer } from '../components/AnswerPlayer.tsx'
import { GuideInAsl } from '../components/AslPanel.tsx'
import { LogoMark } from '../components/Logo.tsx'
import { Button, Notice } from '../components/ui.tsx'
import { api } from '../lib/api.ts'
import { useAction, useTitle } from '../lib/hooks.ts'
import { usePreferences } from '../lib/preferences.tsx'
import { go, Link } from '../lib/router.tsx'

export function HomePage() {
  useTitle('EqualSay')
  const { config } = usePreferences()
  const sample = useAction()
  const trySample = () => void sample.run(async () => go((await api.startSample()).answerPath))

  return (
    <main>
      <section className="hero">
        <div className="hero-words">
          <h1>The job interview you answer in ASL</h1>
          <p className="lead">
            Watch each question signed. Sign your answer. Approve the English before the hiring team sees it.
          </p>
          <div className="row">
            <Link className="button main large" href="/start/candidate">
              <span>I have an interview</span>
            </Link>
            <Link className="button plain large" href="/start/employer">
              <span>I am hiring</span>
            </Link>
          </div>
          <div className="row small-row">
            <button type="button" className="text-link" onClick={trySample} disabled={sample.busy}>
              {sample.busy ? 'Opening the sample…' : 'Try a sample interview'}
              <ArrowRight size={17} aria-hidden="true" />
            </button>
            <GuideInAsl guide="home" label="What EqualSay is" />
          </div>
          {sample.error ? <Notice>{sample.error}</Notice> : null}
        </div>
        <HeroSample path={config?.sampleReviewPath ?? null} />
      </section>

      <section className="band">
        <div className="page problem">
          <div>
            <h2>Recorded interviews were built for people who speak</h2>
            <p>
              Many companies now start with a one-way video interview: you talk to a camera and software writes down
              what it hears. If you sign, it hears nothing.
            </p>
            <p>
              In 2025 the ACLU of Colorado filed a complaint for a Deaf woman who was turned down for a promotion after
              a recorded interview. She had asked for human captions and says she was refused. Both companies deny the
              claims.{' '}
              <a href="https://www.hrdive.com/news/ai-intuit-hirevue-deaf-indigenous-employee-discrimination-aclu/743273/">
                Read the report
              </a>
            </p>
          </div>
          <figure className="gap">
            <figcaption>Adults in the US who have a job</figcaption>
            <div className="gap-row">
              <span>Hearing</span>
              <i style={{ width: '72%' }} />
              <b>72%</b>
            </div>
            <div className="gap-row deaf">
              <span>Deaf</span>
              <i style={{ width: '55%' }} />
              <b>55%</b>
            </div>
            <p className="hint">
              National Deaf Center, US Census data, 2020 to 2024.{' '}
              <a href="https://www.disabilityscoop.com/2026/07/07/for-deaf-workers-a-long-road-to-closing-an-employment-gap/32073/">
                Source
              </a>
            </p>
          </figure>
        </div>
      </section>

      <section className="page">
        <h2>Two ways to start</h2>
        <div className="doors">
          <article>
            <h3>You were sent a recorded interview</h3>
            <p>
              Paste the questions here, answer in ASL, and send the hiring team your link with a ready-made note. They
              do not need an account.
            </p>
            <Link className="text-link" href="/start/candidate">
              Answer in ASL <ArrowRight size={17} aria-hidden="true" />
            </Link>
          </article>
          <article>
            <h3>You want to interview Deaf candidates well</h3>
            <p>
              Write your questions once. Each one is signed for the candidate. You get their signing, the English they
              approved, and a voice they chose.
            </p>
            <Link className="text-link" href="/start/employer">
              Set up an interview <ArrowRight size={17} aria-hidden="true" />
            </Link>
          </article>
        </div>
      </section>

      <section className="page promises">
        <h2>The signer stays in charge</h2>
        <ul>
          <li>
            <Check aria-hidden="true" /> Nothing is sent until every sentence is approved.
          </li>
          <li>
            <Check aria-hidden="true" /> The original signing always travels with the English.
          </li>
          <li>
            <Check aria-hidden="true" /> No computer scores the answers. People do.
          </li>
          <li>
            <Check aria-hidden="true" /> The candidate can delete everything at any time.
          </li>
        </ul>
        {config?.sampleReviewPath ? (
          <Button look="plain" onClick={() => go(config.sampleReviewPath!)}>
            See a finished interview
          </Button>
        ) : null}
      </section>
    </main>
  )
}

/** About as long as the real sample, so the page does not jump when the sample arrives. */
const STAND_IN = [
  'Last year many customers did not get their refunds.',
  'I made a list and found that forty orders had the same mistake.',
  'I showed my manager, and he fixed it within two days.',
  'After that, refunds were not late again.',
]

/** Shows the real product: the sample interview playing with its approved English. */
function HeroSample({ path }: { path: string | null }) {
  const [review, setReview] = useState<ReviewState | null>(null)
  const [current, setCurrent] = useState<string | null>(null)
  useEffect(() => {
    if (!path) return
    let active = true
    api
      .review(path.replace('/r/', ''))
      .then((value) => active && setReview(value))
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [path])

  const take = review?.takes[1]
  if (!take || !review) {
    return (
      <div className="hero-sample still" aria-hidden="true">
        <LogoMark size={132} />
        <div className="answer-player compact">
          <div className="screen" />
        </div>
        <SampleWords question="Tell us about a problem you solved at work. What did you do?">
          {STAND_IN.map((line) => (
            <SampleLine key={line}>{line}</SampleLine>
          ))}
        </SampleWords>
      </div>
    )
  }
  const question = review.interview.questions.find((entry) => entry.id === take.questionId)
  return (
    <div className="hero-sample">
      <AnswerPlayer
        take={take}
        label="A sample answer, signed by a computer avatar"
        autoPlay
        loop
        compact
        onSentence={setCurrent}
      />
      <SampleWords question={question?.prompt.text}>
        {take.sentences.map((sentence) => (
          <SampleLine key={sentence.id} current={sentence.id === current}>
            {sentence.english.text}
          </SampleLine>
        ))}
      </SampleWords>
    </div>
  )
}

function SampleWords({ question, children }: { question: string | undefined; children: ReactNode }) {
  return (
    <div className="hero-check">
      <p className="hero-question">{question}</p>
      <ul>{children}</ul>
      <p className="hint">Sample. The signer is Sign-Speak’s avatar, and the English was read from its signing.</p>
    </div>
  )
}

function SampleLine({ current = false, children }: { current?: boolean; children: ReactNode }) {
  return (
    <li className={current ? 'current' : ''}>
      <Check size={18} aria-hidden="true" />
      <span>{children}</span>
    </li>
  )
}
