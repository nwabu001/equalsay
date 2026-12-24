/**
 * A stand-in for the Sign-Speak API, written from https://docs.sign-speak.com.
 * It checks requests the way the docs describe (part order, required fields, idempotency,
 * files that are not ready yet) and answers with the documented shapes. It does not read signing:
 * it returns scripted English. Used by the tests and by `npm run dev:practice`.
 */
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { type Context, Hono } from 'hono'
import { cors } from 'hono/cors'
import type { ContentfulStatusCode } from 'hono/utils/http-status'

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures')
const CLIPS: Record<string, Buffer> = {
  'default-female': readFileSync(path.join(fixtures, 'signer-a.mp4')),
  'default-male': readFileSync(path.join(fixtures, 'signer-b.mp4')),
}
const CLIP_SECONDS = 8
const VOICE = readFileSync(path.join(fixtures, 'voice.mp3'))
const MARK = 'equalsay-practice:'

/** What the practice model "reads" from a camera. The second line has a number for the signer to check. */
export const CAMERA_LINES = [
  'I worked in a warehouse for four years.',
  'I trained 14 new people and did not miss one shift.',
  'I want to learn how your support team works.',
]
export const RESIGN_LINE = 'I trained 40 new people and did not miss one shift.'

export interface MockOptions {
  apiKey?: string
  /** Reads of a job before it finishes. */
  polls?: number
  /** Address used in download links. */
  origin?: () => string
}

interface Job {
  polls: number
  body: Record<string, unknown>
  finish: () => Record<string, unknown>
}

export class MockSignSpeak {
  readonly app = new Hono()
  /** Every request, for tests to inspect. */
  readonly calls: Array<{ method: string; path: string; body?: unknown; headers: Record<string, string> }> = []
  /** Queue an error for the next matching request, for example `fail('POST /files', 503, 'overloaded')`. */
  readonly failures: Array<{ match: string; status: number; code: string }> = []
  /** Text the next camera videos will be read as. */
  readonly nextReadings: string[][] = []
  readonly files = new Map<string, { bytes: Uint8Array; polls: number; reject: boolean }>()
  private readonly jobs = new Map<string, Job>()
  private readonly segments = new Set<string>()
  private readonly idempotent = new Map<string, { body: string; id: string }>()
  private readonly secrets = new Set<string>()
  answerCall: ((sdp: string) => Promise<string>) | null = null

  private readonly key: string
  private readonly polls: number

  constructor(private readonly options: MockOptions = {}) {
    this.key = options.apiKey ?? 's8k_sk_practice'
    this.polls = options.polls ?? 2
    this.routes()
  }

  fail(match: string, status: number, code: string, times = 1): void {
    for (let i = 0; i < times; i += 1) this.failures.push({ match, status, code })
  }

