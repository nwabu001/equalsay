/** Browsers differ in what they record. MP4 first, because every phone can play it back. */
const RECORDING_TYPES = [
  'video/mp4;codecs=avc1.42E01E',
  'video/mp4',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
]

export const recordingType = (): string | undefined =>
  RECORDING_TYPES.find((type) => window.MediaRecorder?.isTypeSupported(type))

/** 640x480 is the size Sign-Speak's docs suggest: several times faster to read, with little lost. */
export const openCamera = (): Promise<MediaStream> => {
  if (!navigator.mediaDevices) return Promise.reject(new Error('no camera support'))
  return navigator.mediaDevices.getUserMedia({
    video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 }, facingMode: 'user' },
    audio: false,
  })
}

export interface Recording {
  video: Blob
  seconds: number
}

export function startRecording(stream: MediaStream): { stop: () => Promise<Recording> } {
  const type = recordingType()
  const recorder = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 1_200_000 })
  const chunks: Blob[] = []
  const startedAt = performance.now()
  recorder.ondataavailable = (event) => event.data.size > 0 && chunks.push(event.data)
  recorder.start(1000)
  return {
    stop: () =>
      new Promise((resolve) => {
        const seconds = (performance.now() - startedAt) / 1000
        const finish = () => resolve({ video: new Blob(chunks, { type: recorder.mimeType.split(';')[0] }), seconds })
        if (recorder.state === 'inactive') return finish()
        recorder.onstop = finish
        recorder.stop()
      }),
  }
}

export interface Glance {
  /** 0 to 1: how much of the picture changed since the last look. */
  motion: number
  /** 0 to 255: how bright the picture is. */
  light: number
}

/** Looks at a tiny copy of the camera picture. Nothing leaves the device. */
export function createWatcher(video: HTMLVideoElement): () => Glance {
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 48
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  let before: Uint8ClampedArray | null = null
  return () => {
    context.drawImage(video, 0, 0, 64, 48)
    const now = context.getImageData(0, 0, 64, 48).data
    const glance = compareFrames(before, now)
    before = now
    return glance
  }
}

export function compareFrames(before: Uint8ClampedArray | null, now: Uint8ClampedArray): Glance {
  const pixels = now.length / 4
  let changed = 0
  let total = 0
  for (let i = 0; i < now.length; i += 4) {
    const light = (now[i]! + now[i + 1]! + now[i + 2]!) / 3
    total += light
    if (before && Math.abs(light - (before[i]! + before[i + 1]! + before[i + 2]!) / 3) > 18) changed += 1
  }
  return { motion: before ? changed / pixels : 0, light: total / pixels }
}

const MOVING = 0.012

/**
 * Notices when a signer has finished, because stopping a recording by hand means
 * ending every answer with a reach for the button. It waits until signing has started.
 */
export class RestDetector {
  private startedMoving = false
  private restingSince: number | null = null

  /** Returns how long the signer has been resting, in seconds. */
  update(motion: number, atMs: number): number {
    if (motion > MOVING) {
      this.startedMoving = true
      this.restingSince = null
      return 0
    }
    if (!this.startedMoving) return 0
    this.restingSince ??= atMs
    return (atMs - this.restingSince) / 1000
  }
}
