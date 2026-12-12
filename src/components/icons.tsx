/**
 * Menü ikonları.
 *
 * Emoji kullanılıyordu; her cihazda farklı görünüyor (Android, iOS ve
 * Windows'un kendi emoji setleri var) ve marka renkleriyle hiç ilgisi
 * olmayan renkler taşıyorlar. Bunlar tek renk, currentColor ile çizilir —
 * seçili sekmede bordo, diğerlerinde gri olurlar.
 */
type IconProps = { className?: string }

const base = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.7,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
  focusable: 'false' as const,
}

export function IconHome({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M3.5 11.5 12 4l8.5 7.5" />
      <path d="M6 10.2V20h12v-9.8" />
      <path d="M10 20v-5h4v5" />
    </svg>
  )
}

export function IconShifts({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <rect x="3.5" y="5.5" width="17" height="15" rx="2.5" />
      <path d="M3.5 10h17" />
      <path d="M8 3.5v4M16 3.5v4" />
      <path d="M7.5 13.5h4M7.5 17h9" />
    </svg>
  )
}

export function IconStock({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M12 3.5 20.5 8v8L12 20.5 3.5 16V8z" />
      <path d="M3.5 8 12 12.5 20.5 8" />
      <path d="M12 12.5v8" />
    </svg>
  )
}

export function IconPayroll({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <rect x="2.5" y="6" width="19" height="12" rx="2.5" />
      <circle cx="12" cy="12" r="2.8" />
      <path d="M6 10v4M18 10v4" />
    </svg>
  )
}

export function IconReports({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M4 4v16h16" />
      <path d="M8.5 17v-4M13 17v-7.5M17.5 17v-5.5" />
    </svg>
  )
}

export function IconSettings({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M4 7h8.5M17 7h3" />
      <circle cx="14.7" cy="7" r="2.2" />
      <path d="M4 17h8.5M17 17h3" />
      <circle cx="14.7" cy="17" r="2.2" />
      <path d="M4 12h3.5M12 12h8" />
      <circle cx="9.7" cy="12" r="2.2" />
    </svg>
  )
}

export function IconExpenses({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M6.5 3.5h11a1.5 1.5 0 0 1 1.5 1.5v15.5l-3-2-2 2-2-2-2 2-3-2V5a1.5 1.5 0 0 1 1.5-1.5z" />
      <path d="M9 8h6M9 11.5h6" />
    </svg>
  )
}

export function IconTeam({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <circle cx="9" cy="8.5" r="3" />
      <path d="M3.5 19.5c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5" />
      <circle cx="16.5" cy="9.5" r="2.4" />
      <path d="M15.5 14.6c2.4-.3 4.4 1.2 5 4.4" />
    </svg>
  )
}

export function IconMore({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.8" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.8" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.8" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.8" />
    </svg>
  )
}

export function IconSun({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7" />
    </svg>
  )
}

export function IconMoon({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M19.5 14.6A7.8 7.8 0 0 1 9.4 4.5a7.8 7.8 0 1 0 10.1 10.1z" />
    </svg>
  )
}

export function IconTrend({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M3.5 17.5 9 12l3.5 3.5 8-8" />
      <path d="M15 7.5h5.5V13" />
    </svg>
  )
}

export function IconChat({ className }: IconProps) {
  return (
    <svg {...base} className={className}>
      <path d="M4.5 6.5a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H10l-4 3.5v-3.5h0a1.5 1.5 0 0 1-1.5-1.5z" />
      <path d="M8.5 9.5h7M8.5 12.5h4.5" />
    </svg>
  )
}
