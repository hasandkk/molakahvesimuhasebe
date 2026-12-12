import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { BenimposError, listSales, validateRange } from './benimpos.ts'
import { summarize } from './ozet.ts'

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
const GEMINI = 'https://generativelanguage.googleapis.com/v1beta'
const MAX_TOOL_ROUNDS = 5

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
  return { date: `${g('year')}-${g('month')}-${g('day')}`, time: `${g('hour')}:${g('minute')}:${g('second')}`, weekday }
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
    ],
  },
]

type Ctx = { creds: { branchId: string; apiKey: string; secretKey: string }; db: ReturnType<typeof createClient> }

async function runTool(name: string, args: Record<string, unknown>, ctx: Ctx): Promise<unknown> {
  try {
    if (name === 'satis_ozeti') {
      const range = validateRange({
        startDate: args.baslangic_tarih,
        startTime: args.baslangic_saat,
        endDate: args.bitis_tarih,
        endTime: args.bitis_saat,
      })
      const result = await listSales(ctx.creds, range)
      return { aralik: range, ...summarize(result.sales, { includeSales: Boolean(args.satis_detayi) }) }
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
    return { hata: `Bilinmeyen araç: ${name}` }
  } catch (e) {
    return { hata: e instanceof Error ? e.message : String(e) }
  }
}

/* ------------------------------------------------------------ Gemini */

let resolvedModel: string | null = null

/** Hesapta generateContent destekleyen "flash" modeller, yeniden eskiye. */
async function flashModels(key: string): Promise<string[]> {
  const res = await fetch(`${GEMINI}/models?pageSize=200`, { headers: { 'x-goog-api-key': key } })
  if (!res.ok) return []
  const body = await res.json().catch(() => ({}))
  const names: string[] = (body.models ?? [])
    .filter((m: any) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
    .map((m: any) => String(m.name).replace(/^models\//, ''))
    .filter((n: string) => /flash/.test(n) && !/image|tts|audio|live|embed/.test(n))
  // Kararlı sürümler önce, sonra preview/lite; aynı grupta yeni sürüm önce
  const rank = (n: string) => (/exp|preview/.test(n) ? 2 : 0) + (/lite/.test(n) ? 1 : 0)
  return names.sort((a, b) => rank(a) - rank(b) || b.localeCompare(a, 'en', { numeric: true }))
}

/** Google'ın hata mesajını kısaltıp okunur yap (anahtar vb. içermez). */
function googleReason(body: any, status: number) {
  const msg: string = body?.error?.message ?? `HTTP ${status}`
  return msg.replace(/\s+/g, ' ').slice(0, 300)
}

async function generate(key: string, payload: unknown): Promise<any> {
  const first = resolvedModel ?? Deno.env.get('GEMINI_MODEL') ?? 'gemini-2.5-flash'
  const tried: string[] = []
  let queue = [first]
  let lastReason = ''
  let listed = false

  while (queue.length && tried.length < 5) {
    const model = queue.shift()!
    if (tried.includes(model)) continue
    tried.push(model)
    const res = await fetch(`${GEMINI}/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(payload),
    })
    const body = await res.json().catch(() => ({}))
    if (res.ok) {
      resolvedModel = model
      return body
    }
    lastReason = googleReason(body, res.status)
    console.error(`Gemini ${model} -> ${res.status}: ${lastReason}`)
    if (res.status === 400 && /API key/i.test(lastReason)) throw new Error('Gemini anahtarı geçersiz (GEMINI_API_KEY).')
    if (res.status === 403) throw new Error(`Gemini erişimi reddetti: ${lastReason}`)
    // Model yok (404) ya da bu modelin kotası yok/dolu (429): hesaptaki diğer flash modelleri dene
    if ((res.status === 404 || res.status === 429) && !listed) {
      listed = true
      queue = (await flashModels(key)).filter((m) => !tried.includes(m))
      continue
    }
    if (res.status !== 404 && res.status !== 429) throw new Error(`Gemini hatası: ${lastReason}`)
  }
  throw new Error(`Gemini kotası yok ya da dolu (denenen: ${tried.join(', ')}). Google’ın mesajı: ${lastReason}`)
}

function systemPrompt() {
  const now = istanbulNow()
  return `Sen Mola Kahvesi'nin yönetim asistanısın. Mola Kahvesi'nin birkaç kahve standı var (Kelkit Vadisi, Ziyade Opet, Gökkuşağı Opet, Zümrütevler Opet…); çalışanlar satışları BenimPOS'a giriyor. Sahibiyle Türkçe konuşuyorsun.

Şu an: ${now.date} ${now.weekday}, saat ${now.time.slice(0, 5)} (Türkiye saati). "Bugün", "şu an", "dün", "bu hafta" (pazartesiden başlar) gibi ifadeleri buna göre tarihe çevir. "Şu an" / "şu ana kadar" = bugün 00:00:00'dan şimdiki saate kadar.

Kurallar:
- Rakamları ASLA tahmin etme; her ciro/satış/prim sorusunda satis_ozeti aracını çağır, sadece dönen sayıları kullan.
- Ürün adları BenimPOS'tan büyük harfle gelir ("MOLA KAHVESİ-250G"). Gramaj sorularında çalışanların gramaj_adetleri alanını kullan; paketler orada zaten ayrıştırılmış.
- Çalışan adları BenimPOS'ta büyük harf (DUYGU); vardiya kayıtlarında normal yazılır (Duygu) — aynı kişi say.
- Satış kaydında stand bilgisi yok. Stand sorulursa vardiyalar aracıyla kişinin o saatte hangi standda olduğunu bul ve öyle hesapla; bunu yaptığını kısaca belirt.
- Prim sorularında sahibinin söylediği kuralı veriye uygula, kimin hak ettiğini ve neden hak ettiğini rakamla göster.
- Cevaplar telefonda okunacak: kısa, maddeli, sıralamalarda 1., 2., 3. kullan. Para: 12.450 ₺ biçiminde. Gereksiz giriş cümlesi kurma.
- Veri yoksa ya da araç hata verirse bunu açıkça söyle, uydurma.`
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

  try {
    for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
      const res = await generate(geminiKey, {
        systemInstruction: { parts: [{ text: systemPrompt() }] },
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
