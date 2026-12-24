import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { serveStatic } from '@hono/node-server/serve-static'
import { type Context, Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { HTTPException } from 'hono/http-exception'
import { secureHeaders } from 'hono/secure-headers'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { z } from 'zod'
import type { AslVideoState, InviteState, LiveSession, ServiceConfig, VoiceoverState } from '../shared/types.ts'
import { UI_TEXT } from '../shared/uiText.ts'
import { AslVideos } from './asl.ts'
import { Budget } from './budget.ts'
import type { Config } from './config.ts'
import type { Database } from './db.ts'
import { eraseResponse } from './erase.ts'
import { Interviews, type ResponseRow } from './interviews.ts'
import { hourlyLimit } from './limits.ts'
import { type LinkKind, Links } from './links.ts'
import { MediaStore } from './media.ts'
import { Samples } from './samples.ts'
import { type SignSpeak, SignSpeakError } from './signspeak.ts'
import { Takes } from './takes.ts'
import { Voiceovers } from './voiceover.ts'

const MAX_VIDEO_BYTES = 40 * 1024 * 1024
const SIGNERS = ['default-female', 'default-male'] as const

const line = (max: number) => z.string().trim().min(1).max(max)
const voice = z.enum(['default-female', 'default-male', 'none'])

const newInterview = z.object({
  role: line(100),
  company: line(100),
  questions: z.array(line(300)).min(1).max(8),
})
const candidate = z.object({
  candidateName: line(80),
  spelledWords: z.string().trim().max(200).default(''),
  voice: voice.default('default-female'),
})

export interface AppParts {
  config: Config
  db: Database
  api: SignSpeak
  secret: string
  /** How often background jobs look for news. Tests use a few milliseconds. */
  pollMs?: number
  /** Folder with the built web page. Left out in API tests. */
  webRoot?: string
}

export function createApp(parts: AppParts) {
  const { config, db, api } = parts
  const pollMs = parts.pollMs ?? 1500
  const links = new Links(parts.secret)
  const media = new MediaStore(db)
  const budget = new Budget(db, config.DAILY_API_SECONDS)
  const interviews = new Interviews(db, links, config.RETENTION_DAYS)
  const takes = new Takes(db, api, media, budget, config, pollMs)
  const asl = new AslVideos(db, api, media, budget, config, pollMs)
  const voiceovers = new Voiceovers(db, api, media, budget, config)
  const samples = new Samples(db, interviews, asl, takes, media, pollMs)

  const app = new Hono()
  const costly = hourlyLimit(config.VISITOR_HOURLY_LIMIT)

  app.use(
    secureHeaders({
      crossOriginResourcePolicy: 'same-origin',
      referrerPolicy: 'no-referrer',
      permissionsPolicy: { camera: ['self'], microphone: [], geolocation: [] },
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        connectSrc: ["'self'", new URL(config.SIGN_SPEAK_BASE_URL).origin],
        mediaSrc: ["'self'", 'blob:'],
        imgSrc: ["'self'", 'data:'],
        styleSrc: ["'self'", "'unsafe-inline'"],
        frameAncestors: ["'none'"],
      },
    }),
  )

  app.onError((error, c) => {
    if (error instanceof HTTPException) return fail(c, error.status, 'request_failed', error.message)
    if (error instanceof SignSpeakError) {
      console.warn('sign-speak:', error.status, error.code, error.requestId ?? '')
      return fail(c, 502, error.code, 'The signing service did not answer. Please try again.')
    }
    console.error(error)
    return fail(c, 500, 'internal', 'Something went wrong on our side. Please try again.')
  })

  const requireApi = () => {
    if (config.mode === 'off') throw new HTTPException(503, { message: 'The signing service is not connected yet.' })
  }

  /** Opens a private link or answers 404. A wrong link and a deleted answer look the same on purpose. */
  const open = (kind: LinkKind, token: string): string => {
    const id = links.open(kind, token)
    if (!id) throw new HTTPException(404, { message: 'This link does not work. Check that you copied all of it.' })
    return id
  }
  const gone = () =>
    new HTTPException(404, { message: 'This interview is not here any more. The candidate may have deleted it.' })
  const openAnswer = async (token: string): Promise<ResponseRow> => {
    const response = await interviews.response(open('answer', token))
    if (!response) throw gone()
    return response
  }
  /** The hiring team's own link and the link a candidate shares open the same page, with different rights. */
  const openReview = async (token: string) => {
    const access = links.open('review', token) ? ('team' as const) : ('shared' as const)
    const response = await interviews.response(open(access === 'team' ? 'review' : 'shared', token))
    if (!response?.submitted_at) throw gone()
    const isSample = (await samples.finishedResponseId()) === response.id
    return { response, access, isSample }
  }
  const openDraft = async (token: string): Promise<ResponseRow> => {
    const response = await openAnswer(token)
    if (response.submitted_at)
      throw new HTTPException(409, { message: 'You already sent this interview, so it cannot be changed.' })
    return response
  }
  const answerState = async (response: ResponseRow) => {
    const fresh = (await interviews.response(response.id))!
    const questions = await interviews.questions(fresh.interview_id)
    const clips = await Promise.all(
      questions.map(async (question) => [question.id, Boolean(await samples.clipFor(question.text))] as const),
    )
    return interviews.answerState(fresh, Object.fromEntries(clips))
  }

  // Hosts call this every few seconds, so it leaves the database asleep.
  app.get('/api/health', (c) => c.json({ ok: true, api: config.mode }))

  app.get('/api/config', async (c) => {
    const sample = await samples.finishedResponseId()
    const body: ServiceConfig = {
      api: config.mode,
      livePreview: config.LIVE_PREVIEW && config.mode !== 'off',
      maxTakeSeconds: config.MAX_TAKE_SECONDS,
      retentionDays: config.RETENTION_DAYS,
      sampleReviewPath: sample ? `/r/${links.token('shared', sample)}` : null,
      ui: Object.fromEntries(Object.entries(UI_TEXT).map(([key, text]) => [key, links.signText(text)])),
    }
    return c.json(body)
  })

  // Starting an interview -------------------------------------------------------------------

  app.post('/api/interviews/employer', costly, async (c) => {
    const input = await read(c, newInterview)
    const id = await interviews.create({ ...input, startedBy: 'employer' })
    if (config.mode !== 'off') for (const text of input.questions) await asl.request(text, SIGNERS[0])
    return c.json({ managePath: `/m/${links.token('manage', id)}` }, 201)
  })

  app.post('/api/interviews/candidate', costly, async (c) => {
    const input = await read(c, newInterview.extend(candidate.shape))
    const interviewId = await interviews.create({ ...input, startedBy: 'candidate' })
    const responseId = await interviews.addResponse({ interviewId, ...input })
    if (config.mode !== 'off') for (const text of input.questions) await asl.request(text, SIGNERS[0])
    return c.json({ answerPath: `/a/${links.token('answer', responseId)}` }, 201)
  })

  app.post('/api/interviews/sample', costly, async (c) => {
    const responseId = await interviews.addResponse({
      interviewId: await samples.interviewId(),
      candidateName: 'You',
      spelledWords: '',
      voice: 'default-female',
    })
    return c.json({ answerPath: `/a/${links.token('answer', responseId)}` }, 201)
  })

  app.get('/api/manage/:token', async (c) => {
    const interview = await interviews.interview(open('manage', c.req.param('token')))
    if (!interview) throw new HTTPException(404, { message: 'This interview is not here any more.' })
    return c.json(await interviews.manageState(interview))
  })

  app.get('/api/invite/:token', async (c) => {
    const interview = await interviews.interview(open('invite', c.req.param('token')))
    if (!interview) throw new HTTPException(404, { message: 'This interview is not here any more.' })
    const body: InviteState = { interview: await interviews.view(interview), retentionDays: config.RETENTION_DAYS }
    return c.json(body)
  })

  app.post('/api/invite/:token/responses', costly, async (c) => {
    const interviewId = open('invite', c.req.param('token'))
    if (!(await interviews.interview(interviewId)))
      throw new HTTPException(404, { message: 'This interview is not here any more.' })
    const responseId = await interviews.addResponse({ interviewId, ...(await read(c, candidate)) })
    return c.json({ answerPath: `/a/${links.token('answer', responseId)}` }, 201)
  })

  // The candidate ----------------------------------------------------------------------------

  app.get('/api/answer/:token', async (c) => c.json(await answerState(await openAnswer(c.req.param('token')))))

  app.patch('/api/answer/:token', async (c) => {
    const response = await openDraft(c.req.param('token'))
    const changes = await read(
      c,
      z.object({
        voice: voice.optional(),
        spelledWords: z.string().trim().max(200).optional(),
        shareCorrections: z.boolean().optional(),
      }),
    )
    await interviews.updateResponse(response.id, changes)
    return c.json(await answerState(response))
  })

  app.delete('/api/answer/:token', async (c) => {
    const response = await openAnswer(c.req.param('token'))
    await eraseResponse({ db, media, takes }, response.id)
    return c.json({ deleted: true })
  })

  const videoLimit = bodyLimit({
    maxSize: MAX_VIDEO_BYTES,
    onError: (c) => fail(c, 413, 'video_too_large', 'That video is too large. Please record a shorter answer.'),
  })

  const readVideo = async (c: Context) => {
    const mime = (c.req.header('content-type') ?? '').split(';')[0]!.trim().toLowerCase()
    if (!mime.startsWith('video/')) throw new HTTPException(415, { message: 'That file is not a video.' })
    const bytes = new Uint8Array(await c.req.arrayBuffer())
    if (bytes.byteLength < 1000)
      throw new HTTPException(400, { message: 'The video is empty. Please record it again.' })
    const seconds = Number(c.req.header('x-video-seconds'))
    const durationSeconds = Number.isFinite(seconds) ? Math.min(Math.max(seconds, 0), config.MAX_TAKE_SECONDS + 5) : 0
    return { bytes, mime, durationSeconds }
  }

  const requireQuestion = async (response: ResponseRow, questionId: string) => {
    const question = (await interviews.questions(response.interview_id)).find((entry) => entry.id === questionId)
    if (!question) throw new HTTPException(404, { message: 'That question is not part of this interview.' })
    return question
  }

  app.put('/api/answer/:token/questions/:questionId/video', costly, videoLimit, async (c) => {
    requireApi()
    const response = await openDraft(c.req.param('token'))
    const question = await requireQuestion(response, c.req.param('questionId'))
    await takes.add({ responseId: response.id, questionId: question.id, ...(await readVideo(c)) })
    return c.json(await answerState(response), 202)
  })

  app.post('/api/answer/:token/questions/:questionId/sample', costly, async (c) => {
    requireApi()
    const response = await openDraft(c.req.param('token'))
    const question = await requireQuestion(response, c.req.param('questionId'))
    const mediaId = await samples.clipFor(question.text)
    const clip = mediaId ? await media.read(mediaId) : null
    if (!clip) throw new HTTPException(404, { message: 'There is no sample answer for this question.' })
    await takes.add({ responseId: response.id, questionId: question.id, ...clip, durationSeconds: 0, isSample: true })
    return c.json(await answerState(response), 202)
  })

  app.post('/api/answer/:token/takes/:takeId/retry', costly, async (c) => {
    requireApi()
    const response = await openDraft(c.req.param('token'))
    const { answers, resigns } = await interviews.takes(response.id)
    const take = [...answers, ...resigns].find((entry) => entry.id === c.req.param('takeId'))
    if (!take) throw new HTTPException(404, { message: 'That recording is not here any more.' })
    await takes.retry(take.id)
    return c.json(await answerState(response), 202)
  })

  app.post('/api/answer/:token/takes/:takeId/approve', async (c) => {
    const response = await openDraft(c.req.param('token'))
    await interviews.approveTake(response.id, c.req.param('takeId'))
    return c.json(await answerState(response))
  })

  app.patch('/api/answer/:token/sentences/:sentenceId', async (c) => {
    const response = await openDraft(c.req.param('token'))
    const sentence = await interviews.sentence(response.id, c.req.param('sentenceId'))
    if (!sentence) throw new HTTPException(404, { message: 'That sentence is not here any more.' })
    const input = await read(
      c,
      z.union([
        z.object({ approved: z.boolean() }).strict(),
        z.object({ text: line(500), source: z.enum(['typed', 'resigned']) }).strict(),
      ]),
    )
    if ('approved' in input) {
      await interviews.approve(sentence.id, input.approved)
    } else {
      await interviews.rewrite(sentence.id, input.text, input.source)
      await takes.removeWhere({ sql: `sentence_id = $1`, params: [sentence.id] })
      if (response.share_corrections && sentence.segment_id && input.text !== sentence.first_read) {
        // Helping the model is a bonus. It must never hold up the candidate.
        void api.sendCorrection(sentence.segment_id, input.text).catch(() => console.warn('correction not recorded'))
      }
    }
    return c.json(await answerState(response))
  })

  app.put('/api/answer/:token/sentences/:sentenceId/video', costly, videoLimit, async (c) => {
    requireApi()
    const response = await openDraft(c.req.param('token'))
    const sentence = await interviews.sentence(response.id, c.req.param('sentenceId'))
    if (!sentence) throw new HTTPException(404, { message: 'That sentence is not here any more.' })
    await takes.add({
      responseId: response.id,
      questionId: sentence.question_id,
      sentenceId: sentence.id,
      ...(await readVideo(c)),
    })
    return c.json(await answerState(response), 202)
  })

  app.post('/api/answer/:token/live', costly, async (c) => {
    requireApi()
    await openDraft(c.req.param('token'))
    if (!config.LIVE_PREVIEW) throw new HTTPException(404, { message: 'The live preview is off.' })
    if (!(await budget.hasRoom(config.MAX_TAKE_SECONDS)))
      return fail(c, 429, 'daily_limit', 'The live preview has reached its limit for today.')
    const secret = await api.createRealtimeSecret({
      model: config.PREVIEW_MODEL,
      interimModel: config.PREVIEW_INTERIM_MODEL,
    })
    const body: LiveSession = {
      callUrl: `${config.SIGN_SPEAK_BASE_URL}/realtime/calls`,
      clientSecret: secret.client_secret.value,
      iceServers: secret.ice_servers,
    }
    return c.json(body, 201)
  })

  /** The browser reports how long the live preview ran, so the daily limit counts it. */
  app.post('/api/answer/:token/live/ended', async (c) => {
    await openAnswer(c.req.param('token'))
    const { seconds } = await read(c, z.object({ seconds: z.number().min(0).max(600) }))
    await budget.spend(seconds)
    return c.json({ ok: true })
  })

  app.post('/api/answer/:token/submit', async (c) => {
    const response = await openDraft(c.req.param('token'))
    const missing = await interviews.whatIsMissing(response)
    if (missing) return fail(c, 409, 'not_finished', missing)
    await interviews.submit(response.id)
    return c.json(await answerState(response))
  })

  // The hiring team ----------------------------------------------------------------------------

  app.get('/api/review/:token', async (c) => {
    const { response, access, isSample } = await openReview(c.req.param('token'))
    return c.json(await interviews.reviewState(response, access, isSample))
  })

  app.get('/api/review/:token/takes/:takeId/voice', costly, async (c) => {
    const { response } = await openReview(c.req.param('token'))
    const take = (await interviews.takes(response.id)).answers.find((entry) => entry.id === c.req.param('takeId'))
    if (!take) throw new HTTPException(404, { message: 'That answer is not here any more.' })
    if (response.voice === 'none' || config.mode === 'off')
      return c.json({ status: 'none', audioUrl: null } satisfies VoiceoverState)
    try {
      const mediaId = await voiceovers.get(take, response.voice)
      return c.json({ status: 'ready', audioUrl: interviews.mediaUrl(mediaId) } satisfies VoiceoverState)
    } catch (error) {
      console.warn('voice-over failed:', error instanceof Error ? error.message : error)
      return c.json({ status: 'failed', audioUrl: null } satisfies VoiceoverState)
    }
  })

  app.put('/api/review/:token/scores/:questionId', async (c) => {
    const { response, access } = await openReview(c.req.param('token'))
    if (access !== 'team') return fail(c, 403, 'shared_link', 'Scores are saved only from the hiring team’s own page.')
    const question = await requireQuestion(response, c.req.param('questionId'))
    const input = await read(
      c,
      z.object({ score: z.number().int().min(1).max(4).nullable(), note: z.string().trim().max(2000) }),
    )
    await interviews.saveScore(response.id, { questionId: question.id, ...input })
    return c.json({ saved: true })
  })

  app.post('/api/review/:token/replies', costly, async (c) => {
    const { response, access, isSample } = await openReview(c.req.param('token'))
    const { canReply } = await interviews.reviewState(response, access, isSample)
    if (!canReply) return fail(c, 403, 'cannot_reply', 'Replies cannot be sent from this link.')
    const input = await read(c, z.object({ kind: z.enum(['next-step', 'question', 'decision']), text: line(800) }))
    await interviews.addReply(response.id, input.kind, input.text)
    if (config.mode !== 'off') await asl.request(input.text, SIGNERS[0])
    return c.json({ replies: await interviews.replies(response.id) }, 201)
  })

  // ASL videos and files -------------------------------------------------------------------------

  app.post('/api/asl', async (c) => {
    const input = await read(
      c,
      z.object({
        text: z.string().min(1).max(1000),
        sig: z.string().max(64),
        signer: z.enum(SIGNERS),
        retry: z.boolean().optional(),
      }),
    )
    if (!links.isSignedText(input)) throw new HTTPException(403, { message: 'This text cannot be signed.' })
    if (config.mode === 'off')
      return c.json({ status: 'failed', videoUrl: null, errorCode: 'not_connected' } satisfies AslVideoState)
    if (input.retry) await asl.retry(input.text, input.signer)
    const { state, mediaId } = await asl.request(input.text, input.signer)
    return c.json({ ...state, videoUrl: interviews.mediaUrl(mediaId) } satisfies AslVideoState)
  })

  app.get('/media/:token', async (c) => {
    const id = open('media', c.req.param('token'))
    const file = await media.info(id)
    if (!file) throw new HTTPException(404, { message: 'This file is not here any more.' })
    c.header('Content-Type', file.mime)
    c.header('Accept-Ranges', 'bytes')
    c.header('Cache-Control', 'private, max-age=3600')

    const range = parseRange(c.req.header('range'), file.size)
    if (range === 'invalid') {
      c.header('Content-Range', `bytes */${file.size}`)
      return c.body(null, 416)
    }
    const start = range?.start ?? 0
    const end = range?.end ?? file.size - 1
    c.header('Content-Length', String(end - start + 1))
    if (range) c.header('Content-Range', `bytes ${start}-${end}/${file.size}`)
    return c.body(await media.slice(id, start, end - start + 1), range ? 206 : 200)
  })

  app.all('/api/*', (c) => fail(c, 404, 'not_found', 'There is nothing here.'))

  if (parts.webRoot) serveWeb(app, parts.webRoot)

  return {
    app,
    samples,
    takes,
    asl,
    /** Picks up unfinished work after a restart. */
    resume(): void {
      if (config.mode === 'off') return
      takes.runner.wake()
      asl.runner.wake()
      if (config.SEED_SAMPLE) void samples.ensure()
    },
    async clean(): Promise<void> {
      for (const id of await interviews.expired()) await eraseResponse({ db, media, takes }, id)
      await media.sweepOrphans()
    },
    async stop(): Promise<void> {
      await Promise.all([takes.runner.stop(), asl.runner.stop()])
    },
  }
}

