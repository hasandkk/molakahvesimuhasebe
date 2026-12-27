import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { errorMessage } from '../lib/errors'
import { standColor } from '../lib/standColor'
import { useToast } from '../components/toast'
import { useQuery } from '../lib/useQuery'
import { fetchAllEmployees, fetchAllStands, invalidateRefData } from '../lib/refData'
import { addDays, formatTarih, today } from '../lib/date'
import type { Employee, ShiftAssignment, Stand } from '../lib/types'
import { Avatar, Button, Card, StandName, CollapsibleCard, Empty, ErrorBox, Spinner } from '../components/ui'

/**
 * Ekip ekranı: her stand bir kart, içinde genelde o standa giden çalışanlar.
 *
 * Bilerek İLERİ TARİHLİ vardiya göstermiyor — plan sürekli değiştiği için
 * "yarın / önümüzdeki günler" bilgisi yanıltıcı oluyordu. Burada sadece
 * kalıcı tablo var: kim aktif, genelde hangi standa gidiyor.
 *
 * "Genelde gittiği stand":
 *   1. Elle sabitlendiyse (employees.home_stand_id) o stand.
 *   2. Değilse son 30 günde en çok vardiya yaptığı stand.
 *   3. Hiç kaydı yoksa "Standı belli değil" kartında durur.
 */

const LOOKBACK_DAYS = 30

type Data = { employees: Employee[]; stands: Stand[]; shifts: ShiftAssignment[] }

async function load(): Promise<Data> {
  const now = today()
  const [employees, stands, shifts] = await Promise.all([
    fetchAllEmployees(),
    fetchAllStands(),
    supabase
      .from('shift_assignments')
      .select('employee_id, stand_id, kind, work_date')
      .eq('kind', 'vardiya')
      .gte('work_date', addDays(now, -(LOOKBACK_DAYS - 1)))
      .lte('work_date', now),
  ])
  if (shifts.error) throw shifts.error
  return { employees, stands, shifts: (shifts.data ?? []) as ShiftAssignment[] }
}

/** "İlayda Dalgıç" -> "İD" */
type Placed = {
  employee: Employee
  /** Son 30 günde stand stand vardiya sayısı, çoktan aza. */
  history: { standId: string; count: number }[]
  pinned: boolean
}

