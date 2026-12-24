import { createServer, type RequestListener } from 'node:http'
import type { AddressInfo } from 'node:net'
import { describe, expect, it, vi } from 'vitest'
import { parseRange } from '../../server/app.ts'
import { loadConfig } from '../../server/config.ts'
import { Links } from '../../server/links.ts'
import { Runner } from '../../server/runner.ts'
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
