import { toSentences } from '../shared/sentences.ts'
import type { Budget } from './budget.ts'
import type { Config } from './config.ts'
import type { Database } from './db.ts'
import { newId } from './links.ts'
import type { MediaStore } from './media.ts'
import { backoffSeconds, inBatches, Runner } from './runner.ts'
import { type SignSpeak, SignSpeakError } from './signspeak.ts'

const MAX_TRIES = 5
const GIVE_UP_AFTER_MINUTES = 15

interface TakeRow {
  id: string
  response_id: string
  question_id: string
  sentence_id: string | null
  media_id: string | null
  status: 'queued' | 'uploading' | 'translating'
  file_id: string | null
  job_id: string | null
  attempts: number
  duration_seconds: number
  candidate_name: string
  spelled_words: string
  role: string
  company: string
  is_old: boolean
}

export interface NewTake {
  responseId: string
  questionId: string
  sentenceId?: string
  bytes: Uint8Array
  mime: string
  durationSeconds: number
  isSample?: boolean
}

/**
 * Takes a signed video to approved-ready English:
 *   queued -> uploading -> translating -> ready | failed
 * Every step is saved before the next begins, so a restart carries on where it stopped.
 */
export class Takes {
  readonly runner: Runner

  constructor(
    private readonly db: Database,
    private readonly api: SignSpeak,
    private readonly media: MediaStore,
    private readonly budget: Budget,
    private readonly config: Config,
    intervalMs: number,
  ) {
    this.runner = new Runner(() => this.step(), intervalMs)
  }

  async add(take: NewTake): Promise<string> {
    // A new answer replaces the old one, and so does a new try at the same sentence.
    await this.removeWhere(
      take.sentenceId
        ? { sql: `sentence_id = $1`, params: [take.sentenceId] }
        : { sql: `response_id = $1 and question_id = $2`, params: [take.responseId, take.questionId] },
    )
    const id = newId()
    const mediaId = await this.media.save(take.bytes, take.mime)
    await this.db.query(
      `insert into takes (id, response_id, question_id, sentence_id, media_id, status, duration_seconds, is_sample)
       values ($1, $2, $3, $4, $5, 'queued', $6, $7)`,
      [
        id,
        take.responseId,
        take.questionId,
        take.sentenceId ?? null,
        mediaId,
        take.durationSeconds,
        take.isSample ?? false,
      ],
    )
    this.runner.wake()
    return id
  }

  async retry(takeId: string): Promise<void> {
    await this.db.query(
      `update takes set status = 'queued', error_code = null, file_id = null, job_id = null,
              attempts = attempts + 1, next_try_at = now(), created_at = now()
        where id = $1 and status = 'failed' and media_id is not null`,
      [takeId],
    )
    this.runner.wake()
  }

  async removeWhere(where: { sql: string; params: unknown[] }): Promise<void> {
    const rows = await this.db.query<{ media_id: string | null; file_id: string | null }>(
      `delete from takes where ${where.sql} returning media_id, file_id`,
      where.params,
    )
    await this.media.remove(rows.map((row) => row.media_id))
    for (const row of rows) if (row.file_id) void this.forgetFile(row.file_id)
  }

  private async step(): Promise<{ busy: boolean }> {
    const open = await this.db.query<TakeRow & { due: boolean }>(
      `select t.*, r.candidate_name, r.spelled_words, i.role, i.company,
              t.next_try_at <= now() as due,
              t.created_at < now() - interval '${GIVE_UP_AFTER_MINUTES} minutes' as is_old
         from takes t
         join responses r on r.id = t.response_id
         join interviews i on i.id = r.interview_id
        where t.status in ('queued', 'uploading', 'translating')
        order by t.created_at`,
    )
    await inBatches(
      open.filter((take) => take.due),
      4,
      (take) => this.advance(take),
    )
    return { busy: open.length > 0 }
  }

  private async advance(take: TakeRow): Promise<void> {
    try {
      if (take.is_old) return await this.fail(take, 'took_too_long')
      if (take.status === 'queued') return await this.upload(take)
      if (take.status === 'uploading') return await this.startTranslation(take)
      return await this.collect(take)
    } catch (error) {
      await this.handleError(take, error)
    }
  }

