import { addDays, addMonths, endOfMonth, startOfMonth, startOfWeek } from './date'
import { adetPuani, ciroPuani, satisEkibi, titleCase, type EkipVardiya } from './ciroEkip'
import { primHesapla, tabloFor } from './prim'
import type { PosSale } from './benimpos'

/**
 * Haftalık / aylık karşılaştırma ve "hangi gün daha iyi" analizi.
 * Bugünle kıyaslanan geçmiş gün, adil olsun diye aynı saate kadar alınır.
 */

export type Dilim = { from: string; to: string; untilTime?: string }

/** Her satış bir kez ekibe ve standa atanır; bütün hesaplar bunun üzerinden */
export type Kayit = { date: string; time: string; amount: number; stand: string; names: string[]; lines: PosSale['lines'] }

export function gunStandCiro(sales: PosSale[], shifts: EkipVardiya[]): Kayit[] {
  const active = shifts.filter((v) => v.kind === 'vardiya' && v.start && v.end)
  return sales
    .filter((s) => !s.cancelled)
    .map((s) => {
      const e = satisEkibi(s, active)
      return { date: s.date, time: s.time, amount: s.amount, stand: e.stand ?? 'Stand belirsiz', names: e.names, lines: s.lines }
    })
}

/** Dilimdeki toplam; son gün untilTime'a kadar */
export function toplam(rows: Kayit[], d: Dilim, stand?: string) {
  let n = 0
  for (const r of rows) {
    if (r.date < d.from || r.date > d.to) continue
    if (stand && r.stand !== stand) continue
    if (d.untilTime && r.date === d.to && r.time > d.untilTime) continue
    n += r.amount
  }
  return n
}

export const degisim = (now: number, before: number) => (before > 0 ? Math.round(((now - before) / before) * 100) : null)

/** Bu hafta (pazartesiden bugüne) ve geçen haftanın aynı dönemi */
export function haftaDilimleri(today: string, nowTime: string) {
  const start = startOfWeek(today)
  return {
    bu: { from: start, to: today } as Dilim,
    once: { from: addDays(start, -7), to: addDays(today, -7), untilTime: nowTime } as Dilim,
  }
}

/** Bu ay (1'inden bugüne) ve geçen ayın aynı günleri */
export function ayDilimleri(today: string, nowTime: string) {
  const prevStart = addMonths(today, -1)
  const prevEnd = endOfMonth(prevStart)
  const sameDay = `${prevStart.slice(0, 8)}${today.slice(8)}`
  const capped = sameDay > prevEnd
  return {
    bu: { from: startOfMonth(today), to: today } as Dilim,
    once: { from: prevStart, to: capped ? prevEnd : sameDay, untilTime: capped ? undefined : nowTime } as Dilim,
  }
}

/** Yüklenecek aralık: hem geçen ayın başı hem son 8 hafta kapsansın (en fazla 62 gün) */
export function yuklemeAraligi(today: string) {
  const a = addMonths(today, -1)
  const b = addDays(today, -56)
  return { from: a < b ? a : b, to: today }
}

const GUNLER = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar']
const weekdayIndex = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number)
  return (new Date(y, m - 1, d).getDay() + 6) % 7 // 0 = pazartesi
}

/**
 * Son 8 tam hafta (bugün hariç) için standların gün gün ortalama cirosu.
 * Ortalama, o standın satış yaptığı günlere bölünür (kapalı günler düşürmesin).
 */
