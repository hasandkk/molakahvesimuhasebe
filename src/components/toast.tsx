import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'

/**
 * Tek tip onay mesajı. Kaydet, sil, kopyala... her başarılı işlemden sonra
 * ekranın aynı yerinde (mobilde başlığın hemen altında; alttaki yapışkan
 * düğmelerle çakışmasın diye) kısa bir yeşil
 * bant çıkar ve kendiliğinden kaybolur. Hatalar ise ilgili formun içinde
 * kalır — onları kaçırmamak gerekir.
 */
type ToastTone = 'success' | 'info'
type ToastItem = { id: number; text: string; tone: ToastTone }
type ToastFn = (text: string, tone?: ToastTone) => void

const ToastContext = createContext<ToastFn>(() => {})

export function useToast(): ToastFn {
  return useContext(ToastContext)
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [item, setItem] = useState<ToastItem | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const show = useCallback<ToastFn>((text, tone = 'success') => {
    clearTimeout(timer.current)
    setItem({ id: Date.now(), text, tone })
    timer.current = setTimeout(() => setItem(null), 2600)
  }, [])

  useEffect(() => () => clearTimeout(timer.current), [])

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 top-[calc(3.9rem+env(safe-area-inset-top))] z-50 flex justify-center px-4 md:inset-x-auto md:top-auto md:bottom-6 md:right-6"
      >
        {item && (
          <div
            key={item.id}
            role="status"
            onClick={() => setItem(null)}
            className={`toast-in pointer-events-auto flex max-w-sm items-center gap-2 rounded-2xl px-4 py-3 text-sm font-medium text-onbrand shadow-lg ${
              item.tone === 'success' ? 'bg-[#047857]' : 'bg-[#292524]'
            }`}
          >
            <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[#ffffff33] text-xs">
              {item.tone === 'success' ? '✓' : 'i'}
            </span>
            {item.text}
          </div>
        )}
      </div>
    </ToastContext.Provider>
  )
}
