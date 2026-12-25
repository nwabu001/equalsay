/**
 * A second front door on Cloudflare Pages. Some mobile networks cannot reach onrender.com,
 * so this passes every request to the app there and sends the answer back unchanged.
 */
const APP = 'https://equalsay.onrender.com'

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    const headers = new Headers(request.headers)
    headers.set('X-Forwarded-Host', url.host)
    // The app limits how much each visitor can use. Without this, everyone here would count as one visitor.
    headers.set('X-Visitor-Address', request.headers.get('CF-Connecting-IP') ?? '')
    try {
      return await fetch(new URL(url.pathname + url.search, env.APP_URL ?? APP), {
        method: request.method,
        headers,
        body: request.body,
        redirect: 'manual',
      })
    } catch {
      return Response.json(
        { error: { code: 'unreachable', message: 'EqualSay is not answering. Please try again in a minute.' } },
        { status: 502 },
      )
    }
  },
}
