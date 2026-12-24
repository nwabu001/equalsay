/**
 * Checks the settings against the real services, with one short sentence:
 * English -> signing avatar -> IRIS 5 -> English, then a voice and a live-preview secret.
 * Costs a few seconds of API credit. Run it once after setting the key: npm run doctor
 */
import { existsSync } from 'node:fs'
import { loadConfig } from '../server/config.ts'
import { openDatabase } from '../server/db.ts'
import { SignSpeak, SignSpeakError } from '../server/signspeak.ts'

if (existsSync('.env')) process.loadEnvFile('.env')
const SENTENCE = 'I worked with 40 new people last year.'

let failed = false
async function check<T>(name: string, work: () => Promise<{ value: T; note: string }>): Promise<T | null> {
  const startedAt = Date.now()
  try {
    const { value, note } = await work()
    console.log(`ok    ${name} (${((Date.now() - startedAt) / 1000).toFixed(1)} s): ${note}`)
    return value
  } catch (error) {
    failed = true
    const detail = error instanceof SignSpeakError ? `${error.status} ${error.code}. ${error.message}` : String(error)
    console.log(`FAIL  ${name}: ${detail}`)
    return null
  }
}

async function wait<T extends { status: string; error?: { code?: string } | null }>(
  read: () => Promise<T>,
): Promise<T> {
  for (let tries = 0; tries < 200; tries += 1) {
    const job = await read()
    if (['completed', 'ready'].includes(job.status)) return job
    if (['failed', 'canceled', 'rejected'].includes(job.status))
      throw new Error(`${job.status}: ${job.error?.code ?? ''}`)
    await new Promise((resolve) => setTimeout(resolve, 2000))
  }
  throw new Error('still not finished after several minutes')
}

const config = loadConfig()
if (config.mode === 'off') {
  console.log('FAIL  SIGN_SPEAK_API_KEY is not set. Copy .env.example to .env and add your key.')
  process.exit(1)
}
console.log(`Checking ${config.SIGN_SPEAK_BASE_URL}\n`)
const api = new SignSpeak({ apiKey: config.SIGN_SPEAK_API_KEY, baseUrl: config.SIGN_SPEAK_BASE_URL })

await check('database', async () => {
  const db = await openDatabase({ url: config.DATABASE_URL, dataDir: config.DATA_DIR })
  await db.close()
  return { value: true, note: config.DATABASE_URL ? 'connected to DATABASE_URL' : `kept in ${config.DATA_DIR}` }
})
await check('models', async () => {
  const names = (await api.listModels()).data.map((model) => model.id)
  const wanted = [
    config.ANSWER_MODEL,
    config.PREVIEW_MODEL,
    config.PREVIEW_INTERIM_MODEL,
    config.AVATAR_MODEL,
    config.VOICE_MODEL,
  ]
  const missing = wanted.filter((name) => !names.includes(name))
  if (missing.length) throw new Error(`not offered to this key: ${missing.join(', ')}. Offered: ${names.join(', ')}`)
  return { value: true, note: wanted.join(', ') }
})
const video = await check('English to ASL video', async () => {
  const job = await api.createGeneration({
    text: SENTENCE,
    model: config.AVATAR_MODEL,
    avatar: 'default-male',
    key: `doctor-${Date.now()}`,
  })
  const done = await wait(() => api.getGeneration(job.id))
  const file = await api.download(done.output!.url)
  return { value: file, note: `${(file.bytes.byteLength / 1024).toFixed(0)} KB ${file.mime}` }
})
if (video) {
  await check('ASL video to English', async () => {
    const file = await api.uploadFile(video.bytes, video.mime)
    await wait(() => api.getFile(file.id))
    const job = await api.createTranslation({
      fileId: file.id,
      model: config.ANSWER_MODEL,
      hint: '',
      key: `doctor-${file.id}`,
    })
    const done = await wait(() => api.getTranslation(job.id))
    await api.deleteFile(file.id)
    return {
      value: true,
      note: `asked for "${SENTENCE}", read back "${done.text}" in ${done.segments.length} segments`,
    }
  })
}
await check('voice', async () => {
  const audio = await api.speak({
    segments: [{ start: 0, end: 3, text: SENTENCE }],
    voice: 'default-female',
    model: config.VOICE_MODEL,
  })
  return { value: true, note: `${(audio.byteLength / 1024).toFixed(0)} KB MP3` }
})
if (config.LIVE_PREVIEW) {
  await check('live preview secret', async () => {
    const secret = await api.createRealtimeSecret({
      model: config.PREVIEW_MODEL,
      interimModel: config.PREVIEW_INTERIM_MODEL,
    })
    return { value: true, note: `${secret.ice_servers.length} network routes offered` }
  })
}
console.log(failed ? '\nSomething needs attention above.' : '\nEverything answered.')
process.exit(failed ? 1 : 0)
