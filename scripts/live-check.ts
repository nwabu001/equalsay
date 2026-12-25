/**
 * Walks the demo path on a running site in a real browser, three times, and times it.
 * Uses the sample answers, so it needs no camera. Each run costs a little API credit.
 *   npm run live-check -- https://your-site.example [runs]
 */
import { mkdirSync } from 'node:fs'
import type { Page } from 'playwright-core'
import { launchBrowser } from './browser.ts'

const origin = process.argv[2]?.replace(/\/$/, '')
const runs = Number(process.argv[3] ?? 3)
if (!origin) {
  console.log('Give the address to check: npm run live-check -- https://your-site.example')
  process.exit(1)
}
const pictures = 'test-output/live'
mkdirSync(pictures, { recursive: true })

const browser = await launchBrowser()
const complaints: string[] = []

async function open(width: number, height: number): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width, height } })).newPage()
  page.setDefaultTimeout(180_000)
  page.on('pageerror', (error) => complaints.push(String(error)))
  page.on('console', (message) => message.type() === 'error' && complaints.push(message.text()))
  return page
}

/** Takes a picture once the first video on the page shows something. */
async function picture(page: Page, name: string): Promise<void> {
  await page.waitForFunction(() => (document.querySelector('video')?.readyState ?? 0) >= 2)
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${pictures}/${name}.png`, fullPage: true })
}

async function demo(run: number): Promise<void> {
  const page = await open(1440, 900)
  const startedAt = Date.now()
  await page.goto(origin!)
  await page.getByRole('heading', { level: 1 }).waitFor()
  const load = Date.now() - startedAt
  await page.getByRole('button', { name: 'Try a sample interview' }).click()
  const reading: number[] = []
  for (const next of ['Next question', 'Next question', 'Look it over and send']) {
    await page.getByRole('button', { name: 'Use a sample answer' }).click()
    const sentAt = Date.now()
    await page.getByRole('heading', { name: 'Does the English say what you signed?' }).waitFor()
    reading.push((Date.now() - sentAt) / 1000)
    if (run === 1 && reading.length === 2) await picture(page, 'check')
    // "Approve all" shows when there is more than one sentence left.
    await page
      .getByRole('button', { name: /^Approve( all)?$/ })
      .first()
      .click()
    await page.getByText('Every sentence is approved.').waitFor()
    await page.getByRole('button', { name: next }).click()
  }
  await page.getByRole('button', { name: /^Send to/ }).click()
  await page.getByRole('link', { name: 'See what they see' }).click()
  await page.getByRole('button', { name: 'Voice' }).waitFor()
  if (run === 1) await picture(page, 'review')
  const total = ((Date.now() - startedAt) / 1000).toFixed(0)
  console.log(
    `run ${run}: first screen ${(load / 1000).toFixed(1)} s, reading ${reading.map((time) => `${time.toFixed(0)} s`).join(', ')}, whole path ${total} s`,
  )
  await page.close()
}

const config = (await (await fetch(`${origin}/api/config`)).json()) as { api: string; sampleReviewPath: string | null }
console.log(`Sign-Speak API: ${config.api}. Sample interview: ${config.sampleReviewPath ? 'ready' : 'not ready yet'}`)
if (!config.sampleReviewPath) {
  console.log('The sample is made on the first start and can take several minutes. Run this again when it is ready.')
  await browser.close()
  process.exit(1)
}
for (let run = 1; run <= runs; run += 1) await demo(run)
for (const [name, width, height] of [
  ['home-phone', 375, 760],
  ['home-laptop', 1440, 900],
] as const) {
  const page = await open(width, height)
  await page.goto(origin)
  await page.locator('.hero-check').waitFor()
  await picture(page, name)
}
console.log(complaints.length ? `Browser errors:\n${complaints.join('\n')}` : 'No browser errors.')
console.log(`Pictures are in ${pictures}`)
await browser.close()
process.exit(complaints.length ? 1 : 0)
