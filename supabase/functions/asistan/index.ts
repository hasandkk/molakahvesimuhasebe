import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { BenimposError, listSales, validateRange } from './benimpos.ts'
import { gramsInName, summarize } from './ozet.ts'
import { generate } from './gemini.ts'
import { adetPuani, ciroPuani, donemEtiketi, ekipSiralamaMetni, ekipSiralamasi, kademeKalanMetni, satisEkibi, type EkipVardiya } from './ekip.ts'
import { kurallarMetni, primHesapla, standGrubu, tabloFor, tabloYokNedeni } from './prim.ts'
import { addDays, hedefler, karsilastir, maas, odemeler, primDefteri, stok, tanimlar, type SatisCek } from './veri.ts'
import { haftaninOdulleri, odullerMetni } from './odul.ts'

/**
 * Mola asistanı — Gemini ile sohbet, veriyi araçlarla çeker.
 *
 *  - Yalnız giriş yapmış kullanıcı çağırabilir.
 *  - Gizli ayarlar: GEMINI_API_KEY, BENIMPOS_API_KEY, BENIMPOS_SECRET_KEY
 *    (isteğe bağlı GEMINI_MODEL, BENIMPOS_BRANCH_ID).
 *  - Gemini rakam uydurmasın diye sayma/toplama kodda (ozet.ts) yapılır;
 *    model araçları çağırır, gelen sonucu anlatır.
 *  - BenimPOS'a yalnız okuma (satış listesi) isteği gider.
 */

const DEFAULT_BRANCH_ID = 'U267018323'
const MAX_TOOL_ROUNDS = 6

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

/* ------------------------------------------------------------ Saat */

function istanbulNow() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    weekday: 'long',
  }).formatToParts(new Date())
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  const weekday = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', weekday: 'long' }).format(new Date())
  const long = new Intl.DateTimeFormat('tr-TR', {
    timeZone: 'Europe/Istanbul',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date())
  const longTr = `${long} ${weekday.charAt(0).toLocaleUpperCase('tr')}${weekday.slice(1)}`
  return { date: `${g('year')}-${g('month')}-${g('day')}`, time: `${g('hour')}:${g('minute')}:${g('second')}`, weekday, longTr }
}

/* ------------------------------------------------------------ Araçlar */

