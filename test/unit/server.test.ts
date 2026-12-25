import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer, type RequestListener } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Hono } from 'hono'
import { describe, expect, it, vi } from 'vitest'
import { parseRange } from '../../server/app.ts'
import { loadConfig } from '../../server/config.ts'
import { hourlyLimit } from '../../server/limits.ts'
import { Links } from '../../server/links.ts'
import { Runner } from '../../server/runner.ts'
import { shrinkVideo } from '../../server/shrink.ts'
import { SignSpeak } from '../../server/signspeak.ts'
import { buildHint } from '../../server/takes.ts'

describe('settings', () => {
  it('is off without a key, practice on localhost and live otherwise', () => {
    expect(loadConfig({}).mode).toBe('off')
    expect(loadConfig({ SIGN_SPEAK_API_KEY: 'k', SIGN_SPEAK_BASE_URL: 'http://localhost:1/v1' }).mode).toBe('practice')
    expect(loadConfig({ SIGN_SPEAK_API_KEY: 'k' }).mode).toBe('live')
  })
  it('treats an empty value as not set', () => expect(loadConfig({ PORT: '' }).PORT).toBe(8787))
  it('names the setting that is wrong', () =>
    expect(() => loadConfig({ MAX_TAKE_SECONDS: 'long' })).toThrow(/MAX_TAKE_SECONDS/))
})

describe('private links', () => {
  const links = new Links('secret')
  it('opens only for the purpose it was made for', () => {
    const token = links.token('invite', 'abc')
    expect(links.open('invite', token)).toBe('abc')
    expect(links.open('review', token)).toBeNull()
  })
  it('refuses a changed or shortened link', () => {
    const token = links.token('answer', 'abc')
    expect(links.open('answer', token.replace('abc', 'abd'))).toBeNull()
    expect(links.open('answer', token.slice(0, -1))).toBeNull()
    expect(links.open('answer', 'nothing')).toBeNull()
  })
  it('signs text and spots a change', () => {
    const signed = links.signText('Hello')
    expect(links.isSignedText(signed)).toBe(true)
    expect(links.isSignedText({ ...signed, text: 'Bye' })).toBe(false)
  })
})

describe('video ranges', () => {
  it.each([
    [undefined, null],
    ['bytes=0-', { start: 0, end: 99 }],
    ['bytes=10-19', { start: 10, end: 19 }],
    ['bytes=90-500', { start: 90, end: 99 }],
    ['bytes=-5', { start: 95, end: 99 }],
    ['bytes=100-', 'invalid'],
    ['bytes=-', null],
  ])('%s', (header, expected) => expect(parseRange(header, 100)).toEqual(expected))
})

describe('Runner', () => {
  it('sleeps when there is no work and wakes again', async () => {
    let work = 2
    const step = vi.fn(async () => ({ busy: --work > 0 }))
    const runner = new Runner(step, 1)
    runner.wake()
    await vi.waitFor(() => expect(step).toHaveBeenCalledTimes(2))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(step).toHaveBeenCalledTimes(2)
    runner.wake()
    await vi.waitFor(() => expect(step).toHaveBeenCalledTimes(3))
    await runner.stop()
  })
  it('carries on after a step throws', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    const step = vi.fn().mockRejectedValueOnce(new Error('db gone')).mockResolvedValue({ busy: false })
    const runner = new Runner(step, 1)
    runner.wake()
    await vi.waitFor(() => expect(step).toHaveBeenCalledTimes(2))
    await runner.stop()
    quiet.mockRestore()
  })
})

it('gives the model the names it is likely to meet', () => {
  expect(buildHint({ candidate_name: 'Nia', company: 'Harbor', role: 'Lead', spelled_words: '' })).toBe(
    'Topic: job interview for Lead. Names and words: Nia, Harbor',
  )
})

describe('making signing videos lighter', () => {
  it('leaves a small clip alone, and keeps the original when it cannot convert', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const small = new Uint8Array(10)
    const big = new Uint8Array(1_000_001)
    expect(await shrinkVideo(small)).toBe(small)
    expect(await shrinkVideo(big, 'no-such-program')).toBe(big)
    vi.restoreAllMocks()
  })

  it.skipIf(spawnSync('ffmpeg', ['-version']).status !== 0)('turns 4:4:4 video into the kind phones play', async () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'equalsay-test-'))
    const file = path.join(folder, 'avatar.mp4')
    const noise = ['-f', 'lavfi', '-i', 'testsrc=size=720x512:rate=40:duration=2,noise=alls=30:allf=t']
    execFileSync('ffmpeg', ['-v', 'error', ...noise, '-c:v', 'libx264', '-crf', '10', '-pix_fmt', 'yuv444p', file])
    const original = new Uint8Array(readFileSync(file))
    rmSync(folder, { recursive: true })

    // The byte after `avcC` and its version is the H.264 profile: 244 is 4:4:4, 100 is the ordinary High one.
    const profile = (video: Uint8Array) => video[Buffer.from(video).indexOf('avcC') + 5]
    expect(profile(original)).toBe(244)
    const light = await shrinkVideo(original)
    expect(profile(light)).toBe(100)
    expect(light.byteLength).toBeLessThan(original.byteLength / 2)
  })
})

describe('slow connections', () => {
  const withServer = async (listener: RequestListener, work: (api: SignSpeak, origin: string) => Promise<void>) => {
    const server = createServer(listener).listen(0, '127.0.0.1')
    await new Promise((resolve) => server.once('listening', resolve))
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    try {
      await work(new SignSpeak({ apiKey: 'k', baseUrl: origin, timeoutMs: 100, stallMs: 300, backoffMs: [] }), origin)
    } finally {
      server.closeAllConnections()
      server.close()
    }
  }

  it('lets a slow download finish while something keeps arriving', () =>
    withServer(
      (_, response) => {
        let sent = 0
        const drip = setInterval(() => {
          response.write('12345')
          if (++sent === 10) (clearInterval(drip), response.end())
        }, 60)
      },
      async (api, origin) => expect((await api.download(origin)).bytes.byteLength).toBe(50),
    ))

  it('gives up on a download that stops part way, and can try it again', () =>
    withServer(
      (_, response) => void response.write('12345'),
      async (api, origin) => {
        await expect(api.download(origin)).rejects.toMatchObject({ code: 'download_interrupted', retryable: true })
      },
    ))

  it('gives a bigger upload more time', () =>
    withServer(
      (request, response) => {
        request.resume()
        setTimeout(() => response.end('{"id":"file_1"}'), 400)
      },
      async (api) => {
        await expect(api.uploadFile(new Uint8Array(10), 'video/mp4')).rejects.toMatchObject({ code: 'unreachable' })
        await expect(api.uploadFile(new Uint8Array(20_000), 'video/mp4')).resolves.toMatchObject({ id: 'file_1' })
      },
    ))
})

describe('the hourly limit', () => {
  it('counts people behind the Cloudflare front door one by one', async () => {
    const app = new Hono().use(hourlyLimit(1)).get('/', (c) => c.text('ok'))
    const visit = async (visitor: string) =>
      (await app.request('/', { headers: { 'x-visitor-address': visitor, 'x-forwarded-for': '10.0.0.1' } })).status
    expect(await visit('197.210.1.1')).toBe(200)
    expect(await visit('197.210.1.2')).toBe(200)
    expect(await visit('197.210.1.1')).toBe(429)
  })
})
