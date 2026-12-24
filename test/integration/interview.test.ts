import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { answerAll, cameraVideo, startCandidate, startService, type TestService, until } from '../harness.ts'
import { CAMERA_LINES } from '../mock/signSpeak.ts'

let service: TestService
beforeEach(async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  service = await startService()
})
afterEach(async () => {
  await service.close()
  vi.restoreAllMocks()
})

const mp4 = { 'Content-Type': 'video/mp4' }
const count = async (table: string) =>
  (await service.db.query<{ n: number }>(`select count(*)::int as n from ${table}`))[0]!.n

describe('a candidate starts their own interview', () => {
  it('goes from signing to a link the hiring team can open', async () => {
    const { api, state } = await startCandidate(service)
    const done = await answerAll(service, api, state)
    expect(done.takes[0]!.sentences.map((sentence) => sentence.english.text)).toEqual(CAMERA_LINES)

    const sent = await service.call('POST', `${api}/submit`)
    expect(sent.status).toBe(200)
    const review = await service.call('GET', sent.body.reviewPath.replace('/r/', '/api/review/'))
    expect(review.body).toMatchObject({ candidateName: 'Nia Cole', voice: 'default-male', isSample: false })
    expect(review.body.takes).toHaveLength(2)
  })

  it('uses the API as documented: hint, chosen model, idempotency key, and the upload deleted afterwards', async () => {
    const { api, state } = await startCandidate(service, ['One question?'])
    await answerAll(service, api, state)
    const job = service.mock.calls.find((call) => call.path === '/sign/translations' && call.method === 'POST')!
    expect(job.body).toMatchObject({ model: 'iris.5.gaze', input: { file_id: expect.stringMatching(/^file_/) } })
    expect((job.body as { hint: string }).hint).toContain('Nia Cole, Harbor Goods, Kronos')
    expect(job.headers['idempotency-key']).toBeTruthy()
    await until(
      async () => service.mock.files.size,
      (size) => size === 0,
    )
  })

  it('will not send until every sentence is approved', async () => {
    const { api, state, first } = await startCandidate(service)
    expect((await service.call('POST', `${api}/submit`)).body.error.message).toBe('Question 1 still needs an answer.')
    await service.call('PUT', `${api}/questions/${first.interview.questions[0]!.id}/video`, cameraVideo(), mp4)
    await until(state, (value) => value.takes[0]?.status === 'ready')
    expect((await service.call('POST', `${api}/submit`)).body.error.message).toBe(
      'Question 1 has a sentence you have not approved.',
    )
  })

  it('locks the interview once it is sent', async () => {
    const { api, state } = await startCandidate(service, ['Q?'])
    const done = await answerAll(service, api, state)
    await service.call('POST', `${api}/submit`)
    const sentence = done.takes[0]!.sentences[0]!
    expect((await service.call('PATCH', `${api}/sentences/${sentence.id}`, { approved: false })).status).toBe(409)
    expect(
      (await service.call('PUT', `${api}/questions/${done.interview.questions[0]!.id}/video`, cameraVideo(), mp4))
        .status,
    ).toBe(409)
  })
})

describe('fixing a sentence', () => {
  const ready = async (question = 'Q?') => {
    const candidate = await startCandidate(service, [question])
    await service.call(
      'PUT',
      `${candidate.api}/questions/${candidate.first.interview.questions[0]!.id}/video`,
      cameraVideo(),
      mp4,
    )
    const state = await until(candidate.state, (value) => value.takes[0]?.status === 'ready')
    return { ...candidate, sentence: state.takes[0]!.sentences[1]! }
  }

  it('typing a change asks for approval again and keeps what was first read', async () => {
    const { api, sentence } = await ready()
    await service.call('PATCH', `${api}/sentences/${sentence.id}`, { approved: true })
    const after = await service.call('PATCH', `${api}/sentences/${sentence.id}`, {
      text: 'I trained 40 people.',
      source: 'typed',
    })
    expect(after.body.takes[0].sentences[1]).toMatchObject({
      approved: false,
      source: 'typed',
      firstRead: CAMERA_LINES[1],
      english: { text: 'I trained 40 people.' },
    })
  })

  it('signing one sentence again gives new words, and the short clip is not kept', async () => {
    const { api, state, sentence } = await ready()
    service.mock.nextReadings.push(['I trained 40 new people.'])
    const mediaBefore = await count('media')
    await service.call('PUT', `${api}/sentences/${sentence.id}/video`, cameraVideo(), mp4)
    const done = await until(state, (value) => value.resigns[0]?.status === 'ready')
    expect(done.resigns[0]).toMatchObject({ sentenceId: sentence.id, text: 'I trained 40 new people.' })
    await until(
      () => count('media'),
      (n) => n <= mediaBefore,
    )
    // The answer itself is untouched until the signer accepts the new words.
    expect(done.takes[0]!.sentences[1]!.english.text).toBe(CAMERA_LINES[1])
    const kept = await service.call('PATCH', `${api}/sentences/${sentence.id}`, {
      text: done.resigns[0]!.text,
      source: 'resigned',
    })
    expect(kept.body.resigns).toHaveLength(0)
    expect(kept.body.takes[0].sentences[1]).toMatchObject({ source: 'resigned', approved: false })
  })

  it('sends a correction to Sign-Speak only when the signer agreed to it', async () => {
    const { api, sentence } = await ready()
    const corrections = () => service.mock.calls.filter((call) => call.path === '/feedback')
    await service.call('PATCH', `${api}/sentences/${sentence.id}`, { text: 'First change.', source: 'typed' })
    expect(corrections()).toHaveLength(0)
    await service.call('PATCH', api, { shareCorrections: true })
    await service.call('PATCH', `${api}/sentences/${sentence.id}`, { text: 'Second change.', source: 'typed' })
    await until(
      async () => corrections().length,
      (n) => n === 1,
    )
    expect(corrections()[0]!.body).toMatchObject({ rating: 'bad', correction: 'Second change.' })
  })
})

