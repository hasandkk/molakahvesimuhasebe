/**
 * Asistanın uygulama verisini okuyan araçları (yalnız okuma).
 *
 * Hesaplar uygulamadaki ekranlarla aynı kurallarla burada yapılır; model
 * sadece dönen rakamları anlatır:
 *   maas           -> Maaş ekranı (kademeli yevmiye + prim − avans, devir)
 *   odemeler       -> Harcamalar/Ödemeler ekranı (düzenli + tek seferlik)
 *   prim_defteri   -> Prim defteri notları
 *   hedefler       -> Ciro ekranındaki günlük hedefler ve gerçekleşen
 *   karsilastir    -> iki dönemin stand stand cirosu
 *   stok           -> Stok ekranındaki teorik stok (son sayım + transfer − satış)
 *   tanimlar       -> çalışanlar, standlar, ürün fiyatları
 */
import { satisEkibi, type EkipSatis, type EkipVardiya } from './ekip.ts'

// deno-lint-ignore no-explicit-any
type Db = any

/* ------------------------------------------------------------ Tarih */

export function addDays(iso: string, n: number) {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
/** 1 = pazartesi … 7 = pazar */
function isoWeekday(iso: string) {
  const d = new Date(`${iso}T12:00:00Z`).getUTCDay()
  return d === 0 ? 7 : d
}
function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000)
}
function startOfMonth(iso: string) {
  return `${iso.slice(0, 8)}01`
}
function endOfMonth(iso: string) {
  const [y, m] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
}
const GUNLER = ['pazartesi', 'salı', 'çarşamba', 'perşembe', 'cuma', 'cumartesi', 'pazar']
const tl = (n: number) => Math.round(n * 100) / 100

const DATE = /^\d{4}-\d{2}-\d{2}$/
function tarih(v: unknown, fallback: string) {
  return typeof v === 'string' && DATE.test(v) ? v : fallback
}

/* ------------------------------------------------------------ Maaş */

/** Haftalık maaşın ödeme günü (Harcamalar'daki düzenli maaş ödemesi; yoksa pazartesi). */
async function maasGunu(db: Db): Promise<number> {
  const { data } = await db
    .from('recurring_payments')
    .select('weekday')
    .eq('category', 'maas')
    .eq('frequency', 'haftalik')
    .eq('is_active', true)
    .limit(1)
  return Number(data?.[0]?.weekday ?? 1)
}

/** Bugünden sonraki ilk ödeme günü (bugünse bugün). */
function sonrakiOdemeGunu(bugun: string, wd: number) {
  return addDays(bugun, (wd - isoWeekday(bugun) + 7) % 7)
}

