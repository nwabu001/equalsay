import { createHash } from 'node:crypto'
import type { AslVideoState } from '../shared/types.ts'
import type { Budget } from './budget.ts'
import type { Config } from './config.ts'
import type { Database } from './db.ts'
import type { MediaStore } from './media.ts'
import { backoffSeconds, inBatches, Runner } from './runner.ts'
import { shrinkVideo } from './shrink.ts'
import { type SignSpeak, SignSpeakError } from './signspeak.ts'

const MAX_TRIES = 5

interface AslRow {
  key: string
  text: string
  avatar: string
  status: 'queued' | 'making' | 'ready' | 'failed'
  error_code: string | null
  job_id: string | null
  media_id: string | null
  attempts: number
}

/**
 * English to ASL video. Each sentence is made once per signer and then reused,
 * so a question signed for one candidate is instant for the next.
 */
export class AslVideos {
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

  async request(text: string, avatar: string): Promise<{ state: AslVideoState; mediaId: string | null }> {
    const key = this.keyFor(text, avatar)
    await this.db.query(
      `insert into asl_videos (key, text, avatar, status) values ($1, $2, $3, 'queued')
       on conflict (key) do update set last_used_at = now()`,
      [key, text, avatar],
    )
    const row = await this.find(key)
    if (row.status === 'queued' || row.status === 'making') this.runner.wake()
    return {
      mediaId: row.media_id,
      state: {
        status: row.status === 'ready' ? 'ready' : row.status === 'failed' ? 'failed' : 'working',
        videoUrl: null,
        errorCode: row.error_code,
      },
    }
  }

  async retry(text: string, avatar: string): Promise<void> {
    await this.db.query(
      `update asl_videos set status = 'queued', job_id = null, error_code = null, next_try_at = now(),
              attempts = attempts + 1
        where key = $1 and status = 'failed'`,
      [this.keyFor(text, avatar)],
    )
    this.runner.wake()
  }

  async readyMedia(text: string, avatar: string): Promise<string | null> {
    const [row] = await this.db.query<{ media_id: string }>(
      `select media_id from asl_videos where key = $1 and status = 'ready'`,
      [this.keyFor(text, avatar)],
    )
    return row?.media_id ?? null
  }

  private keyFor(text: string, avatar: string): string {
    return createHash('sha256').update(`${this.config.AVATAR_MODEL}|${avatar}|${text}`).digest('base64url')
  }

  private async find(key: string): Promise<AslRow> {
    const [row] = await this.db.query<AslRow>(`select * from asl_videos where key = $1`, [key])
    return row!
  }

  private async step(): Promise<{ busy: boolean }> {
    const open = await this.db.query<AslRow & { due: boolean }>(
      `select *, next_try_at <= now() as due from asl_videos
        where status in ('queued', 'making') order by last_used_at desc limit 50`,
    )
    await inBatches(
      open.filter((video) => video.due),
      4,
      (video) => this.advance(video),
    )
    return { busy: open.length > 0 }
  }

  private async advance(video: AslRow): Promise<void> {
    try {
      if (video.status === 'queued') await this.start(video)
      else await this.collect(video)
    } catch (error) {
      const known = error instanceof SignSpeakError
      console.warn(`asl video ${video.key.slice(0, 8)}:`, known ? error.code : error)
      if ((known && !error.retryable) || video.attempts + 1 >= MAX_TRIES)
        return this.fail(video, known ? error.code : 'internal')
      await this.db.query(
        `update asl_videos set attempts = attempts + 1, next_try_at = now() + make_interval(secs => $2) where key = $1`,
        [video.key, backoffSeconds(video.attempts + 1)],
      )
    }
  }

  private async start(video: AslRow): Promise<void> {
    if (!(await this.budget.hasRoom(estimateSeconds(video.text)))) return this.fail(video, 'daily_limit')
    const job = await this.api.createGeneration({
      text: video.text,
      avatar: video.avatar,
      model: this.config.AVATAR_MODEL,
      key: `${video.key}-${video.attempts}`,
    })
    await this.db.query(`update asl_videos set status = 'making', job_id = $2 where key = $1`, [video.key, job.id])
  }

  private async collect(video: AslRow): Promise<void> {
    const job = await this.api.getGeneration(video.job_id!)
    if (job.status === 'queued' || job.status === 'in_progress') return
    if (job.status !== 'completed' || !job.output) return this.fail(video, job.error?.code ?? 'generation_failed')
    const file = await this.api.download(job.output.url)
    const mediaId = await this.media.save(await shrinkVideo(file.bytes), file.mime)
    await this.db.query(`update asl_videos set status = 'ready', media_id = $2 where key = $1`, [video.key, mediaId])
    await this.budget.spend(job.usage?.input_seconds ?? job.output.duration_sec ?? estimateSeconds(video.text))
  }

  private async fail(video: AslRow, code: string): Promise<void> {
    await this.db.query(`update asl_videos set status = 'failed', error_code = $2 where key = $1`, [video.key, code])
  }
}

/** About two words a second. Only used to check the daily limit before the real length is known. */
const estimateSeconds = (text: string) => text.split(/\s+/).length / 2
