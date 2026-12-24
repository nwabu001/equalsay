import { AlertTriangle, Check, Copy, LoaderCircle } from 'lucide-react'
import { type ButtonHTMLAttributes, type ReactNode, useId, useState } from 'react'
import type { RequestFailed } from '../lib/api.ts'
import { Link } from '../lib/router.tsx'

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  look?: 'main' | 'plain' | 'quiet' | 'danger'
  busy?: boolean
  icon?: ReactNode
}

export function Button({
  look = 'main',
  busy = false,
  icon,
  children,
  className = '',
  disabled,
  ...rest
}: ButtonProps) {
  return (
    <button type="button" className={`button ${look} ${className}`} disabled={disabled || busy} {...rest}>
      {busy ? <LoaderCircle className="spin" size={18} aria-hidden="true" /> : icon}
      <span>{children}</span>
    </button>
  )
}

export function Notice({ tone = 'problem', children }: { tone?: 'problem' | 'info' | 'good'; children: ReactNode }) {
  return (
    <div className={`notice ${tone}`} role={tone === 'problem' ? 'alert' : 'status'}>
      {tone === 'problem' ? <AlertTriangle size={20} aria-hidden="true" /> : null}
      {tone === 'good' ? <Check size={20} aria-hidden="true" /> : null}
      <div>{children}</div>
    </div>
  )
}

export function Working({ children }: { children: ReactNode }) {
  return (
    <div className="working" role="status">
      <LoaderCircle className="spin" size={22} aria-hidden="true" />
      <div>{children}</div>
    </div>
  )
}

export function LoadFailed({ error, retry }: { error: RequestFailed; retry: () => void }) {
  const gone = error.status === 404
  return (
    <main className="page narrow center-page">
      <h1>{gone ? 'We could not open this link' : 'This page did not load'}</h1>
      <p className="lead">{error.message}</p>
      <div className="row">
        {gone ? null : <Button onClick={retry}>Try again</Button>}
        <Link className="button plain" href="/">
          <span>Go to the start page</span>
        </Link>
      </div>
    </main>
  )
}

export function Field(props: {
  label: string
  hint?: string
  value: string
  onChange: (value: string) => void
  maxLength: number
  required?: boolean
  autoComplete?: string
  rows?: number
}) {
  const id = useId()
  const shared = {
    id,
    value: props.value,
    maxLength: props.maxLength,
    required: props.required,
    'aria-describedby': props.hint ? `${id}-hint` : undefined,
  }
  return (
    <div className="field">
      <label htmlFor={id}>{props.label}</label>
      {props.hint ? (
        <p className="hint" id={`${id}-hint`}>
          {props.hint}
        </p>
      ) : null}
      {props.rows ? (
        <textarea {...shared} rows={props.rows} onChange={(event) => props.onChange(event.target.value)} />
      ) : (
        <input
          {...shared}
          type="text"
          autoComplete={props.autoComplete ?? 'off'}
          onChange={(event) => props.onChange(event.target.value)}
        />
      )}
    </div>
  )
}

export function CopyBox({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false)
  const id = useId()
  const copy = async () => {
    const field = document.getElementById(id) as HTMLInputElement
    try {
      await navigator.clipboard.writeText(value)
    } catch {
      field.select()
      document.execCommand('copy')
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 2500)
  }
  return (
    <div className="copy-box">
      <label htmlFor={id}>{label}</label>
      <div className="copy-row">
        <input id={id} readOnly value={value} onFocus={(event) => event.target.select()} />
        <Button look="plain" onClick={() => void copy()} icon={copied ? <Check size={18} /> : <Copy size={18} />}>
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
    </div>
  )
}
