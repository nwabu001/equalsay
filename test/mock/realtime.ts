/** Answers a WebRTC call the way the real-time docs describe, and streams scripted captions. */
import { type RTCDataChannel, RTCPeerConnection } from 'werift'
import { CAMERA_LINES } from './signSpeak.ts'

export function realtimeAnswerer(options: { waitFirst?: boolean } = {}) {
  const open = new Set<RTCPeerConnection>()
  const answer = async (sdp: string): Promise<string> => {
    const pc = new RTCPeerConnection({ iceServers: [] })
    open.add(pc)
    pc.onDataChannel.subscribe((channel) => talk(channel, options.waitFirst ?? false))
    await pc.setRemoteDescription({ type: 'offer', sdp })
    await pc.setLocalDescription(await pc.createAnswer())
    return pc.localDescription!.sdp
  }
  return { answer, close: () => Promise.all([...open].map((pc) => pc.close())) }
}

function talk(channel: RTCDataChannel, waitFirst: boolean): void {
  const send = (event: Record<string, unknown>) => {
    if (channel.readyState === 'open') channel.send(JSON.stringify({ event_id: `evt_${Date.now()}`, ...event }))
  }
  let timers: NodeJS.Timeout[] = []
  let said = ''
  const greet = () => {
    send({ type: 'session.created', session: {} })
    if (waitFirst) send({ type: 'session.waiting', queue_position: 1 })
    setTimeout(() => send({ type: 'session.admitted', session: { status: 'active' } }), waitFirst ? 300 : 0)
  }
  if (channel.readyState === 'open') greet()
  else channel.stateChanged.subscribe((state) => state === 'open' && greet())

  channel.onMessage.subscribe((raw) => {
    const event = JSON.parse(raw.toString()) as { type: string; event_id: string }
    if (event.type === 'slr.start') {
      send({ type: 'slr.started', client_event_id: event.event_id })
      const words = CAMERA_LINES.join(' ').split(' ')
      timers = words.map((_, index) =>
        setTimeout(
          () => {
            said = words.slice(0, index + 1).join(' ')
            // Continuous mode puts the words in segments, and the preview must cope without `text`.
            send({
              type: 'slr.transcript.delta',
              item_id: 'item_1',
              segments: [{ id: 'seg_1', text: said, status: 'tentative' }],
            })
          },
          300 * (index + 1),
        ),
      )
    }
    if (event.type === 'slr.stop') {
      timers.forEach(clearTimeout)
      send({ type: 'slr.stopped', client_event_id: event.event_id })
      send({ type: 'slr.transcript.done', item_id: 'item_1', text: said, segments: [], confidence: 0.9 })
    }
  })
}
