import { useRef, useState } from 'react'
import { addDays, formatLong, formatMonth, formatWeekday, today, weekDays } from '../lib/date'
import { standColor } from '../lib/standColor'
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react'

export function Card({
  title,
  action,
  children,
  className = '',
  bodyClassName = 'p-4',
  accent,
}: {
  title?: ReactNode
  action?: ReactNode
  children: ReactNode
  className?: string
  bodyClassName?: string
  /** Kartın üstünde ince renk şeridi (stand rengi). */
  accent?: string
}) {
  return (
    <section
      className={`overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm ${className}`}
      style={accent ? { borderTopColor: accent, borderTopWidth: 4 } : undefined}
    >
      {(title || action) && (
        <header
          className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 px-4 py-3"
          style={accent ? { background: `color-mix(in srgb, ${accent} 12%, transparent)` } : undefined}
        >
          <h2 className="min-w-0 font-display text-[15px] font-semibold text-stone-800">{title}</h2>
          {action}
        </header>
      )}
      <div className={bodyClassName}>{children}</div>
    </section>
  )
}

/**
 * Kapalı başlayan kart. Formlar (yeni stand, prim ekleme…) telefonda asıl
 * listeyi ekranın dibine itiyordu; artık liste üstte kalıyor, form
 * dokununca açılıyor. `summary` kapalıyken görünen tek satırlık özet.
 */
export function CollapsibleCard({
  title,
  summary,
  openLabel = 'aç',
  children,
  defaultOpen = false,
}: {
  title: ReactNode
  summary?: ReactNode
  openLabel?: string
  children: ReactNode
  defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  const empty = !open && !summary
  return (
    <Card
      title={title}
      bodyClassName={empty ? '' : 'p-4'}
      action={
        <button
          onClick={() => setOpen((v) => !v)}
          className="text-xs font-medium text-brand-700"
          aria-expanded={open}
        >
          {open ? 'gizle ▴' : `${openLabel} ▾`}
        </button>
      }
    >
      {open ? children : summary ? <div className="text-sm text-stone-600">{summary}</div> : null}
    </Card>
  )
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  size?: 'sm' | 'md' | 'icon'
}

export function Button({ variant = 'primary', size = 'md', className = '', ...props }: ButtonProps) {
  const base =
    'inline-flex select-none items-center justify-center gap-1.5 rounded-xl font-medium transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50'
  // Dokunma hedefleri en az ~36-44px; mobilde parmakla isabet ettirmek için.
  const sizes = {
    sm: 'min-h-9 px-3 py-2 text-xs',
    md: 'min-h-11 px-4 py-2.5 text-sm',
    icon: 'h-9 w-9 shrink-0 p-0 text-base leading-none',
  }
  const variants = {
    primary: 'bg-brand-700 text-onbrand hover:bg-brand-800 active:bg-brand-900',
    secondary: 'bg-stone-100 text-stone-800 hover:bg-stone-200 border border-stone-300',
    ghost: 'text-stone-500 hover:bg-stone-200/70 hover:text-stone-800',
    danger: 'bg-red-50 text-red-700 border border-red-200 hover:bg-red-100',
  }
  return <button className={`${base} ${sizes[size]} ${variants[variant]} ${className}`} {...props} />
}

export function Field({
  label,
  hint,
  children,
  className = '',
}: {
  label: string
  hint?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1 block text-xs font-medium text-stone-600">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-stone-500">{hint}</span>}
    </label>
  )
}

// text-base (16px) mobilde şart: iOS daha küçük yazı tipli bir alana
// odaklanıldığında sayfayı otomatik yakınlaştırıyor.
const controlClass =
  'w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-base text-stone-900 outline-none transition placeholder:text-stone-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 disabled:bg-stone-100 sm:text-sm'

