import { createHash } from 'node:crypto'
import type { TakeView, VoiceChoice } from '../shared/types.ts'
import type { Budget } from './budget.ts'
import type { Config } from './config.ts'
import type { Database } from './db.ts'
import type { MediaStore } from './media.ts'
import type { SignSpeak } from './signspeak.ts'

/** Reads the approved English in the voice the candidate chose, timed to their signing. */
export class Voiceovers {
  private readonly making = new Map<string, Promise<string>>()

  constructor(
    private readonly db: Database,
    private readonly api: SignSpeak,
    private readonly media: MediaStore,
    private readonly budget: Budget,
    private readonly config: Config,
  ) {}

  /** Returns the audio's media id. Two people opening the same answer share one request. */
  async get(take: TakeView, voice: Exclude<VoiceChoice, 'none'>): Promise<string> {
    const segments = take.sentences.map(({ start, end, english }) => ({ start, end, text: english.text }))
    const key = createHash('sha256')
      .update(JSON.stringify([this.config.VOICE_MODEL, voice, segments]))
      .digest('base64url')
    const [saved] = await this.db.query<{ media_id: string }>(
      `select media_id from voiceovers where take_id = $1 and key = $2`,
      [take.id, key],
    )
    if (saved) return saved.media_id

    const running = this.making.get(take.id + key)
    if (running) return running
    const work = this.make(take, voice, segments, key).finally(() => this.making.delete(take.id + key))
    this.making.set(take.id + key, work)
    return work
  }

  private async make(
    take: TakeView,
    voice: string,
    segments: Array<{ start: number; end: number; text: string }>,
    key: string,
  ): Promise<string> {
    const seconds = segments.reduce((sum, segment) => sum + segment.end - segment.start, 0)
    if (!(await this.budget.hasRoom(seconds))) throw new Error('daily_limit')
    const audio = await this.api.speak({ segments, voice, model: this.config.VOICE_MODEL })
    const mediaId = await this.media.save(audio, 'audio/mpeg')
    await this.db.query(`insert into voiceovers (take_id, key, media_id) values ($1, $2, $3) on conflict do nothing`, [
      take.id,
      key,
      mediaId,
    ])
    await this.budget.spend(seconds)
    return mediaId
  }
}
