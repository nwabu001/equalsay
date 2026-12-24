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

const commands = [...(practice ? [['tsx', 'test/mock/serve.ts']] : []), ['tsx', 'watch', 'server/index.ts'], ['vite']]
const children = commands.map(([bin, ...args]) =>
  spawn(`node_modules/.bin/${bin}`, args, { stdio: 'inherit', env, shell: process.platform === 'win32' }),
)
const stop = () => children.forEach((child) => child.kill())
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
for (const child of children) child.on('exit', (code) => code && (stop(), process.exit(code)))
