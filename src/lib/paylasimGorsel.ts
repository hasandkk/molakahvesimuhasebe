import type { EkipSatir } from './ciroEkip'
import type { Odul } from './karsilastirma'
import { primHesapla, tabloFor, type PrimTablosu } from './prim'
import { LOGO_RENK, LOGO_YOL } from './molaLogo'

/**
 * WhatsApp'a atılacak paylaşım görselleri (PNG), tarayıcıda canvas ile çizilir:
 *   kademeGorseli  -> şu an vardiyadakilerin prim basamağına kalanı
 *   siralamaGorseli -> ciro sıralaması
 * Telefonda paylaş menüsü açılır (WhatsApp seçilebilir); olmazsa dosya iner.
 */

const W = 1080
const PAD = 56
const C = {
  brand: '#6b1f32',
  brandDark: '#551827',
  brandSoft: '#fae7ea',
  gold: '#c9a259',
  goldSoft: '#f8efdb',
  bg: '#f7f3ef',
  card: '#ffffff',
  text: '#1f1b19',
  muted: '#7d756d',
  track: '#ece6df',
  green: '#047857',
}
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'

const tl = (n: number) =>
  `${new Intl.NumberFormat('tr-TR', { maximumFractionDigits: Number.isInteger(n) ? 0 : 2 }).format(n)} ₺`

function font(ctx: CanvasRenderingContext2D, size: number, weight = 400) {
  ctx.font = `${weight} ${size}px ${FONT}`
}

/** Sığmayan metni … ile kısalt */
function fit(ctx: CanvasRenderingContext2D, text: string, max: number) {
  if (ctx.measureText(text).width <= max) return text
  let t = text
  while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1)
  return `${t}…`
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
  ctx.fillStyle = fill
  ctx.fill()
}

/** Logoyu (720×720 birimlik çerçeve) verilen kareye çiz */
function logoCiz(ctx: CanvasRenderingContext2D, x: number, y: number, boy: number) {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(boy / 720, boy / 720)
  ctx.translate(-240, -180)
  ctx.fillStyle = LOGO_RENK
  ctx.fill(new Path2D(LOGO_YOL), 'evenodd')
  ctx.restore()
}

/** Ortak çerçeve: başlık bandı + kartlar + alt bilgi. Yükseklik içeriğe göre. */
async function cerceve(baslik: string, altBaslik: string, kartYuk: number[], ciz: (ctx: CanvasRenderingContext2D, i: number, y: number) => void, bos?: string) {
  const HEAD = 230
  const GAP = 20
  const FOOT = 90
  const body = kartYuk.length ? kartYuk.reduce((a, b) => a + b, 0) + GAP * (kartYuk.length - 1) : 140
  const H = HEAD + PAD + body + PAD + FOOT
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!

  ctx.fillStyle = C.bg
  ctx.fillRect(0, 0, W, H)

  // Başlık bandı
  const g = ctx.createLinearGradient(0, 0, W, HEAD)
  g.addColorStop(0, C.brand)
  g.addColorStop(1, C.brandDark)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, HEAD)
  // Beyaz rozet içinde logo
  roundRect(ctx, PAD, HEAD / 2 - 64, 128, 128, 26, '#ffffff')
  logoCiz(ctx, PAD + 20, HEAD / 2 - 44, 88)
  const tx = PAD + 158
  ctx.fillStyle = '#ffffff'
  font(ctx, 60, 800)
  ctx.fillText(fit(ctx, baslik, W - tx - PAD), tx, HEAD / 2 - 6)
  ctx.fillStyle = C.gold
  font(ctx, 32, 500)
  ctx.fillText(fit(ctx, altBaslik, W - tx - PAD), tx, HEAD / 2 + 46)

  // Kartlar
  let y = HEAD + PAD
  if (!kartYuk.length) {
    roundRect(ctx, PAD, y, W - PAD * 2, 140, 28, C.card)
    ctx.fillStyle = C.muted
    font(ctx, 36, 500)
    ctx.textAlign = 'center'
    ctx.fillText(bos ?? '', W / 2, y + 82)
    ctx.textAlign = 'left'
  }
  kartYuk.forEach((h, i) => {
    roundRect(ctx, PAD, y, W - PAD * 2, h, 28, C.card)
    ciz(ctx, i, y)
    y += h + GAP
  })

  // Alt bilgi
  ctx.fillStyle = C.muted
  font(ctx, 28, 600)
  ctx.textAlign = 'center'
  ctx.fillText('M O L A   K A H V E S İ', W / 2, H - FOOT / 2 + 10)
  ctx.textAlign = 'left'

  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Görsel oluşturulamadı'))), 'image/png'),
  )
}

