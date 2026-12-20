// KOPYA: src/lib/ciroEkip.ts ile aynı tutulmalı.
/**
 * Vardiya ekibine göre ciro sıralaması.
 *
 * Standda iki kişi çalışırken satışları çoğu zaman tek kişi BenimPOS'a
 * giriyor. Bu yüzden her satış, satış anında o standda vardiyada olan
 * herkese (ekibe) yazılır: "Gülümser + Cemre — 5.000 ₺".
 * Vardiyada olup henüz satışı olmayan ekipler de 0 ₺ ile listelenir.
 *
 * Bağımlılığı yok: aynı dosya asistan fonksiyonuna da kopyalanır
 * (supabase/functions/asistan/ekip.ts) — ikisi aynı tutulmalı.
 */

export type EkipSatis = { date: string; time: string; staffName: string; amount: number; cancelled: boolean }

/** Vardiya kaydı: çalışan adı, stand adı, saatler (HH:MM[:SS]) */
export type EkipVardiya = {
  date: string
  name: string
  stand: string
  start: string | null
  end: string | null
  kind: string
  /** Çalışan kimliği (prim kaydı için; asistan tarafında olmayabilir) */
  employeeId?: string
}

export type EkipPencere = { startDate: string; startTime: string; endDate: string; endTime: string }

export type EkipSatir = {
  names: string[]
  stand: string | null
  revenue: number
  sales: number
  /** Bugünün sıralamasında: ekibin vardiyası şu an bitmiş (metinde ☕) */
  bitti?: boolean
  /** Bugünün sıralamasında: ekipten biri şu an o standda vardiyada */
  simdiVardiyada?: boolean
}

/** Satıcının kendi vardiyasını bulurken başa/sona tanınan pay (dakika) */
const PAY = 30

/**
 * Sıralama katsayıları: tek kişilik vardiya iki kişilik ekiple adil
 * kıyaslansın diye SIRALAMADA tek kişinin cirosu 1,5, adet ödüllerinde
 * (en çok 250 gr satan gibi) adedi 1,4 ile çarpılır. Ekranda ve metinde
 * gerçek rakam yazar; yalnız sıra değişir.
 */
export const TEK_KISI_CIRO_KATSAYI = 1.5
export const TEK_KISI_ADET_KATSAYI = 1.4
export const ciroPuani = (ciro: number, kisi: number) => (kisi === 1 ? ciro * TEK_KISI_CIRO_KATSAYI : ciro)
export const adetPuani = (adet: number, kisi: number) => (kisi === 1 ? adet * TEK_KISI_ADET_KATSAYI : adet)

// Sık çağrılır (her satış × vardiya); sonuçlar önbellekte tutulur
const normCache = new Map<string, string>()
const norm = (s: string) => {
  let v = normCache.get(s)
  if (v === undefined) {
    v = s.toLocaleLowerCase('tr').trim().replace(/\s+/g, ' ')
    normCache.set(s, v)
  }
  return v
}
const first = (s: string) => norm(s).split(' ')[0]
const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))

/** "DUYGU" → "Duygu", "pelin ay" → "Pelin Ay" */
export function titleCase(name: string) {
  return name
    .toLocaleLowerCase('tr')
    .split(/(\s+)/)
    .map((w) => (w.trim() ? w[0].toLocaleUpperCase('tr') + w.slice(1) : w))
    .join('')
}

const prevCache = new Map<string, string>()
function prevDay(date: string) {
  let v = prevCache.get(date)
  if (v === undefined) {
    const d = new Date(`${date}T12:00:00Z`)
    d.setUTCDate(d.getUTCDate() - 1)
    v = d.toISOString().slice(0, 10)
    prevCache.set(date, v)
  }
  return v
}

/** Vardiyaları güne göre grupla (aynı dizi için bir kez) */
const dayIndex = new WeakMap<EkipVardiya[], Map<string, EkipVardiya[]>>()
function byDay(shifts: EkipVardiya[]) {
  let idx = dayIndex.get(shifts)
  if (!idx) {
    idx = new Map()
    for (const v of shifts) {
      if (v.kind !== 'vardiya' || !v.start || !v.end) continue
      const list = idx.get(v.date)
      if (list) list.push(v)
      else idx.set(v.date, [v])
    }
    dayIndex.set(shifts, idx)
  }
  return idx
}

