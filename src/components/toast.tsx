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
type ToastAction = { label: string; run: () => void | Promise<void> }
type ToastItem = { id: number; text: string; tone: ToastTone; action?: ToastAction }
/** action verilirse bant 6 sn kalır ve bir düğme taşır (ör. "Geri al") */
type ToastFn = (text: string, tone?: ToastTone, action?: ToastAction) => void

const ToastContext = createContext<ToastFn>(() => {})

export function useToast(): ToastFn {
  return useContext(ToastContext)
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [item, setItem] = useState<ToastItem | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const show = useCallback<ToastFn>((text, tone = 'success', action) => {
    clearTimeout(timer.current)
    setItem({ id: Date.now(), text, tone, action })
    timer.current = setTimeout(() => setItem(null), action ? 6000 : 2600)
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
            onClick={() => !item.action && setItem(null)}
            className={`toast-in pointer-events-auto flex max-w-sm items-center gap-2 rounded-2xl px-4 py-3 text-sm font-medium text-onbrand shadow-lg ${
              item.tone === 'success' ? 'bg-[#047857]' : 'bg-[#292524]'
            }`}
          >
            <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[#ffffff33] text-xs">
              {item.tone === 'success' ? '✓' : 'i'}
            </span>
            <span className="min-w-0 flex-1">{item.text}</span>
            {item.action && (
              <button
                type="button"
                onClick={() => {
                  const a = item.action!
                  setItem(null)
                  void a.run()
                }}
                className="-my-1 -mr-1 shrink-0 rounded-xl bg-[#ffffff2e] px-3 py-1.5 text-sm font-semibold"
              >
                {item.action.label}
              </button>
            )}
          </div>
        )}
      </div>
    </ToastContext.Provider>
  )
}
