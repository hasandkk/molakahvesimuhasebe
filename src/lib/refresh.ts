import { useEffect, useRef, useState } from 'react'
import { clearPosCache } from './benimpos'

/**
 * Ekranı aşağı çekip yenileme. Jest Layout'ta dinlenir, "app:refresh"
 * olayı yayılır; veri çeken her yer (useQuery, Ciro, gün sonu…) bunu
 * dinleyip kendini yeniler.
 */
const EVENT = 'app:refresh'

export function emitRefresh() {
  clearPosCache()
  window.dispatchEvent(new Event(EVENT))
}

/** Yenileme isteğinde fn çalışır */
export function useOnRefresh(fn: () => void) {
  const ref = useRef(fn)
  ref.current = fn
  useEffect(() => {
    const h = () => ref.current()
    window.addEventListener(EVENT, h)
    return () => window.removeEventListener(EVENT, h)
  }, [])
}

const THRESHOLD = 70

/** Sayfa en üstteyken aşağı çekme jesti; çekme mesafesini döndürür (gösterge için) */
export function usePullToRefresh(enabled: boolean) {
  const [pull, setPull] = useState(0)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!enabled) return
    let startY: number | null = null
    let dist = 0
    const onStart = (e: TouchEvent) => {
      // Yalnız sayfa en üstteyken ve açık bir panel/girdi yokken
      const t = e.target as HTMLElement
      if (window.scrollY > 0 || t.closest('input, textarea, select, [role="dialog"]')) {
        startY = null
        return
      }
      startY = e.touches[0].clientY
      dist = 0
    }
    const onMove = (e: TouchEvent) => {
      if (startY === null) return
      dist = e.touches[0].clientY - startY
      if (dist > 0 && window.scrollY <= 0) setPull(Math.min(dist * 0.5, THRESHOLD * 1.3))
      else setPull(0)
    }
    const onEnd = () => {
      if (startY !== null && dist * 0.5 >= THRESHOLD) {
        setBusy(true)
        emitRefresh()
        setTimeout(() => setBusy(false), 900)
      }
      startY = null
      dist = 0
      setPull(0)
    }
    window.addEventListener('touchstart', onStart, { passive: true })
    window.addEventListener('touchmove', onMove, { passive: true })
    window.addEventListener('touchend', onEnd)
    window.addEventListener('touchcancel', onEnd)
    return () => {
      window.removeEventListener('touchstart', onStart)
      window.removeEventListener('touchmove', onMove)
      window.removeEventListener('touchend', onEnd)
      window.removeEventListener('touchcancel', onEnd)
    }
  }, [enabled])
  return { pull, busy, ready: pull >= THRESHOLD }
}
