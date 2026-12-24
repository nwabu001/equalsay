import { markFacts } from '../shared/facts.ts'
import { SAMPLE_INTERVIEW } from '../shared/questions.ts'
import { UI_TEXT } from '../shared/uiText.ts'
import type { AslVideos } from './asl.ts'
import type { Database } from './db.ts'
import type { Interviews } from './interviews.ts'
import type { MediaStore } from './media.ts'
import type { Takes } from './takes.ts'

export const QUESTION_SIGNER = 'default-female'
/** The sample candidate is Sign-Speak's other avatar, so no real person's video is used without consent. */
export const SAMPLE_SIGNER = 'default-male'

const SETTING = 'sample_response'

/**
 * Builds one finished interview through the real pipeline, so visitors without a camera,
 * or without ASL, can still see every step. The avatar signs the answers, then IRIS 5 reads
 * the avatar's signing exactly as it would read a person's.
 */
export class Samples {
  private building: Promise<void> | null = null

  constructor(
    private readonly db: Database,
    private readonly interviews: Interviews,
    private readonly asl: AslVideos,
    private readonly takes: Takes,
    private readonly media: MediaStore,
    private readonly pollMs: number,
  ) {}

  ensure(): Promise<void> {
    this.building ??= this.build()
      .catch((error: unknown) =>
        console.warn('sample interview not ready:', error instanceof Error ? error.message : error),
      )
      .finally(() => (this.building = null))
    return this.building
  }

  async finishedResponseId(): Promise<string | null> {
    const [row] = await this.db.query<{ value: string }>(`select value from settings where key = $1`, [SETTING])
    return row?.value ?? null
  }

  async interviewId(): Promise<string> {
    const [row] = await this.db.query<{ id: string }>(
      `select id from interviews where is_sample order by created_at limit 1`,
    )
    if (row) return row.id
    return this.interviews.create({
      role: SAMPLE_INTERVIEW.role,
      company: SAMPLE_INTERVIEW.company,
      startedBy: 'employer',
      questions: SAMPLE_INTERVIEW.answers.map((entry) => entry.question),
      isSample: true,
    })
  }

  /** The ready-made clip for a sample question, or null when the question is somebody's own. */
  async clipFor(questionText: string): Promise<string | null> {
    const entry = SAMPLE_INTERVIEW.answers.find((answer) => answer.question === questionText)
    return entry ? this.asl.readyMedia(entry.answer, SAMPLE_SIGNER) : null
  }

  private async build(): Promise<void> {
    for (const text of Object.values(UI_TEXT)) await this.want(text, QUESTION_SIGNER)
    for (const entry of SAMPLE_INTERVIEW.answers) {
      await this.want(entry.question, QUESTION_SIGNER)
      await this.want(entry.answer, SAMPLE_SIGNER)
    }
    if (await this.finishedResponseId()) return

    const interviewId = await this.interviewId()
    const responseId = await this.interviews.addResponse({
      interviewId,
      candidateName: SAMPLE_INTERVIEW.candidateName,
      spelledWords: 'Maya',
      voice: 'default-female',
    })
    for (const question of await this.interviews.questions(interviewId)) {
      const answer = SAMPLE_INTERVIEW.answers.find((entry) => entry.question === question.text)!.answer
      const clip = await this.waitForClip(answer)
      await this.takes.add({ responseId, questionId: question.id, ...clip, isSample: true })
    }
    await this.waitForTakes(responseId)
    await this.checkAgainstScript(interviewId, responseId)
    await this.interviews.submit(responseId)
    await this.db.query(`update responses set delete_after = now() + interval '10 years' where id = $1`, [responseId])
    await this.db.query(
      `insert into settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value`,
      [SETTING, responseId],
    )
    console.log('sample interview ready')
  }

  /** Asks for a video, and gives one that failed before the last restart another chance. */
  private async want(text: string, signer: typeof QUESTION_SIGNER | typeof SAMPLE_SIGNER): Promise<void> {
    await this.asl.retry(text, signer)
    await this.asl.request(text, signer)
  }

  /**
   * The avatar was asked to sign a known script, so the sample can be checked the way a signer
   * would check it: a sentence whose numbers, names or negatives came back different is corrected.
   */
  private async checkAgainstScript(interviewId: string, responseId: string): Promise<void> {
    const questions = await this.interviews.questions(interviewId)
    for (const take of (await this.interviews.takes(responseId)).answers) {
      const question = questions.find((entry) => entry.id === take.questionId)
      const script = SAMPLE_INTERVIEW.answers.find((entry) => entry.question === question?.text)?.answer ?? ''
      const meant = script.match(/[^.!?]+[.!?]/g)?.map((sentence) => sentence.trim()) ?? []
      if (meant.length === take.sentences.length) {
        for (const [index, sentence] of take.sentences.entries()) {
          if (factsIn(sentence.english.text) !== factsIn(meant[index]!))
            await this.interviews.rewrite(sentence.id, meant[index]!, 'typed')
        }
      }
      await this.interviews.approveTake(responseId, take.id)
    }
  }

  private async waitForClip(answer: string): Promise<{ bytes: Uint8Array; mime: string; durationSeconds: number }> {
    for (;;) {
      const { state, mediaId } = await this.asl.request(answer, SAMPLE_SIGNER)
      if (state.status === 'failed') throw new Error(`avatar answer failed: ${state.errorCode}`)
      const file = mediaId ? await this.media.read(mediaId) : null
      if (file) return { ...file, durationSeconds: 0 }
      await new Promise((resolve) => setTimeout(resolve, this.pollMs))
    }
  }

  private async waitForTakes(responseId: string): Promise<void> {
    for (;;) {
      const { answers } = await this.interviews.takes(responseId)
      const failed = answers.find((take) => take.status === 'failed')
      if (failed) throw new Error(`sample answer failed: ${failed.errorCode}`)
      if (answers.length > 0 && answers.every((take) => take.status === 'ready')) return
      await new Promise((resolve) => setTimeout(resolve, this.pollMs))
    }
  }
}

const factsIn = (text: string) =>
  markFacts(text)
    .filter((part) => part.fact)
    .map((part) => part.text.toLowerCase())
    .join(' ')
