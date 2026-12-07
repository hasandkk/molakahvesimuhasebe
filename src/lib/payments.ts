import { supabase } from './supabase'
import { addDays, endOfMonth, startOfMonth, toISODate, today } from './date'
import type { Payment, PaymentCategory, RecurringPayment } from './types'

/**
 * Ödemeler modülünün hesapları.
 *
 * Düzenli ödemeler (recurring_payments) bir takvimdir: "her ayın 14'ü
 * Kelkit kirası 60.000". Bir dönemin ödenip ödenmediği payments
 * tablosundan gelir (recurring_id + due_date). Böylece geçmişte bir
 * kiranın tutarı değişse de eski kayıtlar ödenen tutarla kalır.
 */

export const WEEKDAY_LABELS = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar']

/** Yaklaşan sayılması için kaç gün kala gösterilsin. */
export const UPCOMING_DAYS = 7
/** Geriye doğru kaç gün, ödenmemiş (gecikmiş) dönem aransın. */
export const OVERDUE_LOOKBACK_DAYS = 62

function parse(iso: string) {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d)
}

/** İki tarih arası gün farkı (b - a). */
export function daysBetween(a: string, b: string) {
  return Math.round((parse(b).getTime() - parse(a).getTime()) / 86_400_000)
}

/** "Her ayın X'i / her pazartesi" */
export function scheduleLabel(r: Pick<RecurringPayment, 'frequency' | 'day_of_month' | 'weekday'>) {
  if (r.frequency === 'haftalik') return `Her ${WEEKDAY_LABELS[(r.weekday ?? 1) - 1].toLocaleLowerCase('tr')}`
  return `Her ayın ${r.day_of_month}'${suffix(r.day_of_month ?? 1)}`
}

/** Türkçe sıra eki: 1'i, 2'si, 3'ü, 4'ü, 5'i, 6'sı, 9'u, 10'u … */
function suffix(n: number) {
  const last = n % 10
  const tens = n % 100
  if (tens === 10 || tens === 30) return 'u'
  if (tens === 20) return 'si'
  if (tens === 40) return 'ı'
  if (tens === 50) return 'si'
  if (tens === 60) return 'ı'
  return ({ 1: 'i', 2: 'si', 3: 'ü', 4: 'ü', 5: 'i', 6: 'sı', 7: 'si', 8: 'i', 9: 'u', 0: 'u' } as Record<number, string>)[last]
}

/** Düzenli bir ödemenin [from, to] arasındaki vade tarihleri. */
export function occurrences(r: RecurringPayment, from: string, to: string): string[] {
  const out: string[] = []
  if (r.frequency === 'haftalik') {
    const wd = r.weekday ?? 1
    // from'dan sonraki ilk uygun gün
    const jsDay = parse(from).getDay() // 0 = pazar
    const isoDay = jsDay === 0 ? 7 : jsDay
    let d = addDays(from, (wd - isoDay + 7) % 7)
    while (d <= to) {
      out.push(d)
      d = addDays(d, 7)
    }
    return out
  }
  let month = startOfMonth(from)
  while (month <= to) {
    const last = Number(endOfMonth(month).slice(8))
    const day = Math.min(r.day_of_month ?? 1, last)
    const d = `${month.slice(0, 8)}${String(day).padStart(2, '0')}`
    if (d >= from && d <= to) out.push(d)
    const [y, m] = month.split('-').map(Number)
    month = toISODate(new Date(y, m, 1))
  }
  return out
}

export type DueStatus = 'odendi' | 'gecikti' | 'bugun' | 'yaklasiyor' | 'ileride'

export type DueItem = {
  /** React anahtarı */
  key: string
  name: string
  category: PaymentCategory
  stand_id: string | null
  due_date: string
  /** Planlanan tutar; değişken ödemede null. */
  amount: number | null
  recurring: RecurringPayment | null
  /** Ödendiyse (ya da planlanan tek seferlikse) kayıt. */
  payment: Payment | null
  status: DueStatus
  /** Bugünden vadeye kalan gün (eksi: gecikme). */
  daysLeft: number
}

