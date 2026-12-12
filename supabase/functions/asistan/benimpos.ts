/**
 * (Kopya: supabase/functions/benimpos/core.ts ile aynı tutulmalı — her fonksiyon ayrı yüklendiği için.)
 * BenimPOS satış listesi — çekirdek mantık (Deno ve Node'da çalışır, test edilir).
 *
 * Yalnız OKUMA yapar: /api/sales processType "list". API anahtarları satış
 * oluşturup iptal edebilecek yetkide; bu fonksiyon başka hiçbir işlemi çağırmaz.
 * Belge: docs/benimpos/NOTLAR.md (claude/benimpos-api-notlari dalı).
 */

export const BENIMPOS_URL = 'https://dev.benimpos.com/api/sales'

export type Creds = { branchId: string; apiKey: string; secretKey: string }

export type SaleLine = { barcode: string; name: string; quantity: number; price: number; amount: number }

export type Sale = {
  code: string
  date: string // YYYY-MM-DD
  time: string // HH:MM:SS
  staffId: string
  staffName: string
  amount: number // iskontolar düşülmüş toplam
  quantity: number
  paymentType: string
  cancelled: boolean
  lines: SaleLine[]
}

export type ListResult = {
  sales: Sale[]
  fetchedAt: string
  /** API modülünün bitiş tarihi (X-BP-Expires-At) */
  expiresAt: string | null
  /** Süre dolmak üzere uyarısı (X-BP-Warning) */
  warning: string | null
  rateRemaining: string | null
}

export class BenimposError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const DATE = /^\d{4}-\d{2}-\d{2}$/
const TIME = /^\d{2}:\d{2}:\d{2}$/

/** Sayılar bazen metin döner ("7.000", "2.0") */
function num(v: unknown): number {
  if (typeof v === 'number') return v
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v)
    return Number.isFinite(n) ? n : 0
  }
  return 0
}

function str(v: unknown): string {
  return v === null || v === undefined ? '' : String(v)
}

export function validateRange(r: { startDate?: unknown; startTime?: unknown; endDate?: unknown; endTime?: unknown }) {
  const { startDate, startTime, endDate, endTime } = r
  if (typeof startDate !== 'string' || !DATE.test(startDate)) throw new BenimposError(400, 'Başlangıç tarihi geçersiz (YYYY-AA-GG).')
  if (typeof endDate !== 'string' || !DATE.test(endDate)) throw new BenimposError(400, 'Bitiş tarihi geçersiz (YYYY-AA-GG).')
  if (typeof startTime !== 'string' || !TIME.test(startTime)) throw new BenimposError(400, 'Başlangıç saati geçersiz (SS:DD:ss).')
  if (typeof endTime !== 'string' || !TIME.test(endTime)) throw new BenimposError(400, 'Bitiş saati geçersiz (SS:DD:ss).')
  if (`${endDate} ${endTime}` < `${startDate} ${startTime}`) throw new BenimposError(400, 'Bitiş, başlangıçtan önce olamaz.')
  const days = (Date.parse(endDate) - Date.parse(startDate)) / 86_400_000
  if (days > 62) throw new BenimposError(400, 'En fazla 62 günlük aralık sorgulanabilir.')
  return { startDate, startTime, endDate, endTime }
}

export function normalizeSale(raw: Record<string, unknown>): Sale {
  const products = Array.isArray(raw.products) ? (raw.products as Record<string, unknown>[]) : []
  const amount = num(raw.amount)
  return {
    code: str(raw.saleCode ?? raw.salesCode),
    date: str(raw.date),
    time: str(raw.time),
    staffId: str(raw.staffID),
    staffName: str(raw.staffName) || 'Bilinmiyor',
    amount,
    quantity: num(raw.quantity),
    paymentType: str(raw.paymentTypeName || raw.paymentTypeID),
    // Belge: iptal edilen satış tutarı 0 ve ürün listesi boş döner; ayrı alan yok
    cancelled: amount === 0 && products.length === 0,
    lines: products.map((p) => ({
      barcode: str(p.barcode),
      name: str(p.name),
      quantity: num(p.quantity),
      price: num(p.price),
      amount: num(p.amount),
    })),
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Sayfa sayfa bütün satışları çeker. fetchImpl test için değiştirilebilir. */
export async function listSales(
  creds: Creds,
  range: { startDate: string; startTime: string; endDate: string; endTime: string },
  fetchImpl: typeof fetch = fetch,
  url = BENIMPOS_URL,
): Promise<ListResult> {
  const sales: Sale[] = []
  let page = 1
  let totalPage = 1
  let expiresAt: string | null = null
  let warning: string | null = null
  let rateRemaining: string | null = null

  while (page <= totalPage && page <= 30) {
    let res: Response | null = null
    for (let attempt = 0; attempt < 3; attempt++) {
      res = await fetchImpl(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Branch-ID': creds.branchId,
          'Api-Key': creds.apiKey,
          'Secret-Key': creds.secretKey,
        },
        body: JSON.stringify({ processType: 'list', page, limit: 1000, ...range }),
      })
      // Limit / geçici hata: Retry-After kadar bekle (en fazla 10 sn), sonra tekrar
      if (res.status === 429 || res.status === 503) {
        const wait = Math.min(Number(res.headers.get('Retry-After') ?? '2') || 2, 10)
        await sleep(wait * 1000)
        continue
      }
      break
    }
    if (!res) throw new BenimposError(502, 'BenimPOS yanıt vermedi.')

    expiresAt = res.headers.get('X-BP-Expires-At') ?? expiresAt
    warning = res.headers.get('X-BP-Warning') ?? warning
    rateRemaining = res.headers.get('X-RateLimit-Remaining') ?? rateRemaining

    let body: Record<string, unknown> = {}
    try {
      body = (await res.json()) as Record<string, unknown>
    } catch {
      /* boş gövde */
    }
    if (!res.ok || body.status === false) {
      const msg = str(body.message) || `HTTP ${res.status}`
      const hint =
        res.status === 401
          ? 'BenimPOS anahtarları hatalı. Supabase’deki BENIMPOS_* gizli ayarlarını kontrol et.'
          : res.status === 403
            ? 'BenimPOS API modülünün süresi dolmuş.'
            : res.status === 429
              ? 'BenimPOS sorgu limiti doldu, biraz sonra tekrar dene.'
              : `BenimPOS hatası: ${msg}`
      throw new BenimposError(res.status === 400 ? 400 : 502, hint)
    }

    for (const raw of (body.data as Record<string, unknown>[]) ?? []) sales.push(normalizeSale(raw))
    totalPage = Math.max(1, Math.round(num(body.totalPage)))
    page++
  }

  return { sales, fetchedAt: new Date().toISOString(), expiresAt, warning, rateRemaining }
}