  private routes(): void {
    const { app } = this
    app.use('*', cors({ origin: '*', exposeHeaders: ['Location', 'request-id'] }))

    app.get('/downloads/:id', (c) => {
      const job = this.jobs.get(c.req.param('id'))
      if (!job) return error(c, 404, 'not_found')
      const clip = CLIPS[String(job.body.avatar)] ?? CLIPS['default-female']!
      const text = (job.body.input as { text: string }).text
      // The script travels in a spare MP4 box at the end, so the practice model can "read" it back.
      // The real storage labels its MP4 files this way.
      const headers = { 'Content-Type': 'binary/octet-stream' }
      return c.body(new Uint8Array(Buffer.concat([clip, freeBox(MARK + text)])), 200, headers)
    })

    app.use('/v1/*', async (c, next) => {
      const route = `${c.req.method} ${c.req.path.replace('/v1', '')}`
      const type = c.req.header('content-type') ?? ''
      this.calls.push({
        method: c.req.method,
        path: c.req.path.replace('/v1', ''),
        body: type.includes('json') ? await c.req.json().catch(() => null) : undefined,
        headers: c.req.header(),
      })
      const index = this.failures.findIndex((failure) => route.startsWith(failure.match))
      if (index >= 0) {
        const [failure] = this.failures.splice(index, 1)
        return error(c, failure!.status, failure!.code)
      }
      const token = c.req.header('authorization')?.replace('Bearer ', '') ?? ''
      if (c.req.path.startsWith('/v1/realtime/calls')) {
        if (token.startsWith('s8k_sk_')) return error(c, 403, 'wrong_key_type')
        if (!this.secrets.has(token)) return error(c, 401, 'invalid_api_key')
      } else if (token !== this.key) {
        return error(c, 401, token ? 'invalid_api_key' : 'missing_api_key')
      }
      await next()
      c.header('request-id', id('req'))
      return undefined
    })

    app.get('/v1/models', (c) =>
      c.json({
        object: 'list',
        data: [
          ...['iris.5.glimpse', 'iris.5.glance', 'iris.5.view', 'iris.5.gaze'].map((name) => model(name, 'slr')),
          model('slg.3.md', 'slg'),
          model('tts.1', 'tts'),
          model('asr.1', 'asr'),
        ],
      }),
    )

    app.post('/v1/files', async (c) => {
      const raw = Buffer.from(await c.req.arrayBuffer())
      const purposeAt = raw.indexOf('name="purpose"')
      const fileAt = raw.indexOf('name="file"')
      if (purposeAt < 0 || fileAt < 0 || fileAt < purposeAt) return error(c, 400, 'invalid_multipart', 'purpose')
      const start = raw.indexOf('\r\n\r\n', fileAt) + 4
      const boundary = raw.subarray(0, raw.indexOf('\r\n'))
      const bytes = raw.subarray(start, raw.indexOf(boundary, start) - 2)
      const fileId = id('file')
      this.files.set(fileId, { bytes, polls: 1, reject: !looksLikeVideo(bytes) })
      return c.json(this.fileView(fileId, 'processing'), 201)
    })
    app.get('/v1/files/:id', (c) => {
      const file = this.files.get(c.req.param('id'))
      if (!file) return error(c, 404, 'not_found')
      if (file.polls > 0) {
        file.polls -= 1
        return c.json(this.fileView(c.req.param('id'), 'processing'))
      }
      return c.json(this.fileView(c.req.param('id'), file.reject ? 'rejected' : 'ready'))
    })
    app.delete('/v1/files/:id', (c) =>
      this.files.delete(c.req.param('id')) ? c.json({ deleted: true }) : error(c, 404, 'not_found'),
    )

    app.post('/v1/sign/translations', async (c) => {
      const body = (await c.req.json()) as { model?: string; input?: { file_id?: string } }
      if (!body.model) return error(c, 400, 'invalid_parameter', 'model')
      if (!/^(iris\.5\.|slr\.4)/.test(body.model)) return error(c, 400, 'invalid_model', 'model')
      const file = this.files.get(body.input?.file_id ?? '')
      if (!file) return error(c, 404, 'not_found', 'input')
      if (file.polls > 0) return error(c, 409, 'file_not_ready')
      return this.startJob(c, 'slrtx', body, () => this.readSigning(file.bytes))
    })
    app.get('/v1/sign/translations/:id', (c) => this.pollJob(c))

    app.post('/v1/sign/generations', async (c) => {
      const body = (await c.req.json()) as { model?: string; input?: { text?: string }; avatar?: string }
      if (!body.model?.startsWith('slg.')) return error(c, 400, 'invalid_model', 'model')
      if (!body.input?.text || body.input.text.length > 10_000) return error(c, 400, 'invalid_parameter', 'input')
      if (body.avatar && !CLIPS[body.avatar]) return error(c, 400, 'invalid_avatar', 'avatar')
      return this.startJob(c, 'slggen', body, (jobId) => ({
        output: {
          file_id: id('out'),
          url: `${this.options.origin?.() ?? new URL(c.req.url).origin}/downloads/${jobId}`,
          expires_at: now() + 600,
          mime_type: 'video/mp4',
          duration_sec: CLIP_SECONDS,
        },
        segments: [],
        usage: { input_seconds: CLIP_SECONDS },
      }))
    })
    app.get('/v1/sign/generations/:id', (c) => this.pollJob(c))

    app.post('/v1/audio/speech', async (c) => {
      const body = (await c.req.json()) as { input?: string; segments?: unknown[]; voice?: string }
      if (!body.input && !body.segments?.length) return error(c, 400, 'invalid_parameter', 'input')
      if (body.voice && !['default-female', 'default-male'].includes(body.voice))
        return error(c, 400, 'invalid_parameter', 'voice')
      return c.body(new Uint8Array(VOICE), 200, { 'Content-Type': 'audio/mpeg' })
    })

    app.post('/v1/feedback', async (c) => {
      const body = (await c.req.json()) as { segment_id: string; rating: string }
      if (!['good', 'bad'].includes(body.rating)) return error(c, 400, 'invalid_parameter', 'rating')
      if (!this.segments.has(body.segment_id)) return error(c, 404, 'not_found')
      return c.json({ id: id('fb'), object: 'feedback', segment_id: body.segment_id, created_at: now() }, 201)
    })

    app.post('/v1/realtime/client_secrets', async (c) => {
      const body = (await c.req.json()) as { session?: { modalities?: string[]; slr?: Record<string, unknown> } }
      const slr = body.session?.slr
      if (slr?.continuous && !c.req.header('sign-speak-beta')?.includes('slr-continuous'))
        return error(c, 403, 'beta_required')
      if (slr?.continuous && slr.model === 'iris.5.glimpse') return error(c, 400, 'invalid_parameter', 'slr.model')
      const value = id('s8k_cs')
      this.secrets.add(value)
      return c.json(
        {
          id: id('rtc'),
          object: 'realtime.client_secret',
          client_secret: { value, expires_at: now() + 60 },
          session: body.session,
          ice_servers: [],
        },
        201,
      )
    })
    app.post('/v1/realtime/calls', async (c) => {
      if (c.req.header('content-type') !== 'application/sdp') return error(c, 400, 'invalid_content_type')
      const sdp = await c.req.text()
      const kinds = [...sdp.matchAll(/^m=(\w+)/gm)].map((match) => match[1])
      if (kinds.indexOf('audio') < 0 || kinds.indexOf('audio') > kinds.indexOf('video'))
        return error(c, 400, 'invalid_sdp')
      if (!this.answerCall) return error(c, 503, 'overloaded')
      const answer = await this.answerCall(sdp)
      return c.body(answer, 201, {
        'Content-Type': 'application/sdp',
        Location: `/v1/realtime/calls/${id('call')}`,
      })
    })
    app.delete('/v1/realtime/calls/:id', (c) => c.body(null, 204))
  }

