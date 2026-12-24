import chromium from '@sparticuz/chromium'
import { type Browser, chromium as playwright } from 'playwright-core'

/** Opens a browser with nothing extra to install: your own Chrome on a Mac or PC, a bundled one on Linux. */
export async function launchBrowser(extraArgs: string[] = []): Promise<Browser> {
  if (process.env.CHROMIUM_PATH)
    return playwright.launch({ executablePath: process.env.CHROMIUM_PATH, args: extraArgs })
  if (process.platform !== 'linux') return playwright.launch({ channel: 'chrome', args: extraArgs })
  return playwright.launch({ executablePath: await chromium.executablePath(), args: [...chromium.args, ...extraArgs] })
}
