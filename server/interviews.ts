import type {
  AnswerState,
  InterviewView,
  ManageState,
  ReplyKind,
  ReplyView,
  ReviewState,
  ScoreView,
  SentenceSource,
  StartedBy,
  TakeStatus,
  TakeView,
  VoiceChoice,
} from '../shared/types.ts'
import type { Database } from './db.ts'
import { type Links, newId } from './links.ts'

export interface InterviewRow {
  id: string
  role: string
  company: string
  started_by: StartedBy
  is_sample: boolean
  created_at: Date
}

export interface ResponseRow {
  id: string
  interview_id: string
  candidate_name: string
  spelled_words: string
  voice: VoiceChoice
  share_corrections: boolean
  submitted_at: Date | null
  delete_after: Date
}

export interface SentenceRow {
  id: string
  take_id: string
  position: number
  start_seconds: number
  end_seconds: number
  text: string
  first_read: string
  source: SentenceSource
  approved: boolean
  segment_id: string | null
}

interface TakeRow {
  id: string
  question_id: string
  sentence_id: string | null
  media_id: string | null
  status: TakeStatus
  error_code: string | null
  duration_seconds: number
  is_sample: boolean
  result_text: string | null
  result_segment_id: string | null
}

/** Everything the app remembers about interviews and answers, and how each person is allowed to see it. */
export class Interviews {
  constructor(
    private readonly db: Database,
    private readonly links: Links,
    private readonly retentionDays: number,
  ) {}

  async create(input: {
    role: string
    company: string
    startedBy: StartedBy
    questions: string[]
    isSample?: boolean
  }): Promise<string> {
    const id = newId()
    await this.db.query(
      `insert into interviews (id, role, company, started_by, is_sample) values ($1, $2, $3, $4, $5)`,
      [id, input.role, input.company, input.startedBy, input.isSample ?? false],
    )
    for (const [position, text] of input.questions.entries()) {
      await this.db.query(`insert into questions (id, interview_id, position, text) values ($1, $2, $3, $4)`, [
        newId(),
        id,
        position,
        text,
      ])
    }
    return id
  }

  async addResponse(input: {
    interviewId: string
    candidateName: string
    spelledWords: string
    voice: VoiceChoice
  }): Promise<string> {
    const id = newId()
    await this.db.query(
      `insert into responses (id, interview_id, candidate_name, spelled_words, voice, delete_after)
       values ($1, $2, $3, $4, $5, now() + make_interval(days => $6))`,
      [id, input.interviewId, input.candidateName, input.spelledWords, input.voice, this.retentionDays],
    )
    return id
  }

  async interview(id: string): Promise<InterviewRow | null> {
    const [row] = await this.db.query<InterviewRow>(`select * from interviews where id = $1`, [id])
    return row ?? null
  }

  async response(id: string): Promise<ResponseRow | null> {
    const [row] = await this.db.query<ResponseRow>(`select * from responses where id = $1 and delete_after > now()`, [
      id,
    ])
    return row ?? null
  }

  async questions(interviewId: string): Promise<Array<{ id: string; position: number; text: string }>> {
    return this.db.query(`select id, position, text from questions where interview_id = $1 order by position`, [
      interviewId,
    ])
  }

  async view(interview: InterviewRow): Promise<InterviewView> {
    const questions = await this.questions(interview.id)
    return {
      id: interview.id,
      role: interview.role,
      company: interview.company,
      startedBy: interview.started_by,
      questions: questions.map((question) => ({
        id: question.id,
        position: question.position,
        prompt: this.links.signText(question.text),
      })),
    }
  }

