/** Types that cross the wire between the server and the browser. */

export type StartedBy = 'candidate' | 'employer'
export type VoiceChoice = 'default-female' | 'default-male' | 'none'
export type TakeStatus = 'queued' | 'uploading' | 'translating' | 'ready' | 'failed'
export type SentenceSource = 'signed' | 'resigned' | 'typed'
export type ReplyKind = 'next-step' | 'question' | 'decision'

/** Text the server has agreed to show in ASL. The signature stops anyone else spending the API credit. */
export interface SignableText {
  text: string
  sig: string
}

export interface ServiceConfig {
  /** live: real Sign-Speak API. practice: the local stand-in. off: no key is set. */
  api: 'live' | 'practice' | 'off'
  livePreview: boolean
  maxTakeSeconds: number
  retentionDays: number
  sampleReviewPath: string | null
  ui: Record<string, SignableText>
}

export interface QuestionView {
  id: string
  position: number
  prompt: SignableText
}

export interface InterviewView {
  id: string
  role: string
  company: string
  startedBy: StartedBy
  questions: QuestionView[]
}

export interface SentenceView {
  id: string
  position: number
  start: number
  end: number
  english: SignableText
  /** What IRIS 5 first read, kept when the signer changed it. */
  firstRead: string | null
  source: SentenceSource
  approved: boolean
}

export interface TakeView {
  id: string
  questionId: string
  status: TakeStatus
  errorCode: string | null
  videoUrl: string | null
  durationSeconds: number
  isSample: boolean
  sentences: SentenceView[]
}

export interface ResignView {
  id: string
  sentenceId: string
  status: TakeStatus
  errorCode: string | null
  text: string | null
}

export interface ReplyView {
  id: string
  kind: ReplyKind
  message: SignableText
  createdAt: string
}

export interface AnswerState {
  interview: InterviewView
  candidateName: string
  spelledWords: string
  voice: VoiceChoice
  shareCorrections: boolean
  submittedAt: string | null
  deletesOn: string
  takes: TakeView[]
  resigns: ResignView[]
  replies: ReplyView[]
  samples: Record<string, boolean>
  reviewPath: string | null
}

export interface ScoreView {
  questionId: string
  score: number | null
  note: string
}

export interface ReviewState {
  interview: InterviewView
  candidateName: string
  voice: VoiceChoice
  submittedAt: string
  deletesOn: string
  isSample: boolean
  /** team: opened from the hiring team's own page. shared: a link the candidate also holds, so it never shows scores. */
  access: 'team' | 'shared'
  canReply: boolean
  takes: TakeView[]
  scores: ScoreView[]
  replies: ReplyView[]
}

export interface ManageState {
  interview: InterviewView
  invitePath: string
  createdAt: string
  responses: Array<{
    id: string
    candidateName: string
    submittedAt: string
    reviewPath: string
    scored: number
    average: number | null
  }>
  inProgress: number
}

export interface InviteState {
  interview: InterviewView
  retentionDays: number
}

export interface AslVideoState {
  status: 'working' | 'ready' | 'failed'
  videoUrl: string | null
  errorCode: string | null
}

export interface VoiceoverState {
  status: 'working' | 'ready' | 'failed' | 'none'
  audioUrl: string | null
}

export interface LiveSession {
  callUrl: string
  clientSecret: string
  iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }>
}

export interface ApiError {
  error: { code: string; message: string }
}