export async function maas(db: Db, args: Record<string, unknown>, bugun: string) {
  const wd = await maasGunu(db)
  let odemeGunu: string | null = null
  let from: string
  let to: string
  if (typeof args.baslangic_tarih === 'string' && DATE.test(args.baslangic_tarih)) {
    from = args.baslangic_tarih
    to = tarih(args.bitis_tarih, bugun)
  } else {
    odemeGunu = tarih(args.odeme_tarihi, sonrakiOdemeGunu(bugun, wd))
    from = addDays(odemeGunu, -7)
    to = addDays(odemeGunu, -1)
  }

  const [emps, pay, bon, adv, set, odendi] = await Promise.all([
    db.from('employees').select('id, full_name, daily_wage, wage_mode, is_active'),
    db.rpc('payroll', { p_from: from, p_to: to }),
    db.from('employee_bonuses').select('employee_id, work_date, amount, note').gte('work_date', from).lte('work_date', to),
    db.from('employee_advances').select('employee_id, paid_date, amount, note').gte('paid_date', from).lte('paid_date', to),
    db.from('payroll_settings').select('tier1_days, tier1_wage, tier2_wage').limit(1),
    odemeGunu
      ? db.from('payments').select('amount, paid_date').eq('category', 'maas').eq('due_date', odemeGunu).not('paid_date', 'is', null).limit(1)
      : Promise.resolve({ data: [] }),
  ])
  for (const r of [emps, pay, bon, adv, set]) if (r.error) return { hata: r.error.message }
  const s = set.data?.[0] ?? { tier1_days: 0, tier1_wage: 0, tier2_wage: 0 }
  const empById = new Map<string, Record<string, any>>((emps.data ?? []).map((e: Record<string, any>) => [e.id, e]))

  type Kisi = {
    calisan: string
    ucret_turu: string
    calistigi_gun: number
    egitim_gunu: number
    yevmiye: number
    prim: number
    avans: number
    odenecek: number
    sonraki_haftaya_devreden_avans: number
    primler: { tarih: string; tutar: number; not: string | null }[]
    avanslar: { tarih: string; tutar: number; not: string | null }[]
    gunler: { tarih: string; kacinci_gun: number; yevmiye: number }[]
  }
  const map = new Map<string, Kisi>()
  const kisi = (id: string) => {
    let k = map.get(id)
    if (!k) {
      const e = empById.get(id)
      k = {
        calisan: e?.full_name ?? '?',
        ucret_turu: e?.wage_mode === 'odemesiz' ? 'ödemesiz' : 'kademeli',
        calistigi_gun: 0,
        egitim_gunu: 0,
        yevmiye: 0,
        prim: 0,
        avans: 0,
        odenecek: 0,
        sonraki_haftaya_devreden_avans: 0,
        primler: [],
        avanslar: [],
        gunler: [],
      }
      map.set(id, k)
    }
    return k
  }

  for (const p of pay.data ?? []) {
    const e = empById.get(p.employee_id)
    const k = kisi(p.employee_id)
    let ucret = 0
    if (e?.wage_mode !== 'odemesiz') {
      const tam = e?.daily_wage != null ? Number(e.daily_wage) : Number(s.tier2_wage)
      ucret = p.day_index <= Number(s.tier1_days) ? Number(s.tier1_wage) : tam
    }
    k.calistigi_gun += 1
    if (p.is_training) k.egitim_gunu += 1
    k.yevmiye += ucret
    k.gunler.push({ tarih: p.work_date, kacinci_gun: p.day_index, yevmiye: ucret })
  }
  for (const b of bon.data ?? []) {
    const k = kisi(b.employee_id)
    k.prim += Number(b.amount)
    k.primler.push({ tarih: b.work_date, tutar: Number(b.amount), not: b.note })
  }
  for (const a of adv.data ?? []) {
    const k = kisi(a.employee_id)
    k.avans += Number(a.amount)
    k.avanslar.push({ tarih: a.paid_date, tutar: Number(a.amount), not: a.note })
  }

  const kisiler = [...map.values()]
    .map((k) => {
      const net = k.yevmiye + k.prim - k.avans
      return {
        ...k,
        yevmiye: tl(k.yevmiye),
        prim: tl(k.prim),
        avans: tl(k.avans),
        odenecek: tl(Math.max(0, net)),
        sonraki_haftaya_devreden_avans: tl(Math.max(0, -net)),
        gunler: k.gunler.sort((a, b) => a.tarih.localeCompare(b.tarih)),
      }
    })
    .sort((a, b) => b.odenecek - a.odenecek)

  return {
    donem: { baslangic: from, bitis: to },
    ...(odemeGunu
      ? {
          odeme_gunu: odemeGunu,
          odeme_gunu_adi: GUNLER[isoWeekday(odemeGunu) - 1],
          odeme_kaydedildi: (odendi.data ?? []).length > 0,
        }
      : {}),
    kural: `İlk ${s.tier1_days} çalışma günü günlük ${Number(s.tier1_wage)} ₺, sonrası çalışanın kendi yevmiyesi (girilmemişse ${Number(s.tier2_wage)} ₺). Ödenecek = yevmiye + prim − avans; avans fazlası sonraki haftaya devreder.`,
    toplam_odenecek: tl(kisiler.reduce((t, k) => t + k.odenecek, 0)),
    toplam_prim: tl(kisiler.reduce((t, k) => t + k.prim, 0)),
    toplam_avans: tl(kisiler.reduce((t, k) => t + k.avans, 0)),
    kisiler,
  }
}

/* ------------------------------------------------------------ Ödemeler */

const KATEGORI: Record<string, string> = {
  kira: 'Kira',
  maas: 'Maaş',
  fatura: 'Fatura',
  vergi: 'Vergi',
  malzeme: 'Malzeme',
  ulasim: 'Ulaşım',
  ekipman: 'Ekipman',
  diger: 'Diğer',
}

