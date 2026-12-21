// KOPYA: src/lib/prim.ts ile aynı tutulmalı.
/**
 * Kademe primi (Mola Kahvesi prim sistemi, vardiya başına).
 *
 * Vardiya ekibinin o günkü cirosu basamağa ulaşınca o basamağın primi hak
 * edilir (basamaklar toplanmaz, ulaşılan en yüksek basamak geçerlidir).
 * Tablo, çalışılan STANDIN GRUBUNA (A / B) ve vardiyadaki kişi sayısına
 * göre seçilir; iki kişilik vardiyada ciro ortak, prim KİŞİ BAŞIDIR.
 *
 * 22 Aralık 2026'da grup sistemine geçildi. Daha önceki günler, o gün
 * geçerli olan eski (grupsuz) tabloyla hesaplanmaya devam eder.
 *
 * Bağımlılığı yok: asistan fonksiyonuna da kopyalanır
 * (supabase/functions/asistan/prim.ts) — ikisi aynı tutulmalı.
 */

export type Kademe = { esik: number; prim: number }
export type Grup = 'A' | 'B'
export type PrimTablosu = { ad: string; kademeler: Kademe[]; ekAdim: number; ekPrim: number }

/** Grup sisteminin geçerli olduğu ilk gün */
export const GRUP_BASLANGIC = '2026-12-22'
/** Ana hedef kaçıncı basamak (yeni tabloların hepsinde 5) */
export const ANA_HEDEF = 5

/** Stand adında geçen kelime → grup ("Kelkit Vadisi", "Adar enerji opet"…) */
const STAND_GRUPLARI: [string, Grup][] = [
  ['kelkit', 'A'],
  ['gökkuşağı', 'A'],
  ['adar', 'A'],
  ['ziyade', 'B'],
  ['zümrütevler', 'B'],
]

export function standGrubu(stand: string | null | undefined): Grup | null {
  const s = (stand ?? '').toLocaleLowerCase('tr')
  return STAND_GRUPLARI.find(([k]) => s.includes(k))?.[1] ?? null
}

const k = (...xs: [number, number][]): Kademe[] => xs.map(([esik, prim]) => ({ esik, prim }))

const TABLOLAR: Record<Grup, Record<1 | 2, PrimTablosu>> = {
  A: {
    1: {
      ad: 'A grubu, tek kişilik vardiya',
      kademeler: k([6000, 100], [7000, 150], [8000, 250], [9000, 400], [10000, 500], [12000, 800], [14000, 1050], [16000, 1400], [18000, 1650], [20000, 2000]),
      ekAdim: 4000,
      ekPrim: 1000,
    },
    2: {
      ad: 'A grubu, iki kişilik vardiya',
      kademeler: k([8500, 100], [10000, 150], [11000, 250], [12500, 400], [14000, 500], [17000, 800], [19500, 1050], [22500, 1400], [25000, 1650], [28000, 2000]),
      ekAdim: 5500,
      ekPrim: 1000,
    },
  },
  B: {
    1: {
      ad: 'B grubu, tek kişilik vardiya',
      kademeler: k([5000, 100], [6000, 150], [7000, 250], [8000, 400], [9000, 550], [10000, 700], [12000, 1000], [14000, 1300], [16000, 1650], [18000, 1950], [20000, 2300]),
      ekAdim: 4000,
      ekPrim: 1000,
    },
    2: {
      ad: 'B grubu, iki kişilik vardiya',
      kademeler: k([7000, 100], [8500, 150], [10000, 250], [11000, 400], [12500, 550], [14000, 700], [17000, 1000], [19500, 1300], [22500, 1650], [25000, 1950], [28000, 2300]),
      ekAdim: 5500,
      ekPrim: 1000,
    },
  },
}

/** 22 Aralık 2026 öncesinin tabloları (bütün standlarda aynı) */
const ESKI: Record<1 | 2, PrimTablosu> = {
  1: { ad: 'Eski sistem, tek kişilik vardiya', kademeler: k([7000, 150], [9000, 400], [12000, 800], [16000, 1400], [20000, 2000]), ekAdim: 4000, ekPrim: 1000 },
  2: { ad: 'Eski sistem, iki kişilik vardiya', kademeler: k([9800, 150], [12600, 400], [16800, 800], [22400, 1400], [28000, 2000]), ekAdim: 5600, ekPrim: 1000 },
}