/** Vardiya, verilen gün ve dakikayı kapsıyor mu (gece yarısını geçen vardiyalar dahil) */
function covers(v: EkipVardiya, date: string, t: number, pay = 0) {
  if (!v.start || !v.end) return false
  const s = mins(v.start)
  const e = mins(v.end)
  if (e > s) return v.date === date && t >= s - pay && t < e + pay
  // Gece yarısını geçen vardiya (ör. 16:00–02:00)
  return (v.date === date && t >= s - pay) || (v.date === prevDay(date) && t < e + pay)
}

/**
 * POS'taki ad (DUYGU / ŞEVVAL AKYILDIZ) o gün vardiyadaki kişilerden hangisi.
 * Önce tam ad; olmazsa ilk ad, ama yalnız o gün o ilk ada sahip TEK kişi
 * varsa (iki Şevval varsa tahmin etmez, eşleşmez).
 */
function ownShifts(pos: string, near: EkipVardiya[]) {
  const full = near.filter((v) => norm(v.name) === norm(pos))
  if (full.length) return full
  const byFirst = near.filter((v) => first(v.name) === first(pos))
  const kisiler = new Set(byFirst.map((v) => norm(v.name)))
  return kisiler.size === 1 ? byFirst : []
}

/** Vardiyanın verilen güne/dakikaya uzaklığı (dakika); içindeyse 0 */
function distance(v: EkipVardiya, date: string, t: number) {
  if (v.date !== date || !v.start || !v.end) return Infinity
  const s = mins(v.start)
  const e = mins(v.end) > s ? mins(v.end) : 24 * 60
  return t < s ? s - t : t >= e ? t - e : 0
}

const key = (names: string[]) => names.map(norm).sort().join('|')

/** Bir satış kime yazılır: satış anında o standda vardiyada olan herkes (ekip) ve stand */
export function satisEkibi(
  s: EkipSatis,
  shifts: EkipVardiya[],
): { names: string[]; stand: string | null; vardiyaGunu: string; vardiyaBas: string | null } {
  const t = mins(s.time)
  // Yalnız o günün ve (gece yarısını geçen vardiyalar için) bir önceki günün vardiyaları
  const idx = byDay(shifts)
  const near = [...(idx.get(s.date) ?? []), ...(idx.get(prevDay(s.date)) ?? [])]
  // Satıcının o anki vardiyası (önce tam saat, sonra yarım saat payla, sonra o günkü herhangi biri)
  const own = ownShifts(s.staffName, near)
  const exact = own.find((v) => covers(v, s.date, t))
  // Saat dışındaysa: yarım saat payla, olmazsa o gün saatçe EN YAKIN vardiya
  // (aynı gün iki standda çalışan kişide yanlış standa düşmesin)
  const nearest = () =>
    own
      .filter((v) => v.date === s.date)
      .sort((a, b) => distance(a, s.date, t) - distance(b, s.date, t))[0]
  const mine = exact ?? own.find((v) => covers(v, s.date, t, PAY)) ?? nearest()
  if (!mine) return { names: [titleCase(s.staffName)], stand: null, vardiyaGunu: s.date, vardiyaBas: null }
  const ok = (v: EkipVardiya) => v.stand === mine.stand
  // Vardiya saatindeyse o an standda olan herkes; vardiyası dışında girdiyse
  // (erken açma, geç kapatma) kendi vardiyasındaki arkadaşları
  const team = exact
    ? near.filter((v) => ok(v) && covers(v, s.date, t))
    : near.filter((v) => ok(v) && v.date === mine.date && v.start === mine.start && v.end === mine.end)
  const names = [...new Set([mine.name, ...team.map((v) => v.name)].map(titleCase))]
  // vardiyaGunu: gece yarısını geçen vardiyada satış ertesi güne düşse de vardiyanın başladığı gün
  return { names: names.sort((a, b) => a.localeCompare(b, 'tr')), stand: mine.stand, vardiyaGunu: mine.date, vardiyaBas: mine.start }
}