  async takes(responseId: string): Promise<{ answers: TakeView[]; resigns: AnswerState['resigns'] }> {
    const takes = await this.db.query<TakeRow>(`select * from takes where response_id = $1 order by created_at`, [
      responseId,
    ])
    const sentences = await this.db.query<SentenceRow>(
      `select s.* from sentences s join takes t on t.id = s.take_id
        where t.response_id = $1 order by s.take_id, s.position`,
      [responseId],
    )
    return {
      answers: takes
        .filter((take) => !take.sentence_id)
        .map((take) => ({
          id: take.id,
          questionId: take.question_id,
          status: take.status,
          errorCode: take.error_code,
          videoUrl: this.mediaUrl(take.media_id),
          durationSeconds: Number(take.duration_seconds),
          isSample: take.is_sample,
          sentences: sentences
            .filter((sentence) => sentence.take_id === take.id)
            .map((sentence) => ({
              id: sentence.id,
              position: sentence.position,
              start: Number(sentence.start_seconds),
              end: Number(sentence.end_seconds),
              english: this.links.signText(sentence.text),
              firstRead: sentence.source === 'signed' ? null : sentence.first_read,
              source: sentence.source,
              approved: sentence.approved,
            })),
        })),
      resigns: takes
        .filter((take) => take.sentence_id)
        .map((take) => ({
          id: take.id,
          sentenceId: take.sentence_id!,
          status: take.status,
          errorCode: take.error_code,
          text: take.result_text,
        })),
    }
  }

  async answerState(response: ResponseRow, samples: Record<string, boolean>): Promise<AnswerState> {
    const interview = (await this.interview(response.interview_id))!
    const { answers, resigns } = await this.takes(response.id)
    return {
      interview: await this.view(interview),
      candidateName: response.candidate_name,
      spelledWords: response.spelled_words,
      voice: response.voice,
      shareCorrections: response.share_corrections,
      submittedAt: response.submitted_at?.toISOString() ?? null,
      deletesOn: response.delete_after.toISOString(),
      takes: answers,
      resigns,
      replies: await this.replies(response.id),
      samples,
      reviewPath: response.submitted_at ? `/r/${this.links.token('shared', response.id)}` : null,
    }
  }

  async reviewState(response: ResponseRow, access: 'team' | 'shared', isSample: boolean): Promise<ReviewState> {
    const interview = (await this.interview(response.interview_id))!
    return {
      interview: await this.view(interview),
      candidateName: response.candidate_name,
      voice: response.voice,
      submittedAt: response.submitted_at!.toISOString(),
      deletesOn: response.delete_after.toISOString(),
      isSample,
      access,
      canReply: !isSample && (access === 'team' || interview.started_by === 'candidate'),
      takes: (await this.takes(response.id)).answers,
      scores: access === 'team' ? await this.scores(response.id) : [],
      replies: await this.replies(response.id),
    }
  }

  async manageState(interview: InterviewRow): Promise<ManageState> {
    const rows = await this.db.query<{
      id: string
      candidate_name: string
      submitted_at: Date | null
      scored: number
      average: number | null
    }>(
      `select r.id, r.candidate_name, r.submitted_at,
              count(s.score)::int as scored, avg(s.score)::float as average
         from responses r left join scores s on s.response_id = r.id
        where r.interview_id = $1 and r.delete_after > now()
        group by r.id order by r.submitted_at desc nulls last`,
      [interview.id],
    )
    return {
      interview: await this.view(interview),
      invitePath: `/i/${this.links.token('invite', interview.id)}`,
      createdAt: interview.created_at.toISOString(),
      inProgress: rows.filter((row) => !row.submitted_at).length,
      responses: rows
        .filter((row) => row.submitted_at)
        .map((row) => ({
          id: row.id,
          candidateName: row.candidate_name,
          submittedAt: row.submitted_at!.toISOString(),
          reviewPath: `/r/${this.links.token('review', row.id)}`,
          scored: row.scored,
          average: row.average,
        })),
    }
  }

