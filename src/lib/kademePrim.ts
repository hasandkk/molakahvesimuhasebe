import { supabase } from './supabase'
import { addDays } from './date'
import { fetchPosSales, type PosSale } from './benimpos'
import { satisEkibi, titleCase, type EkipVardiya } from './ciroEkip'
import { fetchShiftsRange } from './gunSonu'
import { fetchAllEmployees } from './refData'
import { GRUP_BASLANGIC, primHesapla, standGrubu, tabloFor, type PrimSonuc, type PrimTablosu } from './prim'

/**
 * Kademe primlerinin uygulamaya bağlanması: her gün, her VARDİYA (stand +
 * başlangıç saati + ekip) cirosu prim tablosuna göre değerlendirilir. Maaş
 * ekranı ve gün sonu özeti buradan alır; "Maaş'a ekle" primleri
 * employee_bonuses'a yazar (kaynak_anahtar veritabanında tekil).
 *
 * Düzeltmeler geçmiş kaydı değiştirmez: fark, yeni bir "düzeltme" kaydı
 * olarak yazılır (ödenmiş hafta ise bir sonraki ödeme dönemine).
 */

export const NOT_ON_EK = 'Kademe primi'
/** BenimPOS en fazla 30 sayfa × 1000 satış döndürüyor; bu kadar gelirse veri kesik olabilir */
const KESIK_SINIR = 29_000

/** Ekranda hangi tablonun kullanıldığı görünsün: "A grubu" (22 Aralık 2026 öncesinde grup yok) */
export function grupEtiketi(stand: string | null, tarih: string): string | null {
  if (tarih < GRUP_BASLANGIC) return null
  const g = standGrubu(stand)
  return g ? `${g} grubu` : null
}

export type PrimSatir = {
  date: string
  names: string[]
  /** names ile aynı sırada; vardiyada eşleşmeyen kişi için null */
  ids: (string | null)[]
  stand: string | null
  /** Vardiyanın başlangıç saati (aynı gün iki ayrı vardiya karışmasın) */
  bas: string | null
  ciro: number
  tablo: PrimTablosu | null
  sonuc: PrimSonuc | null
}

/**
 * Bir günün vardiyaları ve hak ettikleri kademe primi. Satış, vardiyanın
 * BAŞLADIĞI güne yazılır: gece yarısını geçen vardiyanın 00:30'daki satışı da
 * o vardiyanın cirosuna girer (bunun için ertesi günün satışları da verilmeli).
 * Aynı kişi sabah A, akşam B standında tek çalışırsa iki ayrı vardiya sayılır.
 */
export function gunPrimleri(date: string, sales: PosSale[], shifts: EkipVardiya[]): PrimSatir[] {
  const next = addDays(date, 1)
  const active = shifts.filter((v) => v.kind === 'vardiya' && v.start && v.end)
  const rows = new Map<string, { names: string[]; stand: string | null; bas: string | null; ciro: number }>()
  for (const s of sales) {
    if (s.cancelled || (s.date !== date && s.date !== next)) continue
    const e = satisEkibi(s, active)
    if (e.vardiyaGunu !== date) continue
    const k = `${e.stand ?? '-'}|${e.vardiyaBas ?? '-'}|${e.names.map((n) => n.toLocaleLowerCase('tr')).join('+')}`
    const row = rows.get(k) ?? { names: e.names, stand: e.stand, bas: e.vardiyaBas, ciro: 0 }
    row.ciro += s.amount
    rows.set(k, row)
  }
  const sameDay = active.filter((v) => v.date === date)
  return [...rows.values()]
    .sort((a, b) => b.ciro - a.ciro)
    .map((r) => {
      const tablo = tabloFor(r.names.length, r.stand, date)
      return {
        date,
        names: r.names,
        ids: r.names.map((n) => sameDay.find((v) => titleCase(v.name) === n)?.employeeId ?? null),
        stand: r.stand,
        bas: r.bas,
        ciro: r.ciro,
        tablo,
        sonuc: tablo ? primHesapla(r.ciro, tablo) : null,
      }
    })
}