export function ekipSiralamasi(sales: EkipSatis[], vardiyalar: EkipVardiya[], pencere: EkipPencere, simdi?: { date: string; time: string }) {
  const shifts = vardiyalar.filter((v) => v.kind === 'vardiya' && v.start && v.end)
  const rows = new Map<string, EkipSatir>()

  for (const s of sales) {
    if (s.cancelled) continue
    const { names, stand } = satisEkibi(s, shifts)
    const k = key(names)
    const row = rows.get(k) ?? { names, stand, revenue: 0, sales: 0 }
    row.revenue += s.amount
    row.sales += 1
    rows.set(k, row)
  }

  // Pencerede vardiyası başlamış ama satışı olmayan ekipler: 0 ₺
  const endIsNow = simdi && `${simdi.date} ${simdi.time}` < `${pencere.endDate} ${pencere.endTime}`
  const winEnd = endIsNow ? simdi! : { date: pencere.endDate, time: pencere.endTime }
  const blocks = new Map<string, EkipVardiya[]>()
  for (const v of shifts) {
    if (v.date < pencere.startDate || v.date > winEnd.date) continue
    if (v.date === winEnd.date && mins(v.start!) >= mins(winEnd.time)) continue
    const s = mins(v.start!)
    const e = mins(v.end!)
    if (v.date === pencere.startDate && e > s && e <= mins(pencere.startTime)) continue
    const b = `${v.date}|${v.stand}|${v.start}|${v.end}`
    blocks.set(b, [...(blocks.get(b) ?? []), v])
  }
  const list = [...rows.values()]
  for (const team of blocks.values()) {
    const names = [...new Set(team.map((v) => titleCase(v.name)))].sort((a, b) => a.localeCompare(b, 'tr'))
    const want = names.map(norm)
    const shown = list.some((r) => want.every((n) => r.names.map(norm).includes(n)))
    if (!shown) {
      const k = key(names)
      if (!rows.has(k)) {
        const row = { names, stand: team[0].stand, revenue: 0, sales: 0 }
        rows.set(k, row)
        list.push(row)
      }
    }
  }

  // Bugün: ekipteki herkesin o standdaki vardiyası bittiyse işaretle
  if (simdi) {
    const now = mins(simdi.time)
    for (const r of rows.values()) {
      const own = shifts.filter(
        (v) =>
          v.stand === r.stand &&
          r.names.map(norm).includes(norm(titleCase(v.name))) &&
          (v.date === simdi.date || (v.date === prevDay(simdi.date) && mins(v.end!) < mins(v.start!))),
      )
      const bittiMi = (v: EkipVardiya) => {
        const s = mins(v.start!)
        const e = mins(v.end!)
        if (v.date !== simdi.date) return now >= e // dünden gece yarısını geçen vardiya
        return e > s ? now >= e : false // bugün başlayıp gece yarısını geçen henüz bitmedi
      }
      r.bitti = own.length > 0 && own.every(bittiMi)
      r.simdiVardiyada = own.some((v) => covers(v, simdi.date, now))
    }
  }

  // Sıra: tek kişilik vardiyanın cirosu ×1,5 sayılır (rakam değişmez)
  return [...rows.values()].sort(
    (a, b) =>
      ciroPuani(b.revenue, b.names.length) - ciroPuani(a.revenue, a.names.length) ||
      a.names.join().localeCompare(b.names.join(), 'tr'),
  )
}

const tl = (n: number) =>
  `${new Intl.NumberFormat('tr-TR', Number.isInteger(n) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)} ₺`

/**
 * WhatsApp'a yapıştırılacak metin:
 *
 * Ciro sıralaması — 12 Aralık 2026 Cumartesi, saat 16:10 itibarıyla
 *
 * 1. Duygu — 11.050 ₺ (10 satış)
 * 2. Alyona — 7.500 ₺ (6 satış)
 * 3. Melek + Şevval Akyıldız — 1.200 ₺ (1 satış)
 * 4. Cemre + Gülümser — 0 ₺ (0 satış)
 */
export function ekipSiralamaMetni(rows: EkipSatir[], period: string) {
  const lines = [`Ciro sıralaması — ${period}`, '']
  // ☕ = o kişinin/ekibin vardiyası bitti
  rows.forEach((r, i) => lines.push(`${i + 1}. ${r.names.join(' + ')}${r.bitti ? ' ☕' : ''} — ${tl(r.revenue)} (${r.sales} satış)`))
  if (rows.length === 0) lines.push('Bu aralıkta satış ve vardiya yok.')
  return lines.join('\n')
}

