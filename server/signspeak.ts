/**
 * A small, typed client for the parts of the Sign-Speak API that EqualSay uses.
 * Docs: https://docs.sign-speak.com
 */
import type { Segment } from '../shared/sentences.ts'

export type JobStatus = 'queued' | 'in_progress' | 'completed' | 'failed' | 'canceled'

interface ApiErrorBody {
  type?: string
  code?: string
  message?: string
  param?: string | null
}

export interface SignSpeakFile {
  id: string
  status: 'processing' | 'ready' | 'rejected'
  duration_sec: number | null
  error: ApiErrorBody | null
}

export interface SignTranslation {
  id: string
  status: JobStatus
  text: string | null
  confidence: number | null
  segments: Segment[]
  usage: { input_seconds: number } | null
  error: ApiErrorBody | null
}

export interface SignGeneration {
  id: string
  status: JobStatus
  output: { url: string; mime_type?: string; duration_sec?: number } | null
  usage: { input_seconds: number } | null
  error: ApiErrorBody | null
}

export interface RealtimeSecret {
  id: string
  client_secret: { value: string; expires_at: number }
  ice_servers: Array<{ urls: string | string[]; username?: string; credential?: string }>
}

export class SignSpeakError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly requestId: string | null = null,
    readonly retryAfterSeconds: number | null = null,
  ) {
    super(message)
    this.name = 'SignSpeakError'
  }

  /** The docs say to retry these with backoff. quota_exceeded is also a 429, but waiting does not help. */
  get retryable(): boolean {
    return this.status === 0 || this.status === 500 || this.status === 503 || this.code === 'rate_limited'
  }
}

export interface SignSpeakOptions {
  apiKey: string
  baseUrl: string
  timeoutMs?: number
  /** Gives up on a download when nothing has arrived for this long. */
  stallMs?: number
  /** Waits between tries. Tests pass zeros. */
  backoffMs?: readonly number[]
}

/** Uploads are given time for a connection this slow. */
const SLOWEST_BYTES_PER_SECOND = 20_000

export class SignSpeak {
  private readonly backoffMs: readonly number[]
  private readonly timeoutMs: number
  private readonly stallMs: number

  constructor(private readonly options: SignSpeakOptions) {
    this.backoffMs = options.backoffMs ?? [500, 1500, 4000]
    this.timeoutMs = options.timeoutMs ?? 30_000
    this.stallMs = options.stallMs ?? 30_000
  }

  uploadFile(bytes: Uint8Array<ArrayBuffer>, mime: string): Promise<SignSpeakFile> {
    // A long answer on a slow connection takes minutes, so the time allowed grows with the file.
    const extraMs = Math.ceil((bytes.byteLength / SLOWEST_BYTES_PER_SECOND) * 1000)
    const init = () => {
      const form = new FormData()
      // The API reads the parts in order and refuses a file that arrives before its purpose.
      form.append('purpose', 'input')
      form.append('file', new Blob([bytes], { type: mime }), mime.includes('webm') ? 'answer.webm' : 'answer.mp4')
      return { body: form }
    }
    return this.json('POST', '/files', init, this.timeoutMs + extraMs)
  }

  getFile(id: string): Promise<SignSpeakFile> {
    return this.json('GET', `/files/${id}`)
  }

  async deleteFile(id: string): Promise<void> {
    await this.request('DELETE', `/files/${id}`)
  }

  createTranslation(input: { fileId: string; model: string; hint: string; key: string }): Promise<SignTranslation> {
    return this.json('POST', '/sign/translations', () =>
      jsonBody(
        { model: input.model, input: { file_id: input.fileId }, ...(input.hint ? { hint: input.hint } : {}) },
        { 'Idempotency-Key': input.key },
      ),
    )
  }

  getTranslation(id: string): Promise<SignTranslation> {
    return this.json('GET', `/sign/translations/${id}`)
  }

  createGeneration(input: { text: string; model: string; avatar: string; key: string }): Promise<SignGeneration> {
    return this.json('POST', '/sign/generations', () =>
      jsonBody(
        { model: input.model, input: { text: input.text }, avatar: input.avatar },
        { 'Idempotency-Key': input.key },
      ),
    )
  }

  getGeneration(id: string): Promise<SignGeneration> {
    return this.json('GET', `/sign/generations/${id}`)
  }

