import type { VoiceChoice as Voice } from '../../../shared/types.ts'

const VOICES: Array<{ value: Voice; label: string; detail: string }> = [
  { value: 'default-female', label: 'Higher voice', detail: 'Usually heard as a woman' },
  { value: 'default-male', label: 'Lower voice', detail: 'Usually heard as a man' },
  { value: 'none', label: 'No voice', detail: 'Signing and captions only' },
]

export function VoiceChoice({ value, onChange }: { value: Voice; onChange: (voice: Voice) => void }) {
  return (
    <fieldset className="choices">
      <legend>Which voice should read your English to the hiring team?</legend>
      {VOICES.map((voice) => (
        <label key={voice.value}>
          <input type="radio" name="voice" checked={value === voice.value} onChange={() => onChange(voice.value)} />
          <span>
            <b>{voice.label}</b>
            <small>{voice.detail}</small>
          </span>
        </label>
      ))}
    </fieldset>
  )
}
