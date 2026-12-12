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

// Aynı aralık 30 sn içinde tekrar istenirse (Özet şeridi + gün sonu kartı gibi)
// tek istek yapılır; BenimPOS da 30 sn önbellekliyor.
const posCache = new Map<string, { at: number; p: Promise<PosResult> }>()

export function fetchPosSales(range: PosRange): Promise<PosResult> {
  const key = `${range.startDate} ${range.startTime}-${range.endDate} ${range.endTime}`
  const hit = posCache.get(key)
  if (hit && Date.now() - hit.at < 30_000) return hit.p
  const p = fetchPosSalesNow(range).catch((e) => {
    posCache.delete(key)
    throw e
  })
  posCache.set(key, { at: Date.now(), p })
  return p
}

/** Aşağı çekip yenilemede önbelleği boşalt */
export function clearPosCache() {
  posCache.clear()
}

async function fetchPosSalesNow(range: PosRange): Promise<PosResult> {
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
