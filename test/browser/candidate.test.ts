import { afterAll, beforeAll, expect, it } from 'vitest'
import { capture, type OpenApp, openApp } from './launch.ts'
import { approveAll, sign, startAsCandidate, useRecording } from './steps.ts'

let app: OpenApp
beforeAll(async () => {
  app = await openApp()
})
afterAll(() => app.close())

it('shows English while the person signs', async () => {
  const page = await app.page()
  await startAsCandidate(page, app.origin)
  await page.getByRole('button', { name: 'Turn on camera' }).click()
  await page.getByText('English will show here while you sign.').waitFor()
  await page.getByRole('button', { name: 'Start signing' }).click()
  await page.getByText(/I worked in a warehouse for four/).waitFor()
  await capture(page, 'laptop-live')
  await page.getByRole('button', { name: 'Finish' }).click()
})

it('keeps drafts: closing the page and opening the private link carries on', async () => {
  const page = await app.page()
  await startAsCandidate(page, app.origin)
  await sign(page)
  await useRecording(page)
  await page.getByText('3 of 3 to check').waitFor()
  await approveAll(page)
  await page.reload()
  await page.getByRole('heading', { name: 'What are you proud of?' }).waitFor()
  await page.getByRole('button', { name: 'Question 1, approved' }).waitFor()
})

it('lets the candidate delete everything', async () => {
  const page = await app.page()
  await startAsCandidate(page, app.origin)
  const address = page.url()
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await page.getByText('Approve every answer first.').waitFor()
  await page.getByRole('button', { name: 'Delete my answers' }).click()
  await page.getByRole('button', { name: 'Delete everything' }).click()
  await page.getByText('Your videos and answers are deleted.').waitFor()
  await capture(page, 'laptop-deleted')
  await page.goto(address)
  await page.getByRole('heading', { name: 'We could not open this link' }).waitFor()
  await capture(page, 'laptop-link-gone')
})

it('raised no browser errors, apart from the deleted link we opened on purpose', () =>
  expect(app.complaints.filter((complaint) => !complaint.includes('404'))).toEqual([]))
