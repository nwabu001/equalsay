import { Plus, X } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { QUESTION_BANK } from '../../../shared/questions.ts'
import type { StartedBy, VoiceChoice as Voice } from '../../../shared/types.ts'
import { Button, Field, Notice } from '../components/ui.tsx'
import { VoiceChoice } from '../components/VoiceChoice.tsx'
import { api } from '../lib/api.ts'
import { useAction, useTitle } from '../lib/hooks.ts'
import { go } from '../lib/router.tsx'

const MAX_QUESTIONS = 8
const MAX_LENGTH = 300

/** Splits a pasted list into questions and drops numbering such as "1." or "- ". */
export function splitQuestions(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.replace(/^\s*(?:\(?\d+[.):]|[-•*])\s*/, '').trim())
    .filter(Boolean)
}

export function StartPage({ startedBy }: { startedBy: StartedBy }) {
  const mine = startedBy === 'candidate'
  useTitle(mine ? 'Start your interview' : 'Set up an interview')
  const [role, setRole] = useState('')
  const [company, setCompany] = useState('')
  const [questions, setQuestions] = useState<string[]>(
    mine ? [''] : [QUESTION_BANK[0], QUESTION_BANK[1], QUESTION_BANK[2]],
  )
  const [name, setName] = useState('')
  const [spelledWords, setSpelledWords] = useState('')
  const [voice, setVoice] = useState<Voice>('default-female')
  const { busy, error, run } = useAction()

  const tooLong = questions.findIndex((question) => question.trim().length > MAX_LENGTH)
  const filled = questions.map((question) => question.trim()).filter(Boolean)
  const edit = (index: number, text: string) => {
    // Pasting a whole list into one box fills several.
    const lines = text.includes('\n') ? splitQuestions(text) : [text]
    setQuestions([...questions.slice(0, index), ...lines, ...questions.slice(index + 1)].slice(0, MAX_QUESTIONS))
  }
  const add = (text = '') => {
    const empty = questions.findIndex((question) => !question.trim())
    if (text && empty >= 0) setQuestions(questions.map((question, index) => (index === empty ? text : question)))
    else setQuestions([...questions, text])
  }

  const start = (event: FormEvent) => {
    event.preventDefault()
    void run(async () => {
      const interview = { role: role.trim(), company: company.trim(), questions: filled }
      if (mine) {
        const made = await api.startAsCandidate({ ...interview, candidateName: name.trim(), spelledWords, voice })
        go(made.answerPath)
      } else {
        go((await api.startAsEmployer(interview)).managePath)
      }
    })
  }

  const ideas = QUESTION_BANK.filter((question) => !questions.includes(question))
  return (
    <main className="page narrow">
      <h1>{mine ? 'Start your interview' : 'Set up an interview'}</h1>
      <p className="lead">
        {mine
          ? 'Copy the job and the questions from the invitation you got. You will answer in ASL and send the hiring team a link.'
          : 'Write your questions in plain English. Every candidate gets the same ones, signed in ASL.'}
      </p>
      <form onSubmit={start} className="form">
        <div className="two">
          <Field label="Job" value={role} onChange={setRole} maxLength={100} required />
          <Field
            label="Company"
            value={company}
            onChange={setCompany}
            maxLength={100}
            required
            autoComplete="organization"
          />
        </div>
        {mine ? (
          <Field label="Your name" value={name} onChange={setName} maxLength={80} required autoComplete="name" />
        ) : null}

        <fieldset className="questions-edit">
          <legend>Questions</legend>
          {mine ? <p className="hint">You can paste the whole list into the first box.</p> : null}
          {questions.map((question, index) => (
            <div className="question-row" key={index}>
              <textarea
                rows={2}
                maxLength={2400}
                value={question}
                aria-label={`Question ${index + 1}`}
                onChange={(event) => edit(index, event.target.value)}
              />
              {questions.length > 1 ? (
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Remove question ${index + 1}`}
                  onClick={() => setQuestions(questions.filter((_, other) => other !== index))}
                >
                  <X size={18} aria-hidden="true" />
                </button>
              ) : null}
            </div>
          ))}
          {questions.length < MAX_QUESTIONS ? (
            <Button look="quiet" icon={<Plus size={18} aria-hidden="true" />} onClick={() => add()}>
              Add a question
            </Button>
          ) : null}
          {ideas.length > 0 && questions.length < MAX_QUESTIONS ? (
            <details>
              <summary>
                {mine
                  ? 'No questions yet? Practice with common ones'
                  : 'Pick from questions that ask for real examples'}
              </summary>
              <ul className="ideas">
                {ideas.map((idea) => (
                  <li key={idea}>
                    <button type="button" className="chip" onClick={() => add(idea)}>
                      <Plus size={16} aria-hidden="true" /> <span>{idea}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </fieldset>

        {mine ? (
          <>
            <Field
              label="Names or words you will fingerspell (you can skip this)"
              hint="For example a school, a past employer or a tool. It helps the translation spell them right."
              value={spelledWords}
              onChange={setSpelledWords}
              maxLength={200}
            />
            <VoiceChoice value={voice} onChange={setVoice} />
          </>
        ) : null}
        {tooLong >= 0 ? (
          <Notice>
            Question {tooLong + 1} is too long. Keep it under {MAX_LENGTH} characters, or put each question on its own
            line.
          </Notice>
        ) : null}
        {error ? <Notice>{error}</Notice> : null}
        <Button type="submit" className="large" busy={busy} disabled={filled.length === 0 || tooLong >= 0}>
          {mine ? 'Go to the first question' : 'Create the interview'}
        </Button>
      </form>
    </main>
  )
}