export function Input({ className = '', ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={`${controlClass} ${className}`} {...props} />
}

export function Select({ className = '', ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={`${controlClass} ${className}`} {...props} />
}

/** Saat kutusu — aynı zoom kuralı burada da geçerli. */
export function TimeInput({ className = '', ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      type="time"
      className={`min-h-9 rounded-lg border border-stone-300 bg-white px-2 py-1 text-base tabular-nums text-stone-800 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 sm:text-xs ${className}`}
      {...props}
    />
  )
}

export function Stat({
  label,
  value,
  tone = 'default',
  sub,
}: {
  label: string
  value: ReactNode
  tone?: 'default' | 'good' | 'bad' | 'warn'
  sub?: ReactNode
}) {
  const tones = {
    default: 'text-stone-900',
    good: 'text-emerald-700',
    bad: 'text-red-700',
    warn: 'text-amber-700',
  }
  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-3 shadow-sm sm:p-4">
      <div className="text-xs font-medium text-stone-500">{label}</div>
      <div className={`mt-1 text-xl font-bold leading-tight tracking-tight tabular-nums sm:text-2xl ${tones[tone]}`}>{value}</div>
      {sub && <div className="mt-0.5 text-[11px] leading-tight text-stone-500 sm:text-xs">{sub}</div>}
    </div>
  )
}

export function Spinner({ label = 'Yükleniyor…' }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 py-6 text-sm text-stone-500">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-stone-300 border-t-brand-600" />
      {label}
    </div>
  )
}

export function ErrorBox({ message }: { message: string }) {
  return (
    <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700">{message}</div>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-sm text-stone-500">{children}</p>
}

/**
 * Mobilde iki sütuna sarar, masaüstünde tek sıra olur — yatay kaydırma yok.
 */
export function Tabs<T extends string>({
  tabs,
  active,
  onChange,
}: {
  tabs: { id: T; label: ReactNode }[]
  active: T
  onChange: (id: T) => void
}) {
  return (
    <div className="flex flex-wrap gap-1 rounded-xl bg-stone-200/70 p-1">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          onClick={() => onChange(tab.id)}
          className={`min-h-10 flex-1 basis-[calc(50%-0.25rem)] rounded-lg border-b-2 px-2 py-2 text-sm font-medium transition sm:basis-0 ${
            active === tab.id
              ? 'border-gold-400 bg-white text-stone-900 shadow-sm'
              : 'border-transparent text-stone-600 hover:text-stone-900'
          }`}
        >
          {tab.label}
        </button>
      ))}
    </div>
  )
}

/**
 * Hafta şeridi: seçili günün haftası Pzt–Paz hücreler halinde, tek dokunuşla
 * gün seçilir. Oklar bir hafta kaydırır. Uzak bir tarihe atlamak için takvim
 * düğmesi telefonun kendi tarih seçicisini açar.
 */
