import type { LiveSession } from '../../../shared/types.ts'

interface ServerEvent {
  type: string
  item_id?: string
  text?: string
  segments?: Array<{ text: string }>
  fatal?: boolean
}

export interface LivePreview {
  start: () => void
  stop: () => void
  close: () => void
}

/**
 * Shows English while the person signs, over Sign-Speak's WebRTC session.
 * It is a preview only: if it fails for any reason the recording carries on,
 * and the final English always comes from the recorded video.
 */
export async function openLivePreview(
  session: LiveSession,
  stream: MediaStream,
  on: { text: (text: string) => void; ready: () => void; failed: () => void },
): Promise<LivePreview> {
  const connection = new RTCPeerConnection({ iceServers: session.iceServers })
  const channel = connection.createDataChannel('sign-speak-events')
  const spoken = new Map<string, string>()
  let callLocation: string | null = null
  let admitted = false
  let wantsStart = false
  let closed = false

  const send = (type: string) => {
    if (channel.readyState === 'open') channel.send(JSON.stringify({ type, event_id: crypto.randomUUID() }))
  }
  const close = () => {
    if (closed) return
    closed = true
    channel.close()
    connection.close()
    if (callLocation) {
      void fetch(new URL(callLocation, session.callUrl), {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${session.clientSecret}` },
        keepalive: true,
      }).catch(() => undefined)
    }
  }
  const giveUp = () => {
    if (closed) return
    close()
    on.failed()
  }

  channel.onmessage = (message) => {
    const event = parse(message.data)
    if (!event) return
    if (event.type === 'session.admitted') {
      admitted = true
      on.ready()
      if (wantsStart) send('slr.start')
    } else if (event.type === 'slr.transcript.delta' || event.type === 'slr.transcript.done') {
      // Each event repeats everything read so far in its item, so newer text replaces older text.
      spoken.set(event.item_id ?? '', event.text || (event.segments ?? []).map((segment) => segment.text).join(' '))
      const text = [...spoken.values()].filter(Boolean).join(' ')
      if (text) on.text(text)
    } else if (event.type === 'session.ended' || (event.type === 'error' && event.fatal)) {
      giveUp()
    }
  }
  connection.onconnectionstatechange = () => {
    if (connection.connectionState === 'failed') giveUp()
  }

  // The API reads sound from the first media section and video from the second, even with no sound.
  connection.addTransceiver('audio')
  connection.addTrack(stream.getVideoTracks()[0]!, stream)

  try {
    await connection.setLocalDescription(await connection.createOffer())
    await gathered(connection)
    const response = await fetch(session.callUrl, {
      method: 'POST',
      headers: { Authorization: `Bearer ${session.clientSecret}`, 'Content-Type': 'application/sdp' },
      body: connection.localDescription!.sdp,
    })
    if (!response.ok) throw new Error(`call refused: ${response.status}`)
    callLocation = response.headers.get('Location')
    await connection.setRemoteDescription({ type: 'answer', sdp: await response.text() })
  } catch (error) {
    close()
    throw error
  }

  return {
    start: () => {
      wantsStart = true
      spoken.clear()
      if (admitted) send('slr.start')
    },
    stop: () => {
      wantsStart = false
      send('slr.stop')
    },
    close,
  }
}

function parse(data: unknown): ServerEvent | null {
  try {
    return JSON.parse(String(data)) as ServerEvent
  } catch {
    return null
  }
}

/** Waits for network routes to be found, but not for long: most are known within a second. */
function gathered(connection: RTCPeerConnection): Promise<void> {
  if (connection.iceGatheringState === 'complete') return Promise.resolve()
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, 1500)
    connection.addEventListener('icegatheringstatechange', () => {
      if (connection.iceGatheringState !== 'complete') return
      clearTimeout(timer)
      resolve()
    })
  })
}
