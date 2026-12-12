import { useEffect, useMemo, useState } from 'react'
import { money, parseAmount } from '../lib/format'
import { fetchActiveStands } from '../lib/refData'
import { fetchHedefler, saveHedef, standKey, yuzde, type Hedefler } from '../lib/hedef'
import { satisEkibi, type EkipSatir, type EkipVardiya } from '../lib/ciroEkip'
import type { PosSale } from '../lib/benimpos'
import type { Stand } from '../lib/types'
import { useToast } from './toast'
import { Button, Card, Input, StandName } from './ui'

const tl = (n: number) =>
  `${new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 }).format(Math.round(n))} ₺`

/** Hedefe göre çubuk: %100'de altın, üstünde yeşil */
export function HedefBar({ value, target }: { value: number; target: number }) {
  const p = yuzde(value, target)
  return (
    <div className="h-2 overflow-hidden rounded-full bg-stone-100" role="progressbar" aria-valuenow={p} aria-valuemin={0} aria-valuemax={100}>
      <div
        className={`h-full rounded-full ${p >= 100 ? 'bg-emerald-500' : 'bg-gold-400'}`}
        style={{ width: `${Math.min(p, 100)}%` }}
      />
    </div>
  )
}

/**
 * Ciro ekranında günlük hedef durumu: stand stand ve vardiya ekibi başına.
 * Hedefler buradan düzenlenir; "Kopyala" çalışanlara atılacak metni verir.
 */
