import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from 'react'
import type { ServiceConfig, SignableText } from '../../../shared/types.ts'
import type { UiTextKey } from '../../../shared/uiText.ts'
import { api } from './api.ts'

type Signer = 'default-female' | 'default-male'

interface Preferences {
  config: ServiceConfig | null
  signer: Signer
  slow: boolean
  setSigner: (signer: Signer) => void
  setSlow: (slow: boolean) => void
  /** Interface text shown in ASL in the corner, or null when the panel is closed. */
  panel: { value: SignableText; label: string } | null
  showInAsl: (value: SignableText, label: string) => void
  closePanel: () => void
}

const Context = createContext<Preferences | null>(null)

const remember = (key: string, value: string) => {
  try {
    localStorage.setItem(`equalsay.${key}`, value)
  } catch {
    // Private windows may refuse storage. The choice still works until the page closes.
  }
}
const recall = (key: string): string | null => {
  try {
    return localStorage.getItem(`equalsay.${key}`)
  } catch {
    return null
  }
}

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<ServiceConfig | null>(null)
  const [signer, setSigner] = useState<Signer>(recall('signer') === 'default-male' ? 'default-male' : 'default-female')
  const [slow, setSlow] = useState(recall('slow') === 'yes')
  const [panel, setPanel] = useState<Preferences['panel']>(null)

  useEffect(() => {
    let active = true
    const load = () =>
      api
        .config()
        .then((value) => active && setConfig(value))
        .catch(() => active && setTimeout(load, 3000))
    void load()
    return () => {
      active = false
    }
  }, [])
  useEffect(() => remember('signer', signer), [signer])
  useEffect(() => remember('slow', slow ? 'yes' : 'no'), [slow])

  const value = useMemo<Preferences>(
    () => ({
      config,
      signer,
      slow,
      setSigner,
      setSlow,
      panel,
      showInAsl: (text, label) => setPanel({ value: text, label }),
      closePanel: () => setPanel(null),
    }),
    [config, signer, slow, panel],
  )
  return <Context.Provider value={value}>{children}</Context.Provider>
}

export function usePreferences(): Preferences {
  const value = useContext(Context)
  if (!value) throw new Error('PreferencesProvider is missing')
  return value
}

/** Interface text with its signature, once the settings have loaded. */
export function useUiText(key: UiTextKey): SignableText | null {
  return usePreferences().config?.ui[key] ?? null
}