/** Bulunulan basamağın alt eşiği (ilerleme çubuğu bu eşikten sonrakine kadar) */
function altEsik(t: PrimTablosu, kademe: number) {
  const k = t.kademeler
  if (kademe <= 0) return 0
  if (kademe <= k.length) return k[kademe - 1].esik
  return k[k.length - 1].esik + (kademe - k.length) * t.ekAdim
}
const kademeAdi = (k: number) => (k > 5 ? `Hedef üstü ${k - 5}. adım` : `${k}. kademe`)

export function kademeGorseli(rows: EkipSatir[], period: string) {
  const aktif = rows.filter((r) => r.simdiVardiyada)
  const X = PAD + 36
  const IW = W - PAD * 2 - 72
  return cerceve('Kademe durumu', period, aktif.map(() => 250), (ctx, i, y) => {
    const r = aktif[i]
    const kisi = r.names.length
    const t = tabloFor(kisi)
    const p = t ? primHesapla(r.revenue, t) : null
    const kb = kisi > 1 ? 'kişi başı ' : ''

    // Ad + stand, sağda ciro
    ctx.fillStyle = C.text
    font(ctx, 44, 800)
    const ciro = tl(r.revenue)
    const ciroW = ctx.measureText(ciro).width
    ctx.textAlign = 'right'
    ctx.fillText(ciro, X + IW, y + 70)
    ctx.textAlign = 'left'
    font(ctx, 42, 700)
    ctx.fillText(fit(ctx, r.names.join(' + '), IW - ciroW - 30), X, y + 70)
    ctx.fillStyle = C.muted
    font(ctx, 28, 500)
    ctx.fillText(fit(ctx, r.stand ?? '', IW - 330), X, y + 112)

    // Şu anki kademe rozeti
    const rozet = p && p.primKisi > 0 ? `${kademeAdi(p.kademe)} · ${kb}${tl(p.primKisi)}` : 'Henüz kademe yok'
    font(ctx, 26, 700)
    const rw = ctx.measureText(rozet).width + 36
    roundRect(ctx, X + IW - rw, y + 86, rw, 40, 20, p && p.primKisi > 0 ? C.goldSoft : C.track)
    ctx.fillStyle = p && p.primKisi > 0 ? '#866730' : C.muted
    ctx.fillText(rozet, X + IW - rw + 18, y + 115)

    if (!t || !p) {
      ctx.fillStyle = C.muted
      font(ctx, 30, 500)
      ctx.fillText(`${kisi} kişilik vardiya için prim tablosu yok`, X, y + 200)
      return
    }
    // İlerleme: bulunulan basamaktan sonrakine
    const alt = altEsik(t, p.kademe)
    const oran = Math.max(0, Math.min(1, (r.revenue - alt) / (p.sonraki.esik - alt)))
    roundRect(ctx, X, y + 148, IW, 26, 13, C.track)
    if (oran > 0) roundRect(ctx, X, y + 148, Math.max(26, IW * oran), 26, 13, C.gold)

    ctx.fillStyle = C.brand
    font(ctx, 32, 800)
    const kalan = `${tl(Math.round(p.sonraki.kalan))} kaldı`
    ctx.fillText(kalan, X, y + 220)
    const kw = ctx.measureText(kalan).width
    ctx.fillStyle = C.text
    font(ctx, 30, 500)
    ctx.fillText(fit(ctx, ` → ${kademeAdi(p.kademe + 1)} (${kb}${tl(p.sonraki.prim)})`, IW - kw), X + kw, y + 220)
  }, 'Şu an vardiyada kimse yok.')
}

