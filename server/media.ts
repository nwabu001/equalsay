import type { Database } from './db.ts'
import { newId } from './links.ts'

export type Bytes = Uint8Array<ArrayBuffer>

export class MediaStore {
  constructor(private readonly db: Database) {}

  async save(bytes: Uint8Array, mime: string): Promise<string> {
    const id = newId()
    await this.db.query(`insert into media (id, mime, bytes, size) values ($1, $2, $3, $4)`, [
      id,
      mime,
      Buffer.from(bytes),
      bytes.byteLength,
    ])
    return id
  }

  async read(id: string): Promise<{ bytes: Bytes; mime: string } | null> {
    const [row] = await this.db.query<{ bytes: Uint8Array; mime: string }>(
      `select bytes, mime from media where id = $1`,
      [id],
    )
    return row ? { bytes: new Uint8Array(row.bytes), mime: row.mime } : null
  }

  async info(id: string): Promise<{ mime: string; size: number } | null> {
    const [row] = await this.db.query<{ mime: string; size: number }>(`select mime, size from media where id = $1`, [
      id,
    ])
    return row ?? null
  }

  /** Reads part of a file, so a phone can seek in a video without downloading all of it. */
  async slice(id: string, start: number, length: number): Promise<Bytes> {
    const [row] = await this.db.query<{ part: Uint8Array }>(
      `select substring(bytes from $2::int for $3::int) as part from media where id = $1`,
      [id, start + 1, length],
    )
    return new Uint8Array(row?.part ?? [])
  }

  async remove(ids: Array<string | null | undefined>): Promise<void> {
    const real = ids.filter((id): id is string => Boolean(id))
    if (real.length) await this.db.query(`delete from media where id = any($1::text[])`, [real])
  }

  /** Clears files whose owner has gone, for example after a crash halfway through a delete. */
  async sweepOrphans(): Promise<void> {
    await this.db.query(
      `delete from media m
        where m.created_at < now() - interval '15 minutes'
          and not exists (select 1 from takes t where t.media_id = m.id)
          and not exists (select 1 from asl_videos a where a.media_id = m.id)
          and not exists (select 1 from voiceovers v where v.media_id = m.id)`,
    )
  }
}
