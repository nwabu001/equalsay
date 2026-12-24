import { useCallback, useEffect, useRef, useState } from 'react'
import { RequestFailed } from './api.ts'

type Loaded<T> = { status: 'loading' } | { status: 'ready'; value: T } | { status: 'failed'; error: RequestFailed }

/** Loads once, and keeps checking while `keepChecking` says there is news to wait for. */
export function useLoaded<T>(load: () => Promise<T>, key: string, keepChecking?: (value: T) => boolean) {
  const [state, setState] = useState<Loaded<T>>({ status: 'loading' })
  const latest = useRef({ load, keepChecking })
  latest.current = { load, keepChecking }

  const refresh = useCallback(async () => {
    try {
      const value = await latest.current.load()
      setState({ status: 'ready', value })
    } catch (error) {
      const failure = error instanceof RequestFailed ? error : new RequestFailed(0, 'unknown', 'Something went wrong.')
      // Losing the connection for a moment should not wipe the screen.
      setState((now) =>
        now.status === 'ready' && failure.status !== 404 ? { ...now } : { status: 'failed', error: failure },
      )
    }
  }, [])

  useEffect(() => {
    setState({ status: 'loading' })
    void refresh()
  }, [key, refresh])

  const waiting = state.status === 'ready' && (keepChecking?.(state.value) ?? false)
  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(() => void refresh(), 1500)
    return () => clearTimeout(timer)
  }, [waiting, state, refresh])

  const setValue = useCallback((value: T) => setState({ status: 'ready', value }), [])
  return { state, setValue, refresh }
}

/** Runs one action at a time and keeps its error message for the screen to show. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = useCallback(async (action: () => Promise<unknown>) => {
    setBusy(true)
    setError(null)
    try {
      await action()
      return true
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Something went wrong. Please try again.')
      return false
    } finally {
      setBusy(false)
    }
  }, [])
  return { busy, error, run, clearError: () => setError(null) }
}

export function useTitle(title: string): void {
  useEffect(() => {
    document.title = title === 'EqualSay' ? 'EqualSay: the job interview you answer in ASL' : `${title} | EqualSay`
  }, [title])
}

/** Moves focus to a new step's heading, so keyboard and screen reader users follow along. */
export function useFocusOn(key: unknown) {
  const ref = useRef<HTMLHeadingElement>(null)
  const first = useRef(true)
  useEffect(() => {
    if (first.current) first.current = false
    else ref.current?.focus({ preventScroll: false })
  }, [key])
  return ref
}