export function siralamaGorseli(rows: EkipSatir[], period: string) {
  const top = Math.max(1, ...rows.map((r) => r.revenue))
  const X = PAD + 36
  const IW = W - PAD * 2 - 72
  return cerceve('Ciro sıralaması', period, rows.map(() => 170), (ctx, i, y) => {
    const r = rows[i]
    // Sıra numarası
    const ilk3 = i < 3
    ctx.beginPath()
    ctx.arc(X + 32, y + 62, 32, 0, Math.PI * 2)
    ctx.fillStyle = ilk3 ? C.gold : C.track
    ctx.fill()
    ctx.fillStyle = ilk3 ? '#ffffff' : C.muted
    font(ctx, 32, 800)
    ctx.textAlign = 'center'
    ctx.fillText(String(i + 1), X + 32, y + 74)
    ctx.textAlign = 'left'

    const NX = X + 90
    const NW = IW - 90
    ctx.fillStyle = C.text
    font(ctx, 42, 800)
    const ciro = tl(r.revenue)
    const ciroW = ctx.measureText(ciro).width
    ctx.textAlign = 'right'
    ctx.fillText(ciro, X + IW, y + 70)
    ctx.textAlign = 'left'
    font(ctx, 40, 700)
    ctx.fillText(fit(ctx, `${r.names.join(' + ')}${r.bitti ? ' ☕' : ''}`, NW - ciroW - 30), NX, y + 70)
    ctx.fillStyle = C.muted
    font(ctx, 26, 500)
    ctx.fillText(fit(ctx, `${r.sales} satış${r.stand ? ` · ${r.stand}` : ''}`, NW), NX, y + 108)

    roundRect(ctx, NX, y + 128, NW, 16, 8, C.track)
    if (r.revenue > 0) roundRect(ctx, NX, y + 128, Math.max(16, (NW * r.revenue) / top), 16, 8, ilk3 ? C.gold : C.brand)
  }, 'Bu aralıkta satış ve vardiya yok.')
}

/** Metni verilen genişlikte satırlara böl */
function satirla(ctx: CanvasRenderingContext2D, text: string, max: number) {
  const out: string[] = []
  let line = ''
  for (const w of text.split(' ')) {
    const t = line ? `${line} ${w}` : w
    if (ctx.measureText(t).width > max && line) {
      out.push(line)
      line = w
    } else line = t
  }
  if (line) out.push(line)
  return out
}

export function odullerGorseli(oduller: Odul[], period: string) {
  const X = PAD + 36
  const IW = W - PAD * 2 - 72
  const SATIR = 44
  // Yükseklikler için önce ölç
  const olcu = document.createElement('canvas').getContext('2d')!
  // "Melek + Şevval", "3 adet", "800 ₺" satır sonunda bölünmesin
  const bolme = (t: string) => t.replace(/ \+ /g, '\u00a0+\u00a0').replace(/(\d) (₺|adet|gr|kg|vardiya)/g, '$1\u00a0$2')
  const bloklar = oduller.map((o) => {
    font(olcu, 32, 400)
    const metin = satirla(olcu, bolme(o.metin), IW)
    font(olcu, 44, 800)
    const kim = satirla(olcu, o.kim, IW)
    return { o, metin, kim, h: 36 + 30 + 24 + kim.length * 54 + 14 + metin.length * SATIR + 30 }
  })
  return cerceve('Haftanın yıldızları', period, bloklar.map((b) => b.h), (ctx, i, y0) => {
    const { o, metin, kim } = bloklar[i]
    // Sol kenarda altın şerit
    roundRect(ctx, PAD, y0, 10, bloklar[i].h, 5, C.gold)
    let y = y0 + 36 + 24
    ctx.fillStyle = '#866730'
    font(ctx, 26, 800)
    ctx.fillText(o.baslik.toLocaleUpperCase('tr'), X, y)
    y += 14
    ctx.fillStyle = C.brand
    font(ctx, 44, 800)
    for (const l of kim) {
      y += 54
      ctx.fillText(l, X, y - 8)
    }
    y += 14
    ctx.fillStyle = C.text
    font(ctx, 32, 400)
    for (const l of metin) {
      y += SATIR
      ctx.fillText(l, X, y - 10)
    }
  }, 'Bu hafta için satış yok.')
}