const TOOLS = [
  {
    functionDeclarations: [
      {
        name: 'satis_ozeti',
        description:
          "BenimPOS'tan verilen tarih-saat aralığındaki satışları çeker ve özetler: toplam ciro, satış sayısı, çalışan bazında ciro/satış/ürün adedi ve gramaj adetleri (paketler ayrıştırılmış: '500G + 250G' bir 500g + bir 250g sayılır), ürün bazında adet ve kimin kaç tane sattığı, günlük ve saatlik ciro. İptal edilen satışlar hariçtir. Ciro, sıralama, prim, kim ne sattı gibi her soruda kullan.",
        parameters: {
          type: 'object',
          properties: {
            baslangic_tarih: { type: 'string', description: 'YYYY-MM-DD' },
            baslangic_saat: { type: 'string', description: 'HH:MM:SS, gün başı için 00:00:00' },
            bitis_tarih: { type: 'string', description: 'YYYY-MM-DD' },
            bitis_saat: { type: 'string', description: 'HH:MM:SS, gün sonu için 23:59:59' },
            satis_detayi: {
              type: 'boolean',
              description: 'true ise tek tek satışlar da döner (saat, çalışan, tutar, ürünler). Sadece tek tek satış sorulduğunda kullan.',
            },
          },
          required: ['baslangic_tarih', 'baslangic_saat', 'bitis_tarih', 'bitis_saat'],
        },
      },
      {
        name: 'vardiyalar',
        description:
          'Verilen tarih aralığında kim hangi standda hangi saatlerde vardiyadaydı. Bir çalışanın hangi standda sattığını bulmak ya da stand bazında ciro hesaplamak için kullan.',
        parameters: {
          type: 'object',
          properties: {
            baslangic_tarih: { type: 'string', description: 'YYYY-MM-DD' },
            bitis_tarih: { type: 'string', description: 'YYYY-MM-DD' },
          },
          required: ['baslangic_tarih', 'bitis_tarih'],
        },
      },
      {
        name: 'maas',
        description:
          "Maaş ekranındaki hesap: kişi kişi çalıştığı gün, yevmiye, prim (kademe primleri dahil, maaşa eklenmiş olanlar), avans, ödenecek tutar ve devreden avans; prim ve avansların tek tek dökümü. Tarih verilmezse sıradaki haftalık ödemenin dönemi (ödeme gününden önceki 7 gün) alınır. 'Bu hafta kime ne ödeyeceğim', 'Duygu'nun maaşı', 'avansı var mı', 'kim kaç prim aldı (maaşa eklenen)' sorularında kullan.",
        parameters: {
          type: 'object',
          properties: {
            odeme_tarihi: { type: 'string', description: 'YYYY-MM-DD, haftalık ödeme günü. Geçen haftanın ödemesi için ödeme gününün 7 gün öncesi.' },
            baslangic_tarih: { type: 'string', description: 'YYYY-MM-DD; serbest aralık için (verilirse odeme_tarihi yok sayılır)' },
            bitis_tarih: { type: 'string', description: 'YYYY-MM-DD' },
          },
        },
      },
      {
        name: 'odemeler',
        description:
          'Harcamalar/ödemeler: kira, maaş, fatura, vergi, malzeme vb. Dönemdeki ödenen ve bekleyen ödemeler, gecikmiş ödemeler, kategori toplamları ve düzenli ödeme takvimi. Tarih verilmezse bu ay. "Ne harcadım", "hangi ödemeler gecikti", "bu ay kira" gibi sorularda kullan.',
        parameters: { type: 'object', properties: { baslangic_tarih: { type: 'string', description: 'YYYY-MM-DD' }, bitis_tarih: { type: 'string', description: 'YYYY-MM-DD' } } },
      },
      {
        name: 'prim_defteri',
        description:
          'Sahibinin günlük tuttuğu prim defteri: o gün konan primler (ör. en çok 250 gr satan), tutarı, kazananı (serbest yazı) ve notu. Tarih verilmezse son 7 gün. "Bu hafta prim defterinde kim ne kazandı" gibi sorularda kullan.',
        parameters: { type: 'object', properties: { baslangic_tarih: { type: 'string', description: 'YYYY-MM-DD' }, bitis_tarih: { type: 'string', description: 'YYYY-MM-DD' } } },
      },
      {
        name: 'hedefler',
        description: 'Ciro ekranındaki günlük stand hedefleri ve o gün gerçekleşen ciro, yüzde ve kalan tutar. Tarih verilmezse bugün.',
        parameters: { type: 'object', properties: { tarih: { type: 'string', description: 'YYYY-MM-DD' } } },
      },
      {
        name: 'karsilastir',
        description:
          'İki dönemin cirosunu kıyaslar (A ile B): toplam, stand stand ciro, günlük ciro, haftanın günlerine göre ortalama ve yüzde değişim. "Bu hafta geçen haftaya göre", "bu ay geçen aya göre", "hangi gün en iyi" sorularında kullan. Her dönem en fazla 62 gün.',
        parameters: {
          type: 'object',
          properties: {
            a_baslangic: { type: 'string', description: 'YYYY-MM-DD (yeni dönem)' },
            a_bitis: { type: 'string', description: 'YYYY-MM-DD' },
            b_baslangic: { type: 'string', description: 'YYYY-MM-DD (kıyaslanan eski dönem)' },
            b_bitis: { type: 'string', description: 'YYYY-MM-DD' },
          },
          required: ['a_baslangic', 'a_bitis', 'b_baslangic', 'b_bitis'],
        },
      },
      {
        name: 'stok',
        description:
          'Uygulamadaki stok durumu, stand stand ve ürün ürün: son sayım, gelen/giden transfer, satılan, kalan; o gün sayım yapıldıysa fark. Tarih verilmezse bugün.',
        parameters: {
          type: 'object',
          properties: {
            tarih: { type: 'string', description: 'YYYY-MM-DD' },
            stand: { type: 'string', description: 'İsteğe bağlı; stand adının bir parçası (ör. Kelkit)' },
          },
        },
      },
      {
        name: 'haftanin_yildizlari',
        description:
          'Haftanın yıldızları: haftanın yıldızı, haftanın vardiyası, en çok yükselen (geçen haftaya göre), kademe ustası, 250 gr / 500 gr / 1 kg şampiyonu, kıl payı; her biri gerekçesiyle. Analiz ekranındaki kartla aynı. Hafta pazartesiden başlar; verilmezse bu hafta (bugün şu ana kadar).',
        parameters: {
          type: 'object',
          properties: { hafta_baslangic: { type: 'string', description: 'YYYY-MM-DD, o haftanın pazartesisi (geçen hafta için bu pazartesiden 7 gün önce)' } },
        },
      },
      {
        name: 'tanimlar',
        description:
          'Çalışan listesi (aktif mi, ana standı, ücret türü, yevmiyesi), standlar, ürünler ve fiyatları, maaş kuralı. Kim çalışıyor, fiyat ne gibi sorularda kullan.',
        parameters: { type: 'object', properties: {} },
      },
    ],
  },
]

