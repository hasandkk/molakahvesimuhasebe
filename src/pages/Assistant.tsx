import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { ask, geriBildirim } from '../lib/asistan'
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
  'Bu hafta kime ne ödeyeceğim?',
  'Bu ay hangi ödemeler gecikti?',
  'Geçen haftaya göre nasılız?',
  'Haftanın yıldızları',
]

/** Asistan başka bir ekrandaki düğmeyle açıldıysa o ekrana uygun sorular önce gelir */
const CONTEXT: [string, string[]][] = [
  ['/vardiya', ['Bugün kim hangi standda?', 'Yarın kimler çalışıyor?', 'Bu hafta en çok vardiya yapan kim?']],
  ['/ciro', ['Şu an ciro sıralaması', 'Dün bu saate göre nasılız?', 'Bugün saat saat ciro']],
  ['/maas', ['Bu hafta kime ne ödeyeceğim?', 'Avansı olan var mı?', 'Bu hafta kim kaç prim aldı?']],
  ['/stok', ['Stokta azalan ürün var mı?', 'Bugün hangi üründen kaç tane satıldı?', 'Bu hafta 250g ve 1kg satışları']],
  ['/prim-defteri', ['Bu hafta prim defterinde kim ne kazandı?', 'Bu ay en çok prim kazanan kim?']],
  ['/karsilastirma', ['Haftanın yıldızları', 'Bana prim öner', 'Geçen haftaya göre hangi stand düştü?', 'Bu ay en iyi gün hangisiydi?']],
  ['/ekip', ['Bu hafta en çok satan 3 kişi', 'Bu hafta kim kaç vardiya yaptı?']],
  ['/harcama', ['Bu ay hangi ödemeler gecikti?', 'Bu hafta hangi ödemeler var?', 'Bu ay kira dahil ne ödedim?']],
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
  abort: () => void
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
  const [messages, setMessages] = useState<Msg[]>(loadHistory)
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [listening, setListening] = useState(false)
  const endRef = useRef<HTMLDivElement>(null)
  const boxRef = useRef<HTMLTextAreaElement>(null)
  const recRef = useRef<InstanceType<SpeechCtor> | null>(null)
  const Speech = getSpeech()

  // Kutu metne göre uzasın: söylenen uzun cümle göndermeden önce bütünüyle okunsun
  useLayoutEffect(() => {
    const el = boxRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`
  }, [input])

  useEffect(() => dropMic, [])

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
    dropMic()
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

  function onSubmit(e: Pick<FormEvent, 'preventDefault'>) {
    e.preventDefault()
    void send(input)
  }

  /** Mikrofonu bırak; geç gelen ses sonucu kutuyu değiştirmesin. */
  function dropMic() {
    const r = recRef.current
    recRef.current = null
    r?.abort()
    setListening(false)
  }

  /**
   * Sesle yazma. Söylenen, kutuya yazılır ve orada bekler; susunca ya da
   * mikrofon kapanınca GÖNDERİLMEZ, göndermek her zaman kullanıcıya ait.
   * Mikrofona yeniden basınca kutudaki metnin devamına eklenir.
   */
  function listen() {
    if (!Speech) return
    if (recRef.current) {
      recRef.current.stop()
      return
    }
    const r = new Speech()
    const once = input.trim()
    r.lang = 'tr-TR'
    r.interimResults = true
    r.onresult = (e) => {
      if (recRef.current !== r) return
      const said = Array.from(e.results, (x) => x[0]?.transcript.trim() ?? '').filter(Boolean).join(' ')
      if (said) setInput(once ? `${once} ${said}` : said)
    }
    const bitti = () => {
      if (recRef.current !== r) return
      recRef.current = null
      setListening(false)
    }
    r.onend = bitti
    r.onerror = bitti
    recRef.current = r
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
                <Geri soru={messages[i - 1]?.role === 'user' ? messages[i - 1].text : ''} cevap={m.text} />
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
        className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] mt-3 flex items-end gap-2 rounded-2xl border border-stone-200 bg-white p-2 shadow-md md:bottom-4"
      >
        <textarea
          ref={boxRef}
          rows={1}
          enterKeyHint="send"
          value={input}
          onChange={(e) => {
            // Elle düzeltmeye başlayınca mikrofon metnin üzerine yazmasın
            if (listening) dropMic()
            setInput(e.target.value)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) onSubmit(e)
          }}
          placeholder={listening ? 'Dinliyorum…' : 'Bir şey sor…'}
          aria-label="Soru"
          className="min-w-0 flex-1 resize-none bg-transparent px-2 py-2 text-base text-stone-900 outline-none placeholder:text-stone-400"
          disabled={busy}
        />
        {Speech && (
          <button
            type="button"
            onClick={listen}
            aria-label={listening ? 'Dinlemeyi durdur' : 'Sesle yaz'}
            aria-pressed={listening}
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

function Thumb({ down, active }: { down?: boolean; active?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className={`h-4 w-4 ${down ? 'rotate-180' : ''}`} fill={active ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M7 10v11H4a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1h3Z" />
      <path d="M7 10l4-7a2 2 0 0 1 3 2l-1 4h6a2 2 0 0 1 2 2.3l-1.3 7A2 2 0 0 1 17.7 20H7" />
    </svg>
  )
}

/**
 * Cevabın altı: kopyala, beğen, beğenme. Beğenmeyince "doğrusu neydi?"
 * sorulur; düzeltmeler asistana sonraki sorularda örnek olarak verilir.
 */
function Geri({ soru, cevap }: { soru: string; cevap: string }) {
  const toast = useToast()
  const [oy, setOy] = useState<'iyi' | 'kotu' | null>(null)
  const [form, setForm] = useState(false)
  const [duzeltme, setDuzeltme] = useState('')
  const [busy, setBusy] = useState(false)

  async function gonder(begendi: boolean, text: string | null) {
    setBusy(true)
    try {
      await geriBildirim(soru, cevap, begendi, text)
      setOy(begendi ? 'iyi' : 'kotu')
      setForm(false)
      toast(begendi ? 'Teşekkürler, kaydedildi' : 'Kaydedildi — asistan bundan sonra buna göre cevaplayacak')
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Kaydedilemedi', 'info')
    } finally {
      setBusy(false)
    }
  }

  const btn = 'flex items-center gap-1 rounded-lg px-1.5 py-1 text-xs font-medium text-stone-500 active:text-brand-700 disabled:opacity-50'
  return (
    <div className="mt-1">
      <div className="flex items-center gap-1">
        <button
          type="button"
          className={btn}
          onClick={() =>
            void navigator.clipboard
              .writeText(plain(cevap))
              .then(() => toast('Kopyalandı — gruba yapıştırabilirsin'))
              .catch(() => toast('Kopyalanamadı', 'info'))
          }
        >
          Kopyala
        </button>
        <button type="button" className={`${btn} ${oy === 'iyi' ? 'text-emerald-700' : ''}`} disabled={busy || oy !== null} onClick={() => void gonder(true, null)} aria-label="Beğendim">
          <Thumb active={oy === 'iyi'} />
        </button>
        <button type="button" className={`${btn} ${oy === 'kotu' ? 'text-red-700' : ''}`} disabled={busy || oy !== null} onClick={() => setForm(!form)} aria-label="Beğenmedim">
          <Thumb down active={oy === 'kotu'} />
        </button>
      </div>
      {form && (
        <div className="mt-1 space-y-2 rounded-xl border border-stone-200 bg-white p-2.5 shadow-sm">
          <label className="block text-xs text-stone-600" htmlFor="duzeltme">
            Doğrusu neydi? İstersen kısaca yaz (ör. "stand bazında istemiştim").
          </label>
          <textarea
            id="duzeltme"
            rows={2}
            value={duzeltme}
            onChange={(e) => setDuzeltme(e.target.value)}
            className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-2 text-sm text-stone-900"
          />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="secondary" onClick={() => setForm(false)} disabled={busy}>
              Vazgeç
            </Button>
            <Button size="sm" onClick={() => void gonder(false, duzeltme.trim() || null)} disabled={busy}>
              Gönder
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
