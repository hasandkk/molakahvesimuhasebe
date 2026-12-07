import { supabase } from '../lib/supabase'
import { useQuery } from '../lib/useQuery'
import { errorMessage } from '../lib/errors'
import { money } from '../lib/format'
import { formatLong, formatShort, today } from '../lib/date'
import { useToast } from './toast'
import { Button, ErrorBox } from './ui'
import { useState } from 'react'
import type { Payment, RecurringPayment } from '../lib/types'

/**
 * Maaş ekranında: bu haftanın maaşını tek dokunuşla "ödendi" kaydet.
 * Kayıt Harcamalar'daki düzenli "Haftalık maaş" ödemesinin o pazartesi
 * dönemine yazılır; orada da ödendi görünür, hatırlatma kalkar.
 */
export function PayrollPaidBar({ payDay, total, period }: { payDay: string; total: number; period: string }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const { data, reload } = useQuery(async () => {
    const [rec, pay] = await Promise.all([
      supabase.from('recurring_payments').select('*').eq('category', 'maas').eq('frequency', 'haftalik').eq('is_active', true),
      supabase.from('payments').select('*').eq('category', 'maas').eq('due_date', payDay),
    ])
    if (rec.error || pay.error) return null // tablolar yoksa şeridi gösterme
    return {
      recurring: ((rec.data ?? []) as RecurringPayment[])[0] ?? null,
      payment: ((pay.data ?? []) as Payment[]).find((p) => p.paid_date) ?? null,
    }
  }, [payDay])

  if (!data) return null

  async function markPaid() {
    setBusy(true)
    setError(null)
    const { error } = await supabase.from('payments').insert({
      recurring_id: data!.recurring?.id ?? null,
      name: data!.recurring?.name ?? 'Haftalık maaş',
      category: 'maas',
      amount: total,
      due_date: payDay,
      paid_date: today(),
      note: `${period} dönemi`,
    })
    setBusy(false)
    if (error) return setError(errorMessage(error))
    toast(`Maaş ödemesi kaydedildi: ${money(total)}`)
    reload()
  }

  async function undo() {
    if (!data?.payment) return
    setBusy(true)
    const { error } = await supabase.from('payments').delete().eq('id', data.payment.id)
    setBusy(false)
    if (error) return setError(errorMessage(error))
    toast('Maaş ödeme kaydı kaldırıldı')
    reload()
  }

  return (
    <div
      className={`rounded-2xl border p-3 text-sm ${
        data.payment ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-stone-200 bg-white'
      }`}
    >
      {error && (
        <div className="mb-2">
          <ErrorBox message={error} />
        </div>
      )}
      {data.payment ? (
        <div className="flex items-center justify-between gap-3">
          <span>
            ✓ <strong>{formatLong(payDay)}</strong> maaşı ödendi: <strong>{money(Number(data.payment.amount))}</strong>
            <span className="block text-xs opacity-80">{formatShort(data.payment.paid_date!)} tarihinde kaydedildi</span>
          </span>
          <Button size="sm" variant="secondary" onClick={() => void undo()} disabled={busy}>
            Geri al
          </Button>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3">
          <span className="text-stone-600">Ödemeyi yaptın mı? Harcamalara kaydedilir, hatırlatma kalkar.</span>
          <Button size="sm" onClick={() => void markPaid()} disabled={busy || total <= 0}>
            Ödendi olarak kaydet
          </Button>
        </div>
      )}
    </div>
  )
}
