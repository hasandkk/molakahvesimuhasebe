import { useMemo, useState } from 'react'
import { deleteWithUndo } from '../lib/undo'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { errorMessage } from '../lib/errors'
import { useToast } from '../components/toast'
import { useQuery } from '../lib/useQuery'
import { fetchAllStands } from '../lib/refData'
import {
  addDays,
  addMonths,
  endOfMonth,
  formatMonth,
  formatShort,
  startOfMonth,
  today,
} from '../lib/date'
import { money, parseAmount } from '../lib/format'
import {
  OVERDUE_LOOKBACK_DAYS,
  UPCOMING_DAYS,
  WEEKDAY_LABELS,
  buildDueItems,
  buildIcs,
  fetchPaymentsData,
  isPaid,
  markPaid,
  scheduleLabel,
  undoPaid,
  type DueItem,
} from '../lib/payments'
import {
  PAYMENT_CATEGORY_LABELS,
  type PaymentCategory,
  type RecurringPayment,
  type Stand,
} from '../lib/types'
import {
  Button,
  Card,
  CollapsibleCard,
  Empty,
  ErrorBox,
  Field,
  Input,
  Select,
  Spinner,
  StandDot,
  Stat,
  Tabs,
} from '../components/ui'
import { PrintDoc, PrintEmpty, PrintFacts, PrintSection } from '../components/print'

/**
 * Harcamalar ve ödemeler — tek liste, tek kişi.
 *
 * Üç tür kayıt var:
 *  - Düzenli ödeme: kira, haftalık maaş… Takvimden her dönem kendiliğinden
 *    "bekliyor" olarak düşer; ödenince "Ödendi" ile kaydedilir.
 *  - Planlanan ödeme: bir kerelik, ileri tarihli; günü gelince hatırlatılır.
 *  - Harcama: yapılmış bir kerelik ödeme (benzin, bardak, cihaz…).
 * Eskiden Hasan/Akın diye ikiye ayrılıyordu; artık tek kişi yönetiyor.
 */

const CATEGORIES = Object.keys(PAYMENT_CATEGORY_LABELS) as PaymentCategory[]

async function load(month: string) {
  const now = today()
  const monthFrom = startOfMonth(month)
  const monthTo = endOfMonth(month)
  // Gecikenler ve yaklaşanlar için ayın dışına da bak
  const from = [monthFrom, addDays(now, -OVERDUE_LOOKBACK_DAYS)].sort()[0]
  const to = [monthTo, addDays(now, UPCOMING_DAYS)].sort()[1]
  const [{ recurring, payments }, stands] = await Promise.all([fetchPaymentsData(from, to), fetchAllStands()])
  const all = buildDueItems(recurring, payments, from, to)
  return {
    recurring,
    stands,
    monthItems: all.filter((i) => i.due_date >= monthFrom && i.due_date <= monthTo),
    reminders: all.filter((i) => i.status === 'gecikti' || i.status === 'bugun' || i.status === 'yaklasiyor'),
  }
}

