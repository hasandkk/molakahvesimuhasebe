import { useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useQuery } from '../lib/useQuery'
import { errorMessage } from '../lib/errors'
import { addDays, endOfMonth, formatDayMonth, formatLong, formatShort, startOfMonth, startOfWeek, today } from '../lib/date'
import { money, parseAmount } from '../lib/format'
import { deleteWithUndo } from '../lib/undo'
import { useToast } from '../components/toast'
import { Button, Card, DateNav, Empty, ErrorBox, Field, Input, Spinner, Tabs } from '../components/ui'
import { PrintDoc, PrintEmpty, PrintSection } from '../components/print'
import { gorselPaylas, listeGorseli, type ListeSatir } from '../lib/paylasimGorsel'

/**
 * Prim defteri — günlük prim notları. Sahibi o gün koyduğu primleri yazar
 * ("En çok 250 gr satan — 200 ₺"), kazananı sonradan SERBEST metinle girer
 * ("Duygu", "Cemre + Melek bölüştü", "kimse"). Liste seçimi yok; bir not
 * defteri gibi. Seçilen aralık metin, CSV ya da PDF olarak alınır.
 */

type Kayit = {
  id: string
  tarih: string
  prim: string
  tutar: number | null
  kazanan: string | null
  notlar: string | null
  sira: number
}

/** Yazı uzadıkça kutu da uzasın (yana/aşağı kaydırma olmasın) */
/** Görsel satırı: prim ve tutar, altında kazanan (ve not) */
const gorselSatir = (k: Kayit): ListeSatir => ({
  sol: k.prim,
  alt: `${k.kazanan ? `Kazanan: ${k.kazanan}` : 'Kazanan yazılmadı'}${k.notlar ? ` · ${k.notlar}` : ''}`,
  sag: k.tutar !== null ? money(Number(k.tutar)) : undefined,
  vurgu: Boolean(k.kazanan),
  altVurgu: Boolean(k.kazanan),
})

/** Prim defteri görseli: gün başına bir kart */
async function primGorseli(period: string, gunler: [string, Kayit[]][], dosya: string, toast: ReturnType<typeof useToast>) {
  try {
    const blob = await listeGorseli(
      'Prim defteri',
      period,
      gunler.map(([g, list]) => ({ baslik: formatLong(g), satirlar: list.map(gorselSatir) })),
    )
    if ((await gorselPaylas(blob, dosya)) === 'indirildi') toast('Görsel indirildi — WhatsApp’tan gönderebilirsin')
  } catch {
    toast('Görsel oluşturulamadı', 'info')
  }
}

