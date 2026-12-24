import type { Database } from './db.ts'

/** Keeps a day's API use under a limit the owner sets, so the credit lasts through judging. */
export class Budget {
  constructor(
    private readonly db: Database,
    private readonly dailySeconds: number,
  ) {}

  async hasRoom(seconds = 0): Promise<boolean> {
    const [row] = await this.db.query<{ seconds: number }>(`select seconds from api_usage where day = $1`, [today()])
    return Number(row?.seconds ?? 0) + seconds <= this.dailySeconds
  }

  async spend(seconds: number): Promise<void> {
    if (!(seconds > 0)) return
    await this.db.query(
      `insert into api_usage (day, seconds) values ($1, $2)
       on conflict (day) do update set seconds = api_usage.seconds + excluded.seconds`,
      [today(), seconds],
    )
  }
}

const today = () => new Date().toISOString().slice(0, 10)