describe('when Sign-Speak has a problem', () => {
  const send = async () => {
    const candidate = await startCandidate(service, ['Q?'])
    await service.call(
      'PUT',
      `${candidate.api}/questions/${candidate.first.interview.questions[0]!.id}/video`,
      cameraVideo(),
      mp4,
    )
    return candidate
  }
  const finished = (value: { takes: Array<{ status: string }> }) =>
    ['ready', 'failed'].includes(value.takes[0]?.status ?? '')

  it('retries a busy service without the candidate noticing', async () => {
    service.mock.fail('POST /files', 503, 'overloaded', 2)
    service.mock.fail('GET /sign/translations', 429, 'rate_limited', 1)
    const { state } = await send()
    expect((await until(state, finished, 8000)).takes[0]!.status).toBe('ready')
  })

  it('explains when the credit has run out, and lets the candidate try again later', async () => {
    service.mock.fail('POST /sign/translations', 402, 'insufficient_credits')
    const { api, state } = await send()
    const failed = await until(state, finished)
    expect(failed.takes[0]).toMatchObject({ status: 'failed', errorCode: 'insufficient_credits' })
    await service.call('POST', `${api}/takes/${failed.takes[0]!.id}/retry`)
    expect((await until(state, (value) => value.takes[0]?.status === 'ready')).takes[0]!.sentences).toHaveLength(3)
  })

  it('says so when no signing was seen', async () => {
    service.mock.nextReadings.push([])
    const { state } = await send()
    expect((await until(state, finished)).takes[0]!.errorCode).toBe('no_signing')
  })

  it('reports a file that is not a real video', async () => {
    const { api, state, first } = await startCandidate(service, ['Q?'])
    await service.call('PUT', `${api}/questions/${first.interview.questions[0]!.id}/video`, new Uint8Array(4000), mp4)
    expect((await until(state, finished)).takes[0]!.errorCode).toBe('video_rejected')
  })

  it('stops at the daily limit instead of spending more credit', async () => {
    await service.db.query(`insert into api_usage (day, seconds) values ($1, 999999)`, [
      new Date().toISOString().slice(0, 10),
    ])
    const { state } = await send()
    expect((await until(state, finished)).takes[0]!.errorCode).toBe('daily_limit')
  })
})

