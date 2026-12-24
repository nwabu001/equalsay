import { Camera, Check, RotateCcw, Square, Video } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { AnswerApi } from '../lib/api.ts'
import {
  createWatcher,
  openCamera,
  type Recording,
  recordingType,
  RestDetector,
  startRecording,
} from '../lib/camera.ts'
import { type LivePreview, openLivePreview } from '../lib/live.ts'
import { cameraError, formatSeconds } from '../lib/messages.ts'
import { usePreferences } from '../lib/preferences.tsx'
import { settleDuration, tryPlay } from '../lib/video.ts'
import { Button, Notice } from './ui.tsx'

const TOO_DARK = 45
const REST_BEFORE_COUNT = 1.5
const REST_SECONDS = 4.5
const LOOK_EVERY_MS = 120

type Stage = 'closed' | 'opening' | 'ready' | 'counting' | 'recording' | 'watching'

interface Props {
  live: AnswerApi['live'] | null
  onLiveEnded?: (seconds: number) => void
  /** Sends the video. The recorder stays open with the message if this fails. */
  onUse: (recording: Recording) => Promise<boolean>
  sending: boolean
  maxSeconds: number
  /** Shorter wording for signing one sentence again. */
  oneSentence?: boolean
}

export function Recorder({ live, onLiveEnded, onUse, sending, maxSeconds, oneSentence = false }: Props) {
  const { config } = usePreferences()
  const [stage, setStage] = useState<Stage>('closed')
  const [problem, setProblem] = useState<string | null>(null)
  const [count, setCount] = useState(3)
  const [elapsed, setElapsed] = useState(0)
  const [resting, setResting] = useState(0)
  const [autoStop, setAutoStop] = useState(true)
  const [dark, setDark] = useState(false)
  const [liveText, setLiveText] = useState('')
  const [liveState, setLiveState] = useState<'off' | 'connecting' | 'on' | 'failed'>('off')
  const [recording, setRecording] = useState<(Recording & { url: string }) | null>(null)

  const picture = useRef<HTMLVideoElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const active = useRef<ReturnType<typeof startRecording> | null>(null)
  const preview = useRef<LivePreview | null>(null)
  const autoStopNow = useRef(autoStop)
  autoStopNow.current = autoStop
  const mounted = useRef(true)

  const closeCamera = useCallback(() => {
    preview.current?.close()
    preview.current = null
    stream.current?.getTracks().forEach((track) => track.stop())
    stream.current = null
  }, [])

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      closeCamera()
    }
  }, [closeCamera])
  useEffect(() => () => void (recording && URL.revokeObjectURL(recording.url)), [recording])

  const showCamera = useCallback(() => {
    if (picture.current && stream.current && picture.current.srcObject !== stream.current) {
      picture.current.srcObject = stream.current
      tryPlay(picture.current)
    }
  }, [])
  useEffect(showCamera, [stage, showCamera])

  const connectLive = async (source: MediaStream) => {
    if (!live || !config?.livePreview || typeof RTCPeerConnection === 'undefined') return
    setLiveState('connecting')
    try {
      const opened = await openLivePreview(await live(), source, {
        text: (text) => mounted.current && setLiveText(text),
        ready: () => mounted.current && setLiveState('on'),
        failed: () => {
          preview.current = null
          if (mounted.current) setLiveState('failed')
        },
      })
      if (!mounted.current || stream.current !== source) return opened.close()
      preview.current = opened
      if (active.current) opened.start()
    } catch {
      if (mounted.current) setLiveState('failed')
    }
  }

  const turnOn = async () => {
    setProblem(null)
    if (!recordingType()) return setProblem('This browser cannot record video. Try Chrome, Edge or Safari.')
    setStage('opening')
    try {
      const opened = await openCamera()
      if (!mounted.current) return opened.getTracks().forEach((track) => track.stop())
      stream.current = opened
      setStage('ready')
      void connectLive(opened)
    } catch (error) {
      setProblem(cameraError(error))
      setStage('closed')
    }
  }

  const begin = () => {
    setRecording(null)
    setLiveText('')
    setElapsed(0)
    setResting(0)
    setCount(3)
    setStage('counting')
  }

  const signAgain = async () => {
    if (stream.current?.active) begin()
    else {
      setRecording(null)
      await turnOn()
    }
  }

  // Three, two, one: time to put both hands in place.
  useEffect(() => {
    if (stage !== 'counting') return
    if (count === 0) {
      if (!stream.current) return
      active.current = startRecording(stream.current)
      preview.current?.start()
      setStage('recording')
      return
    }
    const timer = setTimeout(() => setCount(count - 1), 1000)
    return () => clearTimeout(timer)
  }, [stage, count])

  const finish = useCallback(async () => {
    const running = active.current
    if (!running) return
    active.current = null
    if (preview.current) preview.current.stop()
    const done = await running.stop()
    if (!mounted.current) return
    if (preview.current) onLiveEnded?.(done.seconds)
    setRecording({ ...done, url: URL.createObjectURL(done.video) })
    setStage('watching')
  }, [onLiveEnded])

  // While the camera is on: check the light, count the time, and notice resting hands.
  useEffect(() => {
    if (stage !== 'ready' && stage !== 'recording') return
    const element = picture.current
    if (!element) return
    const look = createWatcher(element)
    const rest = new RestDetector()
    const startedAt = performance.now()
    const timer = setInterval(() => {
      if (element.readyState < 2) return
      const { motion, light } = look()
      setDark(light < TOO_DARK)
      if (stage !== 'recording') return
      const seconds = (performance.now() - startedAt) / 1000
      setElapsed(seconds)
      const still = autoStopNow.current ? rest.update(motion, performance.now()) : 0
      setResting(still)
      if (still >= REST_SECONDS || seconds >= maxSeconds) void finish()
    }, LOOK_EVERY_MS)
    return () => clearInterval(timer)
  }, [stage, maxSeconds, finish])

  if (stage === 'closed' || stage === 'opening') {
    return (
      <div className="recorder">
        <div className="camera-off">
          <Camera size={36} aria-hidden="true" />
          <p>{oneSentence ? 'Sign only this sentence.' : 'Put your device down so both hands are free.'}</p>
          <Button onClick={() => void turnOn()} busy={stage === 'opening'}>
            Turn on camera
          </Button>
        </div>
        {problem ? <Notice>{problem}</Notice> : null}
      </div>
    )
  }

  if (stage === 'watching' && recording) {
    return (
      <div className="recorder">
        <div className="screen">
          <video
            key={recording.url}
            src={recording.url}
            controls
            muted
            playsInline
            aria-label="Your recording"
            onLoadedMetadata={(event) => {
              const element = event.currentTarget
              void settleDuration(element).then(() => tryPlay(element))
            }}
          />
        </div>
        <div className="row">
          <Button
            busy={sending}
            icon={<Check size={18} aria-hidden="true" />}
            onClick={() => void onUse(recording).then((sent) => sent && closeCamera())}
          >
            {sending ? 'Sending' : 'Use this'}
          </Button>
          <Button
            look="plain"
            disabled={sending}
            icon={<RotateCcw size={18} aria-hidden="true" />}
            onClick={() => void signAgain()}
          >
            Sign again
          </Button>
        </div>
      </div>
    )
  }

  const isRecording = stage === 'recording'
  const stoppingIn = Math.ceil(REST_SECONDS - resting)
  const showStopping = isRecording && resting >= REST_BEFORE_COUNT
  return (
    <div className="recorder">
      <div className={`screen camera ${isRecording ? 'is-recording' : ''}`}>
        <video ref={picture} muted playsInline autoPlay aria-label="Your camera" onLoadedMetadata={showCamera} />
        {stage === 'ready' ? <div className="frame-guide" aria-hidden="true" /> : null}
        {stage === 'counting' ? (
          <div className="countdown" role="status">
            {count || 'Sign'}
          </div>
        ) : null}
        {isRecording ? (
          <>
            <div className="recording-tag">
              <i aria-hidden="true" />
              Recording {formatSeconds(elapsed)}
            </div>
            <div className="time-bar" aria-hidden="true">
              <i style={{ transform: `scaleX(${Math.min(elapsed / maxSeconds, 1)})` }} />
            </div>
          </>
        ) : null}
        {showStopping ? (
          <div className="stopping" role="status">
            Finished? Stopping in {stoppingIn}. Keep signing to go on.
          </div>
        ) : null}
      </div>

      {live && liveState !== 'off' ? (
        <div className={`live-text ${liveState}`} aria-live="off">
          <strong>Live preview</strong>
          <p>
            {liveState === 'failed'
              ? 'The live preview is not available. Your answer still records, and you will see the English after.'
              : liveText ||
                (liveState === 'connecting'
                  ? 'Getting ready…'
                  : isRecording
                    ? 'Watching you sign…'
                    : 'English will show here while you sign.')}
          </p>
        </div>
      ) : null}

      {dark ? <Notice tone="info">It looks dark. Face a window or a lamp so your hands are easy to see.</Notice> : null}

      <div className="row">
        {isRecording ? (
          <Button
            look="danger"
            icon={<Square size={16} fill="currentColor" aria-hidden="true" />}
            onClick={() => void finish()}
          >
            Finish
          </Button>
        ) : (
          <Button icon={<Video size={18} aria-hidden="true" />} disabled={stage === 'counting'} onClick={begin}>
            {oneSentence ? 'Sign this sentence' : 'Start signing'}
          </Button>
        )}
        <label className="check">
          <input type="checkbox" checked={autoStop} onChange={(event) => setAutoStop(event.target.checked)} />
          <span>Stop by itself when my hands rest</span>
        </label>
      </div>
      {stage === 'ready' ? <p className="hint">Keep your head, both hands and your waist inside the frame.</p> : null}
    </div>
  )
}
