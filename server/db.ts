import { mkdirSync } from 'node:fs'
import path from 'node:path'

/**
 * One SQL dialect, two homes. With DATABASE_URL set, data lives in any Postgres.
 * Without it, an embedded Postgres (PGlite) keeps data in DATA_DIR, so the app
 * runs with no setup on a laptop and in tests.
 */
export interface Database {
  query<Row = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<Row[]>
  close(): Promise<void>
}

const SCHEMA = [
  `create table if not exists settings (key text primary key, value text not null)`,
  `create table if not exists interviews (
    id text primary key,
    role text not null,
    company text not null,
    started_by text not null,
    is_sample boolean not null default false,
    created_at timestamptz not null default now()
  )`,
  `create table if not exists questions (
    id text primary key,
    interview_id text not null references interviews(id) on delete cascade,
    position int not null,
    text text not null
  )`,
  `create index if not exists questions_interview on questions(interview_id)`,
  `create table if not exists responses (
    id text primary key,
    interview_id text not null references interviews(id) on delete cascade,
    candidate_name text not null,
    spelled_words text not null default '',
    voice text not null default 'default-female',
    share_corrections boolean not null default false,
    submitted_at timestamptz,
    created_at timestamptz not null default now(),
    delete_after timestamptz not null
  )`,
  `create index if not exists responses_interview on responses(interview_id)`,
  `create table if not exists media (
    id text primary key,
    mime text not null,
    bytes bytea not null,
    size int not null,
    created_at timestamptz not null default now()
  )`,
  `create table if not exists takes (
    id text primary key,
    response_id text not null references responses(id) on delete cascade,
    question_id text not null references questions(id) on delete cascade,
    sentence_id text,
    media_id text,
    status text not null,
    error_code text,
    file_id text,
    job_id text,
    attempts int not null default 0,
    next_try_at timestamptz not null default now(),
    duration_seconds real not null default 0,
    is_sample boolean not null default false,
    result_text text,
    result_segment_id text,
    created_at timestamptz not null default now()
  )`,
  `create index if not exists takes_response on takes(response_id)`,
  `create index if not exists takes_open on takes(status) where status in ('queued','uploading','translating')`,
  `create table if not exists sentences (
    id text primary key,
    take_id text not null references takes(id) on delete cascade,
    position int not null,
    start_seconds real not null,
    end_seconds real not null,
    text text not null,
    first_read text not null,
    source text not null default 'signed',
    approved boolean not null default false,
    segment_id text
  )`,
  `create index if not exists sentences_take on sentences(take_id)`,
  `create table if not exists asl_videos (
    key text primary key,
    text text not null,
    avatar text not null,
    status text not null,
    error_code text,
    job_id text,
    media_id text,
    attempts int not null default 0,
    next_try_at timestamptz not null default now(),
    last_used_at timestamptz not null default now()
  )`,
  `create table if not exists voiceovers (
    take_id text not null references takes(id) on delete cascade,
    key text not null,
    media_id text not null,
    primary key (take_id, key)
  )`,
  `create table if not exists scores (
    response_id text not null references responses(id) on delete cascade,
    question_id text not null references questions(id) on delete cascade,
    score int,
    note text not null default '',
    primary key (response_id, question_id)
  )`,
  `create table if not exists replies (
    id text primary key,
    response_id text not null references responses(id) on delete cascade,
    kind text not null,
    text text not null,
    created_at timestamptz not null default now()
  )`,
  `create table if not exists api_usage (day text primary key, seconds real not null default 0)`,
]

export async function openDatabase(options: { url?: string; dataDir?: string }): Promise<Database> {
  const db = options.url ? await openPostgres(options.url) : await openEmbedded(options.dataDir)
  for (const statement of SCHEMA) await db.query(statement)
  return db
}

async function openPostgres(url: string): Promise<Database> {
  const { default: pg } = await import('pg')
  const pool = new pg.Pool({ connectionString: url, max: 8, connectionTimeoutMillis: 10_000 })
  // Hosted databases close idle connections. The pool opens a new one, so this must not crash the app.
  pool.on('error', (error) => console.warn('database connection closed:', error.message))
  return {
    query: async <Row>(sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as Row[],
    close: () => pool.end(),
  }
}

async function openEmbedded(dataDir?: string): Promise<Database> {
  const { PGlite } = await import('@electric-sql/pglite')
  const location = dataDir ? path.resolve(dataDir, 'db') : undefined
  if (location) mkdirSync(path.dirname(location), { recursive: true })
  const lite = await PGlite.create(location)
  return {
    query: async <Row>(sql: string, params: unknown[] = []) => (await lite.query<Row>(sql, params)).rows,
    close: () => lite.close(),
  }
}
