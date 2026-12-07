import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/**
 * Supabase bağlantı bilgisi iki yoldan gelebilir:
 *  - elle girilen VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY
 *  - Vercel'in Supabase entegrasyonu: NEXT_PUBLIC_SUPABASE_URL,
 *    NEXT_PUBLIC_SUPABASE_ANON_KEY (ve SUPABASE_URL / SUPABASE_ANON_KEY)
 *
 * Vite tarayıcıya yalnızca VITE_ ile başlayanları verir; entegrasyonun
 * isimleri bu yüzden okunmuyordu ve uygulama "bağlantı yapılandırılmamış"
 * diyordu. Burada sadece bu herkese açık değerler TEK TEK seçiliyor.
 * Entegrasyonun eklediği gizli değerler (SUPABASE_SERVICE_ROLE_KEY,
 * SUPABASE_JWT_SECRET, POSTGRES_*) bilerek dışarıda: tarayıcı paketine
 * asla girmemeli. Bu yüzden envPrefix genişletilmedi.
 */
/** Panele yapıştırırken araya giren tırnak ve boşlukları at. */
function clean(value: string | undefined) {
  return (value ?? '').trim().replace(/^['"`]+|['"`]+$/g, '').trim()
}

/**
 * Adres elle girilirken sık yapılan hataları düzelt: başında https://
 * yok, sonunda / ya da /rest/v1 var, ya da sadece proje kimliği yazılmış.
 * Supabase istemcisi geçersiz adreste hata fırlatıyor ve sayfa bomboş
 * kalıyordu.
 */
function normalizeUrl(value: string) {
  let url = clean(value)
  if (!url) return ''
  if (/^[a-z0-9]{20}$/.test(url)) url = `${url}.supabase.co`
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`
  return url.replace(/\/+(rest|auth)\/v1\/?$/i, '').replace(/\/+$/, '')
}

/**
 * Varsayılan bağlantı: Mola Kahvesi'nin Supabase projesi.
 * Bu iki değer GİZLİ DEĞİL — her durumda tarayıcıya gönderilen pakete
 * gömülüyor; veriyi RLS (sadece giriş yapmış kullanıcı) koruyor.
 * Vercel'deki ortam değişkenleri derlemeye ulaşmadığında uygulama
 * açılmıyordu; artık değişken yoksa bunlar kullanılıyor, varsa değişken
 * geçerli (başka bir projeye geçmek için Vercel'de VITE_ değerlerini gir).
 */
const DEFAULT_SUPABASE_URL = 'https://stzoqfieauumhqdyytmz.supabase.co'
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InN0em9xZmllYXV1bWhxZHl5dG16Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY2NzA2MzksImV4cCI6MjExMjI0NjYzOX0.R79bYoqRC5Vk7qeJR0pKgqGTRt9c-LBtL3d13WyWLUg'

function supabaseEnv(mode: string) {
  const env = loadEnv(mode, process.cwd(), '')
  const pick = (...names: string[]) => names.map((n) => clean(env[n])).find((v) => v) ?? ''
  return {
    url: normalizeUrl(pick('VITE_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_URL')) || DEFAULT_SUPABASE_URL,
    anonKey: pick(
      'VITE_SUPABASE_ANON_KEY',
      'NEXT_PUBLIC_SUPABASE_ANON_KEY',
      'SUPABASE_ANON_KEY',
      'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
      'SUPABASE_PUBLISHABLE_KEY',
    ) || DEFAULT_SUPABASE_ANON_KEY,
  }
}

export default defineConfig(({ mode }) => {
  const { url, anonKey } = supabaseEnv(mode)
  return {
    plugins: [react(), tailwindcss()],
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(url),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(anonKey),
    },
    server: { port: 5173, host: true },
    build: {
      rollupOptions: {
        output: {
          // Kütüphaneler ayrı paketlerde: uygulama kodu değiştiğinde
          // kullanıcının tarayıcısı bunları yeniden indirmez.
          manualChunks(id) {
            if (!id.includes('node_modules')) return
            return id.includes('@supabase') ? 'supabase' : 'vendor'
          },
        },
      },
    },
  }
})