async function read<T>(c: Context, schema: z.ZodType<T>): Promise<T> {
  const body = await c.req.json().catch(() => null)
  const parsed = schema.safeParse(body)
  if (parsed.success) return parsed.data
  const issue = parsed.error.issues[0]
  throw new HTTPException(400, { message: `Please check ${issue?.path.join(' ') || 'the form'}: ${issue?.message}` })
}

function fail(c: Context, status: number, code: string, message: string) {
  return c.json({ error: { code, message } }, status as ContentfulStatusCode)
}

export function parseRange(
  header: string | undefined,
  size: number,
): { start: number; end: number } | 'invalid' | null {
  const match = header?.match(/^bytes=(\d*)-(\d*)$/)
  if (!match || (!match[1] && !match[2])) return null
  const start = match[1] ? Number(match[1]) : Math.max(size - Number(match[2]), 0)
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
  return start > end || start >= size ? 'invalid' : { start, end }
}

function serveWeb(app: Hono, webRoot: string): void {
  const root = path.relative(process.cwd(), webRoot) || '.'
  app.use(
    '/assets/*',
    serveStatic({ root, onFound: (_path, c) => c.header('Cache-Control', 'public, max-age=31536000, immutable') }),
  )
  app.use('*', serveStatic({ root, index: '__none__' }))
  // Every other address is a screen of the web app, unless it names a file that is not there.
  app.get('*', async (c) => {
    if (/\.(?:png|svg|ico|js|css|map|txt|xml|json|woff2)$/i.test(c.req.path)) return c.text('Not found', 404)
    const origin = publicOrigin(c)
    const html = await readFile(path.join(webRoot, 'index.html'), 'utf8')
    c.header('Cache-Control', 'no-cache')
    return c.html(html.replaceAll('__ORIGIN__', origin))
  })
}

/** Link previews need full addresses, and behind a proxy only the headers know them. */
function publicOrigin(c: Context): string {
  const url = new URL(c.req.url)
  const host = c.req.header('x-forwarded-host') ?? c.req.header('host') ?? url.host
  const safeHost = /^[a-z0-9.:-]+$/i.test(host) ? host : url.host
  const protocol = c.req.header('x-forwarded-proto') === 'https' ? 'https' : url.protocol.replace(':', '')
  return `${protocol}://${safeHost}`
}
