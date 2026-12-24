/**
 * Runs background work while there is some, and sleeps when there is none.
 * Nothing polls an idle database, so a free hosted Postgres can go to sleep too.
 */
export class Runner {
  private running = false
  private woken = false
  private stopped = false
  private finished: Promise<void> = Promise.resolve()

  constructor(
    private readonly step: () => Promise<{ busy: boolean }>,
    private readonly intervalMs: number,
  ) {}

  wake(): void {
    this.woken = true
    if (this.running || this.stopped) return
    this.running = true
    this.finished = this.loop()
  }

  async stop(): Promise<void> {
    this.stopped = true
    await this.finished
  }

  private async loop(): Promise<void> {
    while (!this.stopped) {
      this.woken = false
      let busy = true
      try {
        busy = (await this.step()).busy
      } catch (error) {
        console.error('background work failed, trying again:', error instanceof Error ? error.message : error)
      }
      if (!busy && !this.woken) break
      await new Promise((resolve) => setTimeout(resolve, this.intervalMs))
    }
    this.running = false
  }
}

/** Runs at most `limit` tasks at a time. */
export async function inBatches<T>(items: T[], limit: number, task: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items]
  await Promise.all(
    Array.from({ length: Math.min(limit, queue.length) }, async () => {
      for (let item = queue.shift(); item !== undefined; item = queue.shift()) await task(item)
    }),
  )
}

/** Seconds to wait before try number `attempts + 1`. */
export const backoffSeconds = (attempts: number): number => Math.min(30, 2 ** attempts)
