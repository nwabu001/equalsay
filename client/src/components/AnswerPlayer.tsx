import { Captions, CaptionsOff, Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react'
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import type { TakeView } from '../../../shared/types.ts'
import { formatSeconds } from '../lib/messages.ts'
import { settleDuration, tryPlay } from '../lib/video.ts'

export interface AnswerPlayerHandle {
  /** Plays one part of the signing, then stops. With no end, plays on. */
  play: (start: number, end?: number) => void
}

interface Props {
  take: TakeView
  label: string
  /** Voice-over that is timed to the signing. */
  audioUrl?: string | null
  captions?: boolean
  onSentence?: (sentenceId: string | null) => void
  autoPlay?: boolean
  loop?: boolean
  compact?: boolean
}

/** The original signing, with the approved English under it and an optional voice in step. */
export const AnswerPlayer = forwardRef<AnswerPlayerHandle, Props>(function AnswerPlayer(
  { take, label, audioUrl = null, captions = true, onSentence, autoPlay = false, loop = false, compact = false },
  handle,
) {
  const video = useRef<HTMLVideoElement>(null)
  const audio = useRef<HTMLAudioElement>(null)
  const stopAt = useRef<number | null>(null)
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [length, setLength] = useState(take.durationSeconds)
  const [showCaptions, setShowCaptions] = useState(captions)
  const [voiceOn, setVoiceOn] = useState(false)
  const [broken, setBroken] = useState(false)

  const sentence = take.sentences.findLast((entry) => time >= entry.start - 0.05 && time < entry.end + 0.6) ?? null
  const sentenceId = sentence?.id ?? null
  useEffect(() => onSentence?.(sentenceId), [sentenceId, onSentence])

  // One clock: the voice follows the video, never the other way round.
  useEffect(() => {
    const voice = audio.current
    if (!voice || !audioUrl) return
    voice.muted = !voiceOn
    if (!playing || !voiceOn) return voice.pause()
    voice.currentTime = video.current?.currentTime ?? 0
    tryPlay(voice)
  }, [playing, voiceOn, audioUrl])

  useEffect(() => {
    if (!playing) return
    let frame = 0
    const follow = () => {
      const element = video.current
      if (!element) return
      setTime(element.currentTime)
      const voice = audio.current
      if (voice && !voice.paused && Math.abs(voice.currentTime - element.currentTime) > 0.35)
        voice.currentTime = element.currentTime
      if (stopAt.current !== null && element.currentTime >= stopAt.current) {
        stopAt.current = null
        element.pause()
      }
      frame = requestAnimationFrame(follow)
    }
    frame = requestAnimationFrame(follow)
    return () => cancelAnimationFrame(frame)
  }, [playing])

  const seek = (to: number) => {
    if (!video.current) return
    video.current.currentTime = to
    if (audio.current) audio.current.currentTime = to
    setTime(to)
  }
  const toggle = () => {
    const element = video.current
    if (!element) return
    stopAt.current = null
    if (!element.paused) return element.pause()
    if (element.ended || (length && element.currentTime >= length - 0.05)) seek(0)
    tryPlay(element)
  }
  useImperativeHandle(handle, () => ({
    play: (start, end) => {
      stopAt.current = end ?? null
      seek(start)
      tryPlay(video.current)
    },
  }))

  if (broken || !take.videoUrl)
    return (
      <div className="answer-player">
        <div className="screen">
          <div className="signed-wait">
            <p>This video did not load. Reload the page to try again.</p>
          </div>
        </div>
      </div>
    )

  return (
    <div className={`answer-player ${compact ? 'compact' : ''}`}>
      <div className="screen">
        <video
          ref={video}
          src={take.videoUrl}
          muted
          playsInline
          loop={loop}
          preload="auto"
          aria-label={label}
          onClick={toggle}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onError={() => setBroken(true)}
          onLoadedMetadata={(event) => {
            const element = event.currentTarget
            void settleDuration(element).then(() => {
              setLength(element.duration)
              if (autoPlay) tryPlay(element)
            })
          }}
        />
        {showCaptions && sentence ? (
          <p className="caption">
            <span>{sentence.english.text}</span>
          </p>
        ) : null}
      </div>
      {audioUrl ? <audio ref={audio} src={audioUrl} preload="auto" /> : null}
      {compact ? null : (
        <div className="player-bar">
          <button type="button" className="icon-button" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'}>
            {playing ? <Pause size={20} aria-hidden="true" /> : <Play size={20} aria-hidden="true" />}
          </button>
          <button type="button" className="icon-button" onClick={() => seek(0)} aria-label="Back to the start">
            <RotateCcw size={18} aria-hidden="true" />
          </button>
          <input
            type="range"
            min={0}
            max={length || 1}
            step={0.05}
            value={Math.min(time, length || 1)}
            onChange={(event) => seek(Number(event.target.value))}
            aria-label="Place in the video"
            aria-valuetext={`${formatSeconds(time)} of ${formatSeconds(length)}`}
          />
          <span className="clock">
            {formatSeconds(time)} / {formatSeconds(length)}
          </span>
          <button
            type="button"
            className="icon-button"
            aria-pressed={showCaptions}
            onClick={() => setShowCaptions(!showCaptions)}
            aria-label="Captions"
          >
            {showCaptions ? <Captions size={20} aria-hidden="true" /> : <CaptionsOff size={20} aria-hidden="true" />}
          </button>
          {audioUrl ? (
            <button type="button" className="chip" aria-pressed={voiceOn} onClick={() => setVoiceOn(!voiceOn)}>
              {voiceOn ? <Volume2 size={17} aria-hidden="true" /> : <VolumeX size={17} aria-hidden="true" />}
              <span>Voice</span>
            </button>
          ) : null}
        </div>
      )}
    </div>
  )
})
