import { LOGO_RENK, LOGO_VIEWBOX, LOGO_YOL } from '../lib/molaLogo'

/**
 * Mola Kahvesi logosu: kare çerçeve içinde "MOLA". Vektör (src/lib/molaLogo.ts),
 * her boyutta net. Rozet beyaz zeminli, koyu temada da okunur.
 */

/** Yalnız işaret (renk verilebilir: açılış ekranında beyaz vb.) */
export function LogoMark({ className = 'h-8 w-8', color = LOGO_RENK }: { className?: string; color?: string }) {
  return (
    <svg viewBox={LOGO_VIEWBOX} className={className} aria-hidden="true">
      <path fill={color} fillRule="evenodd" d={LOGO_YOL} />
    </svg>
  )
}

/** Yuvarlak köşeli beyaz rozet içinde logo — başlık, giriş ekranı, asistan. */
export function LogoBadge({ className = 'h-8 w-8' }: { className?: string }) {
  return (
    <span className={`inline-grid shrink-0 place-items-center rounded-[22%] bg-[#ffffff] ring-1 ring-black/5 ${className}`}>
      <LogoMark className="h-[70%] w-[70%]" />
    </span>
  )
}

/** Rozet + isim — kenar menüsü, mobil başlık. */
export function Logo({ className = '', size = 'md' }: { className?: string; size?: 'sm' | 'md' }) {
  return (
    <span className={`flex items-center gap-2 ${className}`}>
      <LogoBadge className={size === 'sm' ? 'h-8 w-8' : 'h-9 w-9'} />
      <span
        className={`font-display font-semibold tracking-tight text-brand-800 ${
          size === 'sm' ? 'text-[17px]' : 'text-lg'
        }`}
      >
        Mola Kahvesi
      </span>
    </span>
  )
}
