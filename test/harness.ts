import { serve } from '@hono/node-server'
import type { AddressInfo } from 'node:net'
import { createApp } from '../server/app.ts'
import { loadConfig } from '../server/config.ts'
import { type Database, openDatabase } from '../server/db.ts'
import { SignSpeak } from '../server/signspeak.ts'
import type { AnswerState } from '../shared/types.ts'
import { MockSignSpeak } from './mock/signSpeak.ts'

// Set TEST_DATABASE_URL to run the same tests on a real Postgres. Use a database with nothing in it.
// Starting an embedded Postgres takes about a second, so tests in one file share it and start empty.
const sharedDatabase = openDatabase({ url: process.env.TEST_DATABASE_URL ?? '' })

async function emptyDatabase(): Promise<Database> {
  const db = await sharedDatabase
  await db.query(`truncate settings, interviews, questions, responses, media, takes, sentences,
                           asl_videos, voiceovers, scores, replies, api_usage cascade`)
  return db
}

/** The real app and database, talking over HTTP to the practice Sign-Speak API. */
export async function startService(
  env: Record<string, string> = {},
  options: { webRoot?: string; polls?: number; port?: number } = {},
) {
  let mockPort = 0
  const mock = new MockSignSpeak({ polls: options.polls ?? 1, origin: () => `http://127.0.0.1:${mockPort}` })
  const mockServer = serve({ fetch: mock.app.fetch, port: 0 })
  await new Promise((resolve) => mockServer.once('listening', resolve))
  mockPort = (mockServer.address() as AddressInfo).port

  const config = loadConfig({
    SIGN_SPEAK_API_KEY: 's8k_sk_practice',
    SIGN_SPEAK_BASE_URL: `http://127.0.0.1:${mockPort}/v1`,
    SEED_SAMPLE: 'off',
    ...env,
  })
  const db = await emptyDatabase()
  const api = new SignSpeak({
    apiKey: config.SIGN_SPEAK_API_KEY,
    baseUrl: config.SIGN_SPEAK_BASE_URL,
    backoffMs: [0, 0],
  })
  const service = createApp({
    config,
    db,
    api,
    secret: 'test-secret',
    pollMs: 15,
    ...(options.webRoot ? { webRoot: options.webRoot } : {}),
  })

  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const isBinary = body instanceof Uint8Array
    const response = await service.app.request(path, {
      method,
      headers: { ...(body && !isBinary ? { 'Content-Type': 'application/json' } : {}), ...headers },
      ...(body ? { body: isBinary ? (body as Uint8Array<ArrayBuffer>) : JSON.stringify(body) } : {}),
    })
    const isJson = response.headers.get('content-type')?.includes('json')
    return {
      status: response.status,
      headers: response.headers,
      body: isJson ? await response.json() : await response.arrayBuffer(),
    }
  }

  return {
    ...service,
    config,
    db,
    mock,
    call,
    async close() {
      await service.stop()
      mockServer.close()
    },
  }
}

export type TestService = Awaited<ReturnType<typeof startService>>

/** A tiny file that starts like an MP4, which is all the practice API checks. */
export const cameraVideo = (): Uint8Array =>
  Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(4000, 7)])

export async function until<T>(read: () => Promise<T>, done: (value: T) => boolean, ms = 5000): Promise<T> {
  const stopAt = Date.now() + ms
  for (;;) {
    const value = await read()
    if (done(value)) return value
    if (Date.now() > stopAt) throw new Error(`Gave up waiting. Last value: ${JSON.stringify(value).slice(0, 600)}`)
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

export const QUESTIONS = ['Tell us about your last job.', 'What are you proud of?']

export async function startCandidate(service: TestService, questions = QUESTIONS) {
  const made = await service.call('POST', '/api/interviews/candidate', {
    role: 'Warehouse lead',
    company: 'Harbor Goods',
    questions,
    candidateName: 'Nia Cole',
    spelledWords: 'Kronos',
    voice: 'default-male',
  })
  const api = made.body.answerPath.replace('/a/', '/api/answer/') as string
  const state = async (): Promise<AnswerState> => (await service.call('GET', api)).body
  return { api, state, first: await state() }
}

export async function answerAll(service: TestService, api: string, state: () => Promise<AnswerState>) {
  for (const question of (await state()).interview.questions) {
    await service.call('PUT', `${api}/questions/${question.id}/video`, cameraVideo(), { 'Content-Type': 'video/mp4' })
  }
  const ready = await until(
    state,
    (value) => value.takes.length > 0 && value.takes.every((take) => take.status === 'ready'),
  )
  for (const take of ready.takes) await service.call('POST', `${api}/takes/${take.id}/approve`)
  return state()
}
