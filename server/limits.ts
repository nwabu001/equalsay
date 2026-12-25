import type { Context, MiddlewareHandler } from 'hono'

/** A fixed-window counter per visitor. Enough to stop one person using up everybody's credit. */
export function hourlyLimit(max: number, now: () => number = Date.now): MiddlewareHandler {
  const seen = new Map<string, { count: number; resetAt: number }>()
  return async (c, next) => {
    const time = now()
    const visitor = visitorKey(c)
    let entry = seen.get(visitor)
    if (!entry || entry.resetAt <= time) {
      if (seen.size > 5000) for (const [key, value] of seen) if (value.resetAt <= time) seen.delete(key)
      entry = { count: 0, resetAt: time + 3_600_000 }
      seen.set(visitor, entry)
    }
    entry.count += 1
    if (entry.count > max) {
      c.header('Retry-After', String(Math.ceil((entry.resetAt - time) / 1000)))
      return c.json(
        { error: { code: 'too_many_requests', message: 'You have done a lot this hour. Please try again later.' } },
        429,
      )
    }
    return next()
  }
}

function visitorKey(c: Context): string {
  // Our Cloudflare front door (deploy/pages) names the visitor. A made-up value only escapes this limit:
  // the daily limit in budget.ts still holds.
  const named = c.req.header('x-visitor-address')?.trim().slice(0, 64)
  const forwarded = c.req.header('x-forwarded-for')?.split(',')[0]?.trim()
  const socket = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming?.socket
  return named || forwarded || socket?.remoteAddress || 'local'
}