export default function Employees() {
  const { data, loading, error, reload } = useQuery(load, [])
  const [open, setOpen] = useState<string | null>(null)

  const activeStands = useMemo(
    () =>
      (data?.stands ?? [])
        .filter((s) => s.is_active)
        .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'tr')),
    [data],
  )

  /** standId (ya da '' = belli değil) -> o standa giden çalışanlar */
  const groups = useMemo(() => {
    const map = new Map<string, Placed[]>()
    if (!data) return map
    const activeIds = new Set(activeStands.map((s) => s.id))

    for (const e of data.employees) {
      if (!e.is_active) continue
      const counts = new Map<string, number>()
      for (const s of data.shifts) {
        if (s.employee_id === e.id) counts.set(s.stand_id, (counts.get(s.stand_id) ?? 0) + 1)
      }
      const history = [...counts.entries()]
        .map(([standId, count]) => ({ standId, count }))
        .sort((a, b) => b.count - a.count)

      const pinned = !!e.home_stand_id && activeIds.has(e.home_stand_id)
      const auto = history.find((h) => activeIds.has(h.standId))?.standId ?? ''
      const key = pinned ? (e.home_stand_id as string) : auto

      map.set(key, [...(map.get(key) ?? []), { employee: e, history, pinned }])
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.employee.full_name.localeCompare(b.employee.full_name, 'tr'))
    }
    return map
  }, [data, activeStands])

  const activeCount = (data?.employees ?? []).filter((e) => e.is_active).length
  const passive = (data?.employees ?? [])
    .filter((e) => !e.is_active)
    .sort((a, b) => a.full_name.localeCompare(b.full_name, 'tr'))
  const unplaced = groups.get('') ?? []

  const standName = (id: string) => data?.stands.find((s) => s.id === id)?.name ?? '—'

  const renderList = (list: Placed[]) => (
    <ul className="divide-y divide-stone-100">
      {list.map((p) => (
        <EmployeeTile
          key={p.employee.id}
          placed={p}
          stands={activeStands}
          standName={standName}
          isOpen={open === p.employee.id}
          onToggle={() => setOpen(open === p.employee.id ? null : p.employee.id)}
          onChanged={reload}
        />
      ))}
    </ul>
  )

  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-stone-900">Ekip</h1>
          {data && (
            <p className="text-sm text-stone-500">
              {activeCount} aktif çalışan · {activeStands.length} stand
            </p>
          )}
        </div>
        <Link
          to="/tanimlar"
          className="shrink-0 rounded-xl border border-stone-300 bg-stone-100 px-3 py-2 text-xs font-medium text-stone-800 hover:bg-stone-200"
        >
          Ekle / düzenle
        </Link>
      </div>

      {error && <ErrorBox message={error} />}
      {loading && !data && <Spinner />}

      {data && (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            {activeStands.map((stand) => {
              const list = groups.get(stand.id) ?? []
              return (
                <Card
                  key={stand.id}
                  title={<StandName name={stand.name} />}
                  accent={standColor(stand.name)}
                  action={<span className="text-xs text-stone-500">{list.length} kişi</span>}
                >
                  {list.length === 0 ? (
                    <p className="py-2 text-sm text-stone-400">Düzenli giden yok.</p>
                  ) : (
                    renderList(list)
                  )}
                </Card>
              )
            })}
          </div>

          {unplaced.length > 0 && (
            <Card
              title="Standı belli değil"
              action={<span className="text-xs text-stone-500">{unplaced.length} kişi</span>}
            >
              <p className="mb-1 text-xs text-stone-500">
                Son 30 günde vardiyası yok. Kişiye dokunup bir standa sabitleyebilirsin.
              </p>
              {renderList(unplaced)}
            </Card>
          )}

          {activeCount === 0 && (
            <Card>
              <Empty>Aktif çalışan yok. “Ekle / düzenle”den ekleyebilirsin.</Empty>
            </Card>
          )}

          {passive.length > 0 && (
            <CollapsibleCard title={`Pasif çalışanlar (${passive.length})`} openLabel="göster">
              <ul className="divide-y divide-stone-100 text-sm">
                {passive.map((e) => (
                  <li key={e.id} className="py-2 text-stone-500">
                    {e.full_name}
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-stone-500">
                Tekrar aktifleştirmek için “Ekle / düzenle” → Çalışanlar.
              </p>
            </CollapsibleCard>
          )}

          <p className="text-xs text-stone-500">
            Çalışan, sabitlemediğin sürece son 30 günde en çok vardiya yaptığı standın kartında
            görünür. “sabit” yazanlar elle sabitlenmiş.
          </p>
        </>
      )}
    </>
  )
}

/* ------------------------------------------------------------ Çalışan */

function EmployeeTile({
  placed,
  stands,
  standName,
  isOpen,
  onToggle,
  onChanged,
}: {
  placed: Placed
  stands: Stand[]
  standName: (id: string) => string
  isOpen: boolean
  onToggle: () => void
  onChanged: () => void
}) {
  const { employee: e, history, pinned } = placed
  const total = history.reduce((s, h) => s + h.count, 0)

  return (
    <li className="py-2">
      <button onClick={onToggle} className="flex w-full items-center gap-3 text-left">
        <Avatar name={e.full_name} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-sm font-medium text-stone-900">{e.full_name}</span>
            {pinned && (
              <span className="rounded bg-gold-100 px-1.5 py-0.5 text-[10px] font-semibold text-stone-700" title="Elle sabitlendi">
                sabit
              </span>
            )}
          </span>
          {e.wage_mode === 'odemesiz' && (
            <span className="text-[11px] text-stone-500">ortak · ödeme yok</span>
          )}
        </span>
        <span className="shrink-0 text-[11px] text-brand-700">{isOpen ? '▴' : '▾'}</span>
      </button>

      {isOpen && (
        <div className="mt-2 space-y-3 pl-13">
          {e.phone && (
            <a
              href={`tel:${e.phone.replace(/\s/g, '')}`}
              className="inline-flex items-center gap-1 rounded-lg bg-stone-100 px-2.5 py-1.5 text-xs font-medium text-stone-700 active:bg-stone-200"
            >
              {e.phone}
            </a>
          )}

          <p className="text-xs text-stone-500">
            İşe başlama: <strong className="text-stone-700">{formatTarih(e.ise_baslama)}</strong>
          </p>

          <p className="text-xs text-stone-500">
            {total === 0
              ? 'Son 30 günde vardiyası yok.'
              : `Son 30 günde: ${history.map((h) => `${standName(h.standId)} ${h.count}`).join(' · ')}`}
          </p>

          <HomeStandPicker employee={e} stands={stands} onSaved={onChanged} />
          <NoteEditor employee={e} onSaved={onChanged} />
        </div>
      )}
    </li>
  )
}

/** "Genelde gittiği stand"ı elle sabitleme. */
function HomeStandPicker({
  employee,
  stands,
  onSaved,
}: {
  employee: Employee
  stands: Stand[]
  onSaved: () => void
}) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function change(value: string) {
    setBusy(true)
    setError(null)
    const { error } = await supabase
      .from('employees')
      .update({ home_stand_id: value || null })
      .eq('id', employee.id)
    if (error) {
      // Kolon yoksa betik henüz çalıştırılmamış demektir.
      setError(
        /home_stand_id|schema cache|does not exist/i.test(error.message)
          ? 'Stand sabitlemek için Supabase’de 0001_init.sql betiğini bir kez çalıştırman gerekiyor. O zamana kadar kartlar son 30 güne göre otomatik dolar.'
          : errorMessage(error),
      )
    } else {
      const stand = stands.find((st) => st.id === value)
      toast(stand ? `${stand.name} standına sabitlendi` : 'Otomatik yerleşime alındı')
      invalidateRefData()
      onSaved()
    }
    setBusy(false)
  }

  return (
    <div>
      <label className="block">
        <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-stone-500">
          Genelde gittiği stand
        </span>
        <select
          value={employee.home_stand_id ?? ''}
          disabled={busy}
          onChange={(ev) => void change(ev.target.value)}
          className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-base text-stone-900 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 sm:text-sm"
        >
          <option value="">Otomatik (son 30 güne göre)</option>
          {stands.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      {error && <p className="mt-1.5 text-xs text-red-700">{error}</p>}
    </div>
  )
}

/**
 * Kişi hakkında serbest not: adres, IBAN, müsait olmadığı günler…
 * employees.note kolonu veritabanında başından beri vardı.
 */
function NoteEditor({ employee, onSaved }: { employee: Employee; onSaved: () => void }) {
  const [value, setValue] = useState(employee.note ?? '')
  const [busy, setBusy] = useState(false)
  const toast = useToast()
  const [error, setError] = useState<string | null>(null)

  const dirty = value.trim() !== (employee.note ?? '').trim()

  async function save() {
    setBusy(true)
    setError(null)
    const { error } = await supabase
      .from('employees')
      .update({ note: value.trim() || null })
      .eq('id', employee.id)
    if (error) setError(errorMessage(error))
    else {
      toast('Not kaydedildi')
      invalidateRefData()
      onSaved()
    }
    setBusy(false)
  }

  return (
    <div>
      <label className="block">
        <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-stone-500">
          Notlar
        </span>
        <textarea
          value={value}
          onChange={(ev) => setValue(ev.target.value)}
          rows={2}
          placeholder="Adres, IBAN, müsait olmadığı günler…"
          className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-base text-stone-900 outline-none placeholder:text-stone-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 sm:text-sm"
        />
      </label>
      {error && (
        <div className="mt-2">
          <ErrorBox message={error} />
        </div>
      )}
      {dirty && (
        <Button size="sm" className="mt-2" onClick={() => void save()} disabled={busy || !dirty}>
          Notu kaydet
        </Button>
      )}
    </div>
  )
}