export function statusOf(dueDate: string, paid: boolean, now = today()): { status: DueStatus; daysLeft: number } {
  const daysLeft = daysBetween(now, dueDate)
  if (paid) return { status: 'odendi', daysLeft }
  if (daysLeft < 0) return { status: 'gecikti', daysLeft }
  if (daysLeft === 0) return { status: 'bugun', daysLeft }
  if (daysLeft <= UPCOMING_DAYS) return { status: 'yaklasiyor', daysLeft }
  return { status: 'ileride', daysLeft }
}

/** Vadesi [from, to] arasında olan her şey: düzenli dönemler + tek seferlikler. */
export function buildDueItems(
  recurring: RecurringPayment[],
  payments: Payment[],
  from: string,
  to: string,
): DueItem[] {
  const byRecurring = new Map<string, Payment>()
  for (const p of payments) if (p.recurring_id) byRecurring.set(`${p.recurring_id}|${p.due_date}`, p)

  const items: DueItem[] = []
  for (const r of recurring) {
    for (const d of occurrences(r, from, to)) {
      // Pasif düzenli ödemenin sadece ödenmiş geçmiş dönemleri görünsün
      const payment = byRecurring.get(`${r.id}|${d}`) ?? null
      if (!r.is_active && !payment) continue
      // Düzenli ödeme eklendiği aydan önceki dönemler borç sayılmasın.
      // Eklendiği ayın geçmiş günleri görünür: o ay ödendiyse işaretlenebilsin.
      if (!payment && d < startOfMonth(r.created_at.slice(0, 10))) continue
      items.push({
        key: `${r.id}|${d}`,
        name: r.name,
        category: r.category,
        stand_id: r.stand_id,
        due_date: d,
        amount: payment ? Number(payment.amount) : r.amount === null ? null : Number(r.amount),
        recurring: r,
        payment,
        ...statusOf(d, Boolean(payment)),
      })
    }
  }
  // Tek seferlikler ve takvimi silinmiş düzenli ödemelerin kayıtları
  const recurringIds = new Set(recurring.map((r) => r.id))
  for (const p of payments) {
    if (p.recurring_id && recurringIds.has(p.recurring_id)) continue
    if (p.due_date < from || p.due_date > to) continue
    items.push({
      key: p.id,
      name: p.name,
      category: p.category,
      stand_id: p.stand_id,
      due_date: p.due_date,
      amount: Number(p.amount),
      recurring: null,
      payment: p,
      ...statusOf(p.due_date, p.paid_date !== null),
    })
  }
  return items.sort((a, b) => a.due_date.localeCompare(b.due_date) || a.name.localeCompare(b.name, 'tr'))
}

export function isPaid(item: DueItem) {
  return item.payment !== null && item.payment.paid_date !== null
}

export async function fetchPaymentsData(from: string, to: string) {
  const [rec, pay] = await Promise.all([
    supabase.from('recurring_payments').select('*').order('name'),
    supabase.from('payments').select('*').gte('due_date', from).lte('due_date', to).order('due_date'),
  ])
  if (rec.error) throw rec.error
  if (pay.error) throw pay.error
  return {
    recurring: (rec.data ?? []) as RecurringPayment[],
    payments: (pay.data ?? []) as Payment[],
  }
}

/** Özet ekranı için: gecikenler + önümüzdeki 7 gün. */
export async function fetchReminders(): Promise<DueItem[]> {
  const now = today()
  const from = addDays(now, -OVERDUE_LOOKBACK_DAYS)
  const to = addDays(now, UPCOMING_DAYS)
  const { recurring, payments } = await fetchPaymentsData(from, to)
  return buildDueItems(recurring, payments, from, to).filter(
    (i) => i.status === 'gecikti' || i.status === 'bugun' || i.status === 'yaklasiyor',
  )
}

