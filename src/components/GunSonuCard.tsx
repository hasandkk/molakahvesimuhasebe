import { useCallback, useEffect, useRef, useState } from 'react'
import { addDays, nowIstanbul, today } from '../lib/date'
import { money } from '../lib/format'
import { PosError } from '../lib/benimpos'
import { gunSonuBolumleri, gunSonuMetni, loadGunSonu, type GunSonu } from '../lib/gunSonu'
import { gorselPaylas, listeGorseli } from '../lib/paylasimGorsel'
import { grupEtiketi, loadDonemPrimleri, primleriMaasaEkle } from '../lib/kademePrim'
import { useToast } from './toast'
import { useOnRefresh } from '../lib/refresh'
import { Button, Card, ErrorBox, Spinner, StandName, Tabs } from './ui'

/**
 * Özet ekranındaki gün sonu raporu. Öğleden önce dünün kapanışını,
 * sonra bugünü (şu ana kadar) gösterir; tek dokunuşla kopyalanır.
 */
export function GunSonuCard() {
  const toast = useToast()
  const [day, setDay] = useState<'bugun' | 'dun'>(() => (nowIstanbul().time < '12' ? 'dun' : 'bugun'))
  const [data, setData] = useState<GunSonu | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const reqId = useRef(0)
  const date = day === 'bugun' ? today() : addDays(today(), -1)

  const load = useCallback(async () => {
    const id = ++reqId.current
    setLoading(true)
    try {
      const r = await loadGunSonu(date)
      if (id === reqId.current) {
        setData(r)
        setError(null)
      }
    } catch (e) {
      if (id === reqId.current) setError(e instanceof PosError ? e.message : String(e))
    } finally {
      if (id === reqId.current) setLoading(false)
    }
  }, [date])

  useEffect(() => {
    setData(null)
    void load()
  }, [load])

  useOnRefresh(() => void load())

  const [adding, setAdding] = useState(false)
  async function maasaEkle() {
    if (!data) return
    setAdding(true)
    try {
      // Gece yarısını geçen satışlar ve ödemesiz çalışanlar için dönem hesabıyla
      const n = await primleriMaasaEkle(await loadDonemPrimleri(date, date, today()), date, date)
      toast(n ? `${n} kademe primi Maaş'a eklendi` : 'Bu günün primleri zaten eklenmiş')
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setAdding(false)
    }
  }

  async function copy() {
    if (!data) return
    try {
      await navigator.clipboard.writeText(gunSonuMetni(data))
      toast('Gün sonu özeti kopyalandı — gruba yapıştırabilirsin')
    } catch {
      toast('Kopyalanamadı', 'info')
    }
  }

  const [gorselHazir, setGorselHazir] = useState(false)
  async function gorsel() {
    if (!data) return
    setGorselHazir(true)
    try {
      const blob = await listeGorseli('Gün sonu özeti', data.period, gunSonuBolumleri(data))
      if ((await gorselPaylas(blob, `gun-sonu-${data.date}.png`)) === 'indirildi') toast('Görsel indirildi — WhatsApp’tan gönderebilirsin')
    } catch {
      toast('Görsel oluşturulamadı', 'info')
    } finally {
      setGorselHazir(false)
    }
  }

  const h = 'mb-1.5 text-xs font-semibold uppercase tracking-wide text-stone-500'

  return (
    <Card
      title="Gün sonu özeti"
      collapseKey="ozet-gunsonu"
      action={
        data ? (
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" disabled={gorselHazir} onClick={() => void gorsel()}>
              {gorselHazir ? 'Hazırlanıyor…' : 'Görsel'}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => void copy()}>
              Kopyala
            </Button>
          </div>
        ) : undefined
      }
    >
      <div className="space-y-4">
        <Tabs
          active={day}
          onChange={setDay}
          tabs={[
            { id: 'dun', label: 'Dün' },
            { id: 'bugun', label: 'Bugün' },
          ]}
        />

        {error && <ErrorBox message={error} />}
        {loading && !data && !error && <Spinner label="Satışlar ve vardiyalar alınıyor…" />}

        {data && (
          <>
            <p className="text-sm font-medium text-stone-700">{data.period}</p>

            <section>
              <h3 className={h}>Ciro sıralaması</h3>
              {data.ranking.length === 0 ? (
                <p className="text-sm text-stone-500">Satış ve vardiya yok.</p>
              ) : (
                <ol className="space-y-1">
                  {data.ranking.map((r, i) => (
                    <li key={r.names.join('|')} className="flex items-baseline gap-2 text-sm">
                      <span className={`w-5 shrink-0 text-right font-semibold ${i < 3 ? 'text-gold-600' : 'text-stone-400'}`}>{i + 1}.</span>
                      <span className="min-w-0 flex-1 truncate text-stone-900">{r.names.join(' + ')}{r.bitti ? ' ☕' : ''}</span>
                      <span className="shrink-0 font-semibold tabular-nums text-stone-900">{money(r.revenue)}</span>
                      <span className="w-14 shrink-0 text-right text-xs text-stone-500">{r.sales} satış</span>
                    </li>
                  ))}
                </ol>
              )}
            </section>

            <section>
              <h3 className={h}>Standlar</h3>
              {data.stands.length === 0 ? (
                <p className="text-sm text-stone-500">Satış yok.</p>
              ) : (
                <ul className="space-y-1">
                  {data.stands.map((s) => (
                    <li key={s.stand} className="flex items-baseline gap-2 text-sm">
                      <span className="min-w-0 flex-1 truncate text-stone-900">
                        <StandName name={s.stand} />
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums text-stone-900">{money(s.revenue)}</span>
                      <span className="w-14 shrink-0 text-right text-xs text-stone-500">{s.sales} satış</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section>
              <h3 className={h}>En çok satanlar</h3>
              {data.grams.length > 0 && (
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {data.grams.map(([g, n]) => (
                    <span key={g} className="rounded-lg bg-gold-100 px-2 py-1 text-xs font-medium text-stone-800">
                      {g}: <strong>{n}</strong>
                    </span>
                  ))}
                </div>
              )}
              {data.products.length === 0 ? (
                <p className="text-sm text-stone-500">Satış yok.</p>
              ) : (
                <ol className="space-y-1">
                  {data.products.map((p, i) => (
                    <li key={p.name} className="flex items-baseline gap-2 text-sm">
                      <span className="w-5 shrink-0 text-right text-stone-400">{i + 1}.</span>
                      <span className="min-w-0 flex-1 truncate text-stone-900">{p.name}</span>
                      <span className="shrink-0 tabular-nums text-stone-700">{p.quantity} adet</span>
                    </li>
                  ))}
                </ol>
              )}
            </section>

            <section>
              <h3 className={h}>Kademe primleri{day === 'bugun' ? ' (gün bitmedi)' : ''}</h3>
              {data.kademe.length === 0 ? (
                <p className="text-sm text-stone-500">Satış yok.</p>
              ) : (
                <ul className="space-y-1">
                  {data.kademe.map((k) => (
                    <li key={`${k.stand}|${k.bas}|${k.names.join('|')}`} className="flex items-baseline gap-2 text-sm">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-stone-900">{k.names.join(' + ')}</span>
                        <span className="block truncate text-xs text-stone-500">{[k.stand, grupEtiketi(k.stand, k.date)].filter(Boolean).join(' · ')}</span>
                      </span>
                      <span className="shrink-0 text-right text-xs">
                        {!k.sonuc ? (
                          <span className="text-amber-700">tablo yok</span>
                        ) : k.sonuc.primKisi > 0 ? (
                          <strong className="text-emerald-700">
                            {k.sonuc.ad} · {money(k.sonuc.primKisi)}
                            {k.names.length > 1 ? ' kişi başı' : ''}
                          </strong>
                        ) : (
                          <span className="text-stone-500">kademeye {money(Math.round(k.sonuc.sonraki.kalan))} kaldı</span>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {day === 'dun' && data.kademe.some((k) => (k.sonuc?.primKisi ?? 0) > 0) && (
                <Button size="sm" variant="secondary" className="mt-2" onClick={() => void maasaEkle()} disabled={adding}>
                  {adding ? 'Ekleniyor…' : "Dünün primlerini Maaş'a ekle"}
                </Button>
              )}
            </section>

            <section>
              <h3 className={h}>Girilen primler</h3>
              {data.bonuses.length === 0 ? (
                <p className="text-sm text-stone-500">Bu gün için girilmiş prim yok.</p>
              ) : (
                <ul className="space-y-1">
                  {data.bonuses.map((b, i) => (
                    <li key={i} className="flex items-baseline gap-2 text-sm">
                      <span className="min-w-0 flex-1 truncate text-stone-900">
                        {b.name}
                        {b.note && <span className="text-stone-500"> · {b.note}</span>}
                      </span>
                      <span className={`shrink-0 font-semibold tabular-nums ${b.amount < 0 ? 'text-red-700' : 'text-stone-900'}`}>{money(b.amount)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <button type="button" onClick={() => void load()} disabled={loading} className="text-xs font-medium text-brand-700 disabled:opacity-50">
              {loading ? 'Yenileniyor…' : 'Yenile'}
            </button>
          </>
        )}
      </div>
    </Card>
  )
}
