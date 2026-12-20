import { useMemo, useState } from 'react'
import { addDays, formatDayMonth, nowIstanbul, today } from '../lib/date'
import { money } from '../lib/format'
import { useQuery } from '../lib/useQuery'
import { fetchPosSales } from '../lib/benimpos'
import { fetchShiftsRange } from '../lib/gunSonu'
import type { EkipVardiya } from '../lib/ciroEkip'
import {
  ayDilimleri,
  degisim,
  GUNLER,
  gunAnalizi,
  gunStandCiro,
  haftaDilimleri,
  kisiPerformansi,
  haftaninYildizlari,
  yildizlarMetni,
  gramajAdi,
  primOnerileri,
  toplam,
  yuklemeAraligi,
  type Dilim,
  type Kayit,
} from '../lib/karsilastirma'
import { useToast } from '../components/toast'
import { gorselPaylas, yildizlarGorseli } from '../lib/paylasimGorsel'
import { fetchKayitli, kuralKey, setDurum, yeniOneriIste, type KayitliOneri } from '../lib/oneriler'
import { Avatar, Button, Card, Empty, ErrorBox, Spinner, StandName, Tabs } from '../components/ui'

/**
 * Analiz: haftalık/aylık karşılaştırma, en iyi günler, çalışanların
 * haftalık performansı ve veriye dayalı prim önerileri. Veri BenimPOS'tan
 * (son ~2 ay) ve vardiya kayıtlarından.
 */

type Data = { shifts: EkipVardiya[]; rows: Kayit[]; day: string; nowTime: string; analiz: ReturnType<typeof gunAnalizi> }

const oneriCache = new WeakMap<Data, ReturnType<typeof primOnerileri>>()

// 2 aylık veri büyük: ekrana her dönüşte yeniden çekmemek için 5 dk bellekte tutulur
let cache: { at: number; data: Data } | null = null
const CACHE_MS = 5 * 60_000

async function load(): Promise<Data> {
  if (cache && Date.now() - cache.at < CACHE_MS && cache.data.day === today()) return cache.data
  const data = await fetchData()
  cache = { at: Date.now(), data }
  return data
}

// Aşağı çekip yenileyince önbellek boşalsın (useQuery ardından yeniden çeker)
window.addEventListener('app:refresh', () => {
  cache = null
}, { capture: true })

async function fetchData(): Promise<Data> {
  const day = today()
  const range = yuklemeAraligi(day)
  const [pos, shifts] = await Promise.all([
    fetchPosSales({ startDate: range.from, startTime: '00:00:00', endDate: range.to, endTime: '23:59:59' }),
    fetchShiftsRange(range.from, range.to),
  ])
  const nowTime = `${nowIstanbul().time.slice(0, 5)}:00`
  const rows = gunStandCiro(pos.sales, shifts)
  // Sekme değiştirirken yeniden hesaplanmasın diye bir kez
  return { shifts, rows, day, nowTime, analiz: gunAnalizi(rows, day) }
}

const KISA = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz']

const TL = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 })
const tl0 = (n: number) => `${TL.format(Math.round(n))} ₺`

function Change({ value }: { value: number | null }) {
  if (value === null) return <span className="text-xs text-stone-400">—</span>
  const up = value >= 0
  return (
    <span className={`text-xs font-semibold tabular-nums ${up ? 'text-emerald-700' : 'text-red-700'}`}>
      {up ? '▲' : '▼'} %{Math.abs(value)}
    </span>
  )
}

export default function Analysis() {
  const { data, loading, error } = useQuery(load, [])
  const [tab, setTab] = useState<'karsilastir' | 'calisan' | 'oneri'>('karsilastir')

  return (
    <>
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-stone-900">Analiz</h1>
        <p className="text-sm text-stone-500">BenimPOS satışları · son 2 ay</p>
      </div>

      <Tabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'karsilastir', label: 'Karşılaştır' },
          { id: 'calisan', label: 'Çalışanlar' },
          { id: 'oneri', label: 'Prim önerisi' },
        ]}
      />

      {error && <ErrorBox message={error} />}
      {loading && !data && <Spinner label="Son 2 ayın satışları alınıyor…" />}

      {data && tab === 'karsilastir' && <Karsilastirma data={data} />}
      {data && tab === 'calisan' && <Calisanlar data={data} />}
      {data && tab === 'oneri' && <Oneriler data={data} />}
    </>
  )
}

