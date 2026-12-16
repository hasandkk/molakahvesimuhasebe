import { Suspense, useEffect, useState } from 'react'
import { useQuery } from '../lib/useQuery'
import { fetchReminders } from '../lib/payments'
import { usePullToRefresh } from '../lib/refresh'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { useTheme } from '../lib/theme'
import { Logo } from './Logo'
import { ToastProvider } from './toast'
import {
  IconChat,
  IconExpenses,
  IconHome,
  IconMoon,
  IconMore,
  IconPayroll,
  IconReports,
  IconSettings,
  IconShifts,
  IconStock,
  IconSun,
  IconTeam,
  IconTrend,
} from './icons'

/**
 * Sayfa paketleri küçük (2-4 KB). Tarayıcı boşa düştüğünde hepsini indir ki
 * menüye dokunulduğunda geçiş beklemesiz olsun.
 */
function usePrefetchPages() {
  useEffect(() => {
    const prefetch = () => {
      void import('../pages/Shifts')
      void import('../pages/Stock')
      void import('../pages/Employees')
      void import('../pages/Expenses')
      void import('../pages/Payroll')
      void import('../pages/Reports')
      void import('../pages/Settings')
      void import('../pages/Revenue')
      void import('../pages/Analysis')
      void import('../pages/PrimDefteri')
      void import('../pages/Assistant')
    }
    const idle = window.requestIdleCallback
    if (idle) {
      const handle = idle(prefetch, { timeout: 3000 })
      return () => window.cancelIdleCallback?.(handle)
    }
    const timer = setTimeout(prefetch, 1500)
    return () => clearTimeout(timer)
  }, [])
}

/** Sayfa paketi inerken gösterilen iskelet — boş ekran yerine. */
function PageSkeleton() {
  return (
    <div className="space-y-4">
      <div className="h-6 w-40 animate-pulse rounded-lg bg-stone-200" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-20 animate-pulse rounded-2xl bg-stone-200" />
        ))}
      </div>
      <div className="h-48 animate-pulse rounded-2xl bg-stone-200" />
    </div>
  )
}

/**
 * Alt menüde sadece sık kullanılan ekranlar var. Şu an az kullanılan Stok,
 * Harcama ve Rapor alt barı kalabalık yapmasın diye tek bir "Diğer"
 * düğmesinin arkasına alındı; dokununca küçük bir panelde açılıyor.
 * Tanımlar (stand, çalışan, ürün ekleme) ayda bir açılıyor; mobilde başlıktaki
 * dişlide. Masaüstü kenar menüsünde hepsi açık duruyor — orada yer sorunu yok.
 */
const PRIMARY_NAV = [
  { to: '/', label: 'Özet', Icon: IconHome, end: true },
  { to: '/asistan', label: 'Asistan', Icon: IconChat, end: false },
  { to: '/ciro', label: 'Ciro', Icon: IconTrend, end: false },
  { to: '/vardiya', label: 'Vardiya', Icon: IconShifts, end: false },
]

const MORE_GROUPS = [
  {
    title: 'Günlük işler',
    items: [
      { to: '/maas', label: 'Maaş', hint: 'Haftalık maaş, prim, avans', Icon: IconPayroll, end: false },
      { to: '/harcama', label: 'Harcama', hint: 'Kira, maaş, faturalar, tüm harcamalar', Icon: IconExpenses, end: false },
      { to: '/prim-defteri', label: 'Prim defteri', hint: 'Günün primleri ve kazananlar, serbest not', Icon: IconPayroll, end: false },
      { to: '/ekip', label: 'Ekip', hint: 'Çalışanlar, standlara göre', Icon: IconTeam, end: false },
    ],
  },
  {
    title: 'Rapor ve analiz',
    items: [
      { to: '/karsilastirma', label: 'Analiz', hint: 'Karşılaştırma, çalışan performansı, prim önerileri', Icon: IconTrend, end: false },
      { to: '/stok', label: 'Stok', hint: 'Günlük satış, sayım, transfer', Icon: IconStock, end: false },
      { to: '/raporlar', label: 'Rapor', hint: 'Geçmiş, PDF çıktılar', Icon: IconReports, end: false },
    ],
  },
]

const MORE_NAV = MORE_GROUPS.flatMap((g) => g.items)

const NAV = [...PRIMARY_NAV, ...MORE_NAV]

const SETTINGS_NAV = { to: '/tanimlar', label: 'Tanımlar', Icon: IconSettings, end: false }

