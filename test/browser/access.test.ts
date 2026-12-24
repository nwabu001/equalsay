import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import type { Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { capture, LAPTOP, type OpenApp, openApp, PHONE } from './launch.ts'
import { startAsCandidate } from './steps.ts'

const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')

let app: OpenApp
beforeAll(async () => {
  app = await openApp({ sample: true })
})
afterAll(() => app.close())

async function problems(page: Page): Promise<string[]> {
  // The page's own security policy blocks injected script tags, so the checker is run directly.
  await page.evaluate(axe)
  return page.evaluate(async () => {
    const tool = (window as unknown as { axe: typeof import('axe-core') }).axe
    const { violations } = await tool.run(document, {
      runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'],
    })
    return violations.flatMap((rule) => rule.nodes.map((node) => `${rule.id}: ${node.target.join(' ')}`))
  })
}

describe.each([
  ['phone', PHONE],
  ['laptop', LAPTOP],
])('accessibility rules on a %s', (device, size) => {
  it('every screen passes', async () => {
    const page = await app.page(size)
    const check = async (name: string) => {
      await page.waitForTimeout(250) // Let colours settle after a press.
      await capture(page, `${device}-${name}`)
      expect(await problems(page), name).toEqual([])
    }
    await page.goto(app.origin)
    await page.locator('.hero-check').waitFor()
    await check('home')
    await page.goto(`${app.origin}/how`)
    await page.getByRole('heading', { name: 'Privacy' }).waitFor()
    await check('how')
    await page.goto(`${app.origin}/start/employer`)
    await page.getByText('Pick from questions').click()
    await check('employer-start')
    await page.goto(`${app.origin}/start/candidate`)
    await check('candidate-start')

    await startAsCandidate(page, app.origin)
    await page.locator('.signed-screen video').waitFor()
    await page.getByRole('button', { name: 'Turn on camera' }).click()
    await page.getByRole('button', { name: 'Start signing' }).waitFor()
    await check('camera-ready')

    await page.goto(app.origin)
    await page.getByRole('button', { name: 'Try a sample interview' }).click()
    await page.getByRole('button', { name: 'Use a sample answer' }).click()
    await page.getByRole('heading', { name: 'Does the English say what you signed?' }).waitFor()
    await page.locator('.sentence').first().getByRole('button', { name: 'Fix' }).click()
    await check('checking')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await check('sending')

    await page.goto(app.origin)
    await page.getByRole('button', { name: 'See a finished interview' }).click()
    await page.getByRole('button', { name: 'Voice' }).waitFor()
    await check('review')
  })
})

it('buttons and links are big enough to tap', async () => {
  const page = await app.page(PHONE)
  await page.goto(app.origin)
  await page.getByRole('button', { name: 'Try a sample interview' }).click()
  await page.getByRole('button', { name: 'Use a sample answer' }).click()
  await page.locator('.sentence').first().waitFor()
  const small = await page.evaluate(() =>
    [...document.querySelectorAll('button, .button, input[type="checkbox"]')]
      .map((element) => ({ name: element.textContent ?? '', box: element.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 0 && box.height < 43)
      .map(({ name, box }) => `${name} ${Math.round(box.height)}`),
  )
  expect(small).toEqual([])
})

it('the whole candidate path works from the keyboard', async () => {
  const page = await app.page()
  await page.goto(app.origin)
  const press = async (name: string | RegExp) => {
    const target = page.getByRole('button', { name }).first()
    await target.waitFor()
    for (let i = 0; i < 80; i += 1) {
      if (await target.evaluate((element) => element === document.activeElement)) break
      await page.keyboard.press('Tab')
    }
    expect(await target.evaluate((element) => element === document.activeElement), String(name)).toBe(true)
    await page.keyboard.press('Enter')
  }
  await press('Try a sample interview')
  for (const next of ['Next question', 'Next question', 'Look it over and send']) {
    await press('Use a sample answer')
    await page.getByRole('heading', { name: 'Does the English say what you signed?' }).waitFor()
    await press('Approve all')
    await page.getByText('Every sentence is approved.').waitFor()
    await press(next)
  }
  await press(/^Send to Northwind/)
  await page.getByRole('heading', { name: /^Sent to Northwind/ }).waitFor()
})