  /** Timed segments give one MP3 that lines up with the video, silence included. */
  async speak(input: {
    segments: Array<{ start: number; end: number; text: string }>
    voice: string
    model: string
  }): Promise<Uint8Array<ArrayBuffer>> {
    const response = await this.request('POST', '/audio/speech', () => jsonBody(input))
    return new Uint8Array(await response.arrayBuffer())
  }

  async sendCorrection(segmentId: string, correction: string): Promise<void> {
    await this.request('POST', '/feedback', () => jsonBody({ segment_id: segmentId, rating: 'bad', correction }))
  }

  createRealtimeSecret(input: { model: string; interimModel: string }): Promise<RealtimeSecret> {
    return this.json('POST', '/realtime/client_secrets', () =>
      jsonBody(
        {
          expires_after_seconds: 60,
          session: {
            modalities: ['slr'],
            slr: {
              model: input.model,
              fps: 15,
              continuous: true,
              interim: { model: input.interimModel, rate_hz: 3 },
            },
          },
        },
        { 'Sign-Speak-Beta': 'slr-continuous' },
      ),
    )
  }

  /**
   * Finished videos sit behind a short-lived link, so we copy the bytes straight away. They are several
   * megabytes each, so a slow download may carry on for as long as something keeps arriving.
   */
  async download(url: string): Promise<{ bytes: Uint8Array<ArrayBuffer>; mime: string }> {
    const stalled = new AbortController()
    const timer = setTimeout(() => stalled.abort(), this.stallMs)
    try {
      const response = await fetch(url, { signal: stalled.signal })
      if (!response.ok)
        throw new SignSpeakError(response.status, 'download_failed', 'The video could not be downloaded.')
      const chunks: Uint8Array[] = []
      const reader = response.body!.getReader()
      for (let part = await reader.read(); !part.done; part = await reader.read()) {
        chunks.push(part.value)
        timer.refresh()
      }
      return { bytes: new Uint8Array(Buffer.concat(chunks)), mime: videoType(response.headers.get('content-type')) }
    } catch (error) {
      if (error instanceof SignSpeakError) throw error
      throw new SignSpeakError(0, 'download_interrupted', 'The video download stopped before it finished.')
    } finally {
      clearTimeout(timer)
    }
  }

  listModels(): Promise<{ data: Array<{ id: string; modality: string; status: string }> }> {
    return this.json('GET', '/models')
  }

  private async json<T>(method: string, path: string, init?: () => RequestInit, timeoutMs?: number): Promise<T> {
    return (await (await this.request(method, path, init, timeoutMs)).json()) as T
  }

  /** `init` is a function so that every try gets a fresh body. */
  private async request(
    method: string,
    path: string,
    init?: () => RequestInit,
    timeoutMs = this.timeoutMs,
  ): Promise<Response> {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await this.once(method, path, init?.() ?? {}, timeoutMs)
      } catch (error) {
        const wait = this.backoffMs[attempt]
        if (!(error instanceof SignSpeakError) || !error.retryable || wait === undefined) throw error
        await sleep(Math.max(wait, (error.retryAfterSeconds ?? 0) * 1000))
      }
    }
  }

  private async once(method: string, path: string, init: RequestInit, timeoutMs: number): Promise<Response> {
    let response: Response
    try {
      response = await fetch(this.options.baseUrl + path, {
        ...init,
        method,
        headers: { ...init.headers, Authorization: `Bearer ${this.options.apiKey}` },
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch {
      throw new SignSpeakError(0, 'unreachable', 'Sign-Speak could not be reached.')
    }
    if (response.ok) return response

    const body = (await response.json().catch(() => null)) as { error?: ApiErrorBody; request_id?: string } | null
    const retryAfter = Number(response.headers.get('retry-after'))
    throw new SignSpeakError(
      response.status,
      body?.error?.code ?? `http_${response.status}`,
      body?.error?.message ?? `Sign-Speak answered ${response.status}.`,
      body?.request_id ?? response.headers.get('request-id'),
      Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 30) : null,
    )
  }
}

/** The storage behind a download link calls its MP4 files `binary/octet-stream`, which browsers will not play. */
const videoType = (label: string | null): string => (label?.startsWith('video/') ? label : 'video/mp4')

function jsonBody(value: unknown, headers: Record<string, string> = {}): RequestInit {
  return { body: JSON.stringify(value), headers: { 'Content-Type': 'application/json', ...headers } }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
