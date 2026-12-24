import { afterAll, beforeAll, expect, it } from 'vitest'
import { capture, type OpenApp, openApp } from './launch.ts'
import { startAsCandidate } from './steps.ts'

let app: OpenApp
beforeAll(async () => {
  app = await openApp({ camera: 'camera-rest.mjpeg' })
})
afterAll(() => app.close())

const begin = async () => {
  const page = await app.page()
  await startAsCandidate(page, app.origin)
  await page.getByRole('button', { name: 'Turn on camera' }).click()
  await page.getByRole('button', { name: 'Start signing' }).waitFor()
  return page
}

it('stops by itself when the signer rests, with a warning first', async () => {
  const page = await begin()
  await page.getByRole('button', { name: 'Start signing' }).click()
  await page.getByText(/^Finished\? Stopping in/).waitFor({ timeout: 25_000 })
  await capture(page, 'laptop-stopping')
  await page.getByRole('button', { name: 'Use this' }).waitFor({ timeout: 25_000 })
})

it('keeps recording through a rest when the signer turned that off', async () => {
  const page = await begin()
  await page.getByLabel('Stop by itself when my hands rest').uncheck()
  await page.getByRole('button', { name: 'Start signing' }).click()
  await page.getByText(/^Recording 0:1[5-9]/).waitFor({ timeout: 25_000 })
  expect(await page.getByRole('button', { name: 'Finish' }).isVisible()).toBe(true)
})