export default function Expenses() {
  const toast = useToast()
  const [month, setMonth] = useState(() => startOfMonth(today()))
  const from = month
  const to = endOfMonth(month)
  const thisMonth = startOfMonth(today())

  const { data, loading, error, reload } = useQuery(() => load(month), [month])

  const items = useMemo(() => data?.monthItems ?? [], [data])
  const standName = useMemo(() => {
    const map = new Map((data?.stands ?? []).map((s) => [s.id, s.name]))
    return (id: string | null) => (id ? (map.get(id) ?? null) : null)
  }, [data])

  const paid = items.filter(isPaid)
  const unpaid = items.filter((i) => !isPaid(i))
  const paidTotal = paid.reduce((s, i) => s + (i.amount ?? 0), 0)
  const unpaidTotal = unpaid.reduce((s, i) => s + (i.amount ?? 0), 0)
  const unpaidVariable = unpaid.filter((i) => i.amount === null).length
  const overdueCount = (data?.reminders ?? []).filter((i) => i.status === 'gecikti').length

  const byCategory = useMemo(() => {
    const map = new Map<PaymentCategory, { sum: number; count: number }>()
    for (const i of paid) {
      const row = map.get(i.category) ?? { sum: 0, count: 0 }
      row.sum += i.amount ?? 0
      row.count += 1
      map.set(i.category, row)
    }
    return [...map.entries()].sort((a, b) => b[1].sum - a[1].sum)
  }, [paid])

  const summaryText = useMemo(() => {
    const lines = [`${formatMonth(month)} harcama ve ödemeleri`, '']
    for (const [cat, v] of byCategory) lines.push(`${PAYMENT_CATEGORY_LABELS[cat]} — ${money(v.sum)} (${v.count})`)
    lines.push('', `Ödenen toplam: ${money(paidTotal)}`)
    if (unpaid.length) lines.push(`Bekleyen: ${money(unpaidTotal)}${unpaidVariable ? ` + ${unpaidVariable} değişken` : ''}`)
    return lines.join('\n')
  }, [byCategory, month, paidTotal, unpaid.length, unpaidTotal, unpaidVariable])

  async function copyText() {
    try {
      await navigator.clipboard.writeText(summaryText)
      toast('Özet kopyalandı')
    } catch {
      /* pano yoksa sessiz geç */
    }
  }

  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-stone-900">Harcamalar</h1>
          <p className="truncate text-sm text-stone-500">Kira, maaş, faturalar ve tüm harcamalar</p>
        </div>
        <div className="flex shrink-0 gap-2">
          {paid.length > 0 && (
            <Button variant="secondary" size="sm" onClick={() => void copyText()}>
              Özeti kopyala
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={() => window.print()}>
            PDF
          </Button>
        </div>
      </div>

      {error && <ErrorBox message={tableHint(error)} />}

      {/* Hatırlatmalar: geciken + önümüzdeki 7 gün, hangi ay seçili olursa olsun */}
      {data && data.reminders.length > 0 && (
        <Card
          title={overdueCount > 0 ? `${overdueCount} geciken ödeme` : 'Yaklaşan ödemeler'}
          className={overdueCount > 0 ? 'border-red-200' : ''}
        >
          <ul className="divide-y divide-stone-100">
            {data.reminders.map((item) => (
              <DueRow key={item.key} item={item} standName={standName} onChanged={reload} />
            ))}
          </ul>
        </Card>
      )}

      <div className="rounded-2xl border border-stone-200 bg-white p-3 shadow-sm">
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="icon" onClick={() => setMonth(addMonths(month, -1))} aria-label="Önceki ay">
            ‹
          </Button>
          <div className="min-w-0 flex-1 text-center">
            <div className="text-sm font-semibold capitalize text-stone-900">{formatMonth(month)}</div>
            <div className="text-xs text-stone-500">
              {formatShort(from)} – {formatShort(to)}
            </div>
          </div>
          <Button variant="secondary" size="icon" onClick={() => setMonth(addMonths(month, 1))} aria-label="Sonraki ay">
            ›
          </Button>
        </div>
        {month !== thisMonth && (
          <Button variant="secondary" size="sm" className="mt-2 w-full" onClick={() => setMonth(thisMonth)}>
            Bu aya dön
          </Button>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Stat label="Ödenen" value={money(paidTotal)} sub={`${paid.length} kayıt`} />
        <Stat
          label="Bekleyen"
          value={money(unpaidTotal)}
          tone={unpaid.length ? 'warn' : 'good'}
          sub={
            unpaid.length === 0
              ? 'hepsi ödendi'
              : `${unpaid.length} ödeme${unpaidVariable ? ` · ${unpaidVariable} tutarı değişken` : ''}`
          }
        />
      </div>

      {loading && !data && <Spinner />}

      {data && <AddCard stands={data.stands} defaultDate={month === thisMonth ? today() : from} onAdded={reload} />}

      <Card title={`${formatMonth(month)} — tüm kayıtlar`}>
        {items.length === 0 ? (
          <Empty>Bu ayda kayıt yok.</Empty>
        ) : (
          <ul className="divide-y divide-stone-100">
            {items.map((item) => (
              <DueRow key={item.key} item={item} standName={standName} onChanged={reload} showDate />
            ))}
          </ul>
        )}
      </Card>

      {byCategory.length > 0 && (
        <Card title="Kategoriye göre (ödenen)">
          <ul className="divide-y divide-stone-100 text-sm">
            {byCategory.map(([cat, v]) => (
              <li key={cat} className="flex items-baseline justify-between gap-3 py-2">
                <span className="text-stone-700">
                  {PAYMENT_CATEGORY_LABELS[cat]} <span className="text-xs text-stone-400">({v.count})</span>
                </span>
                <span className="font-semibold tabular-nums text-stone-900">{money(v.sum)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {data && <RecurringCard recurring={data.recurring} stands={data.stands} onChanged={reload} />}

      <PrintDoc title="Harcama ve ödeme raporu" period={formatMonth(month)}>
        <PrintFacts
          items={[
            { label: 'Ödenen', value: money(paidTotal) },
            { label: 'Bekleyen', value: money(unpaidTotal) },
            { label: 'Kayıt', value: String(items.length) },
          ]}
        />
        <PrintSection title="Kategoriye göre">
          {byCategory.length === 0 ? (
            <PrintEmpty>Bu ayda ödenen kayıt yok.</PrintEmpty>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Kategori</th>
                  <th className="num">Kayıt</th>
                  <th className="num">Tutar</th>
                </tr>
              </thead>
              <tbody>
                {byCategory.map(([cat, v]) => (
                  <tr key={cat}>
                    <td>{PAYMENT_CATEGORY_LABELS[cat]}</td>
                    <td className="num muted">{v.count}</td>
                    <td className="num">{money(v.sum)}</td>
                  </tr>
                ))}
                <tr className="total-row">
                  <td>Toplam</td>
                  <td className="num">{paid.length}</td>
                  <td className="num">{money(paidTotal)}</td>
                </tr>
              </tbody>
            </table>
          )}
        </PrintSection>
        <PrintSection title="Kayıtlar">
          {items.length === 0 ? (
            <PrintEmpty>Bu ayda kayıt yok.</PrintEmpty>
          ) : (
            <table>
              <thead>
                <tr>
                  <th className="num">Vade</th>
                  <th>Açıklama</th>
                  <th>Kategori</th>
                  <th>Durum</th>
                  <th className="num">Tutar</th>
                </tr>
              </thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.key}>
                    <td className="num">{formatShort(i.due_date)}</td>
                    <td>
                      {i.name}
                      {standName(i.stand_id) ? ` · ${standName(i.stand_id)}` : ''}
                    </td>
                    <td className="muted">{PAYMENT_CATEGORY_LABELS[i.category]}</td>
                    <td className="muted">
                      {isPaid(i) ? `Ödendi ${formatShort(i.payment!.paid_date!)}` : 'Bekliyor'}
                    </td>
                    <td className="num">{i.amount === null ? '—' : money(i.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </PrintSection>
      </PrintDoc>
    </>
  )
}

/** Tablo yoksa (betik çalıştırılmamış) anlaşılır mesaj. */
function tableHint(message: string) {
  return /(relation|table)[^.]*(payments|recurring_payments)[^.]*(does not exist|schema cache)|could not find the table/i.test(message)
    ? 'Ödeme tabloları veritabanında yok. Supabase’de 0001_init.sql betiğini bir kez çalıştır.'
    : message
}

/* ----------------------------------------------------------- Durum etiketi */

function StatusChip({ item }: { item: DueItem }) {
  const base = 'inline-block rounded-md px-1.5 py-0.5 text-[11px] font-semibold'
  if (isPaid(item))
    return <span className={`${base} bg-emerald-100 text-emerald-800`}>✓ Ödendi {formatShort(item.payment!.paid_date!).slice(0, 5)}</span>
  switch (item.status) {
    case 'gecikti':
      return <span className={`${base} bg-red-100 text-red-800`}>{-item.daysLeft} gün gecikti</span>
    case 'bugun':
      return <span className={`${base} bg-amber-200 text-amber-900`}>Bugün</span>
    case 'yaklasiyor':
      return <span className={`${base} bg-amber-100 text-amber-900`}>{item.daysLeft} gün kaldı</span>
    default:
      return <span className={`${base} bg-stone-100 text-stone-600`}>{item.daysLeft} gün sonra</span>
  }
}

/* -------------------------------------------------------------- Satır */

function DueRow({
  item,
  standName,
  onChanged,
  showDate = false,
}: {
  item: DueItem
  standName: (id: string | null) => string | null
  onChanged: () => void
  showDate?: boolean
}) {
  const toast = useToast()
  const [mode, setMode] = useState<'none' | 'pay' | 'menu' | 'edit' | 'delete'>('none')
  const [amount, setAmount] = useState(item.amount === null ? '' : String(item.amount))
  const [date, setDate] = useState(today())
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const paid = isPaid(item)
  const stand = standName(item.stand_id)

  async function pay() {
    const value = parseAmount(amount)
    if (value === null || value <= 0) {
      setError('Tutarı yaz. Örnek: 25.000')
      return
    }
    setBusy(true)
    setError(null)
    const { error } = await markPaid(item, value, date, note.trim() || null)
    setBusy(false)
    if (error) return setError(errorMessage(error))
    toast(`${item.name} · ${money(value)} ödendi`)
    setMode('none')
    onChanged()
  }

  async function undo() {
    setBusy(true)
    const { error } = await undoPaid(item)
    setBusy(false)
    if (error) return setError(errorMessage(error))
    toast('Ödendi işareti kaldırıldı')
    setMode('none')
    onChanged()
  }

  async function remove() {
    if (!item.payment) return
    setBusy(true)
    const { error, restore } = await deleteWithUndo('payments', item.payment.id)
    setBusy(false)
    if (error) return setError(error)
    toast('Kayıt silindi', 'success', {
          label: 'Geri al',
          run: async () => {
            const e = await restore()
            if (e) setError(e)
            else {
              onChanged()
              toast('Geri alındı')
            }
          },
        })
    onChanged()
  }

  return (
    <li className="py-2.5">
      <div className="flex items-start justify-between gap-3">
        <button
          type="button"
          className="min-w-0 flex-1 text-left"
          onClick={() => setMode(mode === 'menu' ? 'none' : 'menu')}
        >
          <span className="flex items-center gap-1.5">
            {item.stand_id && <StandDot name={stand} />}
            <span className="truncate text-sm font-medium text-stone-800">{item.name}</span>
            {item.recurring && <span title="Düzenli ödeme" className="text-xs text-stone-400">↻</span>}
          </span>
          <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-stone-500">
            <StatusChip item={item} />
            {showDate && <span>{formatShort(item.due_date)}</span>}
            <span>{PAYMENT_CATEGORY_LABELS[item.category]}</span>
            {item.payment?.note && <span className="truncate">· {item.payment.note}</span>}
          </span>
        </button>
        <span className="flex shrink-0 flex-col items-end gap-1">
          <span className="text-base font-bold tabular-nums text-stone-900">
            {item.amount === null ? <span className="text-sm font-medium text-stone-400">tutar ?</span> : money(item.amount)}
          </span>
          {!paid && (
            <Button size="sm" onClick={() => setMode(mode === 'pay' ? 'none' : 'pay')}>
              Ödendi
            </Button>
          )}
        </span>
      </div>

      {error && (
        <div className="mt-2">
          <ErrorBox message={error} />
        </div>
      )}

      {mode === 'pay' && (
        <div className="mt-2 space-y-2 rounded-xl border border-stone-200 bg-stone-50 p-3">
          {item.category === 'maas' && item.amount === null && (
            <p className="text-xs text-stone-600">
              Haftalık maaş toplamını{' '}
              <Link to="/maas" className="font-semibold text-brand-700 underline">
                Maaş ekranında
              </Link>{' '}
              görebilir, oradan da “Ödendi olarak kaydet” diyebilirsin.
            </p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Field label="Ödenen tutar (₺)">
              <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" />
            </Field>
            <Field label="Ödeme tarihi">
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
          </div>
          <Field label="Not (isteğe bağlı)">
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Havale, nakit, dekont no…" />
          </Field>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => void pay()} disabled={busy}>
              Kaydet
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setMode('none')}>
              Vazgeç
            </Button>
          </div>
        </div>
      )}

      {mode === 'menu' && (
        <div className="mt-2 flex flex-wrap gap-2">
          {paid && (
            <Button size="sm" variant="secondary" onClick={() => void undo()} disabled={busy}>
              Ödendi işaretini kaldır
            </Button>
          )}
          {!item.recurring && item.payment && (
            <>
              <Button size="sm" variant="secondary" onClick={() => setMode('edit')}>
                Düzenle
              </Button>
              <Button size="sm" variant="danger" onClick={() => setMode('delete')}>
                Sil
              </Button>
            </>
          )}
          {item.recurring && !paid && (
            <span className="text-xs text-stone-500">
              Düzenli ödeme · {scheduleLabel(item.recurring)}. Değiştirmek için aşağıdaki “Düzenli ödemeler”.
            </span>
          )}
        </div>
      )}

      {mode === 'delete' && (
        <div className="mt-2 flex items-center justify-between gap-2 rounded-xl bg-red-50 px-3 py-2">
          <span className="text-xs text-red-800">Bu kayıt silinsin mi?</span>
          <span className="flex shrink-0 gap-2">
            <Button size="sm" variant="secondary" onClick={() => setMode('none')}>
              Vazgeç
            </Button>
            <Button size="sm" variant="danger" onClick={() => void remove()} disabled={busy}>
              Sil
            </Button>
          </span>
        </div>
      )}

      {mode === 'edit' && item.payment && (
        <EditOneOff item={item} onDone={() => { setMode('none'); onChanged() }} onCancel={() => setMode('none')} />
      )}
    </li>
  )
}

function EditOneOff({ item, onDone, onCancel }: { item: DueItem; onDone: () => void; onCancel: () => void }) {
  const toast = useToast()
  const p = item.payment!
  const [name, setName] = useState(p.name)
  const [amount, setAmount] = useState(String(p.amount))
  const [date, setDate] = useState(p.paid_date ?? p.due_date)
  const [category, setCategory] = useState<PaymentCategory>(p.category)
  const [note, setNote] = useState(p.note ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save() {
    const value = parseAmount(amount)
    if (!name.trim()) return setError('Açıklama boş olamaz.')
    if (value === null || value <= 0) return setError('Tutarı yaz. Örnek: 1.500')
    setBusy(true)
    const { error } = await supabase
      .from('payments')
      .update({
        name: name.trim(),
        amount: value,
        category,
        note: note.trim() || null,
        due_date: date,
        ...(p.paid_date ? { paid_date: date } : {}),
      })
      .eq('id', p.id)
    setBusy(false)
    if (error) return setError(errorMessage(error))
    toast('Kayıt güncellendi')
    onDone()
  }

  return (
    <div className="mt-2 space-y-2 rounded-xl border border-stone-200 bg-stone-50 p-3">
      {error && <ErrorBox message={error} />}
      <Field label="Açıklama">
        <Input value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Tutar (₺)">
          <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field label={p.paid_date ? 'Ödeme tarihi' : 'Vade'}>
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
      <Field label="Kategori">
        <Select value={category} onChange={(e) => setCategory(e.target.value as PaymentCategory)}>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {PAYMENT_CATEGORY_LABELS[c]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Not">
        <Input value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <div className="flex gap-2">
        <Button size="sm" onClick={() => void save()} disabled={busy}>
          Kaydet
        </Button>
        <Button size="sm" variant="secondary" onClick={onCancel}>
          Vazgeç
        </Button>
      </div>
    </div>
  )
}

/* --------------------------------------------------------------- Ekleme */

type AddKind = 'harcama' | 'planli' | 'duzenli'

function AddCard({ stands, defaultDate, onAdded }: { stands: Stand[]; defaultDate: string; onAdded: () => void }) {
  const toast = useToast()
  const [kind, setKind] = useState<AddKind>('harcama')
  const [name, setName] = useState('')
  const [amount, setAmount] = useState('')
  const [category, setCategory] = useState<PaymentCategory>('diger')
  const [standId, setStandId] = useState('')
  const [date, setDate] = useState(defaultDate)
  const [frequency, setFrequency] = useState<'aylik' | 'haftalik'>('aylik')
  const [day, setDay] = useState('1')
  const [weekday, setWeekday] = useState('1')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function add() {
    if (!name.trim()) return setError('Ne için olduğunu yaz (örn. “Kelkit Vadisi kirası”).')
    const value = amount.trim() === '' ? null : parseAmount(amount)
    if (amount.trim() !== '' && (value === null || value <= 0)) return setError('Tutarı anlayamadım. Örnek: 25.000')
    if (kind !== 'duzenli' && value === null) return setError('Tutarı yaz.')
    setBusy(true)
    setError(null)
    const common = { name: name.trim(), category, stand_id: standId || null, note: note.trim() || null }
    const { error } =
      kind === 'duzenli'
        ? await supabase.from('recurring_payments').insert({
            ...common,
            amount: value,
            frequency,
            day_of_month: frequency === 'aylik' ? Number(day) : null,
            weekday: frequency === 'haftalik' ? Number(weekday) : null,
          })
        : await supabase.from('payments').insert({
            ...common,
            amount: value,
            due_date: date,
            paid_date: kind === 'harcama' ? date : null,
          })
    setBusy(false)
    if (error) return setError(tableHint(errorMessage(error)))
    toast(
      kind === 'duzenli'
        ? `${name.trim()} düzenli ödemelere eklendi`
        : kind === 'planli'
          ? `${name.trim()} planlandı, günü gelince hatırlatılacak`
          : `${name.trim()} · ${money(value!)} eklendi`,
    )
    setName('')
    setAmount('')
    setNote('')
    onAdded()
  }

  return (
    <CollapsibleCard title="Yeni kayıt" openLabel="ekle" defaultOpen>
      {error && (
        <div className="mb-3">
          <ErrorBox message={error} />
        </div>
      )}
      <Tabs
        active={kind}
        onChange={setKind}
        tabs={[
          { id: 'harcama', label: 'Harcama' },
          { id: 'planli', label: 'İleri tarihli' },
          { id: 'duzenli', label: 'Düzenli' },
        ]}
      />
      <p className="mt-2 text-xs text-stone-500">
        {kind === 'harcama' && 'Yapılmış bir ödeme: benzin, malzeme, bardak, cihaz…'}
        {kind === 'planli' && 'Henüz ödenmedi; günü gelince Özet ekranında ve burada hatırlatılır.'}
        {kind === 'duzenli' &&
          'Her ay ya da her hafta tekrar eden ödeme. Her dönem kendiliğinden “bekliyor” olarak düşer, ödeyince “Ödendi” dersin.'}
      </p>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field label="Açıklama" className="sm:col-span-2">
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={kind === 'duzenli' ? 'Örn. Kelkit Vadisi kirası' : 'Örn. Benzin, 3 koli bardak'}
          />
        </Field>
        <Field
          label="Tutar (₺)"
          hint={kind === 'duzenli' ? 'Her seferinde değişiyorsa (maaş gibi) boş bırak, öderken yazarsın.' : undefined}
        >
          <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" />
        </Field>
        <Field label="Kategori">
          <Select value={category} onChange={(e) => setCategory(e.target.value as PaymentCategory)}>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {PAYMENT_CATEGORY_LABELS[c]}
              </option>
            ))}
          </Select>
        </Field>

        {kind === 'duzenli' ? (
          <>
            <Field label="Ne sıklıkla">
              <Select value={frequency} onChange={(e) => setFrequency(e.target.value as 'aylik' | 'haftalik')}>
                <option value="aylik">Her ay</option>
                <option value="haftalik">Her hafta</option>
              </Select>
            </Field>
            {frequency === 'aylik' ? (
              <Field label="Ayın kaçında" hint="29-31 seçilirse kısa aylarda ayın son günü.">
                <Select value={day} onChange={(e) => setDay(e.target.value)}>
                  {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : (
              <Field label="Hangi gün">
                <Select value={weekday} onChange={(e) => setWeekday(e.target.value)}>
                  {WEEKDAY_LABELS.map((w, i) => (
                    <option key={w} value={i + 1}>
                      {w}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
          </>
        ) : (
          <Field label={kind === 'harcama' ? 'Tarih' : 'Ödenecek tarih'}>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        )}

        <Field label="Stand (isteğe bağlı)">
          <Select value={standId} onChange={(e) => setStandId(e.target.value)}>
            <option value="">Standa bağlı değil</option>
            {stands.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Not (isteğe bağlı)" className="sm:col-span-2">
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>

      <Button className="mt-3 w-full sm:w-auto" onClick={() => void add()} disabled={busy}>
        {kind === 'duzenli' ? 'Düzenli ödeme ekle' : kind === 'planli' ? 'Planla' : 'Harcamayı ekle'}
      </Button>
    </CollapsibleCard>
  )
}

/* ------------------------------------------------------- Düzenli ödemeler */

function RecurringCard({
  recurring,
  stands,
  onChanged,
}: {
  recurring: RecurringPayment[]
  stands: Stand[]
  onChanged: () => void
}) {
  const toast = useToast()
  const [editing, setEditing] = useState<string | null>(null)
  const active = recurring.filter((r) => r.is_active)
  const passive = recurring.filter((r) => !r.is_active)
  const monthlyFixed = active
    .filter((r) => r.frequency === 'aylik' && r.amount !== null)
    .reduce((s, r) => s + Number(r.amount), 0)

  function downloadIcs() {
    const blob = new Blob([buildIcs(recurring, money)], { type: 'text/calendar;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'mola-odemeler.ics'
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
    toast('Takvim dosyası indirildi — açıp takvime ekle')
  }

  const standName = (id: string | null) => stands.find((s) => s.id === id)?.name ?? null

  return (
    <Card
      title={`Düzenli ödemeler (${active.length})`}
      action={
        active.length > 0 ? (
          <Button size="sm" variant="secondary" onClick={downloadIcs}>
            Takvime ekle
          </Button>
        ) : undefined
      }
    >
      {active.length === 0 ? (
        <Empty>Henüz düzenli ödeme yok. “Yeni kayıt → Düzenli” ile kira, maaş gibi ödemeleri ekle.</Empty>
      ) : (
        <>
          <p className="mb-1 text-xs text-stone-500">
            Sabit aylık toplam: <strong className="text-stone-800">{money(monthlyFixed)}</strong>. “Takvime ekle”
            dosyasını açınca telefonun takvimi her ödemeden bir gün önce ve o sabah bildirim verir.
          </p>
          <ul className="divide-y divide-stone-100">
            {active.map((r) => (
              <RecurringRow
                key={r.id}
                r={r}
                stands={stands}
                standName={standName(r.stand_id)}
                editing={editing === r.id}
                onEdit={() => setEditing(editing === r.id ? null : r.id)}
                onChanged={() => {
                  setEditing(null)
                  onChanged()
                }}
              />
            ))}
          </ul>
        </>
      )}
      {passive.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-xs font-medium text-stone-500">Pasif ({passive.length})</summary>
          <ul className="mt-1 divide-y divide-stone-100">
            {passive.map((r) => (
              <RecurringRow
                key={r.id}
                r={r}
                stands={stands}
                standName={standName(r.stand_id)}
                editing={editing === r.id}
                onEdit={() => setEditing(editing === r.id ? null : r.id)}
                onChanged={() => {
                  setEditing(null)
                  onChanged()
                }}
              />
            ))}
          </ul>
        </details>
      )}
    </Card>
  )
}

function RecurringRow({
  r,
  stands,
  standName,
  editing,
  onEdit,
  onChanged,
}: {
  r: RecurringPayment
  stands: Stand[]
  standName: string | null
  editing: boolean
  onEdit: () => void
  onChanged: () => void
}) {
  const toast = useToast()
  const [name, setName] = useState(r.name)
  const [amount, setAmount] = useState(r.amount === null ? '' : String(r.amount))
  const [category, setCategory] = useState<PaymentCategory>(r.category)
  const [frequency, setFrequency] = useState(r.frequency)
  const [day, setDay] = useState(String(r.day_of_month ?? 1))
  const [weekday, setWeekday] = useState(String(r.weekday ?? 1))
  const [standId, setStandId] = useState(r.stand_id ?? '')
  const [note, setNote] = useState(r.note ?? '')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save() {
    const value = amount.trim() === '' ? null : parseAmount(amount)
    if (!name.trim()) return setError('Açıklama boş olamaz.')
    if (amount.trim() !== '' && (value === null || value <= 0)) return setError('Tutarı anlayamadım.')
    setBusy(true)
    const { error } = await supabase
      .from('recurring_payments')
      .update({
        name: name.trim(),
        amount: value,
        category,
        frequency,
        day_of_month: frequency === 'aylik' ? Number(day) : null,
        weekday: frequency === 'haftalik' ? Number(weekday) : null,
        stand_id: standId || null,
        note: note.trim() || null,
      })
      .eq('id', r.id)
    setBusy(false)
    if (error) return setError(errorMessage(error))
    toast(`${name.trim()} güncellendi`)
    onChanged()
  }

  async function toggle() {
    setBusy(true)
    const { error } = await supabase.from('recurring_payments').update({ is_active: !r.is_active }).eq('id', r.id)
    setBusy(false)
    if (error) return setError(errorMessage(error))
    toast(r.is_active ? `${r.name} durduruldu` : `${r.name} yeniden başladı`)
    onChanged()
  }

  async function remove() {
    setBusy(true)
    const { error, restore } = await deleteWithUndo('recurring_payments', r.id)
    setBusy(false)
    if (error) return setError(error)
    toast(`${r.name} silindi (geçmiş ödemeler duruyor)`, 'success', {
          label: 'Geri al',
          run: async () => {
            const e = await restore()
            if (e) setError(e)
            else {
              onChanged()
              toast('Geri alındı')
            }
          },
        })
    onChanged()
  }

  return (
    <li className="py-2.5">
      <button type="button" onClick={onEdit} className="flex w-full items-start justify-between gap-3 text-left">
        <span className="min-w-0">
          <span className="flex items-center gap-1.5">
            {r.stand_id && <StandDot name={standName} />}
            <span className="truncate text-sm font-medium text-stone-800">{r.name}</span>
          </span>
          <span className="block text-xs text-stone-500">
            {scheduleLabel(r)} · {PAYMENT_CATEGORY_LABELS[r.category]}
            {r.note ? ` · ${r.note}` : ''}
          </span>
        </span>
        <span className="shrink-0 text-right">
          <span className="block text-sm font-semibold tabular-nums text-stone-900">
            {r.amount === null ? 'değişken' : money(Number(r.amount))}
          </span>
          <span className="text-xs text-brand-700">{editing ? 'kapat ▴' : 'düzenle ▾'}</span>
        </span>
      </button>

      {editing && (
        <div className="mt-2 space-y-2 rounded-xl border border-stone-200 bg-stone-50 p-3">
          {error && <ErrorBox message={error} />}
          <Field label="Açıklama">
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Tutar (₺)" hint="Boş = değişken">
              <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </Field>
            <Field label="Kategori">
              <Select value={category} onChange={(e) => setCategory(e.target.value as PaymentCategory)}>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {PAYMENT_CATEGORY_LABELS[c]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Sıklık">
              <Select value={frequency} onChange={(e) => setFrequency(e.target.value as 'aylik' | 'haftalik')}>
                <option value="aylik">Her ay</option>
                <option value="haftalik">Her hafta</option>
              </Select>
            </Field>
            {frequency === 'aylik' ? (
              <Field label="Ayın kaçında">
                <Select value={day} onChange={(e) => setDay(e.target.value)}>
                  {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : (
              <Field label="Hangi gün">
                <Select value={weekday} onChange={(e) => setWeekday(e.target.value)}>
                  {WEEKDAY_LABELS.map((w, i) => (
                    <option key={w} value={i + 1}>
                      {w}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
          </div>
          <Field label="Stand">
            <Select value={standId} onChange={(e) => setStandId(e.target.value)}>
              <option value="">Standa bağlı değil</option>
              {stands.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Not">
            <Input value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <p className="text-[11px] text-stone-500">
            Tutar değişikliği geçmişte ödenmiş dönemleri etkilemez; onlar ödenen tutarla kayıtlı.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void save()} disabled={busy}>
              Kaydet
            </Button>
            <Button size="sm" variant="secondary" onClick={() => void toggle()} disabled={busy}>
              {r.is_active ? 'Durdur' : 'Yeniden başlat'}
            </Button>
            <Button size="sm" variant="danger" onClick={() => setConfirmDelete(true)} disabled={busy}>
              Sil
            </Button>
          </div>
          {confirmDelete && (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-red-50 px-3 py-2">
              <span className="text-xs text-red-800">Silinsin mi? Geçmiş ödeme kayıtları kalır.</span>
              <span className="flex shrink-0 gap-2">
                <Button size="sm" variant="secondary" onClick={() => setConfirmDelete(false)}>
                  Vazgeç
                </Button>
                <Button size="sm" variant="danger" onClick={() => void remove()} disabled={busy}>
                  Sil
                </Button>
              </span>
            </div>
          )}
        </div>
      )}
    </li>
  )
}
