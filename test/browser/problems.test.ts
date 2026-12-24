import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { capture, type OpenApp, openApp, PHONE } from './launch.ts'
import { sign, startAsCandidate, useRecording } from './steps.ts'

let app: OpenApp
beforeAll(async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  app = await openApp()
})
afterAll(() => app.close())

it('explains a blocked camera', async () => {
  const page = await app.page(PHONE)
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('no', 'NotAllowedError'))
  })
  await startAsCandidate(page, app.origin)
  await page.getByRole('button', { name: 'Turn on camera' }).click()
  await page.getByText('The camera is blocked.').waitFor()
  await capture(page, 'phone-camera-blocked')
})

it('keeps the recording when the connection drops, so nothing has to be signed twice', async () => {
  const page = await app.page()
  await startAsCandidate(page, app.origin)
  await sign(page)
  await page.context().setOffline(true)
  await useRecording(page)
  await page.getByText('You seem to be offline.').waitFor()
  await capture(page, 'laptop-offline')
  await page.context().setOffline(false)
  await useRecording(page)
  await page.getByText('3 of 3 to check').waitFor()
})

it('carries on when the live preview fails', async () => {
  app.service.mock.fail('POST /realtime/client_secrets', 403, 'realtime_disabled')
  const page = await app.page()
  await startAsCandidate(page, app.origin)
  await page.getByRole('button', { name: 'Turn on camera' }).click()
  await page.getByText('The live preview is not available.').waitFor()
  await page.getByRole('button', { name: 'Start signing' }).click()
  await page.getByText(/^Recording 0:0[1-9]/).waitFor()
  await page.getByRole('button', { name: 'Finish' }).click()
  await useRecording(page)
  await page.getByText('3 of 3 to check').waitFor()
})

it('says what to do when no signing was seen, and when credit runs out', async () => {
  app.service.mock.nextReadings.push([])
  const page = await app.page(PHONE)
  await startAsCandidate(page, app.origin)
  await sign(page)
  await useRecording(page)
  await page.getByText('We did not see any signing in this video.').waitFor()
  await capture(page, 'phone-no-signing')
  await page.getByRole('button', { name: 'Sign my answer again' }).click()

  app.service.mock.fail('POST /sign/translations', 402, 'insufficient_credits')
  await sign(page)
  await useRecording(page)
  await page.getByText('The signing service is out of credit.').waitFor()
  await page.getByRole('button', { name: 'Try again' }).click()
  await page.getByText('3 of 3 to check').waitFor()
})

it('falls back to English when an ASL video cannot be made, and can try again', async () => {
  app.service.mock.fail('POST /sign/generations', 402, 'insufficient_credits')
  const page = await app.page()
  await page.goto(`${app.origin}/start/candidate`)
  await page.getByLabel('Job', { exact: true }).fill('Cook')
  await page.getByLabel('Company').fill('Diner')
  await page.getByLabel('Your name').fill('Ana')
  await page.getByLabel('Question 1').fill('What do you like to cook?')
  await page.getByRole('button', { name: 'Go to the first question' }).click()
  await page.getByText('The ASL video is not available right now.').waitFor()
  await capture(page, 'laptop-asl-failed')
  await page.getByRole('button', { name: 'Try again' }).click()
  await page.locator('.signed-screen video').waitFor()
})

it('shows a clear page for a wrong address', async () => {
  const page = await app.page(PHONE)
  await page.goto(`${app.origin}/nowhere`)
  await page.getByRole('heading', { name: 'There is no page here' }).waitFor()
  await capture(page, 'phone-not-found')
  expect((await fetch(`${app.origin}/missing.png`)).status).toBe(404)
})
