import { WorkflowEntrypoint } from 'cloudflare:workers'

/**
 * Render's free plan stops an app after 15 quiet minutes. This opens the health page every 10, so nobody waits for a start.
 * It is a Workflow because the account's cron triggers are all in use. Start it once:
 *   wrangler workflows trigger equalsay-keep-awake
 * Each run lasts about a day, then starts the next one. It ends by itself after the hackathon results.
 */
const HEALTH = 'https://equalsay.onrender.com/api/health'
const END = '2027-01-08T00:00:00Z'

export class KeepAwake extends WorkflowEntrypoint {
  async run(event, step) {
    const { visits = 144, wait = '10 minutes', end = END } = event.payload ?? {}
    for (let visit = 1; visit <= visits; visit++) {
      const now = await step.do(`visit ${visit}`, async () => {
        // A failed visit must not end the run: the next one tries again.
        const status = await fetch(HEALTH, { signal: AbortSignal.timeout(90_000) }).then(
          (response) => response.status,
          (error) => String(error),
        )
        return { status, at: new Date().toISOString() }
      })
      if (now.at >= end) return 'The hackathon is over.'
      await step.sleep(`wait ${visit}`, wait)
    }
    return step.do('start the next run', async () => {
      const next = await this.env.KEEP_AWAKE.create({ params: { visits, wait, end } })
      return next.id
    })
  }
}

export default {}