/* ------------------------------------------------------- Karşılaştırma */

function Karsilastirma({ data }: { data: Data }) {
  const [donem, setDonem] = useState<'hafta' | 'ay'>('hafta')
  const d = donem === 'hafta' ? haftaDilimleri(data.day, data.nowTime) : ayDilimleri(data.day, data.nowTime)
  const { bu, once, ch, stands } = useMemo(() => {
    const bu = toplam(data.rows, d.bu)
    const once = toplam(data.rows, d.once)
    const stands = [...new Set(data.rows.map((r) => r.stand))]
      .sort((a, b) => a.localeCompare(b, 'tr'))
      .map((s) => ({ s, a: toplam(data.rows, d.bu, s), b: toplam(data.rows, d.once, s) }))
    return { bu, once, ch: degisim(bu, once), stands }
  }, [data, donem])
  const analiz = data.analiz

  return (
    <>
      <Tabs
        active={donem}
        onChange={setDonem}
        tabs={[
          { id: 'hafta', label: 'Bu hafta' },
          { id: 'ay', label: 'Bu ay' },
        ]}
      />

      <Card>
        <p className="text-xs font-medium uppercase tracking-wide text-stone-500">
          {donem === 'hafta' ? 'Bu hafta, geçen haftanın aynı dönemine göre' : 'Bu ay, geçen ayın aynı günlerine göre'}
        </p>
        <p className="mt-1 text-3xl font-bold tabular-nums text-stone-900">{tl0(bu)}</p>
        <p className="mt-1 text-sm text-stone-600">
          {ch === null ? (
            'Kıyaslanacak geçmiş veri yok.'
          ) : (
            <>
              Önceki dönem {tl0(once)} ·{' '}
              <strong className={ch >= 0 ? 'text-emerald-700' : 'text-red-700'}>
                %{Math.abs(ch)} {ch >= 0 ? 'fazla' : 'az'}
              </strong>
            </>
          )}
        </p>
        <p className="mt-1 text-xs text-stone-400">
          {formatDayMonth(d.bu.from)}–{formatDayMonth(d.bu.to)} ile {formatDayMonth(d.once.from)}–{formatDayMonth(d.once.to)}
          {d.once.untilTime ? ` (son gün saat ${d.once.untilTime.slice(0, 5)} itibarıyla)` : ''}
        </p>
      </Card>

      {donem === 'hafta' && <HaftaGrafik rows={data.rows} bu={d.bu} once={d.once} />}

      <Card title="Standlar">
        {stands.length === 0 ? (
          <Empty>Satış yok.</Empty>
        ) : (
          <ul className="divide-y divide-stone-100">
            {stands.map(({ s, a, b }) => {
              return (
                <li key={s} className="flex items-center gap-2 py-2 text-sm">
                  <span className="min-w-0 flex-1 truncate">
                    <StandName name={s} />
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block font-semibold tabular-nums text-stone-900">{tl0(a)}</span>
                    <span className="block text-xs tabular-nums text-stone-500">önce {tl0(b)}</span>
                  </span>
                  <span className="w-14 shrink-0 text-right">
                    <Change value={degisim(a, b)} />
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </Card>

      <Card title="En iyi ve en zayıf günler">
        <p className="mb-2 text-xs text-stone-500">Son 8 haftanın gün ortalamaları (yalnız satış yapılan günler).</p>
        {analiz.length === 0 ? (
          <Empty>Yeterli veri yok.</Empty>
        ) : (
          <ul className="space-y-3">
            {analiz.map((a) => (
              <li key={a.stand}>
                <div className="text-sm font-semibold text-stone-900">
                  {a.stand === 'Tüm standlar' ? a.stand : <StandName name={a.stand} />}
                </div>
                {a.best && a.worst && (
                  <p className="text-xs text-stone-600">
                    En iyi <strong>{a.best.gun}</strong> (ort. {tl0(a.best.ort)}) · en zayıf <strong>{a.worst.gun}</strong> (ort.{' '}
                    {tl0(a.worst.ort)})
                  </p>
                )}
                <div className="mt-1.5 grid grid-cols-7 gap-1">
                  {a.avg.map((v, i) => {
                    const max = Math.max(...a.avg.map((x) => x ?? 0)) || 1
                    const p = v ? v / max : 0
                    return (
                      <div key={i} className="text-center" title={v ? `${GUNLER[i]}: ort. ${tl0(v)}` : `${GUNLER[i]}: veri yok`}>
                        <div className="flex h-10 items-end rounded bg-stone-50">
                          <div className="w-full rounded-t bg-brand-600" style={{ height: `${Math.max(p * 100, v ? 6 : 0)}%`, opacity: 0.35 + p * 0.65 }} />
                        </div>
                        <div className="mt-0.5 text-[10px] text-stone-500">{KISA[i]}</div>
                      </div>
                    )
                  })}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  )
}

/** Bu hafta ve geçen hafta, gün gün yan yana çubuk; dokununca rakamlar */
function HaftaGrafik({ rows, bu, once }: { rows: Kayit[]; bu: Dilim; once: Dilim }) {
  const [sel, setSel] = useState<number | null>(null)
  const days = Array.from({ length: 7 }, (_, i) => {
    const a = addDays(bu.from, i)
    const b = addDays(once.from, i)
    const future = a > bu.to
    const vA = future ? null : toplam(rows, { from: a, to: a })
    const vB = toplam(rows, { from: b, to: b, untilTime: a === bu.to ? once.untilTime : undefined })
    return { a, b, vA, vB }
  })
  const max = Math.max(1, ...days.map((d) => Math.max(d.vA ?? 0, d.vB)))
  const s = sel !== null ? days[sel] : null

  return (
    <Card title="Gün gün">
      <div className="mb-2 flex gap-4 text-xs text-stone-600">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-brand-600" /> Bu hafta
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-stone-300" /> Geçen hafta
        </span>
      </div>
      <div className="grid grid-cols-7 gap-1.5">
        {days.map((d, i) => (
          <button
            key={d.a}
            type="button"
            onClick={() => setSel(sel === i ? null : i)}
            className={`rounded-lg px-0.5 pt-1 ${sel === i ? 'bg-stone-100' : ''}`}
            aria-label={`${GUNLER[i]}: bu hafta ${d.vA === null ? 'henüz yok' : tl0(d.vA)}, geçen hafta ${tl0(d.vB)}`}
          >
            <div className="flex h-28 items-end justify-center gap-[2px]">
              <div className="w-2.5 rounded-t bg-brand-600" style={{ height: `${((d.vA ?? 0) / max) * 100}%` }} />
              <div className="w-2.5 rounded-t bg-stone-300" style={{ height: `${(d.vB / max) * 100}%` }} />
            </div>
            <div className="mt-1 text-[10px] text-stone-500">{KISA[i]}</div>
          </button>
        ))}
      </div>
      <p className="mt-2 min-h-5 text-xs text-stone-600">
        {s ? (
          <>
            <strong>{GUNLER[sel!]}</strong>: bu hafta {s.vA === null ? 'henüz yok' : tl0(s.vA)} · geçen hafta {tl0(s.vB)}{' '}
            {s.vA !== null && <Change value={degisim(s.vA, s.vB)} />}
          </>
        ) : (
          'Rakamları görmek için bir güne dokun.'
        )}
      </p>
    </Card>
  )
}

/* ------------------------------------------------------- Çalışanlar */

function Calisanlar({ data }: { data: Data }) {
  const toast = useToast()
  const [hafta, setHafta] = useState(0) // 0 = bu hafta, 1 = geçen hafta…
  const base = haftaDilimleri(data.day, data.nowTime)
  const sec: Dilim =
    hafta === 0 ? base.bu : { from: addDays(base.bu.from, -7 * hafta), to: addDays(base.bu.from, -7 * hafta + 6) }
  const onceki: Dilim =
    hafta === 0 ? base.once : { from: addDays(sec.from, -7), to: addDays(sec.from, -1) }
  const list = useMemo(() => kisiPerformansi(data.rows, data.shifts, sec), [data, sec.from, sec.to])
  const prev = useMemo(() => new Map(kisiPerformansi(data.rows, data.shifts, onceki).map((p) => [p.name.toLocaleLowerCase('tr'), p])), [data, onceki.from, onceki.to])
  const maxHafta = 7 // ~2 ay veri
  const label = hafta === 0 ? 'Bu hafta' : hafta === 1 ? 'Geçen hafta' : `${hafta} hafta önce`

  const yildizlar = useMemo(() => haftaninYildizlari(data.rows, data.shifts, sec), [data, sec.from, sec.to])
  const donemEt = `${formatDayMonth(sec.from)}–${formatDayMonth(sec.to)}${hafta === 0 ? `, ${data.nowTime.slice(0, 5)} itibarıyla` : ''}`
  const [hazirlaniyor, setHazirlaniyor] = useState(false)
  async function yildizGorsel() {
    setHazirlaniyor(true)
    try {
      const blob = await yildizlarGorseli(yildizlar, donemEt)
      if ((await gorselPaylas(blob, `haftanin-yildizlari-${sec.from}.png`)) === 'indirildi') toast('Görsel indirildi — WhatsApp’tan gönderebilirsin')
    } catch {
      toast('Görsel oluşturulamadı', 'info')
    } finally {
      setHazirlaniyor(false)
    }
  }
  async function yildizKopyala() {
    try {
      await navigator.clipboard.writeText(yildizlarMetni(yildizlar, donemEt))
      toast('Kopyalandı — gruba yapıştırabilirsin')
    } catch {
      toast('Kopyalanamadı', 'info')
    }
  }
  const bolumler = [
    { baslik: 'En yüksek ciro', liste: yildizlar.ciro, fmt: (n: number) => tl0(n) },
    { baslik: 'En çok kademe primi', liste: yildizlar.kademe, fmt: (n: number) => tl0(n) },
    ...yildizlar.gramaj.map((g) => ({ baslik: `En çok ${gramajAdi(g.etiket)} satan`, liste: g.liste, fmt: (n: number) => `${n} adet` })),
  ].filter((b) => b.liste.length)

  async function copy() {
    const lines = [`Haftalık performans — ${formatDayMonth(sec.from)}–${formatDayMonth(sec.to)}`, '']
    list.forEach((p, i) =>
      lines.push(
        `${i + 1}. ${p.name} — ${tl0(p.ciro)} · ${p.vardiya} vardiya${p.ortVardiya ? ` · vardiya başı ${tl0(p.ortVardiya)}` : ''}`,
      ),
    )
    try {
      await navigator.clipboard.writeText(lines.join('\n'))
      toast('Performans listesi kopyalandı')
    } catch {
      toast('Kopyalanamadı', 'info')
    }
  }

  return (
    <>
      <div className="flex items-center justify-between gap-2 rounded-2xl border border-stone-200 bg-white px-2 py-1.5 shadow-sm">
        <Button size="icon" variant="secondary" onClick={() => setHafta(Math.min(maxHafta, hafta + 1))} disabled={hafta >= maxHafta} aria-label="Önceki hafta">
          ‹
        </Button>
        <span className="text-center text-sm">
          <span className="block font-semibold text-stone-900">{label}</span>
          <span className="block text-xs text-stone-500">
            {formatDayMonth(sec.from)}–{formatDayMonth(sec.to)}
          </span>
        </span>
        <Button size="icon" variant="secondary" onClick={() => setHafta(Math.max(0, hafta - 1))} disabled={hafta === 0} aria-label="Sonraki hafta">
          ›
        </Button>
      </div>

      <Card
        title="Haftanın yıldızları"
        action={
          bolumler.length ? (
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" disabled={hazirlaniyor} onClick={() => void yildizGorsel()}>
                {hazirlaniyor ? 'Hazırlanıyor…' : 'Görsel'}
              </Button>
              <Button size="sm" variant="secondary" onClick={() => void yildizKopyala()}>
                Kopyala
              </Button>
            </div>
          ) : undefined
        }
      >
        <p className="mb-2 text-xs text-stone-500">
          Her başlıkta ilk 3. Sırada tek kişilik vardiya cirosu ×1,5, adedi ×1,4 sayılır; yazan rakamlar gerçek.
        </p>
        {bolumler.length === 0 ? (
          <Empty>Bu hafta için satış yok.</Empty>
        ) : (
          <div className="space-y-3">
            {bolumler.map((b) => (
              <div key={b.baslik}>
                <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">{b.baslik}</p>
                <ol className="mt-1 space-y-0.5">
                  {b.liste.map((x, i) => (
                    <li key={x.name} className="flex items-baseline gap-2 text-sm">
                      <span className={`w-4 shrink-0 text-center font-semibold ${i === 0 ? 'text-gold-600' : 'text-stone-400'}`}>{i + 1}</span>
                      <span className="min-w-0 flex-1 truncate font-medium text-stone-900">
                        {x.name}
                        {x.ek && <span className="font-normal text-stone-500"> · {x.ek}</span>}
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums text-stone-900">{b.fmt(x.deger)}</span>
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card
        title="Çalışan performansı"
        action={
          list.length ? (
            <Button size="sm" variant="secondary" onClick={() => void copy()}>
              Kopyala
            </Button>
          ) : undefined
        }
      >
        <p className="mb-2 text-xs text-stone-500">
          Birlikte çalışılan vardiyalarda ciro kişilere eşit bölünür. Sıra, ekip cirosuna göre ve tek kişilik vardiyada ×1,5 sayılarak yapılır. Ok, vardiya başı ortalamanın önceki haftaya göre değişimi.
        </p>
        {list.length === 0 ? (
          <Empty>Bu hafta için satış ya da vardiya yok.</Empty>
        ) : (
          <ol className="divide-y divide-stone-100">
            {list.map((p, i) => {
              const o = prev.get(p.name.toLocaleLowerCase('tr'))
              return (
                <li key={p.name} className="flex items-center gap-3 py-2.5">
                  <span className={`w-5 shrink-0 text-center text-sm font-semibold ${i < 3 ? 'text-gold-600' : 'text-stone-400'}`}>{i + 1}</span>
                  <Avatar name={p.name} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-stone-900">{p.name}</span>
                    <span className="block text-xs text-stone-500">
                      {p.vardiya} vardiya · {Math.round(p.satis)} satış
                      {p.ortVardiya ? ` · vardiya başı ${tl0(p.ortVardiya)}` : ''}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-sm font-bold tabular-nums text-stone-900">{money(p.ciro)}</span>
                    <Change value={o?.ortVardiya && p.ortVardiya ? degisim(p.ortVardiya, o.ortVardiya) : null} />
                  </span>
                </li>
              )
            })}
          </ol>
        )}
      </Card>
    </>
  )
}

/* ------------------------------------------------------- Prim önerileri */

function Yildiz({ dolu }: { dolu: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill={dolu ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={1.8} strokeLinejoin="round" aria-hidden>
      <path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9L12 3.5Z" />
    </svg>
  )
}

function Oneriler({ data }: { data: Data }) {
  const toast = useToast()
  const kurallar = useMemo(() => oneriCache.get(data) ?? oneriCache.set(data, primOnerileri(data.rows, data.day)).get(data)!, [data])
  const { data: kayitli, reload, error } = useQuery(fetchKayitli, [])
  const [busy, setBusy] = useState(false)
  const [silinenler, setSilinenler] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  // Kural önerileri + kayıtlı (yıldızlı / silinmiş / yapay zeka) öneriler
  const hepsi: KayitliOneri[] = useMemo(() => {
    const byKey = new Map((kayitli ?? []).map((k) => [k.key, k]))
    const kural = kurallar.map((o) => {
      const k = byKey.get(kuralKey(o))
      return { ...o, key: kuralKey(o), kaynak: 'kural' as const, durum: k?.durum ?? ('yeni' as const) }
    })
    const yapay = (kayitli ?? []).filter((k) => k.kaynak === 'yapay')
    return [...yapay, ...kural]
  }, [kurallar, kayitli])
  const gorunen = hepsi
    .filter((o) => o.durum !== 'gizli')
    .sort((a, b) => (a.durum === 'favori' ? 0 : 1) - (b.durum === 'favori' ? 0 : 1))
  const gizli = hepsi.filter((o) => o.durum === 'gizli')

  async function durum(o: KayitliOneri, d: 'yeni' | 'favori' | 'gizli') {
    try {
      await setDurum(o, d)
      await reload()
      if (d === 'gizli')
        toast('Öneri silindi', 'success', {
          label: 'Geri al',
          run: async () => {
            await setDurum(o, o.durum)
            await reload()
          },
        })
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    }
  }

  async function yeni() {
    setBusy(true)
    setErr(null)
    try {
      const rows = await yeniOneriIste(hepsi)
      await reload()
      toast(`${rows.length} yeni öneri eklendi`)
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  async function copy() {
    const lines = ['Prim önerileri', '']
    gorunen.forEach((o, i) => lines.push(`${i + 1}. ${o.baslik}`, `   Neden: ${o.neden}`, `   Öneri: ${o.prim}`, ''))
    try {
      await navigator.clipboard.writeText(lines.join('\n').trim())
      toast('Öneriler kopyalandı')
    } catch {
      toast('Kopyalanamadı', 'info')
    }
  }

  return (
    <Card
      title="Prim önerileri"
      action={
        gorunen.length ? (
          <Button size="sm" variant="secondary" onClick={() => void copy()}>
            Kopyala
          </Button>
        ) : undefined
      }
    >
      <p className="mb-3 text-xs text-stone-500">
        Son 8 haftanın satışlarına ve kademe prim sistemine göre. Beğendiğini yıldızla (en üste çıkar), beğenmediğini sil.
        "Yeni öneri ver" yapay zekadan, yıldızladıklarına benzer ve sildiklerine benzemeyen 3 yeni öneri ister.
      </p>
      <Button className="mb-3 w-full" onClick={() => void yeni()} disabled={busy}>
        {busy ? 'Veriye bakıyor… (20–30 sn sürebilir)' : 'Yeni öneri ver'}
      </Button>
      {(err || error) && (
        <div className="mb-3">
          <ErrorBox message={(err ?? error)!} />
        </div>
      )}
      {gorunen.length === 0 ? (
        <Empty>Gösterilecek öneri yok. "Yeni öneri ver" ile yapay zekadan iste.</Empty>
      ) : (
        <ol className="space-y-3">
          {gorunen.map((o) => (
            <li key={o.key} className={`rounded-xl px-3 py-2.5 ${o.durum === 'favori' ? 'bg-gold-100' : 'bg-stone-50'}`}>
              <div className="flex items-start gap-2">
                <p className="min-w-0 flex-1 text-sm font-semibold text-stone-900">
                  {o.baslik}
                  {o.kaynak === 'yapay' && <span className="ml-1.5 rounded bg-brand-100 px-1.5 py-0.5 text-[10px] font-medium text-brand-800">yapay zeka</span>}
                </p>
                <button
                  type="button"
                  onClick={() => void durum(o, o.durum === 'favori' ? 'yeni' : 'favori')}
                  className={`-m-1 shrink-0 p-1 ${o.durum === 'favori' ? 'text-gold-600' : 'text-stone-400'}`}
                  aria-label={o.durum === 'favori' ? 'Yıldızı kaldır' : 'Yıldızla'}
                  aria-pressed={o.durum === 'favori'}
                >
                  <Yildiz dolu={o.durum === 'favori'} />
                </button>
              </div>
              {o.neden && <p className="mt-1 text-xs text-stone-600">{o.neden}</p>}
              <p className="mt-1.5 text-sm text-brand-800">
                <strong>Öneri:</strong> {o.prim}
              </p>
              <div className="mt-1.5 flex justify-end">
                <button type="button" onClick={() => void durum(o, 'gizli')} className="text-xs font-medium text-stone-500 active:text-red-700">
                  Sil
                </button>
              </div>
            </li>
          ))}
        </ol>
      )}
      {gizli.length > 0 && (
        <div className="mt-3">
          <button type="button" className="text-xs font-medium text-brand-700" onClick={() => setSilinenler(!silinenler)}>
            {silinenler ? 'Silinenleri gizle' : `Silinenler (${gizli.length})`}
          </button>
          {silinenler && (
            <ul className="mt-2 space-y-1">
              {gizli.map((o) => (
                <li key={o.key} className="flex items-center gap-2 text-sm text-stone-500">
                  <span className="min-w-0 flex-1 truncate line-through">{o.baslik}</span>
                  <button type="button" className="shrink-0 text-xs font-medium text-brand-700" onClick={() => void durum(o, 'yeni')}>
                    Geri getir
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Card>
  )
}
