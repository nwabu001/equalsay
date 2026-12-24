import type { Page } from 'playwright-core'

/** The things a person does, in one place, so each test reads like the story it checks. */
export async function startAsCandidate(page: Page, origin: string): Promise<void> {
  await page.goto(`${origin}/start/candidate`)
  await page.getByLabel('Job', { exact: true }).fill('Warehouse lead')
  await page.getByLabel('Company').fill('Harbor Goods')
  await page.getByLabel('Your name').fill('Nia Cole')
  await page.getByLabel('Question 1').fill('1. Tell us about your last job.\n2. What are you proud of?')
  await page.getByRole('button', { name: 'Go to the first question' }).click()
  await page.getByRole('heading', { name: 'Tell us about your last job.' }).waitFor()
}

export async function sign(page: Page, forMs = 1500): Promise<void> {
  await page.getByRole('button', { name: 'Turn on camera' }).click()
  await page.getByRole('button', { name: /Start signing|Sign this sentence/ }).click()
  await page.getByText(/^Recording 0:/).waitFor()
  await page.waitForTimeout(forMs)
  await page.getByRole('button', { name: 'Finish' }).click()
}

export async function useRecording(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Use this' }).click()
}

export async function approveAll(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Approve all' }).click()
  await page.getByText('Every sentence is approved.').waitFor()
}