function vadeler(r: Record<string, any>, from: string, to: string): string[] {
  const out: string[] = []
  if (r.frequency === 'haftalik') {
    let d = addDays(from, ((r.weekday ?? 1) - isoWeekday(from) + 7) % 7)
    while (d <= to) {
      out.push(d)
      d = addDays(d, 7)
    }
    return out
  }
  let ay = startOfMonth(from)
  while (ay <= to) {
    const gun = Math.min(r.day_of_month ?? 1, Number(endOfMonth(ay).slice(8)))
    const d = `${ay.slice(0, 8)}${String(gun).padStart(2, '0')}`
    if (d >= from && d <= to) out.push(d)
    ay = addDays(endOfMonth(ay), 1)
  }
  return out
}

export async function odemeler(db: Db, args: Record<string, unknown>, bugun: string) {
  const from = tarih(args.baslangic_tarih, startOfMonth(bugun))
  const to = tarih(args.bitis_tarih, endOfMonth(bugun))
  // Gecikmiş ödemeler için geriye 62 gün bakılır (uygulamadaki gibi)
  const geri = addDays(bugun, -62)
  const qFrom = from < geri ? from : geri
  const [rec, pay, st] = await Promise.all([
    db.from('recurring_payments').select('*'),
    db.from('payments').select('*').gte('due_date', qFrom).lte('due_date', to < bugun ? bugun : to),
    db.from('stands').select('id, name'),
  ])
  for (const r of [rec, pay, st]) if (r.error) return { hata: r.error.message }
  const standAdi = new Map<string, string>((st.data ?? []).map((s: Record<string, any>) => [s.id, s.name]))
  const odenmis = new Map<string, Record<string, any>>()
  for (const p of pay.data ?? []) if (p.recurring_id) odenmis.set(`${p.recurring_id}|${p.due_date}`, p)

  type Kalem = {
    ad: string
    kategori: string
    stand: string | null
    vade: string
    tutar: number | null
    durum: string
    odendigi_tarih: string | null
    gun: number
    not: string | null
  }
  const durumu = (vade: string, odendi: boolean) => {
    const kalan = daysBetween(bugun, vade)
    if (odendi) return { durum: 'ödendi', gun: kalan }
    if (kalan < 0) return { durum: `${-kalan} gün gecikti`, gun: kalan }
    if (kalan === 0) return { durum: 'bugün', gun: 0 }
    return { durum: `${kalan} gün kaldı`, gun: kalan }
  }
  const tum: Kalem[] = []
  const recIds = new Set<string>()
  for (const r of rec.data ?? []) {
    recIds.add(r.id)
    for (const d of vadeler(r, qFrom, to < bugun ? bugun : to)) {
      const p = odenmis.get(`${r.id}|${d}`) ?? null
      if (!r.is_active && !p) continue
      if (!p && d < startOfMonth(String(r.created_at).slice(0, 10))) continue
      tum.push({
        ad: r.name,
        kategori: KATEGORI[r.category] ?? r.category,
        stand: r.stand_id ? standAdi.get(r.stand_id) ?? null : null,
        vade: d,
        tutar: p ? Number(p.amount) : r.amount == null ? null : Number(r.amount),
        odendigi_tarih: p?.paid_date ?? null,
        not: p?.note ?? r.note ?? null,
        ...durumu(d, Boolean(p?.paid_date)),
      })
    }
  }
  for (const p of pay.data ?? []) {
    if (p.recurring_id && recIds.has(p.recurring_id)) continue
    tum.push({
      ad: p.name,
      kategori: KATEGORI[p.category] ?? p.category,
      stand: p.stand_id ? standAdi.get(p.stand_id) ?? null : null,
      vade: p.due_date,
      tutar: Number(p.amount),
      odendigi_tarih: p.paid_date,
      not: p.note,
      ...durumu(p.due_date, Boolean(p.paid_date)),
    })
  }
  tum.sort((a, b) => a.vade.localeCompare(b.vade))

  const donemde = tum.filter((k) => k.vade >= from && k.vade <= to)
  const gecikmis = tum.filter((k) => !k.odendigi_tarih && k.vade < bugun)
  const kategoriToplam: Record<string, { odenen: number; bekleyen: number }> = {}
  for (const k of donemde) {
    const t = (kategoriToplam[k.kategori] ??= { odenen: 0, bekleyen: 0 })
    if (k.odendigi_tarih) t.odenen += k.tutar ?? 0
    else t.bekleyen += k.tutar ?? 0
  }
  return {
    donem: { baslangic: from, bitis: to },
    odenen_toplam: tl(donemde.filter((k) => k.odendigi_tarih).reduce((t, k) => t + (k.tutar ?? 0), 0)),
    bekleyen_toplam: tl(donemde.filter((k) => !k.odendigi_tarih).reduce((t, k) => t + (k.tutar ?? 0), 0)),
    kategori_toplamlari: kategoriToplam,
    gecikmis_odemeler: gecikmis,
    donemdeki_odemeler: donemde,
    duzenli_odeme_takvimi: (rec.data ?? [])
      .filter((r: Record<string, any>) => r.is_active)
      .map((r: Record<string, any>) => ({
        ad: r.name,
        kategori: KATEGORI[r.category] ?? r.category,
        tutar: r.amount == null ? 'değişken' : Number(r.amount),
        ne_zaman: r.frequency === 'haftalik' ? `her ${GUNLER[(r.weekday ?? 1) - 1]}` : `her ayın ${r.day_of_month}. günü`,
      })),
  }
}