  private async upload(take: TakeRow): Promise<void> {
    if (!(await this.budget.hasRoom(take.duration_seconds))) return this.fail(take, 'daily_limit')
    const video = take.media_id ? await this.media.read(take.media_id) : null
    if (!video) return this.fail(take, 'video_missing')
    const file = await this.api.uploadFile(video.bytes, video.mime)
    await this.db.query(`update takes set status = 'uploading', file_id = $2 where id = $1`, [take.id, file.id])
  }

  private async startTranslation(take: TakeRow): Promise<void> {
    const file = await this.api.getFile(take.file_id!)
    if (file.status === 'processing') return
    if (file.status === 'rejected') return this.fail(take, 'video_rejected')
    const job = await this.api.createTranslation({
      fileId: file.id,
      model: this.config.ANSWER_MODEL,
      hint: buildHint(take),
      key: `${take.id}-${file.id}`,
    })
    await this.db.query(
      `update takes set status = 'translating', job_id = $2,
              duration_seconds = coalesce($3::real, duration_seconds) where id = $1`,
      [take.id, job.id, file.duration_sec],
    )
  }

  private async collect(take: TakeRow): Promise<void> {
    const job = await this.api.getTranslation(take.job_id!)
    if (job.status === 'queued' || job.status === 'in_progress') return
    if (job.status !== 'completed') return this.fail(take, job.error?.code ?? 'translation_failed')

    await this.budget.spend(job.usage?.input_seconds ?? take.duration_seconds)
    const sentences = toSentences(job.segments)
    if (sentences.length === 0) return this.fail(take, 'no_signing')

    if (take.sentence_id) {
      const only = sentences.flatMap((sentence) => sentence.segmentIds)
      await this.db.query(
        `update takes set status = 'ready', media_id = null, result_text = $2, result_segment_id = $3 where id = $1`,
        [take.id, sentences.map((sentence) => sentence.text).join(' '), only.length === 1 ? only[0] : null],
      )
      // The clip only existed to read one sentence again. The answer video is the record.
      await this.media.remove([take.media_id])
    } else {
      await this.db.query(`delete from sentences where take_id = $1`, [take.id])
      for (const [position, sentence] of sentences.entries()) {
        await this.db.query(
          `insert into sentences (id, take_id, position, start_seconds, end_seconds, text, first_read, segment_id)
           values ($1, $2, $3, $4, $5, $6, $6, $7)`,
          [
            newId(),
            take.id,
            position,
            sentence.start,
            sentence.end,
            sentence.text,
            sentence.segmentIds.length === 1 ? sentence.segmentIds[0] : null,
          ],
        )
      }
      await this.db.query(`update takes set status = 'ready' where id = $1`, [take.id])
    }
    if (take.file_id) await this.forgetFile(take.file_id)
  }

  private async handleError(take: TakeRow, error: unknown): Promise<void> {
    const known = error instanceof SignSpeakError
    if (known) console.warn(`take ${take.id}: ${error.code} ${error.requestId ?? ''}`)
    else console.error(`take ${take.id}:`, error)
    const mayRetry = !known || error.retryable || error.code === 'file_not_ready'
    if (!mayRetry) return this.fail(take, error.code)
    if (take.attempts + 1 >= MAX_TRIES) return this.fail(take, known ? error.code : 'internal')
    await this.db.query(
      `update takes set attempts = attempts + 1, next_try_at = now() + make_interval(secs => $2) where id = $1`,
      [take.id, backoffSeconds(take.attempts + 1)],
    )
  }

  private async fail(take: TakeRow, code: string): Promise<void> {
    await this.db.query(`update takes set status = 'failed', error_code = $2 where id = $1`, [take.id, code])
    if (take.file_id) await this.forgetFile(take.file_id)
  }

  /** Sign-Speak keeps uploads for 30 days unless they are deleted. The video is not needed there once it is read. */
  private async forgetFile(fileId: string): Promise<void> {
    await this.api.deleteFile(fileId).catch((error: unknown) => {
      if (!(error instanceof SignSpeakError && error.status === 404)) console.warn(`could not delete ${fileId}`)
    })
  }
}

/** Names and job words are often fingerspelled. A hint helps the model get them right. */
export function buildHint(take: Pick<TakeRow, 'candidate_name' | 'spelled_words' | 'role' | 'company'>): string {
  const names = [take.candidate_name, take.company, take.spelled_words].map((part) => part.trim()).filter(Boolean)
  return `Topic: job interview for ${take.role}. Names and words: ${names.join(', ')}`.slice(0, 500)
}