export function DateNav({ value, onChange }: { value: string; onChange: (iso: string) => void }) {
  const todayIso = today()
  const days = weekDays(value)
  const inThisWeek = days.includes(todayIso)
  const pickerRef = useRef<HTMLInputElement>(null)

  const openPicker = () => {
    const el = pickerRef.current
    if (!el) return
    try {
      el.showPicker()
    } catch {
      el.focus()
      el.click()
    }
  }

  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-2 shadow-sm">
      <div className="flex items-center justify-between gap-2 px-1 pb-1.5">
        <span className="text-sm font-semibold capitalize text-stone-800">{formatMonth(value)}</span>
        <span className="flex items-center gap-1">
          {!inThisWeek || value !== todayIso ? (
            <button
              type="button"
              onClick={() => onChange(todayIso)}
              className="rounded-lg px-2 py-1 text-xs font-semibold text-brand-800 active:bg-brand-50"
            >
              Bugün
            </button>
          ) : null}
          <span className="relative">
            <button
              type="button"
              onClick={openPicker}
              aria-label="Takvimden tarih seç"
              className="grid h-8 w-8 place-items-center rounded-lg text-stone-600 active:bg-stone-100"
            >
              <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" aria-hidden>
                <rect x="3.5" y="5.5" width="17" height="15" rx="2.5" />
                <path d="M3.5 10h17M8 3.5v4M16 3.5v4" />
              </svg>
            </button>
            <input
              ref={pickerRef}
              type="date"
              value={value}
              onChange={(e) => e.target.value && onChange(e.target.value)}
              tabIndex={-1}
              aria-hidden
              className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
            />
          </span>
        </span>
      </div>
      <div className="flex items-stretch gap-1">
        <button
          type="button"
          onClick={() => onChange(addDays(value, -7))}
          aria-label="Önceki hafta"
          className="w-6 shrink-0 rounded-lg text-lg text-stone-500 active:bg-stone-100"
        >
          ‹
        </button>
        <div className="grid flex-1 grid-cols-7 gap-1">
          {days.map((iso) => {
            const selected = iso === value
            const isToday = iso === todayIso
            return (
              <button
                key={iso}
                type="button"
                onClick={() => onChange(iso)}
                aria-pressed={selected}
                aria-label={formatLong(iso)}
                className={`flex min-w-0 flex-col items-center rounded-xl py-1.5 transition ${
                  selected
                    ? 'bg-brand-800 text-onbrand shadow-sm'
                    : isToday
                      ? 'bg-gold-100 text-stone-900 ring-1 ring-gold-400'
                      : 'text-stone-700 active:bg-stone-100'
                }`}
              >
                <span className={`text-[10px] font-medium leading-tight ${selected ? 'text-onbrand/80' : 'text-stone-500'}`}>
                  {formatWeekday(iso)}
                </span>
                <span className="text-base font-semibold leading-tight tabular-nums">{Number(iso.slice(8))}</span>
              </button>
            )
          })}
        </div>
        <button
          type="button"
          onClick={() => onChange(addDays(value, 7))}
          aria-label="Sonraki hafta"
          className="w-6 shrink-0 rounded-lg text-lg text-stone-500 active:bg-stone-100"
        >
          ›
        </button>
      </div>
    </div>
  )
}

/**
 * Mobilde ekranın altına yapışan işlem çubuğu. Uzun formlarda kaydet
 * düğmesine ulaşmak için başa dönmek gerekmesin diye. Masaüstünde gizli.
 */
export function StickyBar({ children }: { children: ReactNode }) {
  return (
    <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-10 -mx-4 mt-4 border-t border-stone-200 bg-white/95 px-4 py-3 backdrop-blur md:hidden">
      {children}
    </div>
  )
}

/** Standın kalıcı renk noktası. */
export function StandDot({ name, className = 'h-3 w-3' }: { name: string | null | undefined; className?: string }) {
  return (
    <span
      aria-hidden
      className={`inline-block shrink-0 rounded-full ${className}`}
      style={{ background: standColor(name) }}
    />
  )
}

/** Stand adı + renk noktası — kart başlıkları ve listeler için. */
export function StandName({ name, className = '' }: { name: string; className?: string }) {
  return (
    <span className={`inline-flex min-w-0 items-center gap-1.5 ${className}`}>
      <StandDot name={name} />
      <span className="truncate">{name}</span>
    </span>
  )
}

export function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toLocaleUpperCase('tr'))
    .join('')
}

/**
 * Baş harf yuvarlağı. Rengi isimden türetilir, her ekranda aynı kişi aynı
 * renkte görünür; listede göz ucuyla bulmak kolaylaşır.
 */
const AVATAR_TONES = [
  'bg-brand-100 text-brand-800',
  'bg-gold-100 text-gold-700',
  'bg-sky-100 text-sky-800',
  'bg-emerald-100 text-emerald-800',
  'bg-violet-100 text-violet-800',
  'bg-orange-100 text-orange-800',
]

export function Avatar({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' }) {
  let h = 0
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  const tone = AVATAR_TONES[h % AVATAR_TONES.length]
  return (
    <span
      aria-hidden
      className={`grid shrink-0 place-items-center rounded-full font-semibold ${tone} ${
        size === 'sm' ? 'h-7 w-7 text-[11px]' : 'h-9 w-9 text-xs'
      }`}
    >
      {initials(name)}
    </span>
  )
}