/** Başlıktaki dönem: "12 Aralık 2026 Cumartesi, saat 16:10 itibarıyla" vb. */
export function donemEtiketi(p: EkipPencere, simdi?: { date: string; time: string }) {
  const long = (d: string) => {
    const dt = new Date(`${d}T12:00:00Z`)
    const gun = new Intl.DateTimeFormat('tr-TR', { weekday: 'long', timeZone: 'UTC' }).format(dt)
    const tarih = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(dt)
    return `${tarih} ${gun.charAt(0).toLocaleUpperCase('tr')}${gun.slice(1)}`
  }
  const hm = (t: string) => t.slice(0, 5)
  if (p.startDate !== p.endDate) {
    const a = new Date(`${p.startDate}T12:00:00Z`)
    const b = new Date(`${p.endDate}T12:00:00Z`)
    const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('tr-TR', { ...o, timeZone: 'UTC' }).format(d)
    return a.getUTCMonth() === b.getUTCMonth() && a.getUTCFullYear() === b.getUTCFullYear()
      ? `${a.getUTCDate()}–${fmt(b, { day: 'numeric', month: 'long', year: 'numeric' })}`
      : `${fmt(a, { day: 'numeric', month: 'long' })} – ${fmt(b, { day: 'numeric', month: 'long', year: 'numeric' })}`
  }
  const fullDay = hm(p.startTime) === '00:00' && p.endTime >= '23:59'
  // Bugün ve bitiş şimdiye (5 dk farkla) ya da sonrasına denk geliyorsa "şu ana kadar"
  const upToNow = simdi && simdi.date === p.endDate && mins(p.endTime) >= mins(simdi.time) - 5
  const nowHm = simdi ? hm(p.endTime < simdi.time ? p.endTime : simdi.time) : ''
  if (hm(p.startTime) === '00:00' && upToNow) return `${long(p.startDate)}, saat ${nowHm} itibarıyla`
  if (fullDay) return long(p.startDate)
  const end = upToNow ? nowHm : p.endTime >= '23:59' ? '24:00' : hm(p.endTime)
  return `${long(p.startDate)}, ${hm(p.startTime)}–${end}`
}

/**
 * Şu an vardiyada olan ekiplerin bir sonraki prim basamağına kalan cirosu
 * (WhatsApp'a yapıştırılacak metin). Vardiyası bitenler ve henüz başlamayanlar
 * yazılmaz. Prim hesabı dışarıdan verilir (prim.ts'e bağımlılık olmasın).
 *
 * Kademe durumu — 20 Aralık 2026 Pazar, saat 15:40 itibarıyla
 *
 * Duygu (Kelkit Vadisi): 8.200 ₺
 * 2. kademe (400 ₺) için 800 ₺ kaldı
 *
 * Melek + Şevval (Ziyade Opet): 13.000 ₺ · şu an 2. kademe, kişi başı 400 ₺
 * 3. kademe (kişi başı 800 ₺) için 3.800 ₺ kaldı
 */
export function kademeKalanMetni(
  rows: EkipSatir[],
  period: string,
  hesapla: (ciro: number, kisi: number) => { kademe: number; primKisi: number; sonraki: { prim: number; kalan: number } } | null,
) {
  const lines = [`Kademe durumu — ${period}`]
  const aktif = rows.filter((r) => r.simdiVardiyada)
  for (const r of aktif) {
    const p = hesapla(r.revenue, r.names.length)
    const kb = r.names.length > 1 ? 'kişi başı ' : ''
    const ad = (k: number) => (k > 5 ? `Hedef üstü ${k - 5}. adım` : `${k}. kademe`)
    lines.push('')
    let bas = `${r.names.join(' + ')}${r.stand ? ` (${r.stand})` : ''}: ${tl(r.revenue)}`
    if (p && p.primKisi > 0) bas += ` · şu an ${ad(p.kademe)}, ${kb}${tl(p.primKisi)}`
    lines.push(bas)
    lines.push(
      p
        ? `${ad(p.kademe + 1)} (${kb}${tl(p.sonraki.prim)}) için ${tl(Math.round(p.sonraki.kalan))} kaldı`
        : `${r.names.length} kişilik vardiya için prim tablosu yok`,
    )
  }
  if (!aktif.length) lines.push('', 'Şu an vardiyada kimse yok.')
  return lines.join('\n')
}