export function HedefCard({
  sales,
  shifts,
  teams,
  period,
  onTargets,
}: {
  sales: PosSale[]
  shifts: EkipVardiya[]
  teams: EkipSatir[]
  period: string
  onTargets: (h: Hedefler) => void
}) {
  const toast = useToast()
  const [stands, setStands] = useState<Stand[]>([])
  const [hedef, setHedef] = useState<Hedefler>(new Map())
  const [edit, setEdit] = useState(false)
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    Promise.all([fetchActiveStands(), fetchHedefler()])
      .then(([s, h]) => {
        setStands(s)
        setHedef(h)
        onTargets(h)
      })
      .catch((e) => setErr(e instanceof Error ? e.message : String(e)))
    // Yalnız ilk açılışta
  }, [])

  const standCiro = useMemo(() => {
    const m = new Map<string, number>()
    const active = shifts.filter((v) => v.kind === 'vardiya' && v.start && v.end)
    for (const s of sales) {
      if (s.cancelled) continue
      const st = satisEkibi(s, active).stand
      if (st) m.set(st, (m.get(st) ?? 0) + s.amount)
    }
    return m
  }, [sales, shifts])

  const rows = stands
    .map((s) => ({ stand: s, value: standCiro.get(s.name) ?? 0, target: hedef.get(standKey(s.id)) ?? 0 }))
    .filter((r) => r.target > 0)
  const ekipHedef = hedef.get('ekip') ?? 0

  function startEdit() {
    const d: Record<string, string> = { ekip: ekipHedef ? String(ekipHedef) : '' }
    for (const s of stands) {
      const v = hedef.get(standKey(s.id))
      d[standKey(s.id)] = v ? String(v) : ''
    }
    setDraft(d)
    setEdit(true)
  }

  async function save() {
    setSaving(true)
    try {
      const next = new Map(hedef)
      for (const [key, raw] of Object.entries(draft)) {
        const amount = raw.trim() ? parseAmount(raw) : null
        if (raw.trim() && (amount === null || amount <= 0)) throw new Error(`Geçersiz tutar: ${raw}`)
        if ((next.get(key) ?? null) === amount) continue
        await saveHedef(key, amount)
        if (amount) next.set(key, amount)
        else next.delete(key)
      }
      setHedef(next)
      onTargets(next)
      setEdit(false)
      toast('Hedefler kaydedildi')
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setSaving(false)
    }
  }

  async function copy() {
    const lines = [`Hedef durumu — ${period}`, '']
    for (const r of rows) lines.push(`${r.stand.name} — ${tl(r.value)} / ${tl(r.target)} (%${yuzde(r.value, r.target)})`)
    if (ekipHedef && teams.length) {
      if (rows.length) lines.push('')
      lines.push(`Ekip hedefi: ${tl(ekipHedef)}`)
      teams.forEach((t, i) => lines.push(`${i + 1}. ${t.names.join(' + ')} — ${tl(t.revenue)} (%${yuzde(t.revenue, ekipHedef)})`))
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'))
      toast('Hedef durumu kopyalandı — gruba yapıştırabilirsin')
    } catch {
      toast('Kopyalanamadı', 'info')
    }
  }

  const empty = rows.length === 0 && !ekipHedef

  return (
    <Card
      title="Günlük hedef"
      action={
        edit ? undefined : (
          <div className="flex gap-2">
            {!empty && (
              <Button size="sm" variant="secondary" onClick={() => void copy()}>
                Kopyala
              </Button>
            )}
            <Button size="sm" variant="secondary" onClick={startEdit} disabled={!stands.length}>
              {empty ? 'Hedef koy' : 'Düzenle'}
            </Button>
          </div>
        )
      }
    >
      {err && <p className="mb-2 text-sm text-red-700">{err}</p>}
      {edit ? (
        <div className="space-y-3">
          <p className="text-xs text-stone-500">Günlük ciro hedefi (₺). Boş bırakılan hedef kaldırılır.</p>
          {stands.map((s) => (
            <label key={s.id} className="flex items-center gap-3 text-sm">
              <span className="min-w-0 flex-1 truncate">
                <StandName name={s.name} />
              </span>
              <Input
                inputMode="numeric"
                className="w-32 text-right"
                placeholder="—"
                value={draft[standKey(s.id)] ?? ''}
                onChange={(e) => setDraft({ ...draft, [standKey(s.id)]: e.target.value })}
              />
            </label>
          ))}
          <label className="flex items-center gap-3 border-t border-stone-100 pt-3 text-sm">
            <span className="min-w-0 flex-1">
              <span className="block font-medium text-stone-900">Ekip hedefi</span>
              <span className="block text-xs text-stone-500">Her vardiya ekibi için (kişi ya da birlikte çalışanlar)</span>
            </span>
            <Input
              inputMode="numeric"
              className="w-32 text-right"
              placeholder="—"
              value={draft.ekip ?? ''}
              onChange={(e) => setDraft({ ...draft, ekip: e.target.value })}
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setEdit(false)} disabled={saving}>
              Vazgeç
            </Button>
            <Button size="sm" onClick={() => void save()} disabled={saving}>
              {saving ? 'Kaydediliyor…' : 'Kaydet'}
            </Button>
          </div>
        </div>
      ) : empty ? (
        <p className="text-sm text-stone-500">
          Standlara ya da vardiya ekiplerine günlük ciro hedefi koyarsan burada her biri için hedefe ne kadar yaklaşıldığını gösteren çubuklar görünür.
        </p>
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.stand.id}>
              <div className="mb-1 flex items-baseline gap-2 text-sm">
                <span className="min-w-0 flex-1 truncate">
                  <StandName name={r.stand.name} />
                </span>
                <span className={`shrink-0 text-sm font-bold tabular-nums ${yuzde(r.value, r.target) >= 100 ? 'text-emerald-700' : 'text-stone-900'}`}>
                  %{yuzde(r.value, r.target)}
                </span>
              </div>
              <HedefBar value={r.value} target={r.target} />
              <p className="mt-1 text-xs tabular-nums text-stone-500">
                <strong className="text-stone-800">{tl(r.value)}</strong> / {tl(r.target)}
              </p>
            </li>
          ))}
          {ekipHedef > 0 && (
            <li className="text-xs text-stone-500">Ekip hedefi {money(ekipHedef)} — sıralamadaki çubuklar buna göre.</li>
          )}
        </ul>
      )}
    </Card>
  )
}