export function gunAnalizi(rows: Kayit[], today: string) {
  const from = addDays(today, -56)
  const byStand = new Map<string, Map<string, number>>() // stand -> date -> ciro
  for (const r of rows) {
    if (r.date < from || r.date >= today) continue
    for (const key of [r.stand, 'Tüm standlar']) {
      const m = byStand.get(key) ?? new Map<string, number>()
      m.set(r.date, (m.get(r.date) ?? 0) + r.amount)
      byStand.set(key, m)
    }
  }
  return [...byStand.entries()]
    .map(([stand, days]) => {
      const sum = Array(7).fill(0)
      const cnt = Array(7).fill(0)
      for (const [date, v] of days) {
        const i = weekdayIndex(date)
        sum[i] += v
        cnt[i] += 1
      }
      const avg = sum.map((v, i) => (cnt[i] ? v / cnt[i] : null))
      const valid = avg.map((v, i) => [v, i] as const).filter((x): x is readonly [number, number] => x[0] !== null)
      const best = valid.reduce((a, b) => (b[0] > a[0] ? b : a), valid[0])
      const worst = valid.reduce((a, b) => (b[0] < a[0] ? b : a), valid[0])
      return {
        stand,
        avg,
        gunSayisi: days.size,
        best: best ? { gun: GUNLER[best[1]], ort: best[0] } : null,
        worst: worst ? { gun: GUNLER[worst[1]], ort: worst[0] } : null,
      }
    })
    .filter((s) => s.gunSayisi >= 3)
    .sort((a, b) => (a.stand === 'Tüm standlar' ? -1 : b.stand === 'Tüm standlar' ? 1 : a.stand.localeCompare(b.stand, 'tr')))
}

export { GUNLER, weekdayIndex }

/* ------------------------------------------------ Çalışan performansı */

export type KisiPerf = {
  name: string
  ciro: number
  satis: number
  vardiya: number
  ortVardiya: number | null
  /** Sıralama puanı: ekibin tüm cirosu, tek kişilik vardiyada ×1,5 */
  puan: number
}

/**
 * Haftalık kişi performansı. Birlikte çalışan ekibin satışı kişilere eşit
 * bölünür (ciro payı); adil kıyas için vardiya başına ortalama da verilir.
 */
export function kisiPerformansi(rows: Kayit[], shifts: EkipVardiya[], d: Dilim): KisiPerf[] {
  const active = shifts.filter((v) => v.kind === 'vardiya' && v.start && v.end)
  const map = new Map<string, KisiPerf>()
  const get = (name: string) => {
    const k = name.toLocaleLowerCase('tr')
    const row = map.get(k) ?? { name, ciro: 0, satis: 0, vardiya: 0, ortVardiya: null, puan: 0 }
    map.set(k, row)
    return row
  }
  for (const s of rows) {
    if (s.date < d.from || s.date > d.to) continue
    if (d.untilTime && s.date === d.to && s.time > d.untilTime) continue
    const names = s.names
    for (const n of names) {
      const row = get(n)
      row.ciro += s.amount / names.length
      row.satis += 1 / names.length
      row.puan += ciroPuani(s.amount, names.length)
    }
  }
  for (const v of active) {
    if (v.date < d.from || v.date > d.to) continue
    if (d.untilTime && v.date === d.to && v.start! > d.untilTime) continue
    get(titleCase(v.name)).vardiya += 1
  }
  for (const r of map.values()) r.ortVardiya = r.vardiya ? r.ciro / r.vardiya : null
  // Sıra: ekip cirosu, tek kişilik vardiyada ×1,5 (gösterilen ciro payı değişmez)
  return [...map.values()].filter((r) => r.ciro > 0 || r.vardiya > 0).sort((a, b) => b.puan - a.puan)
}

/* ------------------------------------------------ Prim önerileri */

export type Oneri = { baslik: string; neden: string; prim: string }

const TL = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 })
const tl0 = (n: number) => `${TL.format(Math.round(n))} ₺`

function gramsInName(name: string): number[] {
  const out: number[] = []
  const re = /(\d+(?:[.,]\d+)?)\s*(KG|GR|G)\b/gi
  const up = name.toLocaleUpperCase('tr').replace(/İ/g, 'I')
  let m: RegExpExecArray | null
  while ((m = re.exec(up))) {
    const n = Number(m[1].replace(',', '.'))
    out.push(m[2].toUpperCase() === 'KG' ? Math.round(n * 1000) : Math.round(n))
  }
  return out
}

/**
 * Son 8 haftanın verisinden kural tabanlı prim önerileri. Her öneri
 * rakamla gerekçelendirilir; tutarlar başlangıç önerisidir.
 */
