/**
 * Her standın kalıcı bir rengi var; vardiya kartlarında, Ekip'te, Özet'te ve
 * raporlarda küçük bir nokta olarak görünür. Hangi standa bakıldığı okumadan
 * anlaşılsın diye.
 *
 * Renkler bordo marka rengiyle karışmayacak tonlardan seçildi. Bilinen
 * standlar adla eşleşir (sıra değişse de renk değişmez); yeni açılan bir
 * stand adından türetilen sabit bir renk alır.
 */
const PALETTE = [
  '#0f8a7e', // camgöbeği — Feneryolu
  '#4f46e5', // çivit — Kelkit Vadisi
  '#ea7a1a', // turuncu — Ziyade Opet
  '#9333ea', // mor
  '#0284c7', // gök mavisi
  '#65a30d', // yeşil
  '#db2777', // pembe
  '#b45309', // kahve
]

const KNOWN: [RegExp, number][] = [
  [/fener/i, 0],
  [/kelkit/i, 1],
  [/ziyade|opet/i, 2],
]

export function standColor(name: string | null | undefined): string {
  if (!name) return '#a8a29e'
  for (const [re, i] of KNOWN) if (re.test(name)) return PALETTE[i]
  let h = 0
  for (const ch of name.toLocaleLowerCase('tr')) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  // Bilinen üç rengi yeni standlara verme
  return PALETTE[3 + (h % (PALETTE.length - 3))]
}
