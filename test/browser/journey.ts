import { afterAll, beforeAll, expect, it } from 'vitest'
import { RESIGN_LINE } from '../mock/signSpeak.ts'
import { capture, type OpenApp, openApp } from './launch.ts'
import { approveAll, sign, startAsCandidate, useRecording } from './steps.ts'

/** The full candidate story, run once per screen size. Each size has its own file so they run side by side. */
export function candidateJourney(device: string, size: { width: number; height: number }): void {
  let app: OpenApp
  beforeAll(async () => {
    app = await openApp()
  })
  afterAll(() => app.close())

  it('signs, checks, fixes one sentence by signing it again, and gets a link', async () => {
    const page = await app.page(size)
    await startAsCandidate(page, app.origin)
    await page.locator('.signed-screen video').waitFor()
    await capture(page, `${device}-question`)

    await sign(page, 2500)
    await page.getByRole('button', { name: 'Use this' }).waitFor()
    await capture(page, `${device}-watch-back`)
    await useRecording(page)
    await page.getByText('3 of 3 to check').waitFor()

    // The recording has a real length, so jumping to one sentence works.
    const answer = page.locator('.check-video video')
    await expect.poll(() => answer.evaluate((video: HTMLVideoElement) => video.duration)).toBeGreaterThan(1.5)

    const wrong = page.locator('.sentence').nth(1)
    await wrong.getByRole('button', { name: 'English in ASL' }).click()
    await wrong.locator('.read-back video').waitFor()
    await capture(page, `${device}-check`)

    app.service.mock.nextReadings.push([RESIGN_LINE])
    await wrong.getByRole('button', { name: 'Fix' }).click()
    await wrong.getByRole('button', { name: 'Sign it again' }).click()
    await sign(page)
    await capture(page, `${device}-sign-again`)
    await useRecording(page)
    await wrong.getByRole('button', { name: 'Use this sentence' }).click()
    await wrong.getByText('First read as:').waitFor()
    expect(await wrong.locator('.english').innerText()).toBe(RESIGN_LINE)
    await approveAll(page)

    await page.getByRole('button', { name: 'Next question' }).click()
    expect(
      await page.getByRole('heading', { level: 1 }).evaluate((heading) => heading === document.activeElement),
    ).toBe(true)
    await sign(page)
    await useRecording(page)
    await page.getByText('3 of 3 to check').waitFor()
    await approveAll(page)
    await page.getByRole('button', { name: 'Look it over and send' }).click()
    await capture(page, `${device}-send`)
    await page.getByRole('button', { name: 'Finish and get my link' }).click()

    const link = await page.getByLabel('Link for the hiring team').inputValue()
    await page.getByText('A note you can send with it').click()
    await capture(page, `${device}-sent`)

    const recruiter = await app.page(size)
    await recruiter.goto(link)
    await recruiter.getByRole('heading', { name: 'Nia Cole', exact: true }).waitFor()
    await recruiter.getByText('Signed again by the candidate').waitFor()
    await recruiter.getByRole('button', { name: 'Voice' }).waitFor()
    await capture(recruiter, `${device}-review-shared`)
  })

  it('raised no browser errors', () => expect(app.complaints).toEqual([]))
}