export function primOnerileri(all: Kayit[], today: string): Oneri[] {
  const from = addDays(today, -56)
  const live = all.filter((s) => s.date >= from && s.date < today)
  if (live.length < 20) return []
  const out: Oneri[] = []
  const rows = live
  const gunSayisi = new Set(live.map((s) => s.date)).size || 1

  // 1) En zayıf saat dilimi (2 saatlik, 08–22 arası)
  const band = new Map<number, number>()
  for (const s of live) {
    const h = Number(s.time.slice(0, 2))
    if (h < 8 || h >= 22) continue
    const b = h - (h % 2)
    band.set(b, (band.get(b) ?? 0) + s.amount)
  }
  const bands = [...band.entries()].sort((a, b) => a[1] - b[1])
  if (bands.length >= 3) {
    const [weakH, weakV] = bands[0]
    const [bestH, bestV] = bands[bands.length - 1]
    const ort = weakV / gunSayisi
    const standSayisi = new Set(rows.map((r) => r.stand).filter((x) => x !== 'Stand belirsiz')).size || 1
    const standOrt = ort / standSayisi
    out.push({
      baslik: `${String(weakH).padStart(2, '0')}:00–${String(weakH + 2).padStart(2, '0')}:00 arası saat primi`,
      neden: `Son 8 haftada en zayıf dilim: günde ortalama ${tl0(ort)}. En güçlü dilim ${String(bestH).padStart(2, '0')}:00–${String(bestH + 2).padStart(2, '0')}:00 (günde ${tl0(bestV / gunSayisi)}).`,
      prim: `Bu iki saatte ${tl0(Math.max(300, Math.round((standOrt * 1.3) / 100) * 100))} üstü satış yapan stand ekibine 100 ₺ (şu an stand başına ortalama ${tl0(standOrt)}).`,
    })
  }

  // 2) En zayıf gün (stand bazında, en iyi günün yarısının altındaysa)
  for (const a of gunAnalizi(rows, today)) {
    if (a.stand === 'Tüm standlar' || a.stand === 'Stand belirsiz' || !a.best || !a.worst) continue
    if (a.worst.ort < a.best.ort * 0.6) {
      out.push({
        baslik: `${a.stand}: ${a.worst.gun} günü primi`,
        neden: `${a.worst.gun} ortalaması ${tl0(a.worst.ort)}, en iyi gün ${a.best.gun} ${tl0(a.best.ort)} (%${Math.round((a.worst.ort / a.best.ort) * 100)}).`,
        prim: `${a.worst.gun} günleri ${tl0(Math.round((a.worst.ort * 1.2) / 100) * 100)} cironun üstüne çıkan ekibe 150 ₺.`,
      })
    }
  }

  // 3) Ürün karması: 1 kg ve paket satışlarının payı
  let gramAdet = 0
  let kgAdet = 0
  let paket = 0
  for (const s of live)
    for (const l of s.lines) {
      const g = gramsInName(l.name)
      gramAdet += l.quantity
      if (g.includes(1000)) kgAdet += l.quantity
      if (g.length > 1) paket += l.quantity
    }
  if (gramAdet > 0) {
    const kgPay = Math.round((kgAdet / gramAdet) * 100)
    if (kgPay < 15)
      out.push({
        baslik: '1 kg satış primi',
        neden: `Satılan paketlerde 1 kg payı yalnızca %${kgPay} (son 8 haftada ${kgAdet} adet). Büyük paket sepeti hızla büyütür.`,
        prim: 'Her 1 kg satışına 20 ₺; günde 5 ve üstü 1 kg satana ayrıca 100 ₺.',
      })
    const paketPay = Math.round((paket / gramAdet) * 100)
    if (paketPay < 10)
      out.push({
        baslik: 'Paket (çoklu boy) primi',
        neden: `Paket satışların (ör. 500G + 250G) payı: %${paketPay}.`,
        prim: 'Her paket satışına 15 ₺.',
      })
  }

  // 4) Kademe sistemine göre: vardiyaların ne kadarı 1. kademeye ulaşıyor,
  //    ne kadarı bir sonrakine çok az farkla kaçırıyor
  const ekipGun = new Map<string, { ciro: number; kisi: number }>()
  for (const r of rows) {
    const k = `${r.date}|${r.names.join('+')}`
    const e = ekipGun.get(k) ?? { ciro: 0, kisi: r.names.length }
    e.ciro += r.amount
    ekipGun.set(k, e)
  }
  const sonuc = [...ekipGun.values()]
    .map((e) => ({ e, t: tabloFor(e.kisi) }))
    .filter((x): x is { e: { ciro: number; kisi: number }; t: NonNullable<ReturnType<typeof tabloFor>> } => x.t !== null)
    .map(({ e, t }) => ({ e, r: primHesapla(e.ciro, t) }))
  if (sonuc.length >= 10) {
    const ulasan = sonuc.filter((x) => x.r.kademe >= 1).length
    const oran = Math.round((ulasan / sonuc.length) * 100)
    const yakin = sonuc.filter((x) => x.r.sonraki.kalan <= x.r.sonraki.esik * 0.08).length
    if (oran < 35)
      out.push({
        baslik: 'İlk kademe ulaşılmaz kalıyor',
        neden: `Son 8 haftada vardiyaların yalnızca %${oran}'ü (${ulasan}/${sonuc.length}) 1. kademeye ulaştı. Çoğu ekip hiç prim görmüyor, motivasyonu düşer.`,
        prim: 'Kademe tablosunun başına daha düşük bir basamak ekle (ör. tek kişide 5.500 ₺ → 75 ₺) ya da ilk kademeyi biraz indir.',
      })
    if (yakin >= Math.max(3, sonuc.length * 0.15))
      out.push({
        baslik: 'Kademeye az kalan vardiyalar',
        neden: `${yakin} vardiya bir sonraki kademeyi %8'den az farkla kaçırdı.`,
        prim: 'Akşam 20:00 civarı gruba "kademeye şu kadar kaldı" mesajı at (Ciro ekranındaki sıralama bunu gösteriyor); son saatlerde küçük bir kapanış primi (50 ₺) düşünebilirsin.',
      })
  }

  return out
}

