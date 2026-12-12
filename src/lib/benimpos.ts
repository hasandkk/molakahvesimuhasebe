import { supabase } from './supabase'

/**
 * BenimPOS satışları — Supabase Edge Function "benimpos" üzerinden.
 * Anahtarlar sunucuda; tarayıcı sadece giriş yapmış kullanıcının
 * oturumuyla fonksiyonu çağırır. Ayrıntı: supabase/functions/benimpos.
 */

export type PosLine = { barcode: string; name: string; quantity: number; price: number; amount: number }

export type PosSale = {
  code: string
  date: string
  time: string
  staffId: string
  staffName: string
  amount: number
  quantity: number
  paymentType: string
  cancelled: boolean
  lines: PosLine[]
}

export type PosResult = {
  sales: PosSale[]
  fetchedAt: string
  expiresAt: string | null
  warning: string | null
  rateRemaining: string | null
}

export type PosRange = { startDate: string; startTime: string; endDate: string; endTime: string }

export class PosError extends Error {
  code: string | null
  constructor(message: string, code: string | null = null) {
    super(message)
    this.code = code
  }
}

export async function fetchPosSales(range: PosRange): Promise<PosResult> {
  const { data, error } = await supabase.functions.invoke('benimpos', { body: range })
  if (error) {
    // Fonksiyonun döndürdüğü Türkçe hata mesajını çıkar
    const ctx = (error as { context?: Response }).context
    let message = 'BenimPOS’a bağlanılamadı.'
    let code: string | null = null
    if (ctx && typeof ctx.json === 'function') {
      try {
        const body = await ctx.json()
        if (body?.error) message = body.error
        if (body?.code) code = body.code
      } catch {
        /* gövde yok */
      }
    } else if (/not found|404/i.test(error.message)) {
      message = 'BenimPOS bağlantı fonksiyonu Supabase’de yok.'
    }
    throw new PosError(message, code)
  }
  return data as PosResult
}

/* --------------------------------------------------------------- Özetler */

export type StaffRow = {
  staffId: string
  name: string
  revenue: number
  sales: number
  items: number
  lastTime: string
}

export function byStaff(sales: PosSale[]): StaffRow[] {
  const map = new Map<string, StaffRow>()
  for (const s of sales) {
    if (s.cancelled) continue
    const key = s.staffId || s.staffName
    const row = map.get(key) ?? { staffId: key, name: s.staffName, revenue: 0, sales: 0, items: 0, lastTime: '' }
    row.revenue += s.amount
    row.sales += 1
    row.items += s.lines.reduce((n, l) => n + l.quantity, 0)
    if (`${s.date} ${s.time}` > row.lastTime) row.lastTime = `${s.date} ${s.time}`
    map.set(key, row)
  }
  return [...map.values()].sort((a, b) => b.revenue - a.revenue)
}

export type ProductRow = { name: string; quantity: number; amount: number; byStaff: Map<string, number> }

/** Ürün adına göre adet/tutar; kim kaç tane sattı da tutuluyor (prim için). */
export function byProduct(sales: PosSale[]): ProductRow[] {
  const map = new Map<string, ProductRow>()
  for (const s of sales) {
    if (s.cancelled) continue
    for (const l of s.lines) {
      const row = map.get(l.name) ?? { name: l.name, quantity: 0, amount: 0, byStaff: new Map() }
      row.quantity += l.quantity
      row.amount += l.amount
      row.byStaff.set(s.staffName, (row.byStaff.get(s.staffName) ?? 0) + l.quantity)
      map.set(l.name, row)
    }
  }
  return [...map.values()].sort((a, b) => b.quantity - a.quantity)
}

export function totals(sales: PosSale[]) {
  const live = sales.filter((s) => !s.cancelled)
  const revenue = live.reduce((n, s) => n + s.amount, 0)
  return {
    revenue,
    count: live.length,
    cancelled: sales.length - live.length,
    average: live.length ? revenue / live.length : 0,
  }
}

/* ------------------------------------------------- Kopyalanabilir metin */

/** "DUYGU" → "Duygu", "ŞEVVAL AKYILDIZ" → "Şevval Akyıldız" */
export function titleCase(name: string) {
  return name
    .toLocaleLowerCase('tr')
    .split(/(\s+)/)
    .map((w) => (w.trim() ? w[0].toLocaleUpperCase('tr') + w.slice(1) : w))
    .join('')
}

const tl = (n: number) =>
  `${new Intl.NumberFormat('tr-TR', Number.isInteger(n) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)} ₺`

/**
 * WhatsApp'a yapıştırılacak ciro sıralaması. Asistan da aynı biçimi kullanır
 * (supabase/functions/asistan — systemPrompt).
 *
 * 📊 Ciro sıralaması — 12 Aralık Cumartesi, 14:43'e kadar
 * Toplam: 32.950 ₺ · 29 satış
 *
 * 🥇 Duygu — 11.050 ₺ (10 satış)
 * 🥈 Gürkan — 8.200 ₺ (7 satış)
 * 🥉 Alyona — 7.500 ₺ (6 satış)
 * 4. Jemal — 6.200 ₺ (6 satış)
 */
export function rankingText(sales: PosSale[], period: string) {
  const sum = totals(sales)
  const lines = [`📊 Ciro sıralaması — ${period}`, `Toplam: ${tl(sum.revenue)} · ${sum.count} satış`, '']
  byStaff(sales).forEach((s, i) => {
    const mark = ['🥇', '🥈', '🥉'][i] ?? `${i + 1}.`
    lines.push(`${mark} ${titleCase(s.name)} — ${tl(s.revenue)} (${s.sales} satış)`)
  })
  if (lines.length === 3) lines.push('Bu aralıkta satış yok.')
  return lines.join('\n')
}
