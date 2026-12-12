import { supabase } from './supabase'
import { addDays } from './date'
import { fetchPosSales, type PosSale } from './benimpos'
import { satisEkibi, titleCase, type EkipVardiya } from './ciroEkip'
import { fetchShiftsRange } from './gunSonu'
import { primHesapla, tabloFor, type PrimSonuc, type PrimTablosu } from './prim'

/**
 * Kademe primlerinin uygulamaya bağlanması: her gün, her vardiya ekibinin
 * cirosu prim tablosuna göre değerlendirilir. Maaş ekranı ve gün sonu
 * özeti buradan alır; "Maaş'a ekle" primleri employee_bonuses'a yazar.
 */

export const NOT_ON_EK = 'Kademe primi'

export type PrimSatir = {
  date: string
  names: string[]
  /** names ile aynı sırada; vardiyada eşleşmeyen kişi için null */
  ids: (string | null)[]
  stand: string | null
  ciro: number
  tablo: PrimTablosu | null
  sonuc: PrimSonuc | null
}

/**
 * Bir günün vardiya ekipleri ve hak ettikleri kademe primi. Satış, vardiyanın
 * BAŞLADIĞI güne yazılır: gece yarısını geçen vardiyanın 00:30'daki satışı da
 * o vardiyanın cirosuna girer (bunun için ertesi günün satışları da verilmeli).
 */
export function gunPrimleri(date: string, sales: PosSale[], shifts: EkipVardiya[]): PrimSatir[] {
  const next = addDays(date, 1)
  const active = shifts.filter((v) => v.kind === 'vardiya' && v.start && v.end)
  const rows = new Map<string, { names: string[]; stand: string | null; ciro: number }>()
  for (const s of sales) {
    if (s.cancelled || (s.date !== date && s.date !== next)) continue
    const e = satisEkibi(s, active)
    if (e.vardiyaGunu !== date) continue
    const k = e.names.map((n) => n.toLocaleLowerCase('tr')).join('|')
    const row = rows.get(k) ?? { names: e.names, stand: e.stand, ciro: 0 }
    row.ciro += s.amount
    rows.set(k, row)
  }
  const sameDay = active.filter((v) => v.date === date)
  return [...rows.values()]
    .sort((a, b) => b.ciro - a.ciro)
    .map((r) => {
      const tablo = tabloFor(r.names.length)
      return {
        date,
        names: r.names,
        ids: r.names.map((n) => sameDay.find((v) => titleCase(v.name) === n)?.employeeId ?? null),
        stand: r.stand,
        ciro: r.ciro,
        tablo,
        sonuc: tablo ? primHesapla(r.ciro, tablo) : null,
      }
    })
}

/** Bir dönemin (en fazla 62 gün) bütün günlerinin primleri; bugün ve sonrası hariç */
export async function loadDonemPrimleri(from: string, to: string, today: string): Promise<PrimSatir[]> {
  const last = to < today ? to : addDays(today, -1)
  if (last < from) return []
  // Son günün gece yarısından sonraki satışları için bir gün fazlası
  const salesEnd = addDays(last, 1) <= today ? addDays(last, 1) : last
  const [pos, shifts] = await Promise.all([
    fetchPosSales({ startDate: from, startTime: '00:00:00', endDate: salesEnd, endTime: '23:59:59' }),
    fetchShiftsRange(from, last),
  ])
  const out: PrimSatir[] = []
  for (let d = from; d <= last; d = addDays(d, 1)) out.push(...gunPrimleri(d, pos.sales, shifts))
  return out
}

export function primNotu(r: PrimSatir) {
  const f = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 })
  const k = r.sonuc!.kademe
  return `${NOT_ON_EK} · ${k > 5 ? `hedef üstü, ${k}. basamak` : `${k}. kademe`} · ${f.format(Math.round(r.ciro))} ₺ ciro (${r.names.join(' + ')})`
}

/** Aynı gün iki ayrı vardiyada çalışan kişinin iki primi karışmasın: kademe|gün|kişi|ekip */
const anahtar = (date: string, id: string, ekip: string) => `kademe|${date}|${id}|${ekip}`