/** Vardiyanın prim tablosu; 3+ kişi ya da grubu belirsiz stand için null */
export function tabloFor(kisi: number, stand: string | null | undefined, tarih: string): PrimTablosu | null {
  if (kisi !== 1 && kisi !== 2) return null
  if (tarih < GRUP_BASLANGIC) return ESKI[kisi]
  const g = standGrubu(stand)
  return g ? TABLOLAR[g][kisi] : null
}

/** tabloFor null döndüğünde ekranda yazılacak neden */
export function tabloYokNedeni(kisi: number) {
  return kisi > 2 ? `${kisi} kişilik vardiya için prim tablosu yok` : 'standın prim grubu belli değil'
}

export type PrimSonuc = {
  /** 0 = ilk basamağa ulaşılmadı; tablodaki son basamağın üstünde her ek adım +1 */
  kademe: number
  /** "3. kademe", son basamağın üstünde "10. kademe + 1 ek" */
  ad: string
  /** Kişi başı prim */
  primKisi: number
  /** Bir sonraki basamak (ad, ciro eşiği, kişi başı prim) ve kalan ciro */
  sonraki: { ad: string; esik: number; prim: number; kalan: number }
}

function kademeAdi(kademe: number, son: number) {
  if (kademe <= 0) return 'Kademe yok'
  return kademe > son ? `${son}. kademe + ${kademe - son} ek` : `${kademe}. kademe`
}

export function primHesapla(ciro: number, tablo: PrimTablosu): PrimSonuc {
  const ks = tablo.kademeler
  const son = ks.length
  const top = ks[son - 1]
  if (ciro >= top.esik) {
    const ek = Math.floor((ciro - top.esik) / tablo.ekAdim)
    const primKisi = top.prim + ek * tablo.ekPrim
    const esik = top.esik + (ek + 1) * tablo.ekAdim
    return {
      kademe: son + ek,
      ad: kademeAdi(son + ek, son),
      primKisi,
      sonraki: { ad: kademeAdi(son + ek + 1, son), esik, prim: primKisi + tablo.ekPrim, kalan: esik - ciro },
    }
  }
  let i = -1
  while (i + 1 < son && ciro >= ks[i + 1].esik) i++
  const next = ks[i + 1]
  return {
    kademe: i + 1,
    ad: kademeAdi(i + 1, son),
    primKisi: i >= 0 ? ks[i].prim : 0,
    sonraki: { ad: kademeAdi(i + 2, son), esik: next.esik, prim: next.prim, kalan: next.esik - ciro },
  }
}

/** Kurallar düz metin (asistan talimatı ve öneri isteği için) */
export function kurallarMetni() {
  const f = (n: number) => new Intl.NumberFormat('tr-TR').format(n)
  const satir = (t: PrimTablosu, kisi: number) =>
    `${t.ad}${kisi === 2 ? ' (iki kişinin ortak cirosu; prim kişi başı)' : ''}: ` +
    t.kademeler.map((x, i) => `${i + 1}. kademe ${f(x.esik)} ₺ → ${f(x.prim)} ₺`).join(', ') +
    `; ${f(t.kademeler[t.kademeler.length - 1].esik)} ₺ üstünde her +${f(t.ekAdim)} ₺ ciroya +${f(t.ekPrim)} ₺ ek prim.`
  return [
    'Stand grupları: A grubu = Kelkit, Gökkuşağı, Adar. B grubu = Ziyade, Zümrütevler. Prim, çalışılan standın grubuna göre hesaplanır.',
    satir(TABLOLAR.A[1], 1),
    satir(TABLOLAR.B[1], 1),
    satir(TABLOLAR.A[2], 2),
    satir(TABLOLAR.B[2], 2),
    `1. kademe "ilk hedef", ${ANA_HEDEF}. kademe "ana hedef"tir.`,
    `Bu tablolar 22 Aralık 2026'dan itibaren geçerli. Daha önceki günlerde bütün standlarda eski tablo geçerliydi:`,
    satir(ESKI[1], 1),
    satir(ESKI[2], 2),
  ].join('\n')
}
