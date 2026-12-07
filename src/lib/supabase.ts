import { createClient } from '@supabase/supabase-js'

const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined) || ''
const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) || ''

/**
 * Bağlantı ayarı neden kullanılamıyor? Boşsa sorun yok demektir.
 * Supabase istemcisi geçersiz adreste hata fırlatıyor; bu kontrol olmadan
 * bütün sayfa bomboş kalıyordu. Artık ekranda sebebi yazıyor.
 */
function configProblem(): string {
  if (!url && !anonKey) return 'Supabase adresi ve anahtarı tanımlı değil.'
  if (!url) return 'Supabase adresi (VITE_SUPABASE_URL) tanımlı değil.'
  if (!anonKey) return 'Supabase anon anahtarı (VITE_SUPABASE_ANON_KEY) tanımlı değil.'
  try {
    const u = new URL(url)
    if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error()
  } catch {
    return `Supabase adresi geçersiz: “${url}”. https://xxxx.supabase.co biçiminde olmalı.`
  }
  return ''
}

export const supabaseProblem = configProblem()
export const supabaseConfigured = supabaseProblem === ''

if (!supabaseConfigured) console.warn(supabaseProblem)

export const supabase = createClient(
  supabaseConfigured ? url : 'http://localhost',
  supabaseConfigured ? anonKey : 'anon',
  { auth: { persistSession: true, autoRefreshToken: true } },
)
