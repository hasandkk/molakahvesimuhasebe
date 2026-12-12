// KOPYA: src/lib/prim.ts ile aynı tutulmalı.
/**
 * Kademe primi (Mola Kahvesi prim sistemi, vardiya başına).
 *
 * Vardiya ekibinin o günkü cirosu basamağa ulaşınca o basamağın primi
 * hak edilir (basamaklar toplanmaz, en yüksek ulaşılan geçerlidir).
 * Hedefin üstünde her ek adımda +1.000 ₺ ek prim.
 *
 *   Tek kişilik vardiya: 7.000 → 150, 9.000 → 400, 12.000 → 800,
 *     16.000 → 1.400, 20.000 → 2.000; üstünde her +4.000 ₺ → +1.000 ₺
 *   İki kişilik vardiya (iki kişinin toplam cirosu, prim KİŞİ BAŞI):
 *     9.800 → 150, 12.600 → 400, 16.800 → 800, 22.400 → 1.400,
 *     28.000 → 2.000; üstünde her +5.600 ₺ → kişi başı +1.000 ₺
 *
 * Bağımlılığı yok: asistan fonksiyonuna da kopyalanır
 * (supabase/functions/asistan/prim.ts) — ikisi aynı tutulmalı.
 */

export type Kademe = { esik: number; prim: number }
export type PrimTablosu = { ad: string; kademeler: Kademe[]; ekAdim: number; ekPrim: number }

export const TEK_KISI: PrimTablosu = {
  ad: 'Tek kişilik vardiya',
  kademeler: [
    { esik: 7000, prim: 150 },
    { esik: 9000, prim: 400 },
    { esik: 12000, prim: 800 },
    { esik: 16000, prim: 1400 },
    { esik: 20000, prim: 2000 },
  ],
  ekAdim: 4000,
  ekPrim: 1000,
}

export const IKI_KISI: PrimTablosu = {
  ad: 'İki kişilik vardiya',
  kademeler: [
    { esik: 9800, prim: 150 },
    { esik: 12600, prim: 400 },
    { esik: 16800, prim: 800 },
    { esik: 22400, prim: 1400 },
    { esik: 28000, prim: 2000 },
  ],
  ekAdim: 5600,
  ekPrim: 1000,
}

export function tabloFor(kisi: number): PrimTablosu | null {
  return kisi === 1 ? TEK_KISI : kisi === 2 ? IKI_KISI : null
}

export type PrimSonuc = {
  /** 0 = ilk basamağa ulaşılmadı; 5 = hedef; 6, 7… = hedefin üstündeki ek adımlar */
  kademe: number
  /** Kişi başı prim */
  primKisi: number
  /** Bir sonraki basamak (ciro eşiği ve kişi başı prim) ve kalan ciro */
  sonraki: { esik: number; prim: number; kalan: number }
}

export function primHesapla(ciro: number, tablo: PrimTablosu): PrimSonuc {
  const k = tablo.kademeler
  const top = k[k.length - 1]
  if (ciro >= top.esik) {
    const ek = Math.floor((ciro - top.esik) / tablo.ekAdim)
    const primKisi = top.prim + ek * tablo.ekPrim
    const esik = top.esik + (ek + 1) * tablo.ekAdim
    return { kademe: k.length + ek, primKisi, sonraki: { esik, prim: primKisi + tablo.ekPrim, kalan: esik - ciro } }
  }
  let i = -1
  while (i + 1 < k.length && ciro >= k[i + 1].esik) i++
  const next = k[i + 1]
  return { kademe: i + 1, primKisi: i >= 0 ? k[i].prim : 0, sonraki: { esik: next.esik, prim: next.prim, kalan: next.esik - ciro } }
}

/** Kurallar düz metin (asistan talimatı ve ekranlar için) */
export function kurallarMetni() {
  const f = (n: number) => new Intl.NumberFormat('tr-TR').format(n)
  return [TEK_KISI, IKI_KISI]
    .map(
      (t) =>
        `${t.ad}${t === IKI_KISI ? ' (iki kişinin toplam cirosu; prim kişi başı)' : ''}: ` +
        t.kademeler.map((k, i) => `${i + 1}. kademe ${f(k.esik)} ₺ → ${f(k.prim)} ₺`).join(', ') +
        `; ${f(t.kademeler[t.kademeler.length - 1].esik)} ₺ üstünde her +${f(t.ekAdim)} ₺ ciroya +${f(t.ekPrim)} ₺ ek prim.`,
    )
    .join('\n')
}
