import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { Button, ErrorBox } from '../components/ui'
import { LogoBadge } from '../components/Logo'
import { useToast } from '../components/toast'

/**
 * Mola asistanı — Gemini ile sohbet. Veriyi sunucudaki "asistan" fonksiyonu
 * BenimPOS'tan ve vardiyalardan çeker; rakamları kod hesaplar, Gemini anlatır.
 * Sohbet bu cihazda (sessionStorage) tutulur, sayfa kapanınca silinir.
 */

type Msg = { role: 'user' | 'model'; text: string }

const SUGGESTIONS = [
  'Şu an ciro sıralaması',
  'Bugün en çok 250g satan kim?',
  '14:00–18:00 arası kim ne kadar sattı?',
  'Bugün 1kg satışları kimde?',
  'Dün stand stand ciro',
  'Bu hafta en çok satan 3 kişi',
]

/** Asistan başka bir ekrandaki düğmeyle açıldıysa o ekrana uygun sorular önce gelir */
const CONTEXT: [string, string[]][] = [
  ['/vardiya', ['Bugün kim hangi standda?', 'Yarın kimler çalışıyor?', 'Bu hafta en çok vardiya yapan kim?']],
  ['/ciro', ['Şu an ciro sıralaması', 'Dün bu saate göre nasılız?', 'Bugün saat saat ciro']],
  ['/maas', ['Bu hafta en çok satan 3 kişi', "Bugün 10'dan fazla 1kg satan var mı?", 'Bu hafta kim kaç vardiya yaptı?']],
  ['/stok', ['Bugün hangi üründen kaç tane satıldı?', 'Bu hafta 250g ve 1kg satışları']],
  ['/karsilastirma', ['Bana prim öner', 'Geçen haftaya göre hangi stand düştü?', 'Bu ay en iyi gün hangisiydi?']],
  ['/ekip', ['Bu hafta en çok satan 3 kişi', 'Bu hafta kim kaç vardiya yaptı?']],
  ['/harcama', ['Bu ayki ciro ne kadar?', 'Dün stand stand ciro']],
]

function suggestionsFor(from: string | undefined) {
  const ctx = from ? CONTEXT.find(([p]) => from.startsWith(p))?.[1] ?? [] : []
  return [...new Set([...ctx, ...SUGGESTIONS])]
}

const STORE_KEY = 'mola-asistan-sohbet'

function loadHistory(): Msg[] {
  try {
    const raw = sessionStorage.getItem(STORE_KEY)
    return raw ? (JSON.parse(raw) as Msg[]) : []
  } catch {
    return []
  }
}

