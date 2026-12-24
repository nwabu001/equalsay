import { z } from 'zod'

const flag = (fallback: boolean) =>
  z
    .enum(['on', 'off', 'true', 'false', '1', '0'])
    .optional()
    .transform((value) => (value === undefined ? fallback : ['on', 'true', '1'].includes(value)))

const schema = z.object({
  PORT: z.coerce.number().int().default(8787),
  SIGN_SPEAK_API_KEY: z.string().trim().default(''),
  SIGN_SPEAK_BASE_URL: z.url().default('https://api.sign-speak.com/v1'),
  /** Accuracy matters more than speed for the English a candidate approves, so the default is the most accurate long-form model. */
  ANSWER_MODEL: z.string().default('iris.5.gaze'),
  /** The live preview shows while they sign: a balanced final model with the fastest one filling in. */
  PREVIEW_MODEL: z.string().default('iris.5.glance'),
  PREVIEW_INTERIM_MODEL: z.string().default('iris.5.glimpse'),
  AVATAR_MODEL: z.string().default('slg.3.md'),
  VOICE_MODEL: z.string().default('tts.1'),
  LIVE_PREVIEW: flag(true),
  SEED_SAMPLE: flag(true),
  DATABASE_URL: z.string().trim().default(''),
  DATA_DIR: z.string().default('.data'),
  APP_SECRET: z.string().default(''),
  MAX_TAKE_SECONDS: z.coerce.number().int().min(10).max(300).default(90),
  RETENTION_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  /** Stops a busy day from using up the API credit. Counts seconds of video read or made. */
  DAILY_API_SECONDS: z.coerce.number().int().min(60).default(5400),
  /** Requests that cost API time, per visitor, per hour. */
  VISITOR_HOURLY_LIMIT: z.coerce.number().int().min(1).default(120),
})

export type Config = z.infer<typeof schema> & { mode: 'live' | 'practice' | 'off' }

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const present = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== ''))
  const parsed = schema.safeParse(present)
  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue) => `  ${issue.path.join('.')}: ${issue.message}`)
    throw new Error(`Some settings are not valid:\n${problems.join('\n')}`)
  }
  const values = parsed.data
  const host = new URL(values.SIGN_SPEAK_BASE_URL).hostname
  const isLocal = host === 'localhost' || host === '127.0.0.1'
  const mode = !values.SIGN_SPEAK_API_KEY ? 'off' : isLocal ? 'practice' : 'live'
  return { ...values, mode }
}
