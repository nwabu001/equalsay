import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
/** Clips under this size are already light enough to send as they are. */
const LIGHT_ENOUGH = 1_000_000
const LONGEST_MS = 5 * 60_000

let last: Promise<unknown> = Promise.resolve()

/**
 * The signing avatar comes as H.264 4:4:4 at about 14 Mbit/s: a colour format iPhones do not play, and
 * around 20 MB for one answer. This makes the ordinary 4:2:0 kind, some 25 times smaller.
 * Without ffmpeg, or if it fails, the original is kept, which still plays in desktop Chrome.
 */
export function shrinkVideo(bytes: Uint8Array<ArrayBuffer>, ffmpeg = 'ffmpeg'): Promise<Uint8Array<ArrayBuffer>> {
  if (bytes.byteLength < LIGHT_ENOUGH) return Promise.resolve(bytes)
  // One at a time, because a free host has little memory and processor to share.
  const mine = last.then(() => convert(bytes, ffmpeg))
  last = mine
  return mine
}

async function convert(bytes: Uint8Array<ArrayBuffer>, ffmpeg: string): Promise<Uint8Array<ArrayBuffer>> {
  let folder: string | null = null
  try {
    folder = await mkdtemp(path.join(tmpdir(), 'equalsay-'))
    const from = path.join(folder, 'from.mp4')
    const to = path.join(folder, 'to.mp4')
    await writeFile(from, bytes)
    const picture = ['-c:v', 'libx264', '-preset', 'superfast', '-crf', '25', '-pix_fmt', 'yuv420p']
    const output = ['-threads', '1', ...picture, '-an', '-movflags', '+faststart', to]
    await run(ffmpeg, ['-v', 'error', '-y', '-threads', '1', '-i', from, ...output], { timeout: LONGEST_MS })
    return new Uint8Array(await readFile(to))
  } catch (error) {
    console.warn('video kept at full size:', error instanceof Error ? error.message : error)
    return bytes
  } finally {
    if (folder) await rm(folder, { recursive: true, force: true }).catch(() => {})
  }
}
