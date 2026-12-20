import { supabase } from './supabase'
import { nowIstanbul } from './date'
import { gunPrimleri, NOT_ON_EK, type PrimSatir } from './kademePrim'
import { fetchPosSales, PosError, titleCase, type PosSale } from './benimpos'
import { donemEtiketi, ekipSiralamaMetni, ekipSiralamasi, satisEkibi, type EkipSatir, type EkipVardiya } from './ciroEkip'
import type { ListeBolum } from './paylasimGorsel'

/**
 * Gün sonu özeti: ciro sıralaması (vardiya ekibine göre), stand stand
 * ciro, en çok satanlar ve o gün girilen primler. Özet ekranında gösterilir,
 * tek dokunuşla WhatsApp grubuna kopyalanır.
 */

/** Seçilen gün (ve gece yarısını geçen vardiyalar için önceki gün) vardiyaları */
export function fetchShifts(date: string): Promise<EkipVardiya[]> {
  return fetchShiftsRange(date, date)
}

/** Aralıktaki vardiyalar (gece yarısını geçenler için bir gün öncesiyle) */
export async function fetchShiftsRange(from: string, to: string): Promise<EkipVardiya[]> {
  const d = new Date(`${from}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - 1)
  const { data, error } = await supabase
    .from('shift_assignments')
    .select('work_date, kind, start_time, end_time, employee_id, employees(full_name), stands(name)')
    .gte('work_date', d.toISOString().slice(0, 10))
    .lte('work_date', to)
    .limit(5000)
  if (error) throw new PosError(`Vardiyalar alınamadı: ${error.message}`)
  return (data ?? []).map((r) => {
    const row = r as unknown as {
      work_date: string
      employee_id: string
      kind: string
      start_time: string | null
      end_time: string | null
      employees: { full_name: string } | null
      stands: { name: string } | null
    }
    return {
      date: row.work_date,
      kind: row.kind,
      start: row.start_time,
      end: row.end_time,
      name: row.employees?.full_name ?? '?',
      stand: row.stands?.name ?? '?',
      employeeId: row.employee_id,
    }
  })
}

export type StandCiro = { stand: string; revenue: number; sales: number }
export type UrunSatir = { name: string; quantity: number }
export type Prim = { name: string; amount: number; note: string | null }

export type GunSonu = {
  date: string
  period: string
  ranking: EkipSatir[]
  stands: StandCiro[]
  grams: [string, number][]
  products: UrunSatir[]
  bonuses: Prim[]
  /** Vardiya ekiplerinin kademe primleri (cirosu olanlar) */
  kademe: PrimSatir[]
  fetchedAt: string
}

/** "MOLA KAHVESİ-250G" → [250], "500G + 250G" → [500, 250], "1KG+250G" → [1000, 250] */
function gramsInName(name: string): number[] {
  const out: number[] = []
  const re = /(\d+(?:[.,]\d+)?)\s*(KG|GR|G)\b/gi
  const up = name.toLocaleUpperCase('tr').replace(/İ/g, 'I')
  let m: RegExpExecArray | null
  while ((m = re.exec(up))) {
    const n = Number(m[1].replace(',', '.'))
    out.push(m[2].toUpperCase() === 'KG' ? Math.round(n * 1000) : Math.round(n))
  }
  return out
}

const gramLabel = (g: number) => (g >= 1000 && g % 1000 === 0 ? `${g / 1000} kg` : `${g} gr`)


export function buildGunSonu(date: string, sales: PosSale[], shifts: EkipVardiya[], bonuses: Prim[]): Omit<GunSonu, 'fetchedAt'> {
  const pencere = { startDate: date, startTime: '00:00:00', endDate: date, endTime: '23:59:59' }
  const now = nowIstanbul()
  const simdi = now.date === date ? now : undefined
  const live = sales.filter((s) => !s.cancelled)
  const active = shifts.filter((v) => v.kind === 'vardiya' && v.start && v.end)

  const stands = new Map<string, StandCiro>()
  const grams = new Map<number, number>()
  const products = new Map<string, number>()
  for (const s of live) {
    const stand = satisEkibi(s, active).stand ?? 'Stand belirsiz (vardiya yok)'
    const row = stands.get(stand) ?? { stand, revenue: 0, sales: 0 }
    row.revenue += s.amount
    row.sales += 1
    stands.set(stand, row)
    for (const l of s.lines) {
      products.set(l.name, (products.get(l.name) ?? 0) + l.quantity)
      for (const g of gramsInName(l.name)) grams.set(g, (grams.get(g) ?? 0) + l.quantity)
    }
  }

  return {
    date,
    period: donemEtiketi(pencere, simdi),
    ranking: ekipSiralamasi(sales, shifts, pencere, simdi),
    stands: [...stands.values()].sort((a, b) => b.revenue - a.revenue),
    grams: [...grams.entries()].sort((a, b) => a[0] - b[0]).map(([g, n]) => [gramLabel(g), n]),
    products: [...products.entries()]
      .map(([name, quantity]) => ({ name: titleCase(name), quantity }))
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, 5),
    bonuses,
    kademe: gunPrimleri(date, sales, shifts).filter((r) => r.ciro > 0),
  }
}

export async function loadGunSonu(date: string): Promise<GunSonu> {
  const [pos, shifts, bonusRes] = await Promise.all([
    fetchPosSales({ startDate: date, startTime: '00:00:00', endDate: date, endTime: '23:59:59' }),
    fetchShifts(date),
    supabase.from('employee_bonuses').select('amount, note, employees(full_name)').eq('work_date', date),
  ])
  if (bonusRes.error) throw new PosError(`Primler alınamadı: ${bonusRes.error.message}`)
  const bonuses = (bonusRes.data ?? []).map((r) => {
    const row = r as unknown as { amount: number | string; note: string | null; employees: { full_name: string } | null }
    return { name: titleCase(row.employees?.full_name ?? '?'), amount: Number(row.amount), note: row.note }
  })
  return { ...buildGunSonu(date, pos.sales, shifts, bonuses), fetchedAt: pos.fetchedAt }
}

/** "Duygu + Cemre — 16.800 ₺ ciro · 3. kademe · kişi başı 800 ₺" */
export function kademeSatiri(k: PrimSatir) {
  const ad = k.names.join(' + ')
  if (!k.sonuc) return `${ad} — ${tl(Math.round(k.ciro))} ciro · ${k.names.length} kişilik vardiya için prim tablosu yok`
  const s = k.sonuc
  const kisi = k.names.length > 1 ? 'kişi başı ' : ''
  if (s.primKisi <= 0) return `${ad} — ${tl(Math.round(k.ciro))} ciro · 1. kademeye ${tl(Math.round(s.sonraki.kalan))} kaldı`
  return `${ad} — ${tl(Math.round(k.ciro))} ciro · ${s.kademe > 5 ? 'hedef üstü' : `${s.kademe}. kademe`} · ${kisi}${tl(s.primKisi)}`
}

const tl = (n: number) =>
  `${new Intl.NumberFormat('tr-TR', Number.isInteger(n) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)} ₺`

/** WhatsApp'a yapıştırılacak düz metin (emoji ve toplam ciro yok) */
export function gunSonuMetni(r: Omit<GunSonu, 'fetchedAt'>) {
  const lines = [`Gün sonu özeti — ${r.period}`, '']
  // Sıralama metninin başlığını at, satırları al
  lines.push('Ciro sıralaması', ...ekipSiralamaMetni(r.ranking, r.period).split('\n').slice(2), '')
  lines.push('Standlar')
  if (r.stands.length) r.stands.forEach((s) => lines.push(`${s.stand} — ${tl(s.revenue)} (${s.sales} satış)`))
  else lines.push('Satış yok.')
  lines.push('', 'En çok satanlar')
  if (r.grams.length) lines.push(r.grams.map(([g, n]) => `${g}: ${n}`).join(' · '))
  r.products.forEach((p, i) => lines.push(`${i + 1}. ${p.name} — ${p.quantity} adet`))
  if (!r.grams.length && !r.products.length) lines.push('Satış yok.')
  lines.push('', 'Kademe primleri')
  if (r.kademe.length) r.kademe.forEach((k) => lines.push(kademeSatiri(k)))
  else lines.push('Satış yok.')
  const elle = r.bonuses.filter((b) => !(b.note ?? '').startsWith(NOT_ON_EK))
  if (elle.length) {
    lines.push('', 'Diğer primler')
    elle.forEach((b) => lines.push(`${b.name} — ${tl(b.amount)}${b.note ? ` (${b.note})` : ''}`))
  }
  return lines.join('\n')
}

/** Gün sonu görseli için bölümler (görselde ve metinde aynı içerik) */
export function gunSonuBolumleri(r: Omit<GunSonu, 'fetchedAt'>): ListeBolum[] {
  const bolumler: ListeBolum[] = [
    {
      baslik: 'Ciro sıralaması',
      satirlar: r.ranking.map((e, i) => ({
        sira: i + 1,
        sol: `${e.names.join(' + ')}${e.bitti ? ' ☕' : ''}`,
        alt: `${e.sales} satış${e.stand ? ` · ${e.stand}` : ''}`,
        sag: tl(Math.round(e.revenue)),
      })),
      bos: 'Satış ve vardiya yok.',
    },
    {
      baslik: 'Standlar',
      satirlar: r.stands.map((s) => ({ sol: s.stand, alt: `${s.sales} satış`, sag: tl(Math.round(s.revenue)) })),
      bos: 'Satış yok.',
    },
    {
      baslik: 'En çok satanlar',
      satirlar: [
        ...(r.grams.length ? [{ sol: r.grams.map(([g, n]) => `${g}: ${n}`).join(' · ') }] : []),
        ...r.products.map((p, i) => ({ sira: i + 1, sol: p.name, sag: `${p.quantity} adet` })),
      ],
      bos: 'Satış yok.',
    },
    {
      baslik: 'Kademe primleri',
      satirlar: r.kademe.map((k) => {
        const s = k.sonuc
        const kb = k.names.length > 1 ? 'kişi başı ' : ''
        return {
          sol: k.names.join(' + '),
          alt: !s
            ? `${tl(Math.round(k.ciro))} ciro · prim tablosu yok`
            : s.primKisi > 0
              ? `${tl(Math.round(k.ciro))} ciro · ${s.kademe > 5 ? 'hedef üstü' : `${s.kademe}. kademe`}`
              : `${tl(Math.round(k.ciro))} ciro · 1. kademeye ${tl(Math.round(s.sonraki.kalan))} kaldı`,
          sag: s && s.primKisi > 0 ? `${kb}${tl(s.primKisi)}` : '—',
          vurgu: Boolean(s && s.primKisi > 0),
        }
      }),
      bos: 'Satış yok.',
    },
  ]
  const elle = r.bonuses.filter((b) => !(b.note ?? '').startsWith(NOT_ON_EK))
  if (elle.length) bolumler.push({ baslik: 'Diğer primler', satirlar: elle.map((b) => ({ sol: b.name, alt: b.note ?? undefined, sag: tl(b.amount) })) })
  return bolumler
}