describe('a hiring team starts the interview', () => {
  const start = async () => {
    const made = await service.call('POST', '/api/interviews/employer', {
      role: 'Lead',
      company: 'Harbor',
      questions: ['Q1?', 'Q2?'],
    })
    const manageApi = made.body.managePath.replace('/m/', '/api/manage/')
    const manage = async () => (await service.call('GET', manageApi)).body
    const invite = (await manage()).invitePath.replace('/i/', '/api/invite/')
    const joined = await service.call('POST', `${invite}/responses`, { candidateName: 'Leo' })
    const api = joined.body.answerPath.replace('/a/', '/api/answer/')
    return { manage, invite, api, state: async () => (await service.call('GET', api)).body }
  }

  it('shows an answer only after the candidate sends it', async () => {
    const { manage, api, state } = await start()
    expect(await manage()).toMatchObject({ inProgress: 1, responses: [] })
    await answerAll(service, api, state)
    await service.call('POST', `${api}/submit`)
    expect(await manage()).toMatchObject({ inProgress: 0, responses: [{ candidateName: 'Leo', scored: 0 }] })
  })

  it('saves scores and notes, and the reply reaches the candidate in ASL', async () => {
    const { manage, api, state } = await start()
    const done = await answerAll(service, api, state)
    await service.call('POST', `${api}/submit`)
    const review = (await manage()).responses[0].reviewPath.replace('/r/', '/api/review/')
    await service.call('PUT', `${review}/scores/${done.interview.questions[0]!.id}`, { score: 4, note: 'Clear' })
    expect((await manage()).responses[0]).toMatchObject({ scored: 1, average: 4 })
    expect(
      (await service.call('PUT', `${review}/scores/${done.interview.questions[0]!.id}`, { score: 9, note: '' })).status,
    ).toBe(400)

    await service.call('POST', `${review}/replies`, { kind: 'next-step', text: 'We would like to meet you.' })
    const reply = (await state()).replies[0]
    expect(reply.message.text).toBe('We would like to meet you.')
    const video = await until(
      async () => (await service.call('POST', '/api/asl', { ...reply.message, signer: 'default-female' })).body,
      (value) => value.status === 'ready',
    )
    const clip = await service.call('GET', video.videoUrl)
    expect(clip.status).toBe(200)
    // Browsers refuse a clip that is not labelled as a video, because the site sends `nosniff`.
    expect(clip.headers.get('content-type')).toBe('video/mp4')
  })

  it('never shows the hiring team’s scores to the candidate, even on the link the candidate holds', async () => {
    const { manage, api, state } = await start()
    const done = await answerAll(service, api, state)
    const shared = (await service.call('POST', `${api}/submit`)).body.reviewPath.replace('/r/', '/api/review/')
    const team = (await manage()).responses[0].reviewPath.replace('/r/', '/api/review/')
    const question = done.interview.questions[0]!.id
    await service.call('PUT', `${team}/scores/${question}`, { score: 2, note: 'Private note' })

    expect((await service.call('GET', team)).body).toMatchObject({
      access: 'team',
      canReply: true,
      scores: [{ score: 2 }],
    })
    expect((await service.call('GET', shared)).body).toMatchObject({ access: 'shared', canReply: false, scores: [] })
    expect((await service.call('PUT', `${shared}/scores/${question}`, { score: 4, note: '' })).status).toBe(403)
    expect((await service.call('POST', `${shared}/replies`, { kind: 'decision', text: 'Hi' })).status).toBe(403)
  })

  it('reads answers aloud in the chosen voice once, then reuses the audio', async () => {
    const { manage, api, state } = await start()
    const done = await answerAll(service, api, state)
    await service.call('POST', `${api}/submit`)
    const url = `${(await manage()).responses[0].reviewPath.replace('/r/', '/api/review/')}/takes/${done.takes[0]!.id}/voice`
    const [one, two] = await Promise.all([service.call('GET', url), service.call('GET', url)])
    expect(one.body).toEqual(two.body)
    expect(service.mock.calls.filter((call) => call.path === '/audio/speech')).toHaveLength(1)
    expect(service.mock.calls.find((call) => call.path === '/audio/speech')!.body).toMatchObject({
      voice: 'default-female',
      segments: [{ start: 0, text: CAMERA_LINES[0] }, {}, {}],
    })
  })
})

describe('privacy', () => {
  it('delete removes every trace, and the hiring team’s link stops working', async () => {
    const { api, state } = await startCandidate(service)
    await answerAll(service, api, state)
    const review = (await service.call('POST', `${api}/submit`)).body.reviewPath.replace('/r/', '/api/review/')
    const take = (await state()).takes[0]!
    await service.call('GET', `${review}/takes/${take.id}/voice`)
    await service.call('DELETE', api)
    expect((await service.call('GET', review)).status).toBe(404)
    expect((await service.call('GET', api)).status).toBe(404)
    expect((await service.call('GET', take.videoUrl!)).status).toBe(404)
    for (const table of ['responses', 'takes', 'sentences', 'voiceovers']) expect(await count(table), table).toBe(0)
  })

  it('deletes expired answers by itself', async () => {
    const { api, state } = await startCandidate(service, ['Q?'])
    await answerAll(service, api, state)
    await service.db.query(`update responses set delete_after = now() - interval '1 minute'`)
    await service.clean()
    expect(await count('takes')).toBe(0)
    expect((await service.call('GET', api)).status).toBe(404)
  })

  it('will not sign text the server did not offer', async () => {
    const made = await service.call('POST', '/api/asl', {
      text: 'Free video please',
      sig: 'x'.repeat(32),
      signer: 'default-female',
    })
    expect(made.status).toBe(403)
  })

  it('serves part of a video so phones can seek', async () => {
    const { api, state } = await startCandidate(service, ['Q?'])
    const url = (await answerAll(service, api, state)).takes[0]!.videoUrl!
    const part = await service.call('GET', url, undefined, { Range: 'bytes=4-7' })
    expect(part.status).toBe(206)
    expect(part.headers.get('content-range')).toBe(`bytes 4-7/${cameraVideo().byteLength}`)
    expect(Buffer.from(part.body).toString()).toBe('ftyp')
  })
})

