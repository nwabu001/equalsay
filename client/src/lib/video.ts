/**
 * A browser recording often has no length written in it, which breaks seeking.
 * Asking for a moment far past the end makes the browser work the length out.
 */
export function settleDuration(video: HTMLVideoElement): Promise<void> {
  if (Number.isFinite(video.duration)) return Promise.resolve()
  return new Promise((resolve) => {
    const done = () => {
      if (!Number.isFinite(video.duration)) return
      video.removeEventListener('durationchange', done)
      video.currentTime = 0
      resolve()
    }
    video.addEventListener('durationchange', done)
    video.currentTime = 1e7
  })
}

/** Browsers refuse play() when they are busy or saving power. That is not an error for us. */
export const tryPlay = (media: HTMLMediaElement | null): void => {
  void media?.play().catch(() => undefined)
}
