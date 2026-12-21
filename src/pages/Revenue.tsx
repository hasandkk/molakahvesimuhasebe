import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { formatLong, nowIstanbul, today } from '../lib/date'
import { money, qty } from '../lib/format'
import { byProduct, fetchPosSales, PosError, totals, type PosResult } from '../lib/benimpos'
import { adetPuani, donemEtiketi, ekipSiralamaMetni, ekipSiralamasi, kademeKalanMetni, satisEkibi, type EkipVardiya } from '../lib/ciroEkip'
import { fetchShifts } from '../lib/gunSonu'
import { useOnRefresh } from '../lib/refresh'
import { useToast } from '../components/toast'
import { HedefBar, HedefCard } from '../components/HedefCard'
import { yuzde } from '../lib/hedef'
import { grupEtiketi } from '../lib/kademePrim'
import { primHesapla, tabloFor } from '../lib/prim'
import { gorselPaylas, kademeGorseli, siralamaGorseli } from '../lib/paylasimGorsel'
import { Link } from 'react-router-dom'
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
  return nowIstanbul().time.slice(0, 5)
}

export default function Revenue() {
  const toast = useToast()
  const [date, setDate] = useState(today())
  const [preset, setPreset] = useState<Preset>('gun')
  const [start, setStart] = useState('14:00')
  const [end, setEnd] = useState('18:00')
  const [data, setData] = useState<PosResult | null>(null)
  const [shifts, setShifts] = useState<EkipVardiya[]>([])
  const [ekipHedef, setEkipHedef] = useState(0)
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
      const [result, vardiyalar] = await Promise.all([
        fetchPosSales({
          startDate: date,
          startTime: `${from}:00`,
          endDate: date,
          endTime: to === '23:59' ? '23:59:59' : `${to}:00`,
        }),
        fetchShifts(date),
      ])
      if (id === reqId.current) {
        setData(result)
        setShifts(vardiyalar)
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

  useOnRefresh(() => void load())

  const sales = useMemo(() => data?.sales ?? [], [data])
  const sum = useMemo(() => totals(sales), [sales])
  const pencere = useMemo(
    () => ({ startDate: date, startTime: `${from}:00`, endDate: date, endTime: to === '23:59' ? '23:59:59' : `${to}:00` }),
    [date, from, to],
  )
  // Satış, o an standda vardiyada olan herkese yazılır; satışı olmayan vardiyalar 0 ₺
  const teams = useMemo(
    () => ekipSiralamasi(sales, shifts, pencere, isToday ? { date, time: `${nowHHMM()}:00` } : undefined),
    // data değişince (dakikalık yenileme) "şu an" da güncellensin
    [sales, shifts, pencere, isToday, date, data],
  )
  const products = useMemo(() => byProduct(sales), [sales])
  const top = Math.max(0, ...teams.map((t) => t.revenue))
  // Ürün başına kim kaç tane sattı — vardiya ekibine göre; sıra tek kişilik
  // vardiyada adet ×1,4 sayılarak (ödül kıyası), gösterilen adet gerçek
  const urunEkip = useMemo(() => {
    const active = shifts.filter((v) => v.kind === 'vardiya' && v.start && v.end)
    const m = new Map<string, Map<string, { names: string[]; adet: number }>>()
    for (const s of sales) {
      if (s.cancelled) continue
      const e = satisEkibi(s, active)
      const k = e.names.join(' + ')
      for (const l of s.lines) {
        const pm = m.get(l.name) ?? new Map()
        const row = pm.get(k) ?? { names: e.names, adet: 0 }
        row.adet += l.quantity
        pm.set(k, row)
        m.set(l.name, pm)
      }
    }
    return m
  }, [sales, shifts])

  async function copyRanking() {
    const simdi = isToday ? { date, time: `${nowHHMM()}:00` } : undefined
    try {
      await navigator.clipboard.writeText(ekipSiralamaMetni(teams, donemEtiketi(pencere, simdi)))
      toast('Sıralama kopyalandı — gruba yapıştırabilirsin')
    } catch {
      toast('Kopyalanamadı', 'info')
    }
  }

  // Şu an vardiyada olanların bir sonraki prim basamağına kalanı (yalnız bugün, tüm gün)
  const kademeMetni = useMemo(() => {
    if (!isToday || preset !== 'gun') return null
    return kademeKalanMetni(teams, donemEtiketi(pencere, { date, time: `${nowHHMM()}:00` }), (ciro, kisi, stand) => {
      const t = tabloFor(kisi, stand, date)
      return t ? primHesapla(ciro, t) : null
    })
    // data değişince (dakikalık yenileme) saat de güncellensin
  }, [teams, isToday, preset, pencere, date, data])

  async function copyKademe() {
    if (!kademeMetni) return
    try {
      await navigator.clipboard.writeText(kademeMetni)
      toast('Kademe durumu kopyalandı — gruba yapıştırabilirsin')
    } catch {
      toast('Kopyalanamadı', 'info')
    }
  }

  const [gorselHazirlaniyor, setGorselHazirlaniyor] = useState<'' | 'kademe' | 'sira'>('')
  async function gorsel(tur: 'kademe' | 'sira') {
    setGorselHazirlaniyor(tur)
    try {
      const simdi = isToday ? { date, time: `${nowHHMM()}:00` } : undefined
      const period = donemEtiketi(pencere, simdi)
      const blob = tur === 'kademe' ? await kademeGorseli(teams, period, date) : await siralamaGorseli(teams, period)
      const sonuc = await gorselPaylas(blob, `${tur === 'kademe' ? 'kademe-durumu' : 'ciro-siralamasi'}-${date}.png`)
      if (sonuc === 'indirildi') toast('Görsel indirildi — WhatsApp’tan gönderebilirsin')
    } catch {
      toast('Görsel oluşturulamadı', 'info')
    } finally {
      setGorselHazirlaniyor('')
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
          { id: 'gun', label: 'Tüm gün' },
          { id: 'sabah', label: 'Sabah' },
          { id: 'aksam', label: 'Akşam' },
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

          {preset === 'gun' && (
            <HedefCard
              sales={sales}
              shifts={shifts}
              teams={teams}
              period={donemEtiketi(pencere, isToday ? { date, time: `${nowHHMM()}:00` } : undefined)}
              onTargets={(h) => setEkipHedef(h.get('ekip') ?? 0)}
            />
          )}

          <Tabs
            active={tab}
            onChange={setTab}
            tabs={[
              { id: 'kisi', label: 'Çalışana göre' },
              { id: 'urun', label: 'Ürüne göre' },
            ]}
          />

          {tab === 'kisi' ? (
            <>
            <Card
              title="Ciro sıralaması"
              action={
                teams.length > 0 ? (
                  <div className="flex gap-2">
                    <Button size="sm" variant="secondary" disabled={gorselHazirlaniyor !== ''} onClick={() => void gorsel('sira')}>
                      {gorselHazirlaniyor === 'sira' ? 'Hazırlanıyor…' : 'Görsel'}
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => void copyRanking()}>
                      Kopyala
                    </Button>
                  </div>
                ) : undefined
              }
            >
              <p className="mb-2 text-xs text-stone-500">Sırada tek kişilik vardiyanın cirosu ×1,5 sayılır; yazan rakamlar gerçek.</p>
              {teams.length === 0 ? (
                <Empty>Bu aralıkta satış ve vardiya yok.</Empty>
              ) : (
                <ol className="divide-y divide-stone-100">
                  {teams.map((s, i) => (
                    <li key={s.names.join('|')} className="py-2.5">
                      <div className="flex items-center gap-3">
                        <span className={`w-6 shrink-0 text-center text-sm font-semibold ${i < 3 ? 'text-gold-600' : 'text-stone-400'}`}>{i + 1}</span>
                        <Avatar name={s.names[0]} size="sm" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-stone-900">{s.names.join(' + ')}{s.bitti ? ' ☕' : ''}</span>
                          <span className="block truncate text-xs text-stone-500">
                            {s.sales} satış{s.stand ? ` · ${s.stand}` : ''}
                            {preset === 'gun' && grupEtiketi(s.stand, date) ? ` · ${grupEtiketi(s.stand, date)}` : ''}
                          </span>
                          {preset === 'gun' && <KademeSatir ciro={s.revenue} kisi={s.names.length} stand={s.stand} tarih={date} />}
                        </span>
                        <span className="shrink-0 text-right">
                          <span className="block text-base font-bold tabular-nums text-stone-900">{money(s.revenue)}</span>
                          {ekipHedef > 0 && preset === 'gun' && (
                            <span className="block text-xs tabular-nums text-stone-500">hedef %{yuzde(s.revenue, ekipHedef)}</span>
                          )}
                        </span>
                      </div>
                      {ekipHedef > 0 && preset === 'gun' ? (
                        <div className="ml-9 mt-1.5">
                          <HedefBar value={s.revenue} target={ekipHedef} />
                        </div>
                      ) : (
                        <div className="ml-9 mt-1.5 h-1.5 overflow-hidden rounded-full bg-stone-100">
                          <div className="h-full rounded-full bg-gold-400" style={{ width: `${top ? (s.revenue / top) * 100 : 0}%` }} />
                        </div>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </Card>
            {kademeMetni && (
              <Card
                title="Prim basamağına kalan"
                action={
                  <div className="flex gap-2">
                    <Button size="sm" variant="secondary" disabled={gorselHazirlaniyor !== ''} onClick={() => void gorsel('kademe')}>
                      {gorselHazirlaniyor === 'kademe' ? 'Hazırlanıyor…' : 'Görsel'}
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => void copyKademe()}>
                      Kopyala
                    </Button>
                  </div>
                }
              >
                <p className="mb-2 text-xs text-stone-500">Yalnız şu an vardiyada olanlar; vardiyası bitenler ve başlamayanlar yazılmaz.</p>
                <pre className="whitespace-pre-wrap break-words rounded-lg bg-stone-50 p-3 font-sans text-sm leading-relaxed text-stone-800">{kademeMetni}</pre>
              </Card>
            )}
            </>
          ) : (
            <Card title="Ürün satışları">
              {products.length === 0 ? (
                <Empty>Bu aralıkta ürün satışı yok.</Empty>
              ) : (
                <>
                <p className="mb-2 text-xs text-stone-500">Kim kaç tane sattı vardiya ekibine göre; sırada tek kişilik vardiyanın adedi ×1,4 sayılır.</p>
                <ul className="divide-y divide-stone-100">
                  {products.map((p) => {
                    const leaders = [...(urunEkip.get(p.name)?.values() ?? [])]
                      .sort((a, b) => adetPuani(b.adet, b.names.length) - adetPuani(a.adet, a.names.length))
                      .map((x) => [x.names.join(' + '), x.adet] as const)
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
                              {name} {qty(n)}
                            </span>
                          ))}
                        </p>
                      </li>
                    )
                  })}
                </ul>
                </>
              )}
            </Card>
          )}

          <Link
            to="/karsilastirma"
            className="flex items-center justify-between rounded-2xl border border-stone-200 bg-white px-4 py-3 text-sm shadow-sm active:bg-stone-50"
          >
            <span>
              <span className="block font-semibold text-stone-900">Haftalık ve aylık karşılaştırma</span>
              <span className="block text-xs text-stone-500">Geçen haftaya göre, en iyi günler</span>
            </span>
            <span className="text-stone-400">›</span>
          </Link>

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

/** Sıralamada ekibin kademe durumu: hangi kademede, bir sonrakine ne kaldı */
function KademeSatir({ ciro, kisi, stand, tarih }: { ciro: number; kisi: number; stand: string | null; tarih: string }) {
  const t = tabloFor(kisi, stand, tarih)
  if (!t) return null
  const r = primHesapla(ciro, t)
  const kb = kisi > 1 ? ' kişi başı' : ''
  return (
    <span className="block truncate text-xs">
      {r.primKisi > 0 ? (
        <strong className="text-emerald-700">
          {r.ad} · {money(r.primKisi)}
          {kb}
        </strong>
      ) : (
        <span className="text-stone-500">Kademe yok</span>
      )}
      <span className="text-stone-500">
        {' '}
        · {money(Math.round(r.sonraki.kalan))} sonra {money(r.sonraki.prim)}
      </span>
    </span>
  )
}