export type DonemPrimleri = {
  rows: PrimSatir[]
  /** Ödemesiz çalışanlar (ortaklar): prim yazılmaz */
  odemesiz: Set<string>
  /** BenimPOS verisi kesik gelmiş olabilir: silme/düşürme önerilmez */
  kesik: boolean
  /** Hesaplanan son gün (bugün hariç) */
  son: string
}

/** Bir dönemin (en fazla 61 gün) bütün günlerinin primleri; bugün ve sonrası hariç */
export async function loadDonemPrimleri(from: string, to: string, today: string): Promise<DonemPrimleri> {
  const last = to < today ? to : addDays(today, -1)
  const employees = await fetchAllEmployees()
  const odemesiz = new Set(employees.filter((e) => e.wage_mode === 'odemesiz').map((e) => e.id))
  if (last < from) return { rows: [], odemesiz, kesik: false, son: last }
  // Son günün gece yarısından sonraki satışları için bir gün fazlası
  const salesEnd = addDays(last, 1) <= today ? addDays(last, 1) : last
  const [pos, shifts] = await Promise.all([
    fetchPosSales({ startDate: from, startTime: '00:00:00', endDate: salesEnd, endTime: '23:59:59' }),
    fetchShiftsRange(from, last),
  ])
  const rows: PrimSatir[] = []
  for (let d = from; d <= last; d = addDays(d, 1)) rows.push(...gunPrimleri(d, pos.sales, shifts))
  return { rows, odemesiz, kesik: pos.sales.length >= KESIK_SINIR, son: last }
}

export function primNotu(r: PrimSatir) {
  const f = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 })
  const yer = [r.stand, r.bas?.slice(0, 5)].filter(Boolean).join(' ')
  return `${NOT_ON_EK} · ${r.sonuc!.ad} · ${f.format(Math.round(r.ciro))} ₺ ciro (${r.names.join(' + ')}${yer ? `, ${yer}` : ''})`
}

/** kademe|gün|kişi|stand|başlangıç|ekip — tarih başta: anahtar aralığıyla sorgulanabilir */
const anahtar = (r: PrimSatir, id: string) =>
  `kademe|${r.date}|${id}|${r.stand ?? '-'}|${r.bas ?? '-'}|${r.names.join(' + ')}`
const DUZ = '|duz|'

export type Eklenmis = Map<string, { amount: number; date: string; ad: string }>

/**
 * Daha önce eklenmiş kademe primleri; düzeltme kayıtları kendi asıl kaydına
 * eklenerek toplanır. Gün, kaydın tarihinden değil anahtarın içinden okunur
 * (düzeltme sonraki haftaya yazılmış olabilir).
 */
export async function eklenmisPrimler(from: string, to: string): Promise<Eklenmis> {
  const { data, error } = await supabase
    .from('employee_bonuses')
    .select('amount, kaynak_anahtar, employees(full_name)')
    .gte('kaynak_anahtar', `kademe|${from}`)
    .lte('kaynak_anahtar', `kademe|${to}~`)
  if (error) throw new Error(error.message)
  const out: Eklenmis = new Map()
  for (const b of data ?? []) {
    const key = String(b.kaynak_anahtar).split(DUZ)[0]
    const row = out.get(key) ?? { amount: 0, date: key.split('|')[1], ad: titleCase((b as unknown as { employees: { full_name: string } | null }).employees?.full_name ?? '?') }
    row.amount += Number(b.amount)
    out.set(key, row)
  }
  return out
}

type Ekle = { work_date: string; employee_id: string; amount: number; note: string; kaynak_anahtar: string }
export type Fark = { key: string; employeeId: string; ad: string; date: string; eski: number; yeni: number; note: string }