/* ------------------------------------------------ Başlıklı liste (gün sonu, prim defteri) */

export type ListeSatir = { sol: string; alt?: string; sag?: string; sira?: number; vurgu?: boolean; altVurgu?: boolean }
export type ListeBolum = { baslik: string; satirlar: ListeSatir[]; bos?: string }

/** Bölüm başına bir kart; her satırda solda ad (+ alt satır), sağda değer */
export function listeGorseli(baslik: string, period: string, bolumler: ListeBolum[]) {
  const X = PAD + 36
  const IW = W - PAD * 2 - 72
  const yuk = (r: ListeSatir) => (r.alt ? 92 : 66)
  const kartYuk = bolumler.map((b) => 86 + (b.satirlar.length ? b.satirlar.reduce((t, r) => t + yuk(r), 0) : 56) + 18)
  return cerceve(baslik, period, kartYuk, (ctx, i, y0) => {
    const b = bolumler[i]
    ctx.fillStyle = C.brand
    font(ctx, 32, 800)
    ctx.fillText(b.baslik, X, y0 + 60)
    let y = y0 + 86
    if (!b.satirlar.length) {
      ctx.fillStyle = C.muted
      font(ctx, 28, 500)
      ctx.fillText(b.bos ?? 'Kayıt yok.', X, y + 36)
      return
    }
    b.satirlar.forEach((r, j) => {
      const h = yuk(r)
      if (j > 0) {
        ctx.fillStyle = C.track
        ctx.fillRect(X, y, IW, 2)
      }
      let sx = X
      if (r.sira) {
        const cy = y + h / 2
        ctx.beginPath()
        ctx.arc(X + 22, cy, 22, 0, Math.PI * 2)
        ctx.fillStyle = r.sira <= 3 ? C.gold : C.track
        ctx.fill()
        ctx.fillStyle = r.sira <= 3 ? '#ffffff' : C.muted
        font(ctx, 24, 800)
        ctx.textAlign = 'center'
        ctx.fillText(String(r.sira), X + 22, cy + 8)
        ctx.textAlign = 'left'
        sx = X + 62
      }
      let sagW = 0
      if (r.sag) {
        ctx.fillStyle = r.vurgu ? C.green : C.text
        font(ctx, 32, 800)
        ctx.textAlign = 'right'
        ctx.fillText(r.sag, X + IW, y + (r.alt ? 46 : 44))
        ctx.textAlign = 'left'
        sagW = ctx.measureText(r.sag).width + 24
      }
      ctx.fillStyle = C.text
      font(ctx, 32, 700)
      ctx.fillText(fit(ctx, r.sol, X + IW - sx - sagW), sx, y + (r.alt ? 44 : 44))
      if (r.alt) {
        ctx.fillStyle = r.altVurgu ? C.brand : C.muted
        font(ctx, r.altVurgu ? 27 : 25, r.altVurgu ? 700 : 500)
        ctx.fillText(fit(ctx, r.alt, X + IW - sx), sx, y + 78)
      }
      y += h
    })
  }, 'Kayıt yok.')
}

/** Telefonda paylaş menüsünü aç (WhatsApp seçilebilir); olmazsa dosyayı indir */
export async function gorselPaylas(blob: Blob, dosyaAdi: string): Promise<'paylasildi' | 'indirildi' | 'iptal'> {
  const file = new File([blob], dosyaAdi, { type: 'image/png' })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
      return 'paylasildi'
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'iptal'
    }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = dosyaAdi
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
  return 'indirildi'
}
