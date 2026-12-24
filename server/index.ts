import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { serve } from '@hono/node-server'
import { createApp } from './app.ts'
import { loadConfig } from './config.ts'
import { openDatabase } from './db.ts'
import { loadSecret } from './links.ts'
import { SignSpeak } from './signspeak.ts'

const CLEAN_EVERY_MS = 6 * 60 * 60 * 1000

if (existsSync('.env')) process.loadEnvFile('.env')

const config = loadConfig()
const db = await openDatabase({ url: config.DATABASE_URL, dataDir: config.DATA_DIR })
const api = new SignSpeak({ apiKey: config.SIGN_SPEAK_API_KEY, baseUrl: config.SIGN_SPEAK_BASE_URL })
const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../web')

const service = createApp({
  config,
  db,
  api,
  secret: await loadSecret(db, config.APP_SECRET),
  ...(existsSync(webRoot) ? { webRoot } : {}),
})

const server = serve({ fetch: service.app.fetch, port: config.PORT }, (info) => {
  console.log(`EqualSay is on http://localhost:${info.port} (Sign-Speak API: ${config.mode})`)
  if (config.mode === 'off') console.log('Set SIGN_SPEAK_API_KEY to turn on signing. See .env.example.')
})

service.resume()
const clean = () => service.clean().catch((error: unknown) => console.warn('clean-up failed:', error))
void clean()
const timer = setInterval(clean, CLEAN_EVERY_MS)

async function shutDown(): Promise<void> {
  clearInterval(timer)
  server.close()
  await service.stop()
  await db.close()
  process.exit(0)
}
process.once('SIGTERM', () => void shutDown())
process.once('SIGINT', () => void shutDown())