/**
 * Hesaplanan primleri eklenmişlerle karşılaştırır:
 *  - eklenecek: hak edilmiş, henüz Maaş'ta yok
 *  - farklar: eklenmiş ama tutarı değişmiş (ör. sonradan iptal edilen satış)
 *    ya da artık hak edilmiyor (yeni = 0)
 * Ödemesiz çalışanlara prim yazılmaz. Veri kesikse "artık hak edilmiyor"
 * farkı üretilmez (eksik veriyle prim silinmesin).
 */
export function primDurumu(d: DonemPrimleri, eklenmis: Eklenmis, from: string) {
  const eklenecek: Ekle[] = []
  const farklar: Fark[] = []
  const gorulen = new Set<string>()
  for (const r of d.rows) {
    const prim = r.sonuc?.primKisi ?? 0
    r.ids.forEach((id, i) => {
      if (!id || d.odemesiz.has(id)) return
      const k = anahtar(r, id)
      gorulen.add(k)
      const var_ = eklenmis.get(k)
      if (var_) {
        if (Math.abs(var_.amount - prim) >= 0.01)
          farklar.push({ key: k, employeeId: id, ad: r.names[i], date: r.date, eski: var_.amount, yeni: prim, note: prim > 0 ? primNotu(r) : `${NOT_ON_EK} artık hak edilmiyor (${r.names.join(' + ')})` })
      } else if (prim > 0) {
        eklenecek.push({ work_date: r.date, employee_id: id, amount: prim, note: primNotu(r), kaynak_anahtar: k })
      }
    })
  }
  // Eklenmiş ama artık hiçbir vardiyada yok (vardiya değişti, satış iptal)
  if (!d.kesik)
    for (const [k, v] of eklenmis) {
      if (gorulen.has(k) || v.date < from || v.date > d.son || Math.abs(v.amount) < 0.01) continue
      farklar.push({ key: k, employeeId: k.split('|')[2], ad: v.ad, date: v.date, eski: v.amount, yeni: 0, note: `${NOT_ON_EK} artık hak edilmiyor` })
    }
  return { eklenecek, farklar }
}

/** Hak edilen ama henüz eklenmemiş primleri Maaş'a yazar; eklenen kayıt sayısını döner */
export async function primleriMaasaEkle(d: DonemPrimleri, from: string, to: string): Promise<number> {
  const { eklenecek } = primDurumu(d, await eklenmisPrimler(from, to), from)
  if (!eklenecek.length) return 0
  // Veritabanında kaynak_anahtar tekil: iki cihazdan aynı anda basılsa da ikinci kayıt oluşmaz
  const { data, error } = await supabase
    .from('employee_bonuses')
    .upsert(eklenecek, { onConflict: 'kaynak_anahtar', ignoreDuplicates: true })
    .select('id')
  if (error) throw new Error(error.message)
  return data?.length ?? eklenecek.length
}

/**
 * Farkları geçmiş kaydı değiştirmeden düzeltir: fark tutarında (eksi
 * olabilir) yeni bir "düzeltme" primi yazılır. Hafta ödenmişse düzeltme bir
 * sonraki ödeme dönemine (sonrakiDonem tarihine) düşer, ödenmediyse kendi gününe.
 */
export async function primFarkiniDuzelt(farklar: Fark[], odendi: boolean, sonrakiDonem: string): Promise<void> {
  const rows = farklar.map((f) => ({
    work_date: odendi ? sonrakiDonem : f.date,
    employee_id: f.employeeId,
    amount: Math.round((f.yeni - f.eski) * 100) / 100,
    note: `${NOT_ON_EK} düzeltmesi (${f.date.slice(8, 10)}.${f.date.slice(5, 7)}): ${f.note.replace(`${NOT_ON_EK} · `, '')}`,
    kaynak_anahtar: `${f.key}${DUZ}${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  }))
  const { error } = await supabase.from('employee_bonuses').insert(rows.filter((r) => r.amount !== 0))
  if (error) throw new Error(error.message)
}
