/**
 * Satışlardan asistana gidecek özet. Sayma/toplama burada (kodda) yapılır;
 * yapay zeka sadece sonucu anlatır — rakamlar tahmin değil, gerçek toplam.
 */
import type { Sale } from './benimpos.ts'

/** "MOLA KAHVESİ-250G" → [250], "500G + 250G" → [500, 250], "1KG+250G" → [1000, 250] */
export function gramsInName(name: string): number[] {
  const out: number[] = []
  const re = /(\d+(?:[.,]\d+)?)\s*(KG|GR|G)\b/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(name.toLocaleUpperCase('tr').replace(/İ/g, 'I')))) {
    const n = Number(m[1].replace(',', '.'))
    out.push(m[2].toUpperCase() === 'KG' ? Math.round(n * 1000) : Math.round(n))
  }
  return out
}

function gramLabel(g: number) {
  return g >= 1000 && g % 1000 === 0 ? `${g / 1000}kg` : `${g}g`
}

type Acc = { ciro: number; satis: number; urun_adedi: number; gramaj_adetleri: Record<string, number>; son_satis: string; ilk_satis: string }

function emptyAcc(): Acc {
  return { ciro: 0, satis: 0, urun_adedi: 0, gramaj_adetleri: {}, son_satis: '', ilk_satis: '' }
}

export function summarize(sales: Sale[], opts: { includeSales?: boolean } = {}) {
  const live = sales.filter((s) => !s.cancelled)
  const total = emptyAcc()
  const staff = new Map<string, Acc>()
  const products = new Map<string, { adet: number; tutar: number; kisiler: Record<string, number> }>()
  const days = new Map<string, number>()
  const hours = new Map<string, number>()

  for (const s of live) {
    const when = `${s.date} ${s.time}`
    for (const acc of [total, staff.get(s.staffName) ?? (staff.set(s.staffName, emptyAcc()), staff.get(s.staffName)!)]) {
      acc.ciro += s.amount
      acc.satis += 1
      if (!acc.son_satis || when > acc.son_satis) acc.son_satis = when
      if (!acc.ilk_satis || when < acc.ilk_satis) acc.ilk_satis = when
      for (const l of s.lines) {
        acc.urun_adedi += l.quantity
        // Paketler (500G + 250G) içindeki her gramaj ayrı sayılır
        for (const g of gramsInName(l.name)) {
          const k = gramLabel(g)
          acc.gramaj_adetleri[k] = (acc.gramaj_adetleri[k] ?? 0) + l.quantity
        }
      }
    }
    for (const l of s.lines) {
      const p = products.get(l.name) ?? { adet: 0, tutar: 0, kisiler: {} }
      p.adet += l.quantity
      p.tutar += l.amount
      p.kisiler[s.staffName] = (p.kisiler[s.staffName] ?? 0) + l.quantity
      products.set(l.name, p)
    }
    days.set(s.date, (days.get(s.date) ?? 0) + s.amount)
    const h = s.time.slice(0, 2)
    hours.set(h, (hours.get(h) ?? 0) + s.amount)
  }

  const round = (n: number) => Math.round(n * 100) / 100
  return {
    toplam: { ...total, ciro: round(total.ciro), iptal_sayisi: sales.length - live.length },
    calisanlar: [...staff.entries()]
      .map(([ad, a]) => ({ ad, ...a, ciro: round(a.ciro) }))
      .sort((x, y) => y.ciro - x.ciro),
    urunler: [...products.entries()]
      .map(([ad, p]) => ({ ad, ...p, tutar: round(p.tutar) }))
      .sort((x, y) => y.adet - x.adet),
    gunluk_ciro: Object.fromEntries([...days.entries()].sort().map(([d, v]) => [d, round(v)])),
    saatlik_ciro: Object.fromEntries([...hours.entries()].sort().map(([h, v]) => [`${h}:00`, round(v)])),
    ...(opts.includeSales
      ? {
          satislar: live.slice(0, 300).map((s) => ({
            saat: `${s.date} ${s.time}`,
            calisan: s.staffName,
            tutar: s.amount,
            urunler: s.lines.map((l) => `${l.quantity}× ${l.name}`).join(', '),
          })),
        }
      : {}),
  }
}
