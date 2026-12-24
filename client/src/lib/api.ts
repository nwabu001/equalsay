import type {
  AnswerState,
  ApiError,
  AslVideoState,
  InviteState,
  LiveSession,
  ManageState,
  ReplyKind,
  ReplyView,
  ReviewState,
  ScoreView,
  SentenceSource,
  ServiceConfig,
  SignableText,
  VoiceChoice,
  VoiceoverState,
} from '../../../shared/types.ts'

export class RequestFailed extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

async function send<T>(method: string, url: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const isBlob = body instanceof Blob
  let response: Response
  try {
    response = await fetch(url, {
      method,
      headers: { ...(body && !isBlob ? { 'Content-Type': 'application/json' } : {}), ...headers },
      ...(body ? { body: isBlob ? body : JSON.stringify(body) } : {}),
    })
  } catch {
    throw new RequestFailed(0, 'offline', 'You seem to be offline. Check your connection and try again.')
  }
  const data = (await response.json().catch(() => null)) as T | ApiError | null
  if (response.ok && data) return data as T
  const error = (data as ApiError | null)?.error
  throw new RequestFailed(
    response.status,
    error?.code ?? 'unknown',
    error?.message ?? 'Something went wrong. Please try again.',
  )
}

export interface NewInterview {
  role: string
  company: string
  questions: string[]
}
export interface Candidate {
  candidateName: string
  spelledWords: string
  voice: VoiceChoice
}

const videoHeaders = (video: Blob, seconds: number) => ({
  'Content-Type': video.type || 'video/mp4',
  'X-Video-Seconds': seconds.toFixed(2),
})

export const api = {
  config: () => send<ServiceConfig>('GET', '/api/config'),
  startAsEmployer: (input: NewInterview) => send<{ managePath: string }>('POST', '/api/interviews/employer', input),
  startAsCandidate: (input: NewInterview & Candidate) =>
    send<{ answerPath: string }>('POST', '/api/interviews/candidate', input),
  startSample: () => send<{ answerPath: string }>('POST', '/api/interviews/sample'),
  invite: (token: string) => send<InviteState>('GET', `/api/invite/${token}`),
  joinInvite: (token: string, input: Candidate) =>
    send<{ answerPath: string }>('POST', `/api/invite/${token}/responses`, input),
  manage: (token: string) => send<ManageState>('GET', `/api/manage/${token}`),
  review: (token: string) => send<ReviewState>('GET', `/api/review/${token}`),
  voice: (token: string, takeId: string) => send<VoiceoverState>('GET', `/api/review/${token}/takes/${takeId}/voice`),
  saveScore: (token: string, score: ScoreView) =>
    send<{ saved: true }>('PUT', `/api/review/${token}/scores/${score.questionId}`, {
      score: score.score,
      note: score.note,
    }),
  reply: (token: string, kind: ReplyKind, text: string) =>
    send<{ replies: ReplyView[] }>('POST', `/api/review/${token}/replies`, { kind, text }),
  asl: (value: SignableText, signer: string, retry = false) =>
    send<AslVideoState>('POST', '/api/asl', { ...value, signer, ...(retry ? { retry } : {}) }),
}

/** Everything a candidate can do with their private link. */
export const answerApi = (token: string) => {
  const base = `/api/answer/${token}`
  return {
    load: () => send<AnswerState>('GET', base),
    update: (changes: { voice?: VoiceChoice; spelledWords?: string; shareCorrections?: boolean }) =>
      send<AnswerState>('PATCH', base, changes),
    erase: () => send<{ deleted: true }>('DELETE', base),
    sendAnswer: (questionId: string, video: Blob, seconds: number) =>
      send<AnswerState>('PUT', `${base}/questions/${questionId}/video`, video, videoHeaders(video, seconds)),
    useSample: (questionId: string) => send<AnswerState>('POST', `${base}/questions/${questionId}/sample`),
    retryTake: (takeId: string) => send<AnswerState>('POST', `${base}/takes/${takeId}/retry`),
    approveAll: (takeId: string) => send<AnswerState>('POST', `${base}/takes/${takeId}/approve`),
    approve: (sentenceId: string, approved: boolean) =>
      send<AnswerState>('PATCH', `${base}/sentences/${sentenceId}`, { approved }),
    rewrite: (sentenceId: string, text: string, source: Exclude<SentenceSource, 'signed'>) =>
      send<AnswerState>('PATCH', `${base}/sentences/${sentenceId}`, { text, source }),
    signAgain: (sentenceId: string, video: Blob, seconds: number) =>
      send<AnswerState>('PUT', `${base}/sentences/${sentenceId}/video`, video, videoHeaders(video, seconds)),
    live: () => send<LiveSession>('POST', `${base}/live`),
    liveEnded: (seconds: number) => send<{ ok: true }>('POST', `${base}/live/ended`, { seconds }),
    submit: () => send<AnswerState>('POST', `${base}/submit`),
  }
}
export type AnswerApi = ReturnType<typeof answerApi>
