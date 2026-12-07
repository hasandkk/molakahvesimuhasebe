/**
 * Mola Kahvesi marka işareti: bordo zemin üzerinde kahvesini yudumlayan
 * kadın silueti (altın). Kaynak görsel design/logo-kaynak.jpg; simgeler ve
 * bu rozet ondan kırpılıp küçültüldü (public/*-v2-*).
 */

/** Yuvarlak köşeli rozet — başlık, giriş ekranı. */
export function LogoBadge({ className = 'h-8 w-8' }: { className?: string }) {
  return (
    <img
      src="/logo-v2-256.webp"
      alt=""
      width={256}
      height={256}
      className={`inline-block shrink-0 rounded-[26%] object-cover ${className}`}
    />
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