export type Eklenmis = Map<string, { id: string; amount: number; date: string }>

/** Daha önce eklenmiş kademe primleri, veritabanındaki tekil anahtarla */
export async function eklenmisPrimler(from: string, to: string): Promise<Eklenmis> {
  const { data, error } = await supabase
    .from('employee_bonuses')
    .select('id, work_date, amount, kaynak_anahtar')
    .gte('work_date', from)
    .lte('work_date', to)
    .like('kaynak_anahtar', 'kademe|%')
  if (error) throw new Error(error.message)
  return new Map((data ?? []).map((b) => [b.kaynak_anahtar as string, { id: b.id as string, amount: Number(b.amount), date: b.work_date as string }]))
}

type Ekle = { work_date: string; employee_id: string; amount: number; note: string; kaynak_anahtar: string }
export type Fark = { id: string; ad: string; date: string; eski: number; yeni: number; note: string | null }

/**
 * Hesaplanan primleri eklenmişlerle karşılaştırır:
 *  - eklenecek: hak edilmiş, henüz Maaş'ta yok
 *  - farklar: eklenmiş ama tutarı değişmiş (ör. sonradan iptal edilen satış)
 *    ya da artık hak edilmiyor (yeni = 0 → silinir)
 */
export function primDurumu(rows: PrimSatir[], eklenmis: Eklenmis, from: string, lastDay: string) {
  const eklenecek: Ekle[] = []
  const farklar: Fark[] = []
  const gorulen = new Set<string>()
  for (const r of rows) {
    const prim = r.sonuc?.primKisi ?? 0
    const ekip = r.names.join(' + ')
    r.ids.forEach((id, i) => {
      if (!id) return
      const k = anahtar(r.date, id, ekip)
      gorulen.add(k)
      const var_ = eklenmis.get(k)
      if (var_) {
        if (var_.amount !== prim) farklar.push({ id: var_.id, ad: r.names[i], date: r.date, eski: var_.amount, yeni: prim, note: prim > 0 ? primNotu(r) : null })
      } else if (prim > 0) {
        eklenecek.push({ work_date: r.date, employee_id: id, amount: prim, note: primNotu(r), kaynak_anahtar: k })
      }
    })
  }
  // Eklenmiş ama artık hiçbir ekipte yok (vardiya değişti, satış iptal): sil
  for (const [k, v] of eklenmis) {
    if (gorulen.has(k) || v.date < from || v.date > lastDay) continue
    farklar.push({ id: v.id, ad: k.split('|')[3] ?? '?', date: v.date, eski: v.amount, yeni: 0, note: null })
  }
  return { eklenecek, farklar }
}

/** Hak edilen ama henüz eklenmemiş primleri Maaş'a yazar; eklenen kayıt sayısını döner */
export async function primleriMaasaEkle(rows: PrimSatir[], from: string, to: string): Promise<number> {
  const { eklenecek } = primDurumu(rows, await eklenmisPrimler(from, to), from, to)
  if (!eklenecek.length) return 0
  // Veritabanında kaynak_anahtar tekil: iki cihazdan aynı anda basılsa da ikinci kayıt oluşmaz
  const { data, error } = await supabase
    .from('employee_bonuses')
    .upsert(eklenecek, { onConflict: 'kaynak_anahtar', ignoreDuplicates: true })
    .select('id')
  if (error) throw new Error(error.message)
  return data?.length ?? eklenecek.length
}

/** Değişen primleri düzeltir: tutarı günceller, artık hak edilmeyeni siler */
export async function primFarkiniDuzelt(farklar: Fark[]): Promise<void> {
  for (const f of farklar) {
    const { error } =
      f.yeni > 0
        ? await supabase.from('employee_bonuses').update({ amount: f.yeni, note: f.note }).eq('id', f.id)
        : await supabase.from('employee_bonuses').delete().eq('id', f.id)
    if (error) throw new Error(error.message)
  }
}
