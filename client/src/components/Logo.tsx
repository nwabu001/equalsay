/** Two equal bars, and the lower one speaks: an equals sign that is also a speech bubble. */
export function LogoMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="15" fill="var(--navy)" />
      <rect x="12" y="15" width="40" height="13" rx="6.5" fill="var(--yellow)" />
      <path
        d="M18.5 34h27a6.5 6.5 0 0 1 0 13H31l-9.2 8.3a1.7 1.7 0 0 1-2.8-1.3v-7h-.5a6.5 6.5 0 0 1 0-13Z"
        fill="#fff"
      />
    </svg>
  )
}

export function Logo() {
  return (
    <span className="logo">
      <LogoMark />
      <span>EqualSay</span>
    </span>
  )
}
