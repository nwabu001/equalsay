import type { Database } from './db.ts'
import type { MediaStore } from './media.ts'
import type { Takes } from './takes.ts'

/** Removes a person's answers completely: videos, voice-overs, English, scores and replies. */
export async function eraseResponse(
  parts: { db: Database; media: MediaStore; takes: Takes },
  responseId: string,
): Promise<void> {
  const voiceovers = await parts.db.query<{ media_id: string }>(
    `select v.media_id from voiceovers v join takes t on t.id = v.take_id where t.response_id = $1`,
    [responseId],
  )
  await parts.takes.removeWhere({ sql: `response_id = $1`, params: [responseId] })
  await parts.media.remove(voiceovers.map((row) => row.media_id))
  await parts.db.query(`delete from responses where id = $1`, [responseId])
}