/* ------------------------------------------------ Haftanın yıldızları */

/** Bir ödül: başlık, kazanan(lar) ve nedenini anlatan cümle */
export type Odul = { baslik: string; kim: string; metin: string }

const GUN_ADI = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi']
const AY_ADI = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']
function gunMetni(iso: string) {
  const [y, m, d] = iso.split('-').map(Number)
  return `${d} ${AY_ADI[m - 1]} ${GUN_ADI[new Date(y, m - 1, d).getDay()]}`
}
const gramEtiket = (g: number) => (g >= 1000 && g % 1000 === 0 ? `${g / 1000}kg` : `${g}g`)
export const gramajAdi = (et: string) => et.replace('kg', ' kg').replace(/(\d)g$/, '$1 gr')
const kademeAdi = (k: number) => (k > 5 ? `hedef üstü ${k - 5}. adım` : `${k}. kademe`)
const kisiler = (names: string[]) => names.join(' + ')

/**
 * Haftanın öne çıkanları, her biri gerekçesiyle (WhatsApp grubuna gidecek
 * yorumlu özet). Toplam ciro bilerek yazılmaz. Sıralarda tek kişilik vardiya
 * cirosu ×1,5, adedi ×1,4 sayılır; cümlelerdeki rakamlar gerçek.
 * Bugün bitmediği için "kıl payı" bugünü saymaz.
 */