  async updateResponse(
    id: string,
    changes: { voice?: VoiceChoice; spelledWords?: string; shareCorrections?: boolean },
  ): Promise<void> {
    await this.db.query(
      `update responses set voice = coalesce($2, voice), spelled_words = coalesce($3, spelled_words),
              share_corrections = coalesce($4, share_corrections)
        where id = $1`,
      [id, changes.voice ?? null, changes.spelledWords ?? null, changes.shareCorrections ?? null],
    )
  }

  async sentence(responseId: string, sentenceId: string): Promise<(SentenceRow & { question_id: string }) | null> {
    const [row] = await this.db.query<SentenceRow & { question_id: string }>(
      `select s.*, t.question_id from sentences s join takes t on t.id = s.take_id
        where s.id = $1 and t.response_id = $2`,
      [sentenceId, responseId],
    )
    return row ?? null
  }

  async approve(sentenceId: string, approved: boolean): Promise<void> {
    await this.db.query(`update sentences set approved = $2 where id = $1`, [sentenceId, approved])
  }

  /** New words always go back to unapproved: changing a sentence and agreeing to it are two decisions. */
  async rewrite(sentenceId: string, text: string, source: SentenceSource): Promise<void> {
    await this.db.query(`update sentences set text = $2, source = $3, approved = false where id = $1`, [
      sentenceId,
      text,
      source,
    ])
  }

  async approveTake(responseId: string, takeId: string): Promise<void> {
    await this.db.query(
      `update sentences set approved = true
        where take_id = (select id from takes where id = $1 and response_id = $2)`,
      [takeId, responseId],
    )
  }

  /** Every question needs a finished answer, and every sentence needs the signer's approval. */
  async whatIsMissing(response: ResponseRow): Promise<string | null> {
    const questions = await this.questions(response.interview_id)
    const { answers } = await this.takes(response.id)
    for (const question of questions) {
      const take = answers.find((answer) => answer.questionId === question.id)
      if (!take || take.status !== 'ready') return `Question ${question.position + 1} still needs an answer.`
      if (take.sentences.length === 0) return `Question ${question.position + 1} has no English yet.`
      if (take.sentences.some((sentence) => !sentence.approved))
        return `Question ${question.position + 1} has a sentence you have not approved.`
    }
    return null
  }

  async submit(id: string): Promise<void> {
    await this.db.query(`update responses set submitted_at = now() where id = $1 and submitted_at is null`, [id])
  }

  async scores(responseId: string): Promise<ScoreView[]> {
    const rows = await this.db.query<{ question_id: string; score: number | null; note: string }>(
      `select question_id, score, note from scores where response_id = $1`,
      [responseId],
    )
    return rows.map((row) => ({ questionId: row.question_id, score: row.score, note: row.note }))
  }

  async saveScore(responseId: string, input: ScoreView): Promise<void> {
    await this.db.query(
      `insert into scores (response_id, question_id, score, note) values ($1, $2, $3, $4)
       on conflict (response_id, question_id) do update set score = excluded.score, note = excluded.note`,
      [responseId, input.questionId, input.score, input.note],
    )
  }

  async replies(responseId: string): Promise<ReplyView[]> {
    const rows = await this.db.query<{ id: string; kind: ReplyKind; text: string; created_at: Date }>(
      `select * from replies where response_id = $1 order by created_at`,
      [responseId],
    )
    return rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      message: this.links.signText(row.text),
      createdAt: row.created_at.toISOString(),
    }))
  }

  async addReply(responseId: string, kind: ReplyKind, text: string): Promise<void> {
    await this.db.query(`insert into replies (id, response_id, kind, text) values ($1, $2, $3, $4)`, [
      newId(),
      responseId,
      kind,
      text,
    ])
  }

  async expired(): Promise<string[]> {
    const rows = await this.db.query<{ id: string }>(
      `select r.id from responses r join interviews i on i.id = r.interview_id
        where r.delete_after <= now()`,
    )
    return rows.map((row) => row.id)
  }

  mediaUrl(mediaId: string | null): string | null {
    return mediaId ? `/media/${this.links.token('media', mediaId)}` : null
  }
}
