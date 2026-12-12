import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { BenimposError, listSales, validateRange } from './core.ts'

/**
 * Uygulamanın BenimPOS'a açılan tek kapısı.
 *  - Sadece giriş yapmış kullanıcı çağırabilir (anon anahtarı yetmez).
 *  - Anahtarlar Supabase Edge Function gizli ayarlarında:
 *      BENIMPOS_API_KEY, BENIMPOS_SECRET_KEY (zorunlu)
 *      BENIMPOS_BRANCH_ID (yoksa aşağıdaki mağaza kodu)
 *    Tarayıcıya hiç gitmez (BenimPOS da bunu şart koşuyor).
 *  - Yalnız satış listesi okunur.
 */
const DEFAULT_BRANCH_ID = 'U267018323'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Yalnız POST' }, 405)

  // Giriş yapmış kullanıcı mı? (anon anahtarı da geçerli bir JWT; onu reddet)
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!)
  const { data: userData, error: userError } = await supabase.auth.getUser(token)
  if (userError || !userData?.user) return json({ error: 'Giriş yapmalısın.' }, 401)

  const apiKey = Deno.env.get('BENIMPOS_API_KEY')
  const secretKey = Deno.env.get('BENIMPOS_SECRET_KEY')
  const branchId = Deno.env.get('BENIMPOS_BRANCH_ID') || DEFAULT_BRANCH_ID
  if (!apiKey || !secretKey) {
    return json({ error: 'BenimPOS anahtarları girilmemiş (Supabase → Edge Functions → Secrets).', code: 'NO_KEYS' }, 503)
  }

  try {
    const body = await req.json().catch(() => ({}))
    const range = validateRange(body)
    const result = await listSales({ branchId, apiKey, secretKey }, range)
    return json(result)
  } catch (e) {
    if (e instanceof BenimposError) return json({ error: e.message }, e.status)
    console.error(e)
    return json({ error: 'Beklenmeyen hata.' }, 500)
  }
})