function uzat(el: HTMLTextAreaElement | null) {
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${el.scrollHeight}px`
}

const textareaClass =
  'w-full resize-none overflow-hidden rounded-xl border border-stone-300 bg-white px-3 py-2 text-base text-stone-900 placeholder:text-stone-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20'

async function gunKayitlari(tarih: string): Promise<Kayit[]> {
  const { data, error } = await supabase
    .from('prim_defteri')
    .select('id, tarih, prim, tutar, kazanan, notlar, sira')
    .eq('tarih', tarih)
    .order('sira')
    .order('created_at')
  if (error) throw error
  return (data ?? []) as Kayit[]
}

export default function PrimDefteri() {
  const toast = useToast()
  const [tarih, setTarih] = useState(today())
  const { data, loading, error, reload: gunYenile } = useQuery(() => gunKayitlari(tarih), [tarih])
  // Her değişiklikte hem günün listesi hem alttaki çıktı yenilensin
  const [surum, setSurum] = useState(0)
  const reload = () => {
    void gunYenile()
    setSurum((n) => n + 1)
  }
  const [yeniPrim, setYeniPrim] = useState('')
  const [yeniTutar, setYeniTutar] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  async function ekle() {
    const prim = yeniPrim.trim()
    if (!prim) return
    const tutar = yeniTutar.trim() ? parseAmount(yeniTutar) : null
    if (yeniTutar.trim() && tutar === null) {
      setErr('Tutarı anlayamadım. Örnek: 200 ya da 1.500')
      return
    }
    setBusy(true)
    setErr(null)
    const { error } = await supabase
      .from('prim_defteri')
      .insert({ tarih, prim, tutar, sira: (data?.length ?? 0) + 1 })
    setBusy(false)
    if (error) return setErr(errorMessage(error))
    setYeniPrim('')
    setYeniTutar('')
    toast('Prim eklendi')
    reload()
  }

  /** Önceki günün primlerini (kazananlar boş) bugüne kopyala */
  async function dunkuKopyala() {
    setBusy(true)
    setErr(null)
    try {
      // Bu tarihten önceki en son dolu gün
      const { data: son } = await supabase
        .from('prim_defteri')
        .select('tarih')
        .lt('tarih', tarih)
        .order('tarih', { ascending: false })
        .limit(1)
      const onceki = son?.[0]?.tarih as string | undefined
      if (!onceki) {
        toast('Kopyalanacak önceki gün yok', 'info')
        return
      }
      const eski = await gunKayitlari(onceki)
      const { error } = await supabase
        .from('prim_defteri')
        .insert(eski.map((k, i) => ({ tarih, prim: k.prim, tutar: k.tutar, sira: (data?.length ?? 0) + i + 1 })))
      if (error) throw error
      toast(`${formatDayMonth(onceki)} günündeki ${eski.length} prim kopyalandı`)
      reload()
    } catch (e) {
      setErr(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-stone-900">Prim defteri</h1>
        <p className="text-sm text-stone-500">{formatLong(tarih)} · primleri yaz, kazananı serbestçe not et</p>
      </div>

      <DateNav value={tarih} onChange={setTarih} />

      {(error || err) && <ErrorBox message={(err ?? error)!} />}

      <Card title="Prim ekle">
        <div className="space-y-2">
          <Field label="Prim">
            <Input
              value={yeniPrim}
              onChange={(e) => setYeniPrim(e.target.value)}
              placeholder="Ör. En çok 250 gr satan"
              onKeyDown={(e) => e.key === 'Enter' && void ekle()}
            />
          </Field>
          <div className="flex items-end gap-2">
            <Field label="Tutar (isteğe bağlı)" className="flex-1">
              <Input inputMode="decimal" value={yeniTutar} onChange={(e) => setYeniTutar(e.target.value)} placeholder="Ör. 200" />
            </Field>
            <Button onClick={() => void ekle()} disabled={busy || !yeniPrim.trim()}>
              Ekle
            </Button>
          </div>
          <button type="button" className="text-xs font-medium text-brand-700 disabled:opacity-50" onClick={() => void dunkuKopyala()} disabled={busy}>
            Önceki günün primlerini bu güne kopyala
          </button>
        </div>
      </Card>

      {loading && !data && <Spinner rows={3} />}

      {data && (
        <Card
          title={`Primler (${data.length})`}
          action={
            data.length ? (
              <Button size="sm" variant="secondary" onClick={() => void primGorseli(formatLong(tarih), [[tarih, data]], `prim-defteri-${tarih}.png`, toast)}>
                Görsel
              </Button>
            ) : undefined
          }
        >
          {data.length === 0 ? (
            <Empty>Bu gün için yazılmış prim yok.</Empty>
          ) : (
            <ul className="space-y-3">
              {data.map((k) => (
                <PrimSatiri key={k.id} kayit={k} onChanged={reload} />
              ))}
            </ul>
          )}
        </Card>
      )}

      <Cikti surum={surum} />
    </>
  )
}

/** Tek prim: kazanan ve not serbest metin; alandan çıkınca kaydedilir */
function PrimSatiri({ kayit, onChanged }: { kayit: Kayit; onChanged: () => void }) {
  const toast = useToast()
  const [prim, setPrim] = useState(kayit.prim)
  const [tutar, setTutar] = useState(kayit.tutar === null ? '' : String(kayit.tutar).replace('.', ','))
  const [kazanan, setKazanan] = useState(kayit.kazanan ?? '')
  const [notlar, setNotlar] = useState(kayit.notlar ?? '')
  const [err, setErr] = useState<string | null>(null)
  const [kaydedildi, setKaydedildi] = useState(false)

  async function kaydet() {
    const t = tutar.trim() ? parseAmount(tutar) : null
    if (tutar.trim() && t === null) return setErr('Tutarı anlayamadım')
    const degisti =
      prim.trim() !== kayit.prim ||
      t !== (kayit.tutar === null ? null : Number(kayit.tutar)) ||
      (kazanan.trim() || null) !== kayit.kazanan ||
      (notlar.trim() || null) !== kayit.notlar
    if (!degisti || !prim.trim()) return
    setErr(null)
    const { error } = await supabase
      .from('prim_defteri')
      .update({ prim: prim.trim(), tutar: t, kazanan: kazanan.trim() || null, notlar: notlar.trim() || null, updated_at: new Date().toISOString() })
      .eq('id', kayit.id)
    if (error) return setErr(errorMessage(error))
    setKaydedildi(true)
    setTimeout(() => setKaydedildi(false), 1500)
    onChanged()
  }

  async function sil() {
    const { error, restore } = await deleteWithUndo('prim_defteri', kayit.id)
    if (error) return setErr(error)
    toast('Prim silindi', 'success', {
      label: 'Geri al',
      run: async () => {
        const e = await restore()
        if (e) toast(e, 'info')
        else onChanged()
      },
    })
    onChanged()
  }

  return (
    <li className={`rounded-xl border p-3 ${kayit.kazanan ? 'border-emerald-200 bg-emerald-50/40' : 'border-stone-200 bg-stone-50'}`}>
      <div className="flex items-start gap-2">
        <input
          value={prim}
          onChange={(e) => setPrim(e.target.value)}
          onBlur={() => void kaydet()}
          className="min-w-0 flex-1 bg-transparent text-base font-semibold text-stone-900 focus:outline-none"
          aria-label="Prim"
        />
        <input
          value={tutar}
          onChange={(e) => setTutar(e.target.value)}
          onBlur={() => void kaydet()}
          inputMode="decimal"
          placeholder="₺"
          className="w-20 shrink-0 rounded-lg border border-stone-200 bg-white px-2 py-1 text-right text-base tabular-nums text-stone-900"
          aria-label="Tutar"
        />
      </div>
      <label className="mt-2 block text-xs font-medium text-stone-600">
        Kim kazandı
        <textarea
          value={kazanan}
          onChange={(e) => {
            setKazanan(e.target.value)
            uzat(e.target)
          }}
          ref={uzat}
          onBlur={() => void kaydet()}
          rows={1}
          placeholder="Ör. Duygu ya da kimse"
          className={`mt-1 ${textareaClass}`}
        />
      </label>
      <label className="mt-2 block text-xs font-medium text-stone-600">
        Not
        <textarea ref={uzat} value={notlar} onChange={(e) => {
          setNotlar(e.target.value)
          uzat(e.target)
        }} onBlur={() => void kaydet()} rows={1} placeholder="İsteğe bağlı" className={`mt-1 ${textareaClass}`} />
      </label>
      <div className="mt-1.5 flex items-center justify-between">
        <span className="text-xs text-emerald-700">{kaydedildi ? 'Kaydedildi' : ''}</span>
        <button type="button" onClick={() => void sil()} className="text-xs font-medium text-stone-500 active:text-red-700">
          Sil
        </button>
      </div>
      {err && <p className="mt-1 text-xs text-red-700">{err}</p>}
    </li>
  )
}

/* ------------------------------------------------------------- Çıktı */

type Aralik = 'hafta' | 'gecenHafta' | 'ay' | 'ozel'

function Cikti({ surum }: { surum: number }) {
  const toast = useToast()
  const [aralik, setAralik] = useState<Aralik>('hafta')
  const [ozelFrom, setOzelFrom] = useState(addDays(today(), -30))
  const [ozelTo, setOzelTo] = useState(today())
  const r = useMemo(() => {
    const t = today()
    const pzt = startOfWeek(t)
    if (aralik === 'hafta') return { from: pzt, to: addDays(pzt, 6) }
    if (aralik === 'gecenHafta') return { from: addDays(pzt, -7), to: addDays(pzt, -1) }
    if (aralik === 'ay') return { from: startOfMonth(t), to: endOfMonth(t) }
    return { from: ozelFrom, to: ozelTo }
  }, [aralik, ozelFrom, ozelTo])

  const { data, error } = useQuery(async () => {
    const { data, error } = await supabase
      .from('prim_defteri')
      .select('id, tarih, prim, tutar, kazanan, notlar, sira')
      .gte('tarih', r.from)
      .lte('tarih', r.to)
      .order('tarih')
      .order('sira')
      .order('created_at')
    if (error) throw error
    return (data ?? []) as Kayit[]
  }, [r.from, r.to, surum])

  const gunler = useMemo(() => {
    const m = new Map<string, Kayit[]>()
    for (const k of data ?? []) m.set(k.tarih, [...(m.get(k.tarih) ?? []), k])
    return [...m.entries()]
  }, [data])

  const baslik = `Prim defteri — ${formatDayMonth(r.from)}–${formatDayMonth(r.to)}`
  const satir = (k: Kayit) =>
    `- ${k.prim}${k.tutar !== null ? ` (${money(Number(k.tutar))})` : ''}: ${k.kazanan || 'kazanan yazılmadı'}${k.notlar ? ` — ${k.notlar}` : ''}`

  async function kopyala() {
    const lines = [baslik, '']
    for (const [g, list] of gunler) lines.push(formatLong(g), ...list.map(satir), '')
    if (!gunler.length) lines.push('Bu aralıkta prim yok.')
    try {
      await navigator.clipboard.writeText(lines.join('\n').trim())
      toast('Prim defteri kopyalandı')
    } catch {
      toast('Kopyalanamadı', 'info')
    }
  }

  function csvIndir() {
    const q = (s: string) => `"${s.replace(/"/g, '""')}"`
    const rows = [['Tarih', 'Prim', 'Tutar', 'Kazanan', 'Not'].map(q).join(';')]
    for (const k of data ?? [])
      rows.push(
        [formatShort(k.tarih), k.prim, k.tutar === null ? '' : String(k.tutar).replace('.', ','), k.kazanan ?? '', k.notlar ?? '']
          .map(q)
          .join(';'),
      )
    // Excel Türkçe karakterleri doğru açsın diye BOM ve ; ayırıcı
    const blob = new Blob(['﻿' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `prim-defteri-${r.from}_${r.to}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const kazananli = (data ?? []).filter((k) => k.kazanan).length

  return (
    <>
      <Card title="Çıktı al">
        <div className="space-y-3">
          <Tabs
            active={aralik}
            onChange={setAralik}
            tabs={[
              { id: 'hafta', label: 'Bu hafta' },
              { id: 'gecenHafta', label: 'Geçen hafta' },
              { id: 'ay', label: 'Bu ay' },
              { id: 'ozel', label: 'Özel' },
            ]}
          />
          {aralik === 'ozel' && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Başlangıç">
                <Input type="date" value={ozelFrom} onChange={(e) => setOzelFrom(e.target.value)} />
              </Field>
              <Field label="Bitiş">
                <Input type="date" value={ozelTo} onChange={(e) => setOzelTo(e.target.value)} />
              </Field>
            </div>
          )}
          {error && <ErrorBox message={error} />}
          <p className="text-sm text-stone-600">
            {formatDayMonth(r.from)}–{formatDayMonth(r.to)}: <strong>{data?.length ?? 0}</strong> prim, {kazananli} tanesinin kazananı yazılı.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => void kopyala()} disabled={!data}>
              Metin olarak kopyala
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void primGorseli(`${formatDayMonth(r.from)}–${formatDayMonth(r.to)}`, gunler, `prim-defteri-${r.from}_${r.to}.png`, toast)}
              disabled={!data?.length}
            >
              Görsel
            </Button>
            <Button size="sm" variant="secondary" onClick={csvIndir} disabled={!data?.length}>
              Excel (CSV) indir
            </Button>
            <Button size="sm" variant="secondary" onClick={() => window.print()} disabled={!data}>
              PDF / Yazdır
            </Button>
          </div>
        </div>
      </Card>

      <PrintDoc title="Prim defteri" period={`${formatShort(r.from)} – ${formatShort(r.to)}`}>
        {gunler.length === 0 ? (
          <PrintEmpty>Bu aralıkta prim yok.</PrintEmpty>
        ) : (
          gunler.map(([g, list]) => (
            <PrintSection key={g} title={formatLong(g)}>
              <table>
                <thead>
                  <tr>
                    <th>Prim</th>
                    <th className="num">Tutar</th>
                    <th>Kazanan</th>
                    <th>Not</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((k) => (
                    <tr key={k.id}>
                      <td>{k.prim}</td>
                      <td className="num">{k.tutar === null ? '—' : money(Number(k.tutar))}</td>
                      <td>{k.kazanan || '—'}</td>
                      <td>{k.notlar || ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </PrintSection>
          ))
        )}
      </PrintDoc>
    </>
  )
}