/** Bir dönemi ödendi olarak kaydet (düzenli ya da planlanan tek seferlik). */
export async function markPaid(item: DueItem, amount: number, paidDate: string, note: string | null) {
  if (item.payment) {
    return supabase
      .from('payments')
      .update({ amount, paid_date: paidDate, note: note ?? item.payment.note })
      .eq('id', item.payment.id)
  }
  return supabase.from('payments').insert({
    recurring_id: item.recurring?.id ?? null,
    name: item.name,
    category: item.category,
    stand_id: item.stand_id,
    amount,
    due_date: item.due_date,
    paid_date: paidDate,
    note,
  })
}

/** Ödendi işaretini geri al. Düzenli dönemde kayıt silinir, tek seferlikte planlanana döner. */
export async function undoPaid(item: DueItem) {
  if (!item.payment) return { error: null }
  if (item.recurring) return supabase.from('payments').delete().eq('id', item.payment.id)
  return supabase.from('payments').update({ paid_date: null }).eq('id', item.payment.id)
}

/* ------------------------------------------------------------- Takvim */

function icsEscape(text: string) {
  return text.replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\n/g, '\\n')
}

const ICS_DAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU']

/**
 * Düzenli ödemeleri telefonun takvimine eklemek için .ics dosyası.
 * Her biri tekrarlayan bir etkinlik; bir gün önce ve o sabah hatırlatır.
 * Uygulamanın bildirim göndermesi için sunucu gerekirdi; takvim bunu
 * telefonun kendisine yaptırıyor.
 */
export function buildIcs(recurring: RecurringPayment[], money: (n: number) => string) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Mola Kahvesi//Odemeler//TR', 'CALSCALE:GREGORIAN']
  const now = today()
  for (const r of recurring.filter((x) => x.is_active)) {
    const first = occurrences(r, now, addDays(now, 40))[0] ?? now
    const start = first.replace(/-/g, '')
    const end = addDays(first, 1).replace(/-/g, '')
    const rule =
      r.frequency === 'haftalik'
        ? `RRULE:FREQ=WEEKLY;BYDAY=${ICS_DAYS[(r.weekday ?? 1) - 1]}`
        : // Ayda olmayan gün (31) için ayın son günü: BYMONTHDAY ile -1 değil,
          // gün sayısı 28'den büyükse "ayın o günü ya da son günü" kuralı.
          (r.day_of_month ?? 1) > 28
          ? `RRULE:FREQ=MONTHLY;BYMONTHDAY=${Array.from({ length: (r.day_of_month ?? 29) - 27 }, (_, i) => 28 + i).join(',')};BYSETPOS=-1`
          : `RRULE:FREQ=MONTHLY;BYMONTHDAY=${r.day_of_month}`
    const title = `💳 ${r.name}${r.amount ? ` — ${money(Number(r.amount))}` : ''}`
    lines.push(
      'BEGIN:VEVENT',
      `UID:mola-odeme-${r.id}@molakahvesi`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${start}`,
      `DTEND;VALUE=DATE:${end}`,
      rule,
      `SUMMARY:${icsEscape(title)}`,
      `DESCRIPTION:${icsEscape(`${r.note ? r.note + '\n' : ''}Ödeyince uygulamada "Ödendi" olarak işaretle.`)}`,
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${icsEscape(`Yarın: ${r.name}`)}`,
      'TRIGGER:-PT15H',
      'END:VALARM',
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${icsEscape(`Bugün: ${r.name}`)}`,
      'TRIGGER:PT9H',
      'END:VALARM',
      'END:VEVENT',
    )
  }
  lines.push('END:VCALENDAR')
  return lines.join('\r\n')
}

export function monthRange(month: string) {
  return { from: startOfMonth(month), to: endOfMonth(month) }
}
