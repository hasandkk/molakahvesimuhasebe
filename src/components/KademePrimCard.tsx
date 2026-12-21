import { useEffect, useMemo, useState } from 'react'
import { formatDayMonth, formatWeekday, today } from '../lib/date'
import { money } from '../lib/format'
import { useQuery } from '../lib/useQuery'
import { eklenmisPrimler, grupEtiketi, loadDonemPrimleri, primDurumu, primFarkiniDuzelt, primleriMaasaEkle, type PrimSatir } from '../lib/kademePrim'
import { useToast } from './toast'
import { Button, Card, ErrorBox, Skeleton } from './ui'

/**
 * Maaş ekranı: dönemin kademe primleri (BenimPOS satışları + vardiyalar +
 * prim tablosu). "Maaş'a ekle" hak edilenleri prim olarak yazar; maaş
 * toplamına girer. Daha önce eklenenler tekrar eklenmez.
 */
export function KademePrimCard({
  from,
  to,
  onAdded,
  onBekleyen,
  odendi = false,
  sonrakiDonem,
}: {
  from: string
  to: string
  onAdded: () => void
  /** Çalışan kimliği → henüz Maaş'a eklenmemiş kademe primi; ve düzeltilmemiş fark sayısı */
  onBekleyen?: (m: Map<string, number>, farkSayisi: number) => void
  /** Bu dönemin maaşı ödendi mi (düzeltme bir sonraki döneme yazılır) */
  odendi?: boolean
  /** Ödenmiş dönemde düzeltmenin yazılacağı gün (bir sonraki dönemin ilk günü) */
  sonrakiDonem: string
}) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [detay, setDetay] = useState(false)
  const gun = (Date.parse(to) - Date.parse(from)) / 86_400_000
  const { data, loading, error, reload } = useQuery(async () => {
    if (gun > 61) return null
    const [donem, eklenmis] = await Promise.all([loadDonemPrimleri(from, to, today()), eklenmisPrimler(from, to)])
    return { donem, rows: donem.rows, ...primDurumu(donem, eklenmis, from) }
  }, [from, to])

  useEffect(() => {
    const m = new Map<string, number>()
    for (const e of data?.eklenecek ?? []) m.set(e.employee_id, (m.get(e.employee_id) ?? 0) + e.amount)
    onBekleyen?.(m, data?.farklar.length ?? 0)
  }, [data])

  const ozet = useMemo(() => {
    const kisi = new Map<string, { name: string; toplam: number; gunler: number }>()
    const eslesmeyen = new Set<string>()
    let kuralsiz = 0
    for (const r of data?.rows ?? []) {
      if (!r.tablo) {
        if (r.ciro > 0) kuralsiz++
        continue
      }
      const prim = r.sonuc!.primKisi
      if (prim <= 0) continue
      r.names.forEach((n, i) => {
        const id = r.ids[i]
        if (id && data!.donem.odemesiz.has(id)) return
        if (!id) eslesmeyen.add(n)
        const row = kisi.get(n) ?? { name: n, toplam: 0, gunler: 0 }
        row.toplam += prim
        row.gunler += 1
        kisi.set(n, row)
      })
    }
    return {
      kisiler: [...kisi.values()].sort((a, b) => b.toplam - a.toplam),
      eklenecek: data?.eklenecek.length ?? 0,
      eklenecekTutar: (data?.eklenecek ?? []).reduce((n, e) => n + e.amount, 0),
      eslesmeyen: [...eslesmeyen],
      kuralsiz,
    }
  }, [data])

  async function duzelt() {
    if (!data) return
    setBusy(true)
    setErr(null)
    try {
      await primFarkiniDuzelt(data.farklar, odendi, sonrakiDonem)
      toast(odendi ? `${data.farklar.length} düzeltme sonraki haftanın maaşına yazıldı` : `${data.farklar.length} prim düzeltildi`)
      await reload()
      onAdded()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  async function ekle() {
    if (!data) return
    setBusy(true)
    setErr(null)
    try {
      const n = await primleriMaasaEkle(data.donem, from, to)
      toast(n ? `${n} kademe primi Maaş'a eklendi` : 'Eklenecek yeni prim yok')
      await reload()
      onAdded()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card title="Kademe primleri" collapseKey="maas-kademe">
      <p className="mb-3 text-xs text-stone-500">
        BenimPOS satışlarından, vardiya ekibinin günlük cirosuna göre ve çalışılan standın prim grubuna göre (A: Kelkit, Gökkuşağı, Adar; B: Ziyade, Zümrütevler; 22 Aralık’tan önceki günler eski tabloyla). Bugün henüz
        bitmediği için sayılmaz.
      </p>
      {gun > 61 && <ErrorBox message="Kademe primi en fazla 61 günlük dönem için hesaplanabilir." />}
      {(error || err) && <ErrorBox message={(err ?? error)!} />}
      {data?.donem.kesik && (
        <ErrorBox message="BenimPOS'tan çok sayıda satış geldi, veri eksik olabilir; prim düşürme önerilmiyor. Dönemi kısaltıp tekrar bak." />
      )}
      {loading && !data && (
        <div className="space-y-2">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-4 w-3/5" />
        </div>
      )}
      {data && (
        <>
          {ozet.kisiler.length === 0 ? (
            <p className="text-sm text-stone-500">Bu dönemde kademe primi hak eden vardiya yok.</p>
          ) : (
            <ul className="divide-y divide-stone-100">
              {ozet.kisiler.map((k) => (
                <li key={k.name} className="flex items-baseline gap-2 py-2 text-sm">
                  <span className="min-w-0 flex-1 truncate font-medium text-stone-900">{k.name}</span>
                  <span className="shrink-0 text-xs text-stone-500">{k.gunler} vardiya</span>
                  <span className="w-24 shrink-0 text-right font-semibold tabular-nums text-stone-900">{money(k.toplam)}</span>
                </li>
              ))}
            </ul>
          )}

          {ozet.eslesmeyen.length > 0 && (
            <p className="mt-2 text-xs text-amber-700">
              Vardiyada bulunamadığı için eklenemeyen: {ozet.eslesmeyen.join(', ')} (o gün vardiya girilmemiş).
            </p>
          )}
          {ozet.kuralsiz > 0 && (
            <p className="mt-1 text-xs text-amber-700">{ozet.kuralsiz} vardiyanın prim tablosu yok (3 ve üstü kişi ya da grubu belli olmayan stand); hesaplanmadı.</p>
          )}

          {data.farklar.length > 0 && (
            <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              <p className="font-semibold">Eklenmiş {data.farklar.length} primin tutarı değişti</p>
              <p className="mt-0.5 text-xs">
                Sonradan iptal edilen ya da eklenen satış, değişen vardiya yüzünden. Eski kayıt değişmez; fark
                {odendi ? ' bu hafta ödendiği için bir sonraki haftanın maaşına' : ' bu haftaya'} düzeltme olarak yazılır.
              </p>
              <ul className="mt-1.5 space-y-0.5 text-xs">
                {data.farklar.map((f) => (
                  <li key={f.key}>
                    {formatDayMonth(f.date)} · {f.ad}: {money(f.eski)} → {f.yeni > 0 ? money(f.yeni) : 'silinecek'}
                  </li>
                ))}
              </ul>
              <Button size="sm" className="mt-2" onClick={() => void duzelt()} disabled={busy}>
                Farkı düzelt
              </Button>
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => void ekle()} disabled={busy || ozet.eklenecek === 0}>
              {busy ? 'Ekleniyor…' : ozet.eklenecek ? `Maaş'a ekle (${money(ozet.eklenecekTutar)})` : 'Hepsi eklendi'}
            </Button>
            {data.rows.length > 0 && (
              <button type="button" className="text-xs font-medium text-brand-700" onClick={() => setDetay(!detay)}>
                {detay ? 'Gün gün gizle' : 'Gün gün göster'}
              </button>
            )}
          </div>

          {detay && <GunGun rows={data.rows} />}
        </>
      )}
    </Card>
  )
}

function GunGun({ rows }: { rows: PrimSatir[] }) {
  const days = [...new Set(rows.map((r) => r.date))]
  return (
    <div className="mt-3 space-y-3">
      {days.map((d) => (
        <div key={d}>
          <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">
            {formatWeekday(d)} {formatDayMonth(d)}
          </p>
          <ul className="mt-1 space-y-1">
            {rows
              .filter((r) => r.date === d)
              .map((r) => (
                <li key={`${r.stand}|${r.bas}|${r.names.join('|')}`} className="flex items-baseline gap-2 text-sm">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-stone-800">{r.names.join(' + ')}</span>
                    <span className="block truncate text-xs text-stone-500">{[r.stand, grupEtiketi(r.stand, r.date)].filter(Boolean).join(' · ')}</span>
                  </span>
                  <span className="shrink-0 tabular-nums text-stone-500">{money(Math.round(r.ciro))}</span>
                  <span className="w-28 shrink-0 text-right text-xs">
                    {!r.sonuc ? (
                      <span className="text-amber-700">kural yok</span>
                    ) : r.sonuc.primKisi > 0 ? (
                      <strong className="text-emerald-700">
                        {r.sonuc.ad} · {money(r.sonuc.primKisi)}
                        {r.names.length > 1 ? ' kişi başı' : ''}
                      </strong>
                    ) : (
                      <span className="text-stone-400">kademe yok</span>
                    )}
                  </span>
                </li>
              ))}
          </ul>
        </div>
      ))}
    </div>
  )
}
