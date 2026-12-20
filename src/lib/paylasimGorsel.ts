import type { EkipSatir } from './ciroEkip'
import { gramajAdi, type Yildiz, type Yildizlar } from './karsilastirma'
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

const MADALYA = ['#c9a259', '#a8a29e', '#b07a4f'] // altın, gümüş, bronz

export function yildizlarGorseli(y: Yildizlar, period: string) {
  const bolumler: { baslik: string; liste: Yildiz[]; deger: (x: Yildiz) => string; ek?: (x: Yildiz) => string }[] = []
  if (y.ciro.length) bolumler.push({ baslik: 'En yüksek ciro', liste: y.ciro, deger: (x) => tl(Math.round(x.deger)), ek: (x) => x.ek ?? '' })
  if (y.kademe.length) bolumler.push({ baslik: 'En çok kademe primi', liste: y.kademe, deger: (x) => tl(x.deger), ek: (x) => x.ek ?? '' })
  for (const g of y.gramaj) bolumler.push({ baslik: `En çok ${gramajAdi(g.etiket)} satan`, liste: g.liste, deger: (x) => `${x.deger} adet` })

  const X = PAD + 36
  const IW = W - PAD * 2 - 72
  const SATIR = 84
  return cerceve('Haftanın yıldızları', period, bolumler.map((b) => 96 + b.liste.length * SATIR + 16), (ctx, i, y0) => {
    const b = bolumler[i]
    ctx.fillStyle = C.brand
    font(ctx, 34, 800)
    ctx.fillText(b.baslik, X, y0 + 64)
    b.liste.forEach((x, j) => {
      const y = y0 + 96 + j * SATIR
      if (j > 0) {
        ctx.fillStyle = C.track
        ctx.fillRect(X, y, IW, 2)
      }
      const cy = y + SATIR / 2
      ctx.beginPath()
      ctx.arc(X + 26, cy, 26, 0, Math.PI * 2)
      ctx.fillStyle = MADALYA[j] ?? C.track
      ctx.fill()
      ctx.fillStyle = '#ffffff'
      font(ctx, 28, 800)
      ctx.textAlign = 'center'
      ctx.fillText(String(j + 1), X + 26, cy + 10)

      ctx.textAlign = 'right'
      ctx.fillStyle = C.text
      font(ctx, 36, 800)
      const deger = b.deger(x)
      ctx.fillText(deger, X + IW, cy + 13)
      const dw = ctx.measureText(deger).width
      ctx.textAlign = 'left'
      const ek = b.ek?.(x)
      font(ctx, 36, 700)
      ctx.fillText(fit(ctx, x.name, IW - 72 - dw - 30), X + 72, ek ? cy + 2 : cy + 13)
      if (ek) {
        ctx.fillStyle = C.muted
        font(ctx, 24, 500)
        ctx.fillText(fit(ctx, ek, IW - 72 - dw - 30), X + 72, cy + 32)
      }
    })
  }, 'Bu hafta için satış yok.')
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
