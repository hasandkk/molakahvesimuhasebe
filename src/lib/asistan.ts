import { supabase } from './supabase'

/** Asistan fonksiyonuna sohbet gönderir, cevabın metnini döner. */
export type AsistanMesaj = { role: 'user' | 'model'; text: string }

export async function ask(messages: AsistanMesaj[]): Promise<string> {
  const { data, error } = await supabase.functions.invoke('asistan', { body: { messages } })
  if (error) {
    const ctx = (error as { context?: Response }).context
    let message = 'Asistana ulaşılamadı.'
    if (ctx && typeof ctx.json === 'function') {
      try {
        const body = await ctx.json()
        if (body?.error) message = body.error
      } catch {
        /* gövde yok */
      }
    }
    throw new Error(message)
  }
  return (data as { text: string }).text
}

/** Cevaba beğen / beğenme (ve isteğe bağlı düzeltme) kaydı; asistan sonraki sorularda kullanır */
export async function geriBildirim(soru: string, cevap: string, begendi: boolean, duzeltme: string | null) {
  const { error } = await supabase
    .from('asistan_geri_bildirim')
    .insert({ soru: soru.slice(0, 2000), cevap: cevap.slice(0, 4000), begendi, duzeltme: duzeltme?.slice(0, 1000) || null })
  if (error) throw new Error(error.message)
}
