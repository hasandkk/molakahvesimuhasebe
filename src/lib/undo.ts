import { supabase } from './supabase'

/**
 * Silmeyi geri alabilmek için: satır (ve bağlı alt satırlar) silinmeden önce
 * okunur, silinir; dönen restore() hepsini aynı kimliklerle geri yazar.
 */
type Table = 'shift_assignments' | 'employee_bonuses' | 'employee_advances' | 'payments' | 'recurring_payments' | 'stock_transfers' | 'prim_defteri'

type Row = Record<string, unknown>

export async function deleteWithUndo(table: Table, id: string): Promise<{ error: string | null; restore: () => Promise<string | null> }> {
  const { data: row, error: readErr } = await supabase.from(table).select('*').eq('id', id).maybeSingle()
  if (readErr) return { error: readErr.message, restore: async () => null }

  // Bağlı kayıtlar: transferin kalemleri (birlikte silinir), düzenli ödemenin
  // geçmiş ödemeleri (bağlantısı kopar — geri alınca yeniden bağlanır)
  let items: Row[] = []
  let linked: string[] = []
  if (table === 'stock_transfers') {
    const r = await supabase.from('stock_transfer_items').select('*').eq('transfer_id', id)
    items = (r.data ?? []) as Row[]
  }
  if (table === 'recurring_payments') {
    const r = await supabase.from('payments').select('id').eq('recurring_id', id)
    linked = (r.data ?? []).map((x) => x.id as string)
  }

  const { error } = await supabase.from(table).delete().eq('id', id)
  if (error) return { error: error.message, restore: async () => null }

  const restore = async () => {
    if (!row) return null
    const { error: e1 } = await supabase.from(table).insert(row as Row)
    if (e1) return e1.message
    if (items.length) {
      const { error: e2 } = await supabase.from('stock_transfer_items').insert(items)
      if (e2) return e2.message
    }
    if (linked.length) {
      const { error: e3 } = await supabase.from('payments').update({ recurring_id: id }).in('id', linked)
      if (e3) return e3.message
    }
    return null
  }
  return { error: null, restore }
}
