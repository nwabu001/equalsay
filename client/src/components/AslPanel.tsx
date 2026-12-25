import { Hand, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import type { SignableText } from '../../../shared/types.ts'
import type { UiTextKey } from '../../../shared/uiText.ts'
import { usePreferences, useUiText } from '../lib/preferences.tsx'
import { SignedText } from './SignedText.tsx'

/** A small window in the corner, so the page stays in view while it is explained in ASL. */
export function AslPanel() {
  const { panel, closePanel } = usePreferences()
  const close = useRef<HTMLButtonElement>(null)
  const returnTo = useRef<Element | null>(null)

  useEffect(() => {
    if (!panel) return
    returnTo.current = document.activeElement
    close.current?.focus()
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && closePanel()
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      if (returnTo.current instanceof HTMLElement) returnTo.current.focus()
    }
  }, [panel, closePanel])

  if (!panel) return null
  return (
    <aside className="asl-panel" aria-label={`${panel.label}, in ASL`}>
      <header>
        <strong>{panel.label}</strong>
        <button ref={close} type="button" className="icon-button" onClick={closePanel} aria-label="Close the ASL video">
          <X size={20} aria-hidden="true" />
        </button>
      </header>
      <SignedText value={panel.value} label={panel.label} />
      <p>{panel.value.text}</p>
    </aside>
  )
}

export function AslButton({
  value,
  label,
  children = 'ASL',
}: {
  value: SignableText
  label: string
  children?: string
}) {
  const { showInAsl } = usePreferences()
  return (
    <button
      type="button"
      className="asl-button"
      onClick={() => showInAsl(value, label)}
      aria-label={`${label}: watch in ASL`}
    >
      <Hand size={17} aria-hidden="true" />
      <span>{children}</span>
    </button>
  )
}

/** The same button for the app's own instructions. It keeps its place while its text is on the way. */
export function GuideInAsl({ guide, label }: { guide: UiTextKey; label: string }) {
  const value = useUiText(guide)
  if (!value)
    return (
      <span className="asl-button waiting" aria-hidden="true">
        <Hand size={17} />
        <span>Watch this in ASL</span>
      </span>
    )
  return (
    <AslButton value={value} label={label}>
      Watch this in ASL
    </AslButton>
  )
}