/* ------------------------------------------------------------ Prim defteri */

export async function primDefteri(db: Db, args: Record<string, unknown>, bugun: string) {
  const from = tarih(args.baslangic_tarih, addDays(bugun, -6))
  const to = tarih(args.bitis_tarih, bugun)
  const { data, error } = await db
    .from('prim_defteri')
    .select('tarih, prim, tutar, kazanan, notlar, sira')
    .gte('tarih', from)
    .lte('tarih', to)
    .order('tarih')
    .order('sira')
    .limit(500)
  if (error) return { hata: error.message }
  return {
    donem: { baslangic: from, bitis: to },
    aciklama:
      'Sahibinin günlük el ile tuttuğu prim notları. Kazanan serbest yazıdır (birden çok kişi, bölüşme, "kimse" olabilir); boşsa henüz yazılmamış. Bu primler maaşa kendiliğinden eklenmez.',
    kayitlar: (data ?? []).map((r: Record<string, any>) => ({
      tarih: r.tarih,
      prim: r.prim,
      tutar: r.tutar == null ? null : Number(r.tutar),
      kazanan: r.kazanan?.trim() || null,
      not: r.notlar?.trim() || null,
    })),
  }
}

/* ------------------------------------------------------------ Vardiya + satış yardımcıları */

async function vardiyalar(db: Db, from: string, to: string): Promise<EkipVardiya[]> {
  const { data, error } = await db
    .from('shift_assignments')
    .select('work_date, kind, start_time, end_time, employees(full_name), stands(name)')
    .gte('work_date', addDays(from, -1))
    .lte('work_date', to)
    .limit(2000)
  if (error) throw new Error(`Vardiyalar alınamadı: ${error.message}`)
  return (data ?? []).map((r: Record<string, any>) => ({
    date: r.work_date,
    kind: r.kind,
    start: r.start_time,
    end: r.end_time,
    name: r.employees?.full_name ?? '?',
    stand: r.stands?.name ?? '?',
  }))
}

/** Satışları vardiyaya göre stand ve güne dağıtır: stand -> gün -> ciro */
function standGunCiro(sales: EkipSatis[], shifts: EkipVardiya[]) {
  const vs = shifts.filter((v) => v.kind === 'vardiya' && v.start && v.end)
  const out = new Map<string, Map<string, number>>()
  for (const s of sales) {
    if (s.cancelled) continue
    const { stand, vardiyaGunu } = satisEkibi(s, vs)
    const key = stand ?? 'Stand bulunamadı'
    const m = out.get(key) ?? new Map<string, number>()
    m.set(vardiyaGunu, (m.get(vardiyaGunu) ?? 0) + s.amount)
    out.set(key, m)
  }
  return out
}

export type SatisCek = (from: string, to: string, endTime?: string) => Promise<EkipSatis[]>

/* ------------------------------------------------------------ Hedefler */