type Ctx = { creds: { branchId: string; apiKey: string; secretKey: string }; db: ReturnType<typeof createClient> }

/** Aralıktaki vardiyalar (gece yarısını geçenler için bir gün öncesiyle) */
async function shiftsFor(ctx: Ctx, from: string, to: string): Promise<EkipVardiya[]> {
  const d = new Date(`${from}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - 1)
  const { data, error } = await ctx.db
    .from('shift_assignments')
    .select('work_date, kind, start_time, end_time, employees(full_name), stands(name)')
    .gte('work_date', d.toISOString().slice(0, 10))
    .lte('work_date', to)
    .limit(1000)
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

/**
 * Her gün, her vardiya ekibinin cirosu ve kademe primi. Satış vardiyanın
 * başladığı güne yazılır (gece yarısını geçen vardiya bölünmez).
 */
function kademePrimleri(
  sales: Parameters<typeof ekipSiralamasi>[0],
  shifts: EkipVardiya[],
  range: { startDate: string; endDate: string },
  simdi: { date: string; time: string },
) {
  const active = shifts.filter((v) => v.kind === 'vardiya' && v.start && v.end)
  const rows = new Map<string, { tarih: string; names: string[]; stand: string | null; ciro: number }>()
  for (const s of sales) {
    if (s.cancelled) continue
    const e = satisEkibi(s, active)
    if (e.vardiyaGunu < range.startDate || e.vardiyaGunu > range.endDate) continue
    const k = `${e.vardiyaGunu}|${e.stand ?? '-'}|${e.names.join('+')}`
    const row = rows.get(k) ?? { tarih: e.vardiyaGunu, names: e.names, stand: e.stand, ciro: 0 }
    row.ciro += s.amount
    rows.set(k, row)
  }
  return [...rows.values()]
    .sort((a, b) => a.tarih.localeCompare(b.tarih) || b.ciro - a.ciro)
    .slice(0, 400)
    .map((r) => {
      const t = tabloFor(r.names.length, r.stand, r.tarih)
      const p = t ? primHesapla(r.ciro, t) : null
      return {
        tarih: r.tarih,
        ekip: r.names.join(' + '),
        kisi_sayisi: r.names.length,
        stand: r.stand,
        ciro: Math.round(r.ciro),
        gun_bitmedi: r.tarih === simdi.date,
        prim_grubu: standGrubu(r.stand),
        kademe: p ? p.ad : null,
        kisi_basi_prim: p ? p.primKisi : null,
        sonraki_kademe: p ? { ad: p.sonraki.ad, ciro_esigi: p.sonraki.esik, kisi_basi_prim: p.sonraki.prim, kalan_ciro: Math.round(p.sonraki.kalan) } : null,
        not: t ? null : tabloYokNedeni(r.names.length),
      }
    })
}

/**
 * Ekip (vardiya) bazında ciro ve gramaj adetleri, sıralama puanlarıyla.
 * Tek kişilik ekipte sıralama puanı ciro ×1,5, adet ×1,4 (rakam değişmez).
 */
function ekipAdetleri(sales: Parameters<typeof ekipSiralamasi>[0] & { lines?: { name: string; quantity: number }[] }[], shifts: EkipVardiya[]) {
  const active = shifts.filter((v) => v.kind === 'vardiya' && v.start && v.end)
  const m = new Map<string, { ekip: string; kisi_sayisi: number; ciro: number; gramaj_adetleri: Record<string, number> }>()
  for (const s of sales as any[]) {
    if (s.cancelled) continue
    const e = satisEkibi(s, active)
    const k = e.names.join(' + ')
    const row = m.get(k) ?? { ekip: k, kisi_sayisi: e.names.length, ciro: 0, gramaj_adetleri: {} }
    row.ciro += s.amount
    for (const l of s.lines ?? []) {
      for (const g of gramsInName(l.name)) {
        const lab = g >= 1000 && g % 1000 === 0 ? `${g / 1000}kg` : `${g}g`
        row.gramaj_adetleri[lab] = (row.gramaj_adetleri[lab] ?? 0) + l.quantity
      }
    }
    m.set(k, row)
  }
  return [...m.values()]
    .map((r) => ({
      ...r,
      ciro: Math.round(r.ciro),
      ciro_siralama_puani: Math.round(ciroPuani(r.ciro, r.kisi_sayisi)),
      adet_siralama_puanlari: Object.fromEntries(Object.entries(r.gramaj_adetleri).map(([g, n]) => [g, Math.round(adetPuani(n, r.kisi_sayisi) * 10) / 10])),
    }))
    .sort((a, b) => b.ciro_siralama_puani - a.ciro_siralama_puani)
}

/** Sahibinin önceki düzeltmeleri (beğenmediği cevaplar) — asistan bunlardan öğrenir */
async function duzeltmeler(db: Ctx['db']): Promise<string> {
  const { data } = await db
    .from('asistan_geri_bildirim')
    .select('soru, cevap, begendi, duzeltme')
    .eq('begendi', false)
    .order('created_at', { ascending: false })
    .limit(15)
  const list = (data ?? []).filter((r: Record<string, any>) => r.soru)
  if (!list.length) return ''
  return (
    '\n\nSAHİBİNİN ÖNCEKİ DÜZELTMELERİ — bu tür sorularda aynı hatayı yapma:\n' +
    list
      .map(
        (r: Record<string, any>) =>
          `- Soru: "${String(r.soru).slice(0, 200)}" | Beğenmediği cevabın başı: "${String(r.cevap).replace(/\s+/g, ' ').slice(0, 160)}"${r.duzeltme ? ` | Doğrusu: "${String(r.duzeltme).slice(0, 300)}"` : ''}`,
      )
      .join('\n')
  )
}

async function runTool(name: string, args: Record<string, unknown>, ctx: Ctx): Promise<unknown> {
  try {
    if (name === 'satis_ozeti') {
      const range = validateRange({
        startDate: args.baslangic_tarih,
        startTime: args.baslangic_saat,
        endDate: args.bitis_tarih,
        endTime: args.bitis_saat,
      })
      const [result, vardiyalar] = await Promise.all([listSales(ctx.creds, range), shiftsFor(ctx, range.startDate, range.endDate)])
      const now = istanbulNow()
      const simdi = { date: now.date, time: now.time }
      const ekipler = ekipSiralamasi(result.sales, vardiyalar, range, simdi)
      return {
        aralik: range,
        // Hazır metin: vardiya ekipleri birlikte, satışı olmayan vardiyalar 0 ₺
        ciro_siralamasi_metni: ekipSiralamaMetni(ekipler, donemEtiketi(range, simdi)),
        // Yalnız bugün ve gün başından itibaren: şu an vardiyadakilerin prim basamağına kalanı
        ...(range.startDate === now.date && range.endDate === now.date && range.startTime === '00:00:00'
          ? {
              kademe_kalan_metni: kademeKalanMetni(ekipler, donemEtiketi(range, simdi), (ciro, kisi, stand) => {
                const t = tabloFor(kisi, stand, now.date)
                return t ? primHesapla(ciro, t) : null
              }),
            }
          : {}),
        kademe_primleri: kademePrimleri(result.sales, vardiyalar, range, simdi),
        ekipler: ekipAdetleri(result.sales, vardiyalar),
        ...summarize(result.sales, { includeSales: Boolean(args.satis_detayi) }),
      }
    }
    if (name === 'vardiyalar') {
      const from = String(args.baslangic_tarih ?? '')
      const to = String(args.bitis_tarih ?? from)
      const { data, error } = await ctx.db
        .from('shift_assignments')
        .select('work_date, kind, start_time, end_time, employees(full_name), stands(name)')
        .gte('work_date', from)
        .lte('work_date', to)
        .order('work_date')
        .limit(500)
      if (error) return { hata: error.message }
      return (data ?? []).map((r: Record<string, any>) => ({
        tarih: r.work_date,
        calisan: r.employees?.full_name,
        stand: r.stands?.name,
        tur: r.kind,
        saat: r.start_time ? `${String(r.start_time).slice(0, 5)}–${String(r.end_time ?? '').slice(0, 5)}` : 'eğitim',
      }))
    }
    const now = istanbulNow()
    const satis: SatisCek = async (from, to) => {
      const range = validateRange({
        startDate: from,
        startTime: '00:00:00',
        endDate: to >= now.date ? now.date : to,
        endTime: to >= now.date ? now.time : '23:59:59',
      })
      return (await listSales(ctx.creds, range)).sales
    }
    if (name === 'maas') return await maas(ctx.db, args, now.date)
    if (name === 'odemeler') return await odemeler(ctx.db, args, now.date)
    if (name === 'prim_defteri') return await primDefteri(ctx.db, args, now.date)
    if (name === 'hedefler') return await hedefler(ctx.db, args, now.date, now.time, satis)
    if (name === 'karsilastir') return await karsilastir(ctx.db, args, now.date, now.time, satis)
    if (name === 'stok') return await stok(ctx.db, args, now.date)
    if (name === 'tanimlar') return await tanimlar(ctx.db)
    if (name === 'haftanin_yildizlari') {
      const gun = new Date(`${now.date}T12:00:00Z`).getUTCDay()
      const buPzt = addDays(now.date, -((gun + 6) % 7))
      const bas = typeof args.hafta_baslangic === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.hafta_baslangic) ? args.hafta_baslangic : buPzt
      const bit = addDays(bas, 6) < now.date ? addDays(bas, 6) : now.date
      const oncekiBas = addDays(bas, -7)
      const [sales, shifts] = await Promise.all([satis(oncekiBas, bit), shiftsFor(ctx, oncekiBas, bit)])
      const active = shifts.filter((v) => v.kind === 'vardiya' && v.start && v.end)
      const rows = (sales as any[])
        .filter((s) => !s.cancelled)
        .map((s) => {
          const e = satisEkibi(s, active)
          return { date: s.date, time: s.time, amount: s.amount, stand: e.stand ?? 'Stand belirsiz', names: e.names, lines: s.lines ?? [] }
        })
      const buHafta = bas === buPzt
      const d = { from: bas, to: bit }
      // Bu haftaysa geçen haftanın aynı saatine kadar kıyaslanır
      const onceki = buHafta ? { from: oncekiBas, to: addDays(bit, -7), untilTime: now.time } : { from: oncekiBas, to: addDays(bas, -1) }
      const oduller = haftaninOdulleri(rows, shifts, d, onceki, now.date)
      const fmt = (x: string) => new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${x}T12:00:00Z`))
      const donem = `${fmt(bas)}–${fmt(addDays(bas, 6))}${buHafta ? `, ${now.time.slice(0, 5)} itibarıyla` : ''}`
      return { donem, oduller, haftanin_yildizlari_metni: odullerMetni(oduller, donem) }
    }
    return { hata: `Bilinmeyen araç: ${name}` }
  } catch (e) {
    return { hata: e instanceof Error ? e.message : String(e) }
  }
}