export function haftaninOdulleri(rows: Kayit[], shifts: EkipVardiya[], d: Dilim, onceki: Dilim, bugun: string): Odul[] {
  const out: Odul[] = []
  const icinde = (r: Kayit) => r.date >= d.from && r.date <= d.to && !(d.untilTime && r.date === d.to && r.time > d.untilTime)

  // Vardiya (gün + stand + ekip) bazında ciro ve kademe
  const vardiyalar = new Map<string, { date: string; stand: string; names: string[]; ciro: number }>()
  for (const r of rows) {
    if (!icinde(r)) continue
    const k = `${r.date}|${r.stand}|${r.names.join('+')}`
    const v = vardiyalar.get(k) ?? { date: r.date, stand: r.stand, names: r.names, ciro: 0 }
    v.ciro += r.amount
    vardiyalar.set(k, v)
  }
  const vList = [...vardiyalar.values()].map((v) => {
    const t = tabloFor(v.names.length)
    return { ...v, p: t ? primHesapla(v.ciro, t) : null }
  })
  // Kişi başı kademe günü ve prim toplamı
  const kademe = new Map<string, { name: string; gun: number; prim: number; vardiya: number }>()
  for (const v of vList) {
    for (const n of v.names) {
      const k = n.toLocaleLowerCase('tr')
      const x = kademe.get(k) ?? { name: n, gun: 0, prim: 0, vardiya: 0 }
      x.vardiya += 1
      if (v.p && v.p.primKisi > 0) {
        x.gun += 1
        x.prim += v.p.primKisi
      }
      kademe.set(k, x)
    }
  }

  // Aynı kişi her başlığı almasın: ana ödülleri alan, sonraki başlıklarda atlanır
  const secilen = new Set<string>()
  const sec = (names: string[]) => names.forEach((n) => secilen.add(n.toLocaleLowerCase('tr')))
  const yeni = (names: string[]) => names.every((n) => !secilen.has(n.toLocaleLowerCase('tr')))

  // 1) Haftanın yıldızı: sıralamada birinci (aynı sonuçlu ekip arkadaşları birlikte)
  const perf = kisiPerformansi(rows, shifts, d).filter((p) => p.ciro > 0)
  if (perf.length) {
    const ilk = perf.filter((p) => Math.round(p.puan) === Math.round(perf[0].puan) && Math.round(p.ciro) === Math.round(perf[0].ciro))
    const p = ilk[0]
    const kd = kademe.get(p.name.toLocaleLowerCase('tr'))
    const birlikte = ilk.length > 1
    let metin = `${p.vardiya} vardiyada ${birlikte ? 'her biri ' : ''}${tl0(p.ciro)} ciro${p.ortVardiya ? `, vardiya başına ${tl0(p.ortVardiya)}` : ''}.`
    if (kd?.gun) metin += ` ${kd.gun} gün kademeye ulaşıp ${birlikte ? 'kişi başı ' : ''}${tl0(kd.prim)} prim kazandı${birlikte ? 'lar' : ''}.`
    out.push({ baslik: 'Haftanın yıldızı', kim: kisiler(ilk.map((x) => x.name)), metin })
    sec(ilk.map((x) => x.name))
  }

  // 2) Haftanın vardiyası: tek vardiyada en yüksek ciro (tek kişilik ×1,5 ile kıyas)
  const enIyi = [...vList].sort((a, b) => ciroPuani(b.ciro, b.names.length) - ciroPuani(a.ciro, a.names.length)).find((v) => yeni(v.names))
  if (enIyi) {
    sec(enIyi.names)
    const pr = enIyi.p && enIyi.p.primKisi > 0 ? ` ${kademeAdi(enIyi.p.kademe)}, ${enIyi.names.length > 1 ? 'kişi başı ' : ''}${tl0(enIyi.p.primKisi)} prim.` : ''
    out.push({
      baslik: 'Haftanın vardiyası',
      kim: kisiler(enIyi.names),
      metin: `${gunMetni(enIyi.date)}, ${enIyi.stand}: ${tl0(enIyi.ciro)} ile haftanın en güçlü vardiyası${enIyi.names.length === 1 ? ' (tek başına)' : ''}.${pr}`,
    })
  }

  // 3) En çok yükselen: vardiya başı ortalaması geçen haftaya göre en çok artan (iki haftada da en az 2 vardiya)
  const prev = new Map(kisiPerformansi(rows, shifts, onceki).map((p) => [p.name.toLocaleLowerCase('tr'), p]))
  const yukselen = perf
    .map((p) => {
      const o = prev.get(p.name.toLocaleLowerCase('tr'))
      if (!o || !o.ortVardiya || !p.ortVardiya || o.vardiya < 2 || p.vardiya < 2) return null
      return { p, o, artis: (p.ortVardiya - o.ortVardiya) / o.ortVardiya }
    })
    .filter((x): x is NonNullable<typeof x> => !!x && x.artis >= 0.1 && yeni([x.p.name]))
    .sort((a, b) => b.artis - a.artis)[0]
  if (yukselen) {
    sec([yukselen.p.name])
    out.push({
      baslik: 'En çok yükselen',
      kim: yukselen.p.name,
      metin: `Vardiya başı cirosu geçen haftaki ${tl0(yukselen.o.ortVardiya!)} seviyesinden ${tl0(yukselen.p.ortVardiya!)} seviyesine çıktı (%${Math.round(yukselen.artis * 100)} artış).`,
    })
  }

  // 4) Kademe ustası: en çok gün kademeye ulaşan (en az 2 gün)
  const usta = [...kademe.values()].filter((x) => x.gun >= 2 && yeni([x.name])).sort((a, b) => b.gun - a.gun || b.gun / b.vardiya - a.gun / a.vardiya || b.prim - a.prim)
  if (usta.length) {
    const ilk = usta.filter((x) => x.gun === usta[0].gun && x.vardiya === usta[0].vardiya && x.prim === usta[0].prim)
    const x = ilk[0]
    out.push({
      baslik: 'Kademe ustası',
      kim: kisiler(ilk.map((y) => y.name)),
      metin: `${x.gun === x.vardiya ? `${x.vardiya} vardiyanın hepsinde` : `${x.vardiya} vardiyanın ${x.gun} tanesinde`} kademeye ulaştı${ilk.length > 1 ? 'lar' : ''}; toplam ${ilk.length > 1 ? 'kişi başı ' : ''}${tl0(x.prim)} prim.`,
    })
  }

  // 5) Gramaj şampiyonları: kişinin vardiya ekibiyle sattığı adet (tek kişilikte ×1,4 ile kıyas)
  const adet = new Map<string, Map<string, { name: string; adet: number; puan: number }>>()
  for (const r of rows) {
    if (!icinde(r)) continue
    for (const l of r.lines) {
      for (const g of gramsInName(l.name)) {
        const et = gramEtiket(g)
        const m = adet.get(et) ?? new Map()
        for (const n of r.names) {
          const k = n.toLocaleLowerCase('tr')
          const x = m.get(k) ?? { name: n, adet: 0, puan: 0 }
          x.adet += l.quantity
          x.puan += adetPuani(l.quantity, r.names.length)
          m.set(k, x)
        }
        adet.set(et, m)
      }
    }
  }
  for (const et of ['250g', '500g', '1kg']) {
    const m = adet.get(et)
    if (!m) continue
    const list = [...m.values()].sort((a, b) => b.puan - a.puan)
    const ilk = list.filter((x) => Math.round(x.puan * 10) === Math.round(list[0].puan * 10) && x.adet === list[0].adet)
    const kalan = list.filter((x) => !ilk.includes(x))
    const ikinci = kalan.filter((x) => kalan.length && Math.round(x.puan * 10) === Math.round(kalan[0].puan * 10) && x.adet === kalan[0].adet)
    const fark = ikinci.length ? ` En yakın takipçi ${kisiler(ikinci.map((x) => x.name))} (${ikinci[0].adet} adet).` : ''
    out.push({
      baslik: `${gramajAdi(et)} şampiyonu`,
      kim: kisiler(ilk.map((x) => x.name)),
      metin: `Hafta boyunca ${ilk.length > 1 ? 'birlikte ' : ''}${ilk[0].adet} adet ${gramajAdi(et)} sattı${ilk.length > 1 ? 'lar' : ''}.${fark}`,
    })
  }

  // 6) Kıl payı: bir sonraki kademeye en az farkla ulaşamayanlar (biten günler, en fazla 2)
  const kil = vList
    .filter((v) => v.p && v.date < bugun && v.p.sonraki.kalan <= Math.max(500, v.p.sonraki.esik * 0.05))
    .sort((a, b) => a.p!.sonraki.kalan - b.p!.sonraki.kalan)
    .slice(0, 2)
  for (const v of kil) {
    out.push({
      baslik: 'Kıl payı',
      kim: kisiler(v.names),
      metin: `${gunMetni(v.date)}, ${v.stand}: ${kademeAdi(v.p!.kademe + 1)} için yalnızca ${tl0(v.p!.sonraki.kalan)} eksik kaldı. Çok az kalmıştı!`,
    })
  }

  return out
}

export function odullerMetni(oduller: Odul[], donem: string) {
  const lines = [`Haftanın yıldızları — ${donem}`]
  for (const o of oduller) lines.push('', `${o.baslik}: ${o.kim}`, o.metin)
  if (!oduller.length) lines.push('', 'Bu hafta için satış yok.')
  return lines.join('\n')
}
