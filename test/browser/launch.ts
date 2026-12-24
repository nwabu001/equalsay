import path from 'node:path'
import { serve } from '@hono/node-server'
import type { BrowserContext, Page } from 'playwright-core'
import { launchBrowser } from '../../scripts/browser.ts'
import type { AddressInfo } from 'node:net'
import { startService } from '../harness.ts'
import { realtimeAnswerer } from '../mock/realtime.ts'

const cameraFile = (name: string) => path.resolve('test/mock/fixtures', name)

export const PHONE = { width: 375, height: 760 }
export const LAPTOP = { width: 1440, height: 900 }

/** The built app in a real browser, with a video file standing in for the camera. */
export async function openApp(
  options: { env?: Record<string, string>; sample?: boolean; polls?: number; camera?: string } = {},
) {
  const service = await startService(options.env, {
    webRoot: path.resolve('dist/web'),
    ...(options.polls ? { polls: options.polls } : {}),
  })
  const realtime = realtimeAnswerer()
  service.mock.answerCall = realtime.answer
  if (options.sample) await service.samples.ensure()

  const server = serve({ fetch: service.app.fetch, port: 0 })
  await new Promise((resolve) => server.once('listening', resolve))
  const origin = `http://localhost:${(server.address() as AddressInfo).port}`
  const browser = await launchBrowser([
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    `--use-file-for-fake-video-capture=${cameraFile(options.camera ?? 'camera.mjpeg')}`,
    '--disable-features=WebRtcHideLocalIpsWithMdns',
  ])
  const contexts: BrowserContext[] = []
  /** Anything the browser complains about. Tests expect this to stay empty. */
  const complaints: string[] = []

  return {
    service,
    origin,
    complaints,
    browser,
    async page(viewport = LAPTOP, camera = true): Promise<Page> {
      const context = await browser.newContext({
        viewport,
        permissions: camera ? ['camera'] : [],
        ...(viewport.width < 600 ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}),
      })
      contexts.push(context)
      const page = await context.newPage()
      page.on('console', (message) => message.type() === 'error' && complaints.push(message.text()))
      page.on('pageerror', (error) => complaints.push(String(error)))
      return page
    },
    async close() {
      await browser.close()
      server.close()
      await realtime.close()
      await service.close()
    },
  }
}
/** Saves a picture of the screen, and checks nothing spills off the side. */
export async function capture(page: Page, name: string): Promise<void> {
  const spill = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  if (spill > 0) throw new Error(`${name} is ${spill}px wider than the screen`)
  await page.screenshot({ path: `test-output/screens/${name}.png`, fullPage: true })
}

export type OpenApp = Awaited<ReturnType<typeof openApp>>
