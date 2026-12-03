/**
 * Her standın kalıcı bir rengi var; vardiya kartlarında, Ekip'te, Özet'te ve
 * raporlarda küçük bir nokta olarak görünür. Hangi standa bakıldığı okumadan
 * anlaşılsın diye.
 *
 * Renkler bordo marka rengiyle karışmayacak tonlardan seçildi. Bilinen
 * standlar adla eşleşir (sıra değişse de renk değişmez); yeni açılan bir
 * stand adından türetilen sabit bir renk alır.
 */
// Asıl renkler index.css'te (--stand-0 … --stand-7): gündüz ve gece için
// ayrı tonlar var. Gece koyu zeminde gündüz tonları sönük kalıyordu.
// 0 camgöbeği (Feneryolu), 1 çivit (Kelkit), 2 turuncu (Ziyade Opet),
// 3 mor, 4 gök mavisi, 5 yeşil, 6 pembe, 7 kehribar.
const PALETTE = Array.from({ length: 8 }, (_, i) => `var(--stand-${i})`)

const KNOWN: [RegExp, number][] = [
  [/fener/i, 0],
  [/kelk[iİı]t/i, 1],
  [/ziyade|opet/i, 2],
]

export function standColor(name: string | null | undefined): string {
  if (!name) return 'var(--color-stone-400)'
  for (const [re, i] of KNOWN) if (re.test(name)) return PALETTE[i]
  let h = 0
  for (const ch of name.toLocaleLowerCase('tr')) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  // Bilinen üç rengi yeni standlara verme
  return PALETTE[3 + (h % (PALETTE.length - 3))]
}
