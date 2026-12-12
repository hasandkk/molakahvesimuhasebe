import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { formatLong, today } from '../lib/date'
import { money, qty } from '../lib/format'
import { byProduct, byStaff, fetchPosSales, PosError, rankingText, titleCase, totals, type PosResult } from '../lib/benimpos'
import { useToast } from '../components/toast'
import { Avatar, Button, Card, DateNav, Empty, ErrorBox, Spinner, Stat, Tabs, TimeInput } from '../components/ui'

/**
 * Canlı ciro — BenimPOS satışlarından.
 * Seçilen gün ve saat aralığında kim ne kadar sattı, hangi üründen kaç
 * tane çıktı. Bugüne bakılırken her dakika kendiliğinden yenilenir.
 */

type Preset = 'gun' | 'sabah' | 'aksam' | 'ozel'

const PRESETS: Record<Exclude<Preset, 'ozel'>, [string, string]> = {
  gun: ['00:00', '23:59'],
  sabah: ['08:00', '15:30'],
  aksam: ['15:30', '23:59'],
}

const REFRESH_MS = 60_000

function nowHHMM() {
  const d = new Date()
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export default function Revenue() {
  const toast = useToast()
  const [date, setDate] = useState(today())
  const [preset, setPreset] = useState<Preset>('gun')
  const [start, setStart] = useState('14:00')
  const [end, setEnd] = useState('18:00')
  const [data, setData] = useState<PosResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<PosError | null>(null)
  const [tab, setTab] = useState<'kisi' | 'urun'>('kisi')
  const reqId = useRef(0)

  const [from, to] = preset === 'ozel' ? [start, end] : PRESETS[preset]
  const isToday = date === today()

  const load = useCallback(async () => {
    const id = ++reqId.current
    setLoading(true)
    try {
      const result = await fetchPosSales({
        startDate: date,
        startTime: `${from}:00`,
        endDate: date,
        endTime: to === '23:59' ? '23:59:59' : `${to}:00`,
      })
      if (id === reqId.current) {
        setData(result)
        setError(null)
      }
    } catch (e) {
      if (id === reqId.current) setError(e instanceof PosError ? e : new PosError(String(e)))
    } finally {
      if (id === reqId.current) setLoading(false)
    }
  }, [date, from, to])

  useEffect(() => {
    setData(null)
    void load()
  }, [load])

  // Bugüne bakılırken dakikada bir yenile; sekme arka plandayken durur
  useEffect(() => {
    if (!isToday) return
    const tick = () => document.visibilityState === 'visible' && void load()
    const t = setInterval(tick, REFRESH_MS)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [isToday, load])

  const sales = useMemo(() => data?.sales ?? [], [data])
  const sum = useMemo(() => totals(sales), [sales])
  const staff = useMemo(() => byStaff(sales), [sales])
  const products = useMemo(() => byProduct(sales), [sales])
  const top = staff[0]?.revenue ?? 0

  async function copyRanking() {
    const toLabel = to === '23:59' ? '24:00' : to
    const range =
      preset !== 'gun' ? `, ${from}–${toLabel}` : isToday ? `, saat ${nowHHMM()} itibarıyla` : ''
    const period = `${formatLong(date)}${range}`
    try {
      await navigator.clipboard.writeText(rankingText(sales, period))
      toast('Sıralama kopyalandı — gruba yapıştırabilirsin')
    } catch {
      toast('Kopyalanamadı', 'info')
    }
  }

  const updated = data ? new Date(data.fetchedAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : null

  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-stone-900">Canlı Ciro</h1>
          <p className="truncate text-sm text-stone-500">
            BenimPOS · {formatLong(date)}
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => void load()} disabled={loading}>
          {loading ? 'Yükleniyor…' : '↻ Yenile'}
        </Button>
      </div>

      <DateNav value={date} onChange={setDate} />

      <Tabs
        active={preset}
        onChange={setPreset}
        tabs={[
          { id: 'gun', label: 'Bütün gün' },
          { id: 'sabah', label: 'Sabah 08–15:30' },
          { id: 'aksam', label: 'Akşam 15:30–' },
          { id: 'ozel', label: 'Özel saat' },
        ]}
      />
      {preset === 'ozel' && (
        <div className="flex items-center gap-2 rounded-2xl border border-stone-200 bg-white p-3 text-sm shadow-sm">
          <TimeInput value={start} onChange={(e) => e.target.value && setStart(e.target.value)} aria-label="Başlangıç" />
          <span className="text-stone-500">–</span>
          <TimeInput value={end} onChange={(e) => e.target.value && setEnd(e.target.value)} aria-label="Bitiş" />
          {isToday && (
            <button type="button" className="ml-auto text-xs font-medium text-brand-700" onClick={() => setEnd(nowHHMM())}>
              şu ana kadar
            </button>
          )}
        </div>
      )}

      {error && (
        <ErrorBox
          message={
            error.code === 'NO_KEYS'
              ? 'BenimPOS anahtarları Supabase’e girilmemiş. Tanımlar ekranından değil, Supabase → Edge Functions → Secrets’tan BENIMPOS_API_KEY ve BENIMPOS_SECRET_KEY girilmeli.'
              : error.message
          }
        />
      )}
      {data?.warning && <ErrorBox message={`BenimPOS: ${data.warning} (modül bitişi ${data.expiresAt ?? '?'})`} />}

      {loading && !data && !error && <Spinner label="BenimPOS’tan satışlar alınıyor…" />}

      {data && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Stat label="Ciro" value={money(sum.revenue)} tone="good" sub={`${from} – ${to === '23:59' ? '24:00' : to}`} />
            <Stat
              label="Satış"
              value={String(sum.count)}
              sub={`ort. ${money(sum.average)}${sum.cancelled ? ` · ${sum.cancelled} iptal` : ''}`}
            />
          </div>

          <Tabs
            active={tab}
            onChange={setTab}
            tabs={[
              { id: 'kisi', label: 'Çalışana göre' },
              { id: 'urun', label: 'Ürüne göre' },
            ]}
          />

          {tab === 'kisi' ? (
            <Card
              title="Ciro sıralaması"
              action={
                staff.length > 0 ? (
                  <Button size="sm" variant="secondary" onClick={() => void copyRanking()}>
                    Kopyala
                  </Button>
                ) : undefined
              }
            >
              {staff.length === 0 ? (
                <Empty>Bu aralıkta satış yok.</Empty>
              ) : (
                <ol className="divide-y divide-stone-100">
                  {staff.map((s, i) => (
                    <li key={s.staffId} className="py-2.5">
                      <div className="flex items-center gap-3">
                        <span className="w-6 shrink-0 text-center text-lg">{['🥇', '🥈', '🥉'][i] ?? <span className="text-sm text-stone-400">{i + 1}</span>}</span>
                        <Avatar name={titleCase(s.name)} size="sm" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-stone-900">{titleCase(s.name)}</span>
                          <span className="block text-xs text-stone-500">
                            {s.sales} satış · {qty(s.items)} ürün · son {s.lastTime.slice(11, 16)}
                          </span>
                        </span>
                        <span className="shrink-0 text-base font-bold tabular-nums text-stone-900">{money(s.revenue)}</span>
                      </div>
                      <div className="ml-9 mt-1.5 h-1.5 overflow-hidden rounded-full bg-stone-100">
                        <div className="h-full rounded-full bg-gold-400" style={{ width: `${top ? (s.revenue / top) * 100 : 0}%` }} />
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </Card>
          ) : (
            <Card title="Ürün satışları">
              {products.length === 0 ? (
                <Empty>Bu aralıkta ürün satışı yok.</Empty>
              ) : (
                <ul className="divide-y divide-stone-100">
                  {products.map((p) => {
                    const leaders = [...p.byStaff.entries()].sort((a, b) => b[1] - a[1])
                    return (
                      <li key={p.name} className="py-2.5">
                        <div className="flex items-baseline justify-between gap-3">
                          <span className="min-w-0 truncate text-sm font-semibold text-stone-900">{p.name}</span>
                          <span className="shrink-0 text-sm tabular-nums text-stone-900">
                            <strong>{qty(p.quantity)}</strong> adet · {money(p.amount)}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-stone-500">
                          {leaders.map(([name, n], i) => (
                            <span key={name}>
                              {i > 0 && ' · '}
                              {i === 0 && leaders.length > 1 ? '🏆 ' : ''}
                              {name} {qty(n)}
                            </span>
                          ))}
                        </p>
                      </li>
                    )
                  })}
                </ul>
              )}
            </Card>
          )}

          <p className="text-center text-xs text-stone-400">
            Son güncelleme {updated}
            {isToday ? ' · her dakika yenilenir' : ''}
            {data.expiresAt ? ` · API modülü ${data.expiresAt} tarihine kadar` : ''}
          </p>
        </>
      )}
    </>
  )
}