async function ask(messages: Msg[]): Promise<string> {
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

/** **kalın** ve satır başlarını göster; başka biçim yok. */
function renderText(text: string): ReactNode {
  return text.split('\n').map((line, i) => (
    <span key={i} className="block min-h-[0.5em]">
      {line.split(/(\*\*[^*]+\*\*)/g).map((part, j) =>
        part.startsWith('**') && part.endsWith('**') ? <strong key={j}>{part.slice(2, -2)}</strong> : part.replace(/^\s*[*-]\s+/, '• '),
      )}
    </span>
  ))
}

type SpeechCtor = new () => {
  lang: string
  interimResults: boolean
  onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void
  onend: () => void
  onerror: () => void
  start: () => void
  stop: () => void
}

function getSpeech(): SpeechCtor | null {
  const w = window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

/** Kopyalarken **kalın** işaretlerini at; WhatsApp'a temiz metin gitsin. */
const plain = (text: string) => text.replace(/\*\*([^*]+)\*\*/g, '$1')

export default function Assistant() {
  const from = (useLocation().state as { from?: string } | null)?.from
  const suggestions = suggestionsFor(from)
  const toast = useToast()
  const [messages, setMessages] = useState<Msg[]>(loadHistory)
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [listening, setListening] = useState(false)
  const endRef = useRef<HTMLDivElement>(null)
  const Speech = getSpeech()

  useEffect(() => {
    try {
      sessionStorage.setItem(STORE_KEY, JSON.stringify(messages.slice(-30)))
    } catch {
      /* gizli sekme */
    }
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages, busy])

  async function send(text: string) {
    const q = text.trim()
    if (!q || busy) return
    const next: Msg[] = [...messages, { role: 'user', text: q }]
    setMessages(next)
    setInput('')
    setError(null)
    setBusy(true)
    try {
      const answer = await ask(next)
      setMessages((m) => [...m, { role: 'model', text: answer }])
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      // cevapsız kalan soruyu geri al ki tekrar sorulabilsin
      setMessages((m) => m.slice(0, -1))
      setInput(q)
    } finally {
      setBusy(false)
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    void send(input)
  }

  function listen() {
    if (!Speech || listening) return
    const r = new Speech()
    r.lang = 'tr-TR'
    r.interimResults = false
    r.onresult = (e) => {
      const said = e.results[0]?.[0]?.transcript ?? ''
      if (said) void send(said)
    }
    r.onend = () => setListening(false)
    r.onerror = () => setListening(false)
    setListening(true)
    r.start()
  }

  return (
    <div className="flex min-h-[calc(100dvh-10rem)] flex-col">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-stone-900">Asistan</h1>
          <p className="truncate text-sm text-stone-500">BenimPOS satışlarına ve vardiyalara bakarak cevap verir</p>
        </div>
        {messages.length > 0 && (
          <Button variant="ghost" size="sm" onClick={() => setMessages([])} disabled={busy}>
            Temizle
          </Button>
        )}
      </div>

      <div className="mt-4 flex-1 space-y-3">
        {messages.length === 0 && (
          <div className="rounded-2xl border border-stone-200 bg-white p-4 text-sm text-stone-600 shadow-sm">
            <div className="flex items-center gap-3">
              <LogoBadge className="h-10 w-10" />
              <p>Ciro, satış, prim… ne merak ediyorsan sor. Örneğin:</p>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {suggestions.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => void send(s)}
                  className="rounded-full border border-stone-300 bg-stone-50 px-3 py-1.5 text-xs font-medium text-stone-700 active:bg-stone-100"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m, i) =>
          m.role === 'user' ? (
            <div key={i} className="flex justify-end">
              <div className="max-w-[85%] rounded-2xl rounded-br-md bg-brand-700 px-3.5 py-2.5 text-sm text-onbrand shadow-sm">{m.text}</div>
            </div>
          ) : (
            <div key={i} className="flex items-start gap-2">
              <LogoBadge className="mt-0.5 h-7 w-7" />
              <div className="max-w-[88%]">
                <div className="rounded-2xl rounded-tl-md border border-stone-200 bg-white px-3.5 py-2.5 text-sm leading-relaxed text-stone-800 shadow-sm">
                  {renderText(m.text)}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void navigator.clipboard
                      .writeText(plain(m.text))
                      .then(() => toast('Kopyalandı — gruba yapıştırabilirsin'))
                      .catch(() => toast('Kopyalanamadı', 'info'))
                  }
                  className="mt-1 px-1 text-xs font-medium text-stone-500 active:text-brand-700"
                >
                  Kopyala
                </button>
              </div>
            </div>
          ),
        )}

        {busy && (
          <div className="flex items-center gap-2 text-sm text-stone-500">
            <LogoBadge className="h-7 w-7" />
            <span className="animate-pulse">Satışlara bakıyorum…</span>
          </div>
        )}
        {error && <ErrorBox message={error} />}
        <div ref={endRef} />
      </div>

      {messages.length > 0 && !busy && (
        <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
          {suggestions.slice(0, 4).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => void send(s)}
              className="shrink-0 rounded-full border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 active:bg-stone-100"
            >
              {s}
            </button>
          ))}
        </div>
      )}

      <form
        onSubmit={onSubmit}
        className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] mt-3 flex items-center gap-2 rounded-2xl border border-stone-200 bg-white p-2 shadow-md md:bottom-4"
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={listening ? 'Dinliyorum…' : 'Bir şey sor…'}
          aria-label="Soru"
          className="min-w-0 flex-1 bg-transparent px-2 py-2 text-base text-stone-900 outline-none placeholder:text-stone-400"
          disabled={busy}
        />
        {Speech && (
          <button
            type="button"
            onClick={listen}
            aria-label="Sesle sor"
            className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${listening ? 'bg-red-100 text-red-700' : 'text-stone-600 active:bg-stone-100'}`}
            disabled={busy}
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden>
              <rect x="9" y="3.5" width="6" height="11" rx="3" />
              <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5" />
            </svg>
          </button>
        )}
        <Button type="submit" size="sm" disabled={busy || !input.trim()}>
          Sor
        </Button>
      </form>
    </div>
  )
}
