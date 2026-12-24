/** Plain words for every way a recording can fail. Each says what to do next. */
const TAKE_ERRORS: Record<string, string> = {
  no_signing:
    'We did not see any signing in this video. Check that your hands and face are in the picture, then sign again.',
  video_rejected: 'The video did not save properly. Please sign your answer again.',
  unsupported_media: 'The video did not save properly. Please sign your answer again.',
  video_missing: 'The video is not here any more. Please sign your answer again.',
  daily_limit: 'EqualSay has reached its limit for today. Your video is saved. Try again tomorrow.',
  insufficient_credits: 'The signing service is out of credit. Your video is saved. Try again later.',
  quota_exceeded: 'The signing service is out of credit. Your video is saved. Try again later.',
  took_too_long: 'Reading your answer took too long. Your video is saved, so you can try again.',
  not_connected: 'The signing service is not connected yet.',
}

export const takeError = (code: string | null): string =>
  TAKE_ERRORS[code ?? ''] ?? 'The signing service had a problem. Your video is saved, so you can try again.'

/** These need a new video. For the others, the saved video can simply be read again. */
export const needsNewVideo = (code: string | null): boolean =>
  ['no_signing', 'video_rejected', 'unsupported_media', 'video_missing'].includes(code ?? '')

export function cameraError(error: unknown): string {
  const name = error instanceof DOMException ? error.name : ''
  if (name === 'NotAllowedError')
    return 'The camera is blocked. Allow the camera for this page in your browser, then try again.'
  if (name === 'NotFoundError') return 'We could not find a camera on this device.'
  if (name === 'NotReadableError') return 'Another app is using your camera. Close it, then try again.'
  if (!navigator.mediaDevices) return 'This browser cannot open the camera here. Try Chrome, Edge or Safari.'
  return 'The camera did not start. Please try again.'
}

export const formatDate = (iso: string): string =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

export const formatSeconds = (seconds: number): string => {
  const whole = Math.max(0, Math.round(seconds))
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}
