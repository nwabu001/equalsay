/** Starts everything for local work. --practice also starts the stand-in for the Sign-Speak API. */
import { spawn } from 'node:child_process'

const practice = process.argv.includes('--practice')
const env = practice
  ? {
      ...process.env,
      SIGN_SPEAK_API_KEY: 's8k_sk_practice',
      SIGN_SPEAK_BASE_URL: 'http://localhost:8788/v1',
      DATA_DIR: '.data/practice',
    }
  : process.env

const TSX = 'node_modules/tsx/dist/cli.mjs'
const VITE = 'node_modules/vite/bin/vite.js'
const commands = [...(practice ? [[TSX, 'test/mock/serve.ts']] : []), [TSX, 'watch', 'server/index.ts'], [VITE]]
// Run through Node itself, with no shell, so it starts and stops the same way on Windows, Mac and Linux.
// They get no keyboard input: on Windows, sharing one input pipe between them can freeze both at the start.
const children = commands.map((args) => spawn(process.execPath, args, { stdio: ['ignore', 'inherit', 'inherit'], env }))
const stop = () => children.forEach((child) => child.kill())
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
for (const child of children) child.on('exit', (code) => code && (stop(), process.exit(code)))