/* ------------------------------------------------------------ Gemini */

function systemPrompt(ekler = '') {
  const now = istanbulNow()
  return `Sen Mola Kahvesi'nin yönetim asistanısın. Mola Kahvesi'nin birkaç kahve standı var (Kelkit Vadisi, Ziyade Opet, Gökkuşağı Opet, Zümrütevler Opet…); çalışanlar satışları BenimPOS'a giriyor. Sahibiyle Türkçe konuşuyorsun.

Şu an: ${now.date} (${now.longTr}), saat ${now.time.slice(0, 5)} (Türkiye saati). "Bugün", "şu an", "dün", "bu hafta" (pazartesiden başlar) gibi ifadeleri buna göre tarihe çevir. "Şu an" / "şu ana kadar" = bugün 00:00:00'dan şimdiki saate kadar.

Kurallar:
- Rakamları ASLA tahmin etme; her soruda ilgili aracı çağır, sadece dönen sayıları kullan. Uygulamadaki her veriye araçlarla ulaşabilirsin; "bilmiyorum" demeden önce uygun aracı çağır, sahibine verisi uygulamada olan bir şeyi sorma.
- Hangi araç: ciro, satış, kim ne sattı, ciro sıralaması, kademe primi → satis_ozeti. Maaş, ödenecek, avans, maaşa eklenmiş primler → maas. Kira, fatura, harcama, gecikmiş ödeme → odemeler. Günlük el ile yazılan primler ve kazananları → prim_defteri. Hedefe ne kaldı → hedefler. Geçen haftaya/aya göre, en iyi gün → karsilastir. Stokta ne kaldı → stok. Çalışan listesi, yevmiye, ürün fiyatları → tanimlar. Kim hangi standda → vardiyalar. Gerekirse birden çok aracı birlikte kullan.
- Maaş ve ödemelerde de para biçimi 12.450 ₺; maaş sorusunda dönemi ve ödeme gününü belirt.
- Ürün adları BenimPOS'tan büyük harfle gelir ("MOLA KAHVESİ-250G"). Gramaj sorularında ekipler (vardiya ekibi) alanındaki gramaj_adetleri'ni kullan; paketler orada zaten ayrıştırılmış.
- Çalışan adları BenimPOS'ta büyük harf (DUYGU); vardiya kayıtlarında normal yazılır (Duygu) — aynı kişi say.
- Satış kaydında stand bilgisi yok. Stand sorulursa vardiyalar aracıyla kişinin o saatte hangi standda olduğunu bul ve öyle hesapla; bunu yaptığını kısaca belirt.
- Prim sorularında sahibinin söylediği kuralı veriye uygula, kimin hak ettiğini ve neden hak ettiğini rakamla göster.
- Cevaplar telefonda okunacak: kısa, maddeli, sıralamalarda 1., 2., 3. kullan (ciro sıralamasının tam biçimi aşağıda). Para: 12.450 ₺ biçiminde. Gereksiz giriş cümlesi kurma.
- Veri yoksa ya da araç hata verirse bunu açıkça söyle, uydurma.
- Hiçbir cevapta emoji kullanma.
- Çalışan adlarını her zaman baş harfi büyük yaz (DUYGU → Duygu, ŞEVVAL → Şevval).

CİRO SIRALAMASI — "ciro sıralaması", "kim ne kadar sattı", "sıralama" gibi isteklerde satis_ozeti aracını çağır ve dönen ciro_siralamasi_metni alanını HİÇ DEĞİŞTİRMEDEN, tek başına cevap olarak ver. Sahibi bunu kopyalayıp WhatsApp grubuna yapıştırıyor; uygulamadaki Ciro ekranının "Kopyala" düğmesi de aynı metni üretir. Bu metinde:
- Standda birlikte çalışanlar aynı satırda ("Melek + Şevval Akyıldız"), çünkü satışı çoğu zaman tek kişi giriyor; satış, o saatte standda vardiyada olan herkese yazılmış.
- Vardiyası başlamış ama henüz satışı olmayanlar 0 ₺ ile listelenmiş.
- Toplam ciro satırı bilerek yok; toplam ekleme.
Metindeki ☕ işareti o kişinin/ekibin vardiyasının bittiğini gösterir; olduğu gibi bırak. Bunun dışında metne yıldız, emoji, açıklama ekleme; satır silme ya da birleştirme. Kullanıcı ayrıca bir şey sorduysa (ör. prim), metinden sonra boş satır bırakıp kısa ekle.

SIRALAMA VE ÖDÜL KURALI (sahibinin isteği): Kişileri/ekipleri sıralarken ya da "en çok satan" ödülünü belirlerken vardiya ekibini birim al. Tek kişilik vardiyanın cirosu sıralamada 1,5 ile, adet ödüllerinde (en çok 250 g, 1 kg satan gibi) adedi 1,4 ile çarpılarak kıyaslanır; ama cevapta GERÇEK rakamları yaz, çarpılmış puanı yazma. Bunun için satis_ozeti aracının ekipler alanını kullan (ciro_siralama_puani ve adet_siralama_puanlari hazır); ciro_siralamasi_metni zaten bu kuralla sıralı. Örnek: tek kişi 1.000 ₺, iki kişi 1.300 ₺ ise tek kişi önde (1.000 × 1,5 = 1.500).

KADEME PRİMİ SİSTEMİ (sahibinin uyguladığı prim; maaşa eklenir):
${kurallarMetni()}
- Basamaklar toplanmaz; ulaşılan en yüksek basamağın primi verilir. Prim vardiya ekibinin o günkü cirosuna göre hesaplanır.
- İki kişilik vardiyada prim KİŞİ BAŞIDIR (ikisi de aynı tutarı alır).
- Tablo, çalışılan standın grubuna (A / B) ve kişi sayısına göre değişir; kademe_primleri alanı doğru tabloyu gün, stand ve kişi sayısına göre zaten seçer (prim_grubu alanında grup yazar). Prim tablosu sorulursa ilgili grubun tablosunu yaz.
- 3 ve üstü kişilik vardiya ve grubu belli olmayan stand için tablo yok; öyle bir durumda bunu belirt.
- "Kim prim aldı / kaçıncı kademede / kademeye ne kaldı" sorularında satis_ozeti aracının kademe_primleri alanını kullan; kendin hesaplama. gun_bitmedi true ise "şu an itibarıyla" de.
- KADEME DURUMU METNİ: "kademeye ne kaldı", "prim basamağına kalan", "kademe durumu", "kim ne kadar daha satmalı" gibi BUGÜNE ait isteklerde satis_ozeti aracını bugün 00:00:00'dan şu ana kadar çağır ve dönen kademe_kalan_metni alanını HİÇ DEĞİŞTİRMEDEN, tek başına cevap olarak ver (sahibi bunu da WhatsApp grubuna yapıştırıyor; Ciro ekranındaki "Prim basamağına kalan" kartıyla aynı metin). Bu metinde yalnız şu an vardiyada olanlar var; vardiyası bitenler ve başlamayanlar bilerek yok, ekleme. Geçmiş bir gün sorulursa bu metin yoktur; kademe_primleri alanından kısa cevap ver.
- HAFTANIN YILDIZLARI: "haftanın yıldızları", "haftanın en iyileri", "bu hafta kim öne çıktı" gibi isteklerde haftanin_yildizlari aracını çağır ve dönen haftanin_yildizlari_metni alanını HİÇ DEĞİŞTİRMEDEN, tek başına cevap olarak ver (sahibi bunu WhatsApp grubuna yapıştırıyor; Analiz ekranındaki kartla aynı). Toplam ciro ekleme.
- Prim önerisi istenirse bu sistemi tekrar önerme; onu tamamlayan, veriden gerekçeli öneriler ver.${ekler}`
}