  private startJob(
    c: Context,
    prefix: string,
    body: Record<string, unknown>,
    finish: (jobId: string) => Record<string, unknown>,
  ) {
    const key = c.req.header('idempotency-key')
    const text = JSON.stringify(body)
    const seen = key ? this.idempotent.get(key) : undefined
    if (seen && seen.body !== text) return error(c, 422, 'idempotency_key_reused')
    const jobId = seen?.id ?? id(prefix)
    if (!seen) this.jobs.set(jobId, { polls: this.polls, body, finish: () => finish(jobId) })
    if (key) this.idempotent.set(key, { body: text, id: jobId })
    return c.json(this.jobView(jobId, 'queued'), 202, seen ? { 'Idempotent-Replayed': 'true' } : {})
  }

  private pollJob(c: Context) {
    const jobId = c.req.param('id')!
    const job = this.jobs.get(jobId)
    if (!job) return error(c, 404, 'not_found')
    if (job.polls > 0) {
      job.polls -= 1
      return c.json(this.jobView(jobId, 'in_progress'))
    }
    return c.json({ ...this.jobView(jobId, 'completed'), ...job.finish() })
  }

  private jobView(jobId: string, status: string) {
    return {
      id: jobId,
      status,
      created_at: now(),
      text: null,
      confidence: null,
      segments: [],
      output: null,
      usage: null,
      error: null,
    }
  }

  private fileView(fileId: string, status: string) {
    const file = this.files.get(fileId)!
    return {
      id: fileId,
      object: 'file',
      bytes: file.bytes.byteLength,
      status,
      purpose: 'input',
      mime_type: status === 'ready' ? 'video/mp4' : null,
      duration_sec: status === 'ready' ? CLIP_SECONDS : null,
      error:
        status === 'rejected'
          ? { type: 'invalid_request_error', code: 'unsupported_media', message: 'Not a video.' }
          : null,
      created_at: now(),
      expires_at: null,
    }
  }

  private readSigning(bytes: Uint8Array): Record<string, unknown> {
    const buffer = Buffer.from(bytes)
    const at = buffer.lastIndexOf(MARK)
    const script = at >= 0 ? buffer.subarray(at + MARK.length).toString('utf8') : null
    const lines = script
      ? (script.match(/[^.!?]+[.!?]/g) ?? [script]).map((entry) => entry.trim())
      : (this.nextReadings.shift() ?? CAMERA_LINES)
    // Like the documented example, a sentence with a comma comes back as two segments.
    const pieces = lines.flatMap((entry) => entry.split(/(?<=,)\s/))
    const length = CLIP_SECONDS / Math.max(pieces.length, 1)
    const segments = pieces.map((text, index) => {
      const segment = { id: id('seg'), start: round(index * length), end: round((index + 1) * length), text }
      this.segments.add(segment.id)
      return segment
    })
    return { text: lines.join(' '), confidence: 0.91, segments, usage: { input_seconds: CLIP_SECONDS } }
  }
}

function error(c: Context, status: number, code: string, param: string | null = null) {
  if (code === 'rate_limited') c.header('Retry-After', '1')
  return c.json(
    { error: { type: 'invalid_request_error', code, message: `Practice API: ${code}`, param }, request_id: id('req') },
    status as ContentfulStatusCode,
  )
}

const model = (name: string, modality: string) => ({ id: name, object: 'model', modality, status: 'active' })
const id = (prefix: string) => `${prefix}_${randomBytes(6).toString('hex')}`
const now = () => Math.floor(Date.now() / 1000)
const round = (value: number) => Math.round(value * 1000) / 1000

function freeBox(text: string): Buffer {
  const payload = Buffer.from(text, 'utf8')
  const header = Buffer.alloc(8)
  header.writeUInt32BE(payload.length + 8, 0)
  header.write('free', 4)
  return Buffer.concat([header, payload])
}

function looksLikeVideo(bytes: Uint8Array): boolean {
  const start = Buffer.from(bytes.subarray(0, 12))
  return start.subarray(4, 8).toString() === 'ftyp' || start.readUInt32BE(0) === 0x1a45dfa3
}
