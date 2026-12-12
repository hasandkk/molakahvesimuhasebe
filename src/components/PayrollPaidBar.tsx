import { supabase } from '../lib/supabase'
import { useQuery } from '../lib/useQuery'
import { errorMessage } from '../lib/errors'
import { money } from '../lib/format'
import { formatLong, formatShort, today } from '../lib/date'
import { useToast } from './toast'
import { Button, ErrorBox } from './ui'
import { useEffect, useState } from 'react'
import type { Payment, RecurringPayment } from '../lib/types'

/**
 * Maaş ekranında: bu haftanın maaşını tek dokunuşla "ödendi" kaydet.
 * Kayıt Harcamalar'daki düzenli "Haftalık maaş" ödemesinin o pazartesi
 * dönemine yazılır; orada da ödendi görünür, hatırlatma kalkar.
 */
export function PayrollPaidBar({
  payDay,
  total,
  period,
  blok = null,
  onDurum,
}: {
  payDay: string
  total: number
  period: string
  /** Doluysa ödeme kaydedilemez (ör. eklenmemiş kademe primi var) */
  blok?: string | null
  onDurum?: (odendi: boolean) => void
}) {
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

  useEffect(() => {
    onDurum?.(Boolean(data?.payment))
  }, [data, onDurum])

  if (!data) return null
  const kayitli = data.payment ? Number(data.payment.amount) : 0
  const fark = data.payment ? Math.round((total - kayitli) * 100) / 100 : 0

  async function guncelle() {
    if (!data?.payment) return
    setBusy(true)
    const { error } = await supabase.from('payments').update({ amount: total }).eq('id', data.payment.id)
    setBusy(false)
    if (error) return setError(errorMessage(error))
    toast(`Ödeme kaydı ${money(total)} olarak güncellendi`)
    reload()
  }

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
            <strong>{formatLong(payDay)}</strong> maaşı ödendi: <strong>{money(Number(data.payment.amount))}</strong>
            <span className="block text-xs opacity-80">{formatShort(data.payment.paid_date!)} tarihinde kaydedildi</span>
          </span>
          <Button size="sm" variant="secondary" onClick={() => void undo()} disabled={busy}>
            Geri al
          </Button>
        </div>
      ) : null}
      {data.payment && Math.abs(fark) >= 1 ? (
        <div className="mt-2 rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-amber-900">
          <p>
            Kayıttan sonra değişiklik oldu: şu anki toplam <strong>{money(total)}</strong> (fark{' '}
            <strong>{fark > 0 ? '+' : '−'}{money(Math.abs(fark))}</strong>). Farkı çalışanla kapattıysan kaydı güncelle.
          </p>
          <Button size="sm" variant="secondary" className="mt-2" onClick={() => void guncelle()} disabled={busy}>
            Kaydı {money(total)} yap
          </Button>
        </div>
      ) : null}
      {data.payment ? null : blok ? (
        <div className="flex items-center justify-between gap-3">
          <span className="text-amber-800">{blok}</span>
          <Button size="sm" disabled>
            Ödendi olarak kaydet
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
