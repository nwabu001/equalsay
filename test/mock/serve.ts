import { serve } from '@hono/node-server'
import { realtimeAnswerer } from './realtime.ts'
import { MockSignSpeak } from './signSpeak.ts'

const port = Number(process.env.MOCK_PORT ?? 8788)
const mock = new MockSignSpeak({ origin: () => `http://localhost:${port}` })
mock.answerCall = realtimeAnswerer().answer
serve({ fetch: mock.app.fetch, port }, () => console.log(`Practice Sign-Speak API on http://localhost:${port}/v1`))