export default function Layout() {
  const { displayName, signOut } = useAuth()
  const { theme, toggle: toggleTheme } = useTheme()
  usePrefetchPages()
  const ptr = usePullToRefresh(true)
  // Diğer menüsündeki rozetler: geciken ödeme sayısı
  const { data: reminders } = useQuery(() => fetchReminders().catch(() => []), [])
  const overdue = (reminders ?? []).filter((i) => i.status === 'gecikti').length
  const badges: Record<string, number> = { '/harcama': overdue }
  // Düğme gidilecek modu gösterir: gecedeyken güneş, gündüzdeyken ay.
  const ThemeIcon = theme === 'dark' ? IconSun : IconMoon
  const themeLabel = theme === 'dark' ? 'Gündüz moduna geç' : 'Gece moduna geç'

  const { pathname } = useLocation()
  const [moreOpen, setMoreOpen] = useState(false)
  // Hangi "Diğer" ekranındayız? Alt barda düğmenin etiketi onu göstersin.
  const currentMore = MORE_NAV.find((item) => pathname.startsWith(item.to))

  // Sayfa değişince paneli kapat
  useEffect(() => setMoreOpen(false), [pathname])

  // Esc ile kapat
  useEffect(() => {
    if (!moreOpen) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMoreOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [moreOpen])

  return (
    <ToastProvider>
    <div className="min-h-dvh md:flex">
      {/* Masaüstü kenar menüsü */}
      <aside className="hidden w-56 shrink-0 flex-col border-r border-stone-200 bg-white md:flex">
        <div className="px-4 py-5">
          <Link to="/" aria-label="Özet sayfasına git" className="inline-block rounded-lg">
            <Logo />
          </Link>
          <div className="mt-1 text-xs text-stone-500">Stand yönetimi</div>
        </div>
        <nav className="flex-1 space-y-1 px-2">
          {[...NAV, SETTINGS_NAV].map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium transition ${
                  isActive
                    ? 'bg-brand-100 text-brand-900 shadow-[inset_3px_0_0_var(--color-gold-500)]'
                    : 'text-stone-600 hover:bg-stone-100'
                }`
              }
            >
              <item.Icon className="h-[18px] w-[18px] shrink-0" />
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-stone-200 p-3">
          <button
            onClick={toggleTheme}
            className="mb-1 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm text-stone-600 hover:bg-stone-100"
          >
            <ThemeIcon className="h-[18px] w-[18px]" />
            {theme === 'dark' ? 'Gündüz modu' : 'Gece modu'}
          </button>
          <div className="truncate px-1 pb-2 text-xs text-stone-500">{displayName}</div>
          <button
            onClick={() => void signOut()}
            className="w-full rounded-xl px-3 py-2 text-left text-sm text-stone-600 hover:bg-stone-100"
          >
            Çıkış yap
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobil başlık — kaydırırken üstte kalır */}
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-gold-300/60 bg-white/95 px-4 py-3 backdrop-blur md:hidden">
          <Link to="/" aria-label="Özet sayfasına git" className="-m-1 rounded-lg p-1 active:bg-stone-100">
            <Logo size="sm" />
          </Link>
          <span className="-mr-2 flex items-center gap-1">
            <button
              onClick={toggleTheme}
              aria-label={themeLabel}
              title={themeLabel}
              className="grid h-9 w-9 place-items-center rounded-lg text-stone-700 active:bg-stone-100"
            >
              <ThemeIcon className="h-[19px] w-[19px]" />
            </button>
            <NavLink
              to={SETTINGS_NAV.to}
              aria-label="Tanımlar"
              className={({ isActive }) =>
                `grid h-9 w-9 place-items-center rounded-lg text-base active:bg-stone-100 ${
                  isActive ? 'bg-brand-100' : ''
                }`
              }
            >
              <SETTINGS_NAV.Icon className="h-[18px] w-[18px]" />
            </NavLink>
          </span>
        </header>

        {/* Aşağı çekip yenile göstergesi */}
        {(ptr.pull > 0 || ptr.busy) && (
          <div
            aria-live="polite"
            className="pointer-events-none fixed inset-x-0 z-30 flex justify-center md:hidden"
            style={{ top: `calc(3.6rem + env(safe-area-inset-top) + ${ptr.busy ? 12 : ptr.pull * 0.6}px)` }}
          >
            <span
              className={`grid h-9 w-9 place-items-center rounded-full border border-stone-200 bg-white text-brand-700 shadow-md ${ptr.busy ? 'animate-spin' : ''}`}
              style={ptr.busy ? undefined : { transform: `rotate(${ptr.pull * 3}deg)`, opacity: Math.min(1, ptr.pull / 40) }}
            >
              {ptr.busy ? '↻' : ptr.ready ? '↻' : '↓'}
            </span>
            <span className="sr-only">{ptr.busy ? 'Yenileniyor' : ptr.ready ? 'Bırakınca yenilenecek' : ''}</span>
          </div>
        )}

        <main className="flex-1 px-4 py-4 pb-[calc(5rem+env(safe-area-inset-bottom))] md:px-6 md:py-6 md:pb-6">
          <div className="mx-auto w-full max-w-5xl space-y-4">
            <Suspense fallback={<PageSkeleton />}>
              <Outlet />
            </Suspense>
          </div>
        </main>

        {/* "Diğer" paneli — alt barın hemen üstünde açılır */}
        {moreOpen && (
          <>
            <button
              aria-label="Kapat"
              onClick={() => setMoreOpen(false)}
              className="fixed inset-0 z-30 bg-black/40 md:hidden"
            />
            <div
              role="dialog"
              aria-label="Diğer ekranlar"
              className="fixed inset-x-3 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-40 rounded-2xl border border-stone-200 bg-white p-2 shadow-xl md:hidden"
            >
              {MORE_GROUPS.map((g) => (
              <div key={g.title}>
              <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-stone-400">{g.title}</p>
              <ul>
                {g.items.map((item) => (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      className={({ isActive }) =>
                        `flex items-center gap-3 rounded-xl px-3 py-3 transition active:bg-stone-100 ${
                          isActive ? 'bg-brand-50' : ''
                        }`
                      }
                    >
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-100 text-brand-800">
                        <item.Icon className="h-5 w-5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-stone-900">{item.label}</span>
                        <span className="block text-xs text-stone-500">{item.hint}</span>
                      </span>
                      {badges[item.to] ? (
                        <span className="shrink-0 rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white" aria-label={`${badges[item.to]} geciken ödeme`}>
                          {badges[item.to]}
                        </span>
                      ) : null}
                    </NavLink>
                  </li>
                ))}
              </ul>
              </div>
              ))}
            </div>
          </>
        )}

        {/* Her ekrandan asistan: o ekrana uygun hazır sorularla açılır */}
        {!pathname.startsWith('/asistan') && (
          <Link
            to="/asistan"
            state={{ from: pathname }}
            aria-label="Asistana sor"
            className={`fixed right-3 z-30 grid h-11 w-11 place-items-center rounded-full bg-brand-700 text-onbrand shadow-lg ring-2 ring-gold-300 transition active:scale-95 md:bottom-6 md:right-6 ${
              ['/vardiya', '/stok'].some((p) => pathname.startsWith(p))
                ? 'bottom-[calc(8.75rem+env(safe-area-inset-bottom))]'
                : 'bottom-[calc(4.75rem+env(safe-area-inset-bottom))]'
            }`}
          >
            <IconChat className="h-5 w-5" />
          </Link>
        )}

        {/* Mobil alt menü */}
        <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-stone-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
          {PRIMARY_NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `relative flex min-w-0 flex-col items-center gap-0.5 px-0.5 py-2 text-[10px] font-medium leading-none transition ${
                  isActive ? 'text-brand-800' : 'text-stone-500'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && <span aria-hidden className="absolute top-0 h-0.5 w-8 rounded-full bg-gold-400" />}
                  <span
                    className={`grid h-7 w-10 place-items-center rounded-lg transition ${
                      isActive ? 'bg-brand-100' : ''
                    }`}
                  >
                    <item.Icon className="h-[18px] w-[18px]" />
                  </span>
                  <span className="w-full truncate pt-px text-center leading-[1.25]">{item.label}</span>
                </>
              )}
            </NavLink>
          ))}

          {/* Diğer: Maaş, Harcama, Ekip, Analiz, Stok, Rapor. O ekranlardan birindeyken etiketi onun adını alır. */}
          <button
            onClick={() => setMoreOpen((v) => !v)}
            aria-expanded={moreOpen}
            className={`relative flex min-w-0 flex-col items-center gap-0.5 px-0.5 py-2 text-[10px] font-medium leading-none transition ${
              currentMore || moreOpen ? 'text-brand-800' : 'text-stone-500'
            }`}
          >
            {currentMore && <span aria-hidden className="absolute top-0 h-0.5 w-8 rounded-full bg-gold-400" />}
            {overdue > 0 && (
              <span className="absolute right-[calc(50%-1.4rem)] top-1 h-2.5 w-2.5 rounded-full border-2 border-white bg-red-600" aria-label={`${overdue} geciken ödeme`} />
            )}
            <span
              className={`grid h-7 w-10 place-items-center rounded-lg transition ${
                currentMore || moreOpen ? 'bg-brand-100' : ''
              }`}
            >
              {currentMore ? (
                <currentMore.Icon className="h-[18px] w-[18px]" />
              ) : (
                <IconMore className="h-[18px] w-[18px]" />
              )}
            </span>
            <span className="w-full truncate pt-px text-center leading-[1.25]">{currentMore?.label ?? 'Diğer'}</span>
          </button>
        </nav>
      </div>
    </div>
    </ToastProvider>
  )
}
