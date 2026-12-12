/**
 * Gemini çağrısı ve model seçimi. Ayrı dosyada: Node'da test edilebilsin.
 * Sırayla: GEMINI_MODEL → gemini-3.5-flash → gemini-3.5-flash-lite →
 * Google'ın hata mesajında önerdiği model → hesaptaki flash listesi.
 * Kotasız (429), kapalı (404) ya da yalnız Interactions API'yi destekleyen
 * (400) modeller atlanır.
 */
export const GEMINI = 'https://generativelanguage.googleapis.com/v1beta'

const env = (k: string): string | undefined =>
  (globalThis as any).Deno?.env?.get(k) ?? (globalThis as any).process?.env?.[k]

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
  // Standart "gemini-X.Y-flash" adları önce (omni vb. özel aileler sona), sonra
  // kararlı sürümler, sonra preview/lite; aynı grupta yeni sürüm önce
  const rank = (n: string) =>
    (/^gemini-\d/.test(n) ? 0 : 4) + (/exp|preview/.test(n) ? 2 : 0) + (/lite/.test(n) ? 1 : 0)
  return names.sort((a, b) => rank(a) - rank(b) || b.localeCompare(a, 'en', { numeric: true }))
}

/** Google'ın hata mesajını kısaltıp okunur yap (anahtar vb. içermez). */
function googleReason(body: any, status: number) {
  const msg: string = body?.error?.message ?? `HTTP ${status}`
  return msg.replace(/\s+/g, ' ').slice(0, 300)
}

export async function generate(key: string, payload: unknown): Promise<any> {
  // gemini-2.5-flash yeni hesaplara kapandı (Aralık 2026); Google 3.5 ailesini öneriyor
  const preferred = [resolvedModel, env('GEMINI_MODEL'), 'gemini-3.5-flash', 'gemini-3.5-flash-lite']
  const tried: string[] = []
  let queue = preferred.filter((m): m is string => Boolean(m))
  let lastReason = ''
  let listed = false

  while (queue.length && tried.length < 6) {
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
    // Google hata mesajında başka bir model öneriyorsa ("use models/X") sıradaki o olsun
    const suggested = /models\/([a-z0-9.\-]+)/gi
    for (const m of lastReason.matchAll(suggested)) {
      if (!tried.includes(m[1]) && !queue.includes(m[1])) queue.unshift(m[1])
    }
    // Model yok (404), kotası yok/dolu (429) ya da bu yöntemi desteklemiyor
    // ("only supports Interactions API"): sıradaki modele geç
    const skippable =
      res.status === 404 || res.status === 429 || (res.status === 400 && /Interactions API|not supported/i.test(lastReason))
    if (!skippable) throw new Error(`Gemini hatası: ${lastReason}`)
    if (!queue.length && !listed) {
      listed = true
      queue = (await flashModels(key)).filter((m) => !tried.includes(m))
    }
  }
  throw new Error(`Gemini kotası yok ya da dolu (denenen: ${tried.join(', ')}). Google’ın mesajı: ${lastReason}`)
}

