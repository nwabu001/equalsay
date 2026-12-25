import { afterAll, beforeAll, expect, it } from 'vitest'
import { capture, type OpenApp, openApp, LAPTOP, PHONE } from './launch.ts'
import { approveAll } from './steps.ts'

let app: OpenApp
beforeAll(async () => {
  app = await openApp({ sample: true })
})
afterAll(() => app.close())

it('runs the whole loop: set up, invite, answer, score, reply in ASL', async () => {
  const team = await app.page()
  await team.goto(`${app.origin}/start/employer`)
  await team.getByLabel('Job', { exact: true }).fill('Barista')
  await team.getByLabel('Company').fill('Corner Coffee')
  await team.getByRole('button', { name: 'Remove question 3' }).click()
  await capture(team, 'laptop-set-up')
  await team.getByRole('button', { name: 'Create the interview' }).click()
  const invite = await team.getByLabel('Send this link to candidates').inputValue()
  await team.getByText('No finished interviews yet.').waitFor()
  await capture(team, 'laptop-manage-empty')

  const candidate = await app.page(PHONE)
  await candidate.goto(invite)
  await candidate.getByLabel('Your name').fill('Leo Park')
  await candidate.getByText('Lower voice').click()
  await capture(candidate, 'phone-invite')
  await candidate.getByRole('button', { name: 'Start' }).click()
  for (const next of ['Next question', 'Look it over and send']) {
    await candidate.getByRole('button', { name: 'Use a sample answer' }).click()
    await candidate.getByRole('heading', { name: 'Does the English say what you signed?' }).waitFor()
    await approveAll(candidate)
    await candidate.getByRole('button', { name: next }).click()
  }
  await candidate.getByRole('button', { name: 'Send to Corner Coffee' }).click()
  await candidate.getByRole('heading', { name: 'Sent to Corner Coffee' }).waitFor()

  await team.getByRole('button', { name: 'Refresh' }).click()
  await team.getByText('Not scored').waitFor()
  await capture(team, 'laptop-manage')
  await team.getByRole('link', { name: /Leo Park/ }).click()
  const voice = team.getByRole('button', { name: 'Voice' })
  await voice.click()
  await team.getByRole('button', { name: 'Play' }).click()
  await expect
    .poll(() =>
      team
        .locator('audio')
        .evaluate((audio: HTMLAudioElement) => !audio.paused && !audio.muted && audio.currentTime > 0.2),
    )
    .toBe(true)
  const apart = await team.evaluate(() =>
    Math.abs(
      document.querySelector('audio')!.currentTime -
        document.querySelector<HTMLVideoElement>('.check-video video')!.currentTime,
    ),
  )
  expect(apart).toBeLessThan(0.5)
  await team.getByRole('button', { name: 'Pause' }).click()

  await team.getByText('3. Clear example').click()
  await team.getByText('Saved. The candidate does not see scores or notes.').waitFor()
  await team.getByLabel('Notes for your team').fill('Good detail on returns.')
  await team.getByRole('button', { name: 'Invite to the next step' }).click()
  await capture(team, 'laptop-team-review')
  await team.getByRole('button', { name: 'Send reply' }).click()
  await team
    .getByText(/^Sent .* 20/)
    .last()
    .waitFor()
  await team.reload()
  expect(await team.getByLabel('Notes for your team').inputValue()).toBe('Good detail on returns.')

  await candidate.getByRole('button', { name: 'Check for a reply' }).click()
  await candidate.getByRole('heading', { name: 'Message from Corner Coffee' }).waitFor()
  await candidate.locator('.reply video').waitFor()
  await capture(candidate, 'phone-reply')
})

it('opens the finished sample from the start page', async () => {
  const page = await app.page()
  await page.goto(app.origin)
  await page.getByRole('button', { name: 'See a finished interview' }).click()
  await page.getByRole('heading', { name: 'Sample candidate', exact: true }).waitFor()
  await page.getByText('4. Strong example').click()
  await page.getByText('Scores and notes stay in this browser.').waitFor()
  await capture(page, 'laptop-sample-review')
})

it.each([
  ['laptop', LAPTOP],
  ['phone', PHONE],
])('does not jump while it loads on a %s', async (device, size) => {
  const { sampleReviewPath } = (await (await fetch(`${app.origin}/api/config`)).json()) as { sampleReviewPath: string }
  for (const [address, arrived] of [
    ['/', '.hero-check'],
    [sampleReviewPath, '.review-answer'],
  ] as const) {
    const page = await app.page(size)
    // Slow answers from the server, so there is time to see the loading screen.
    await page.route(/\/api\/(config|review)/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 400))
      const answer = await route.fetch()
      // The practice bar is not on the real site.
      const text = (await answer.body()).toString().replace('"api":"practice"', '"api":"live"')
      await route.fulfill({ response: answer, body: text })
    })
    await page.goto(app.origin + address)
    await page.locator('.hero-sample.still, .working').first().waitFor()
    await page.locator(arrived).waitFor()
    await page.waitForTimeout(500)
    const jumps = await page.evaluate(
      () =>
        new Promise<{ size: number; moved: string[] }[]>((resolve) => {
          type Shift = PerformanceEntry & { value: number; sources: { node: Node | null }[] }
          new PerformanceObserver((list) =>
            resolve(
              (list.getEntries() as Shift[]).map((shift) => ({
                size: shift.value,
                moved: shift.sources.map(({ node }) =>
                  node instanceof Element ? node.outerHTML.slice(0, 80) : 'text',
                ),
              })),
            ),
          ).observe({ type: 'layout-shift', buffered: true })
          setTimeout(() => resolve([]), 500)
        }),
    )
    const total = jumps.reduce((sum, jump) => sum + jump.size, 0)
    expect(total, `${address} on a ${device}: ${JSON.stringify(jumps)}`).toBeLessThan(0.05)
  }
})

it('explains itself in ASL in a corner panel that closes with Escape', async () => {
  const page = await app.page(PHONE)
  await page.goto(app.origin)
  const open = page.getByRole('button', { name: 'What EqualSay is: watch in ASL' })
  await open.click()
  await page.locator('.asl-panel video').waitFor()
  await capture(page, 'phone-asl-panel')
  await page.keyboard.press('Escape')
  await expect.poll(() => page.locator('.asl-panel').count()).toBe(0)
  expect(await open.evaluate((button) => button === document.activeElement)).toBe(true)
})

it('raised no browser errors', () => expect(app.complaints).toEqual([]))