/* ------------------------------------------------------------ Sunucu */

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Yalnız POST' }, 405)

  const authHeader = req.headers.get('Authorization') ?? ''
  const token = authHeader.replace(/^Bearer\s+/i, '')
  // Kullanıcının kendi oturumuyla: veritabanı okumaları RLS'ye tabi
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } },
  })
  const { data: userData, error: userError } = await db.auth.getUser(token)
  if (userError || !userData?.user) return json({ error: 'Giriş yapmalısın.' }, 401)

  const geminiKey = Deno.env.get('GEMINI_API_KEY')
  const apiKey = Deno.env.get('BENIMPOS_API_KEY')
  const secretKey = Deno.env.get('BENIMPOS_SECRET_KEY')
  if (!geminiKey) return json({ error: 'Gemini anahtarı girilmemiş (GEMINI_API_KEY).', code: 'NO_GEMINI' }, 503)
  if (!apiKey || !secretKey) return json({ error: 'BenimPOS anahtarları girilmemiş.', code: 'NO_KEYS' }, 503)

  const body = await req.json().catch(() => ({}))
  const history: { role: 'user' | 'model'; text: string }[] = Array.isArray(body.messages) ? body.messages : []
  const contents: any[] = history
    .slice(-12)
    .filter((m) => (m.role === 'user' || m.role === 'model') && typeof m.text === 'string' && m.text.trim())
    .map((m) => ({ role: m.role, parts: [{ text: m.text.slice(0, 2000) }] }))
  if (!contents.length || contents[contents.length - 1].role !== 'user') return json({ error: 'Soru boş.' }, 400)

  const ctx: Ctx = { creds: { branchId: Deno.env.get('BENIMPOS_BRANCH_ID') || DEFAULT_BRANCH_ID, apiKey, secretKey }, db }
  const used: string[] = []
  const ogrenilen = await duzeltmeler(db).catch(() => '')

  try {
    for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
      const res = await generate(geminiKey, {
        systemInstruction: { parts: [{ text: systemPrompt(ogrenilen) }] },
        contents,
        tools: TOOLS,
        generationConfig: { temperature: 0.2 },
      })
      const content = res?.candidates?.[0]?.content
      const parts: any[] = content?.parts ?? []
      const calls = parts.filter((p) => p.functionCall)
      if (!calls.length || round === MAX_TOOL_ROUNDS) {
        const text = parts
          .filter((p) => typeof p.text === 'string' && !p.thought)
          .map((p) => p.text)
          .join('')
          .trim()
        return json({ text: text || 'Bir cevap oluşturamadım, soruyu biraz farklı sorar mısın?', araclar: used })
      }
      // Modelin cevabını (düşünce imzalarıyla birlikte) aynen geri ekle, sonra araç sonuçlarını ver
      contents.push(content)
      const responses = []
      for (const p of calls) {
        const { name, args, id } = p.functionCall
        used.push(name)
        const result = await runTool(name, args ?? {}, ctx)
        responses.push({ functionResponse: { ...(id ? { id } : {}), name, response: { sonuc: result } } })
      }
      contents.push({ role: 'user', parts: responses })
    }
    return json({ error: 'Cevap oluşturulamadı.' }, 500)
  } catch (e) {
    if (e instanceof BenimposError) return json({ error: e.message }, e.status)
    console.error(e)
    return json({ error: e instanceof Error ? e.message : 'Beklenmeyen hata.' }, 502)
  }
})
