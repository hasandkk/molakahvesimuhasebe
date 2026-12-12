import { supabase } from './supabase'

/**
 * Günlük ciro hedefleri (tablo: revenue_targets).
 *   'stand:<id>' -> standın günlük hedefi
 *   'ekip'       -> her vardiya ekibinin günlük hedefi
 */
export type Hedefler = Map<string, number>

export const standKey = (id: string) => `stand:${id}`

export async function fetchHedefler(): Promise<Hedefler> {
  const { data, error } = await supabase.from('revenue_targets').select('key, daily_amount')
  if (error) throw new Error(`Hedefler alınamadı: ${error.message}`)
  return new Map((data ?? []).map((r) => [r.key as string, Number(r.daily_amount)]))
}

/** Boş/0 tutar hedefi kaldırır. */
export async function saveHedef(key: string, amount: number | null) {
  const { error } =
    amount && amount > 0
      ? await supabase.from('revenue_targets').upsert({ key, daily_amount: amount, updated_at: new Date().toISOString() })
      : await supabase.from('revenue_targets').delete().eq('key', key)
  if (error) throw new Error(error.message)
}

/** 0–100+ yüzde, tam sayı */
export const yuzde = (value: number, target: number) => (target > 0 ? Math.round((value / target) * 100) : 0)