export async function hedefler(db: Db, args: Record<string, unknown>, bugun: string, saat: string, satis: SatisCek) {
  const gun = tarih(args.tarih, bugun)
  const [hed, st] = await Promise.all([
    db.from('revenue_targets').select('key, daily_amount'),
    db.from('stands').select('id, name').eq('is_active', true),
  ])
  if (hed.error) return { hata: hed.error.message }
  const map = new Map<string, number>((hed.data ?? []).map((r: Record<string, any>) => [r.key, Number(r.daily_amount)]))
  if (!map.size) return { bilgi: 'Hiç hedef girilmemiş. Hedefler Ciro ekranından girilir.' }

  const [sales, shifts] = await Promise.all([satis(gun, gun), vardiyalar(db, gun, gun)])
  const ciro = standGunCiro(sales, shifts)
  const standlar = (st.data ?? [])
    .filter((s: Record<string, any>) => map.has(`stand:${s.id}`))
    .map((s: Record<string, any>) => {
      const hedef = map.get(`stand:${s.id}`)!
      const gercek = ciro.get(s.name)?.get(gun) ?? 0
      return { stand: s.name, hedef, gerceklesen: tl(gercek), yuzde: Math.round((gercek / hedef) * 100), kalan: tl(Math.max(0, hedef - gercek)) }
    })
  return {
    tarih: gun,
    ...(gun === bugun ? { not: `Gün bitmedi, saat ${saat.slice(0, 5)} itibarıyla.` } : {}),
    stand_hedefleri: standlar,
    ...(map.has('ekip')
      ? { ekip_hedefi: { her_vardiya_ekibi_icin: map.get('ekip'), aciklama: 'Ekiplerin bu hedefe göre durumu için satis_ozeti aracının ekipler/ciro sıralamasını kullan.' } }
      : {}),
  }
}

/* ------------------------------------------------------------ Karşılaştırma */

export async function karsilastir(db: Db, args: Record<string, unknown>, bugun: string, saat: string, satis: SatisCek) {
  const aBas = tarih(args.a_baslangic, '')
  const aBit = tarih(args.a_bitis, '')
  const bBas = tarih(args.b_baslangic, '')
  const bBit = tarih(args.b_bitis, '')
  if (!aBas || !aBit || !bBas || !bBit) return { hata: 'Dört tarih de YYYY-MM-DD olmalı.' }

  const ozet = async (from: string, to: string) => {
    // Bugünü içeren dönem şu ana kadar alınır
    const [sales, shifts] = await Promise.all([satis(from, to), vardiyalar(db, from, to)])
    const ciro = standGunCiro(sales, shifts)
    const standlar: Record<string, number> = {}
    const gunler: Record<string, number> = {}
    const haftaGunleri: Record<string, { ciro: number; gun_sayisi: number }> = {}
    let toplam = 0
    for (const [stand, m] of ciro) {
      for (const [g, v] of m) {
        if (g < from || g > to) continue
        standlar[stand] = (standlar[stand] ?? 0) + v
        gunler[g] = (gunler[g] ?? 0) + v
        toplam += v
      }
    }
    for (const [g, v] of Object.entries(gunler)) {
      const ad = GUNLER[isoWeekday(g) - 1]
      const h = (haftaGunleri[ad] ??= { ciro: 0, gun_sayisi: 0 })
      h.ciro += v
      h.gun_sayisi += 1
    }
    const satisSayisi = sales.filter((s) => !s.cancelled && s.date >= from && s.date <= to).length
    return {
      baslangic: from,
      bitis: to,
      ...(to >= bugun ? { not: `bugün saat ${saat.slice(0, 5)} itibarıyla` } : {}),
      toplam_ciro: tl(toplam),
      satis_sayisi: satisSayisi,
      stand_cirolari: Object.fromEntries(Object.entries(standlar).map(([k, v]) => [k, tl(v)])),
      gunluk_ciro: Object.fromEntries(Object.entries(gunler).sort().map(([k, v]) => [k, tl(v)])),
      haftanin_gunlerine_gore_ortalama: Object.fromEntries(
        Object.entries(haftaGunleri).map(([k, v]) => [k, tl(v.ciro / v.gun_sayisi)]),
      ),
    }
  }
  const [a, b] = await Promise.all([ozet(aBas, aBit), ozet(bBas, bBit)])
  const degisim = (x: number, y: number) => (y > 0 ? Math.round(((x - y) / y) * 1000) / 10 : null)
  const standlar = new Set([...Object.keys(a.stand_cirolari), ...Object.keys(b.stand_cirolari)])
  return {
    a_donemi: a,
    b_donemi: b,
    toplam_degisim_yuzde: degisim(a.toplam_ciro, b.toplam_ciro),
    stand_degisim_yuzde: Object.fromEntries(
      [...standlar].map((s) => [s, degisim(a.stand_cirolari[s] ?? 0, b.stand_cirolari[s] ?? 0)]),
    ),
    aciklama: 'Değişim = (A − B) / B. Stand, satış saatinde vardiyada olan kişiye göre bulunur. Gün sayıları farklıysa günlük ortalamayla kıyasla.',
  }
}

