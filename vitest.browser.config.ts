import { defineConfig } from 'vitest/config'

/** Real-browser tests. They need `npm run build` first. */
export default defineConfig({
  test: { include: ['test/browser/**/*.test.ts'], testTimeout: 60_000, hookTimeout: 40_000, maxWorkers: 2 },
})