describe('guard rails', () => {
  it('refuses the wrong kind of upload', async () => {
    const { api, first } = await startCandidate(service, ['Q?'])
    const url = `${api}/questions/${first.interview.questions[0]!.id}/video`
    expect((await service.call('PUT', url, cameraVideo(), { 'Content-Type': 'image/png' })).status).toBe(415)
    expect((await service.call('PUT', url, new Uint8Array(10), mp4)).status).toBe(400)
    expect((await service.call('PUT', `${api}/questions/nope/video`, cameraVideo(), mp4)).status).toBe(404)
  })

  it('checks forms and says which part is wrong', async () => {
    const made = await service.call('POST', '/api/interviews/employer', { role: '', company: 'X', questions: [] })
    expect(made.status).toBe(400)
    expect(made.body.error.message).toContain('role')
  })

  it('makes a live preview secret with the settings the docs ask for', async () => {
    const { api } = await startCandidate(service, ['Q?'])
    const live = await service.call('POST', `${api}/live`)
    expect(live.body.clientSecret).toMatch(/^s8k_cs/)
    expect(JSON.stringify(live.body)).not.toContain('s8k_sk')
    const mint = service.mock.calls.find((call) => call.path === '/realtime/client_secrets')!
    expect(mint.headers['sign-speak-beta']).toBe('slr-continuous')
    expect(mint.body).toMatchObject({
      session: { modalities: ['slr'], slr: { model: 'iris.5.glance', continuous: true } },
    })
  })

  it('limits how much one visitor can do in an hour', async () => {
    await service.close()
    service = await startService({ VISITOR_HOURLY_LIMIT: '2' })
    const start = () => service.call('POST', '/api/interviews/employer', { role: 'A', company: 'B', questions: ['Q?'] })
    await start()
    await start()
    const third = await start()
    expect(third.status).toBe(429)
    expect(third.headers.get('retry-after')).toBeTruthy()
  })

  it('still opens, and says why, when no key is set', async () => {
    await service.close()
    service = await startService({ SIGN_SPEAK_API_KEY: '' })
    expect((await service.call('GET', '/api/config')).body.api).toBe('off')
    const { api, first } = await startCandidate(service, ['Q?'])
    const sent = await service.call(
      'PUT',
      `${api}/questions/${first.interview.questions[0]!.id}/video`,
      cameraVideo(),
      mp4,
    )
    expect(sent.status).toBe(503)
    expect(sent.body.error.message).toBe('The signing service is not connected yet.')
  })
})

describe('the sample interview', () => {
  it('is built through the real steps, then opens for anyone', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    await service.samples.ensure()
    const path = (await service.call('GET', '/api/config')).body.sampleReviewPath
    const review = (await service.call('GET', path.replace('/r/', '/api/review/'))).body
    expect(review).toMatchObject({ isSample: true, candidateName: 'Sample candidate' })
    expect(review.takes[1].sentences[1].english.text).toContain('forty orders')
    const url = path.replace('/r/', '/api/review/')
    expect(
      (await service.call('PUT', `${url}/scores/${review.interview.questions[0].id}`, { score: 1, note: '' })).status,
    ).toBe(403)
  })

  it('is made on the next start when the first try failed', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    service.mock.fail('POST /sign/generations', 402, 'insufficient_credits', 100)
    await service.samples.ensure()
    expect(await service.samples.finishedResponseId()).toBeNull()

    await until(
      () => service.db.query(`select key from asl_videos where status in ('queued', 'making')`),
      (open) => open.length === 0,
    )
    service.mock.failures.length = 0
    await service.samples.ensure()
    expect(await service.samples.finishedResponseId()).not.toBeNull()
  })

  it('lets a visitor without a camera answer with the sample clip', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    await service.samples.ensure()
    const api = (await service.call('POST', '/api/interviews/sample')).body.answerPath.replace('/a/', '/api/answer/')
    const state = async () => (await service.call('GET', api)).body
    const first = (await state()).interview.questions[0].id
    expect((await state()).samples[first]).toBe(true)
    await service.call('POST', `${api}/questions/${first}/sample`)
    const done = await until(state, (value) => value.takes[0]?.status === 'ready')
    expect(done.takes[0]).toMatchObject({ isSample: true })
    expect(done.takes[0].sentences[0].english.text).toBe('My name is Maya.')
  })
})