/* ------------------------------------------------------------ Stok */

export async function stok(db: Db, args: Record<string, unknown>, bugun: string) {
  const gun = tarih(args.tarih, bugun)
  const { data: st, error } = await db.from('stands').select('id, name').eq('is_active', true).order('sort_order')
  if (error) return { hata: error.message }
  const istenen = typeof args.stand === 'string' ? args.stand.toLocaleLowerCase('tr') : ''
  const secili = (st ?? []).filter((s: Record<string, any>) => !istenen || s.name.toLocaleLowerCase('tr').includes(istenen))
  const sonuc = await Promise.all(
    secili.map(async (s: Record<string, any>) => {
      const { data, error } = await db.rpc('stand_stock_report', { p_stand_id: s.id, p_date: gun })
      if (error) return { stand: s.name, hata: error.message }
      return {
        stand: s.name,
        urunler: (data ?? []).map((r: Record<string, any>) => ({
          urun: `${r.product_name} ${r.size_label}`.trim(),
          son_sayim: r.prev_date ? { tarih: r.prev_date, adet: Number(r.prev_qty) } : null,
          gelen: Number(r.transfer_in),
          giden: Number(r.transfer_out),
          satilan: Number(r.sold_before ?? 0) + Number(r.sold_today ?? 0),
          kalan: Number(r.on_hand ?? 0),
          ...(r.counted_qty != null ? { bugun_sayilan: Number(r.counted_qty), fark: Number(r.variance) } : {}),
        })),
      }
    }),
  )
  return {
    tarih: gun,
    aciklama:
      'Uygulamadaki stok: son fiziki sayım + gelen − giden transfer − girilen satış = kalan. Stok satışları BenimPOS değil, uygulamaya elle girilen satışlardır. fark eksi ise kayıp/fire.',
    standlar: sonuc,
  }
}

/* ------------------------------------------------------------ Tanımlar */

export async function tanimlar(db: Db) {
  const [emps, st, pr, hed, set] = await Promise.all([
    db.from('employees').select('full_name, phone, daily_wage, wage_mode, is_active, note, stands(name)').order('full_name'),
    db.from('stands').select('name, location, is_active').order('sort_order'),
    db.from('products').select('name, is_active, product_variants(size_label, unit, grams, price, is_active)').order('sort_order'),
    db.from('revenue_targets').select('key, daily_amount'),
    db.from('payroll_settings').select('tier1_days, tier1_wage, tier2_wage').limit(1),
  ])
  for (const r of [emps, st, pr]) if (r.error) return { hata: r.error.message }
  const s = set.data?.[0]
  return {
    calisanlar: (emps.data ?? []).map((e: Record<string, any>) => ({
      ad: e.full_name,
      aktif: e.is_active,
      ana_stand: e.stands?.name ?? null,
      ucret_turu: e.wage_mode === 'odemesiz' ? 'ödemesiz' : 'kademeli',
      yevmiye: e.daily_wage == null ? (s ? `varsayılan ${Number(s.tier2_wage)} ₺` : null) : Number(e.daily_wage),
      not: e.note ?? null,
    })),
    standlar: (st.data ?? []).map((x: Record<string, any>) => ({ ad: x.name, yer: x.location, aktif: x.is_active })),
    urunler_ve_fiyatlar: (pr.data ?? [])
      .filter((p: Record<string, any>) => p.is_active)
      .map((p: Record<string, any>) => ({
        urun: p.name,
        boylar: (p.product_variants ?? [])
          .filter((v: Record<string, any>) => v.is_active)
          .map((v: Record<string, any>) => ({ boy: v.size_label, fiyat: v.price == null ? null : Number(v.price) })),
      })),
    maas_kurali: s
      ? `İlk ${s.tier1_days} gün günlük ${Number(s.tier1_wage)} ₺, sonrası kişinin yevmiyesi (yoksa ${Number(s.tier2_wage)} ₺).`
      : null,
    hedef_sayisi: (hed.data ?? []).length,
  }
}
