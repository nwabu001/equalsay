import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import type { SignableText } from '../shared/types.ts'
import type { Database } from './db.ts'

/**
 * There are no accounts. Each person holds a private link, and the link is the permission.
 * A link is an id plus a signature over its purpose, so an invite link can never be
 * turned into a review link, and nothing secret has to be stored.
 */
export type LinkKind = 'invite' | 'manage' | 'answer' | 'review' | 'shared' | 'media'

export class Links {
  constructor(private readonly secret: string) {}

  token(kind: LinkKind, id: string): string {
    return `${id}.${this.sign(`${kind}:${id}`)}`
  }

  /** Returns the id when the token is genuine for this purpose, otherwise null. */
  open(kind: LinkKind, token: string): string | null {
    const dot = token.lastIndexOf('.')
    if (dot < 1) return null
    const id = token.slice(0, dot)
    return this.matches(`${kind}:${id}`, token.slice(dot + 1)) ? id : null
  }

  signText(text: string): SignableText {
    return { text, sig: this.sign(`text:${text}`) }
  }

  isSignedText(value: SignableText): boolean {
    return this.matches(`text:${value.text}`, value.sig)
  }

  private sign(value: string): string {
    return createHmac('sha256', this.secret).update(value).digest('base64url').slice(0, 32)
  }

  private matches(value: string, signature: string): boolean {
    const expected = Buffer.from(this.sign(value))
    const given = Buffer.from(signature)
    return expected.length === given.length && timingSafeEqual(expected, given)
  }
}

export const newId = (): string => randomBytes(12).toString('base64url').replace(/[-_]/g, 'x')

/** Uses APP_SECRET when set. Otherwise makes one and keeps it in the database, so links survive a restart. */
export async function loadSecret(db: Database, fromSettings: string): Promise<string> {
  if (fromSettings) return fromSettings
  await db.query(`insert into settings (key, value) values ('app_secret', $1) on conflict (key) do nothing`, [
    randomBytes(32).toString('base64url'),
  ])
  const [row] = await db.query<{ value: string }>(`select value from settings where key = 'app_secret'`)
  if (!row) throw new Error('Could not create the app secret.')
  return row.value
}
