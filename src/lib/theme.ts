import { useEffect, useState } from 'react'

/**
 * Gündüz / gece modu. Kullanıcı başlıktaki düğmeyle seçerse seçimi bu
 * cihazda hatırlanır; hiç seçmediyse telefonun temasına uyulur.
 * Sayfa açılırken renk zıplamasın diye ilk ayar index.html'deki küçük
 * betikte yapılıyor; bu dosya aynı anahtarı kullanır.
 */
export type Theme = 'light' | 'dark'
const KEY = 'mola-tema'

function stored(): Theme | null {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'light' || v === 'dark' ? v : null
  } catch {
    return null
  }
}

function systemTheme(): Theme {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function apply(theme: Theme) {
  document.documentElement.dataset.theme = theme
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', theme === 'dark' ? '#1f1b19' : '#6b1f32')
}

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => stored() ?? systemTheme())

  // Kullanıcı seçim yapmadıysa telefonun teması değişince takip et
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!mq) return
    const onChange = () => {
      if (!stored()) setTheme(systemTheme())
    }
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  useEffect(() => apply(theme), [theme])

  const toggle = () => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark'
    try {
      localStorage.setItem(KEY, next)
    } catch {
      /* gizli sekme: sadece bu oturum için geçerli */
    }
    setTheme(next)
  }

  return { theme, toggle }
}
