import { RotateCcw } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { AslVideoState, SignableText } from '../../../shared/types.ts'
import { api } from '../lib/api.ts'
import { usePreferences } from '../lib/preferences.tsx'
import { tryPlay } from '../lib/video.ts'
import { Button } from './ui.tsx'

const LOOK_AGAIN_MS = 1500

/** Any text the server offers, signed in ASL by Sign-Speak's avatar. */
export function SignedText({ value, label }: { value: SignableText; label: string }) {
  const { signer, slow, setSigner, setSlow } = usePreferences()
  const [video, setVideo] = useState<AslVideoState>({ status: 'working', videoUrl: null, errorCode: null })
  const [ended, setEnded] = useState(false)
  const player = useRef<HTMLVideoElement>(null)

  const { text, sig } = value
  const ask = useCallback(
    async (retry = false) => {
      try {
        setVideo(await api.asl({ text, sig }, signer, retry))
      } catch {
        setVideo({ status: 'failed', videoUrl: null, errorCode: 'offline' })
      }
    },
    [text, sig, signer],
  )

  useEffect(() => {
    setVideo({ status: 'working', videoUrl: null, errorCode: null })
    setEnded(false)
    void ask()
  }, [ask])

  useEffect(() => {
    if (video.status !== 'working') return
    const timer = setTimeout(() => void ask(), LOOK_AGAIN_MS)
    return () => clearTimeout(timer)
  }, [video, ask])

  useEffect(() => {
    if (player.current) player.current.playbackRate = slow ? 0.75 : 1
  }, [slow, video.videoUrl])

  const replay = () => {
    const element = player.current
    if (!element) return
    element.currentTime = 0
    setEnded(false)
    tryPlay(element)
  }

  return (
    <div className="signed-text">
      <div className="signed-screen">
        {video.status === 'ready' && video.videoUrl ? (
          <>
            <video
              ref={player}
              src={video.videoUrl}
              muted
              playsInline
              autoPlay
              preload="auto"
              aria-label={`${label}, signed in ASL`}
              onEnded={() => setEnded(true)}
              onPlay={() => setEnded(false)}
              onClick={replay}
            />
            {ended ? (
              <button type="button" className="replay" onClick={replay}>
                <RotateCcw size={22} aria-hidden="true" />
                <span>Watch again</span>
              </button>
            ) : null}
          </>
        ) : video.status === 'working' ? (
          <div className="signed-wait" role="status">
            <div className="wait-bars" aria-hidden="true">
              <i />
              <i />
            </div>
            <p>Making the ASL video. The first time can take a minute.</p>
          </div>
        ) : (
          <div className="signed-wait" role="status">
            <p>The ASL video is not available right now. The English is below.</p>
            {video.errorCode === 'not_connected' ? null : (
              <Button look="plain" onClick={() => void ask(true)}>
                Try again
              </Button>
            )}
          </div>
        )}
      </div>
      <div className="signed-controls">
        <button type="button" className="chip" aria-pressed={slow} onClick={() => setSlow(!slow)}>
          Slower
        </button>
        <button
          type="button"
          className="chip"
          onClick={() => setSigner(signer === 'default-female' ? 'default-male' : 'default-female')}
        >
          Change signer
        </button>
      </div>
    </div>
  )
}
