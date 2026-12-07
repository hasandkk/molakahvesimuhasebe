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
function supabaseEnv(mode: string) {
  const env = loadEnv(mode, process.cwd(), '')
  const pick = (...names: string[]) => names.map((n) => env[n]).find((v) => v && v.trim())?.trim() ?? ''
  return {
    url: pick('VITE_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_URL'),
    anonKey: pick(
      'VITE_SUPABASE_ANON_KEY',
      'NEXT_PUBLIC_SUPABASE_ANON_KEY',
      'SUPABASE_ANON_KEY',
      'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
      'SUPABASE_PUBLISHABLE_KEY',
    ),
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
