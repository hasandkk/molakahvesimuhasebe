import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { errorMessage } from '../lib/errors'
import { useQuery } from '../lib/useQuery'
import { fetchAllEmployees, fetchAllStands, invalidateRefData } from '../lib/refData'
import { addDays, formatDayMonth, formatShort, formatWeekday, today } from '../lib/date'
import { hhmm } from '../lib/shiftMessage'
import { money } from '../lib/format'
import type { Employee, ShiftAssignment, Stand } from '../lib/types'
import { Button, Card, CollapsibleCard, Empty, ErrorBox, Spinner, Stat } from '../components/ui'

/** Geriye bakılan gün sayısı (bugün dahil). */
const PAST_DAYS = 30
/** İleriye bakılan gün sayısı (bugünden sonra). */
const NEXT_DAYS = 14

/** Bir kişinin tüm zamanlara ait özeti — ayrı sorgularla geliyor. */
type Lifetime = { firstDate: string | null; totalShifts: number }

type Data = {
  employees: Employee[]
  stands: Stand[]
  shifts: ShiftAssignment[]
  lifetime: Map<string, Lifetime>
}

/**
 * Veritabanına yeni tablo ya da fonksiyon eklemeden çalışacak şekilde
 * kuruldu; mevcut vardiya kayıtlarından hesaplanıyor.
 *
 * Son 30 gün ve önümüzdeki 14 gün tek sorguyla geliyor (birkaç yüz satır).
 * "İlk vardiya" ve "toplam vardiya" bütün geçmişi istediği için kişi başına
 * iki küçük sorgu atılıyor: tüm geçmişi tek seferde çekmek Supabase'in
 * 1000 satırlık sınırına takılırdı.
 */
async function load(): Promise<Data> {
  const now = today()
  const [employees, stands, shifts] = await Promise.all([
    fetchAllEmployees(),
    fetchAllStands(),
    supabase
      .from('shift_assignments')
      .select('*')
      .gte('work_date', addDays(now, -(PAST_DAYS - 1)))
      .lte('work_date', addDays(now, NEXT_DAYS))
      .order('work_date'),
  ])
  if (shifts.error) throw shifts.error

  const active = employees.filter((e) => e.is_active)
  const lifetimeRows = await Promise.all(
    active.map(async (e) => {
      const [first, count] = await Promise.all([
        supabase
          .from('shift_assignments')
          .select('work_date')
          .eq('employee_id', e.id)
          .order('work_date', { ascending: true })
          .limit(1),
        supabase
          .from('shift_assignments')
          .select('id', { count: 'exact', head: true })
          .eq('employee_id', e.id)
          .eq('kind', 'vardiya')
          .lte('work_date', now),
      ])
      if (first.error) throw first.error
      if (count.error) throw count.error
      const life: Lifetime = {
        firstDate: (first.data?.[0]?.work_date as string | undefined) ?? null,
        totalShifts: count.count ?? 0,
      }
      return [e.id, life] as const
    }),
  )

  return {
    employees,
    stands,
    shifts: (shifts.data ?? []) as ShiftAssignment[],
    lifetime: new Map(lifetimeRows),
  }
}

/** İki ISO tarih arasındaki gün farkı. */
function daysBetween(from: string, to: string) {
  const a = new Date(from + 'T00:00:00')
  const b = new Date(to + 'T00:00:00')
  return Math.round((b.getTime() - a.getTime()) / 86_400_000)
}

function shiftText(s: ShiftAssignment, standName: string) {
  const range = s.start_time && s.end_time ? `${hhmm(s.start_time)}–${hhmm(s.end_time)}` : ''
  if (s.kind === 'egitim') return `${standName} · eğitim${range ? ` ${range}` : ''}`
  return `${standName} · ${range || 'saat yok'}`
}

export default function Employees() {
  const { data, loading, error, reload } = useQuery(load, [])
  const [expanded, setExpanded] = useState<string | null>(null)

  const now = today()
  const next = addDays(now, 1)

  const standName = useMemo(() => {
    const map = new Map((data?.stands ?? []).map((s) => [s.id, s.name]))
    return (id: string) => map.get(id) ?? '—'
  }, [data])

  const active = useMemo(
    () =>
      (data?.employees ?? [])
        .filter((e) => e.is_active)
        .sort((a, b) => a.full_name.localeCompare(b.full_name, 'tr')),
    [data],
  )
  const passive = useMemo(
    () =>
      (data?.employees ?? [])
        .filter((e) => !e.is_active)
        .sort((a, b) => a.full_name.localeCompare(b.full_name, 'tr')),
    [data],
  )

  const shiftsOf = useMemo(() => {
    const map = new Map<string, ShiftAssignment[]>()
    for (const s of data?.shifts ?? []) {
      map.set(s.employee_id, [...(map.get(s.employee_id) ?? []), s])
    }
    return (id: string) => map.get(id) ?? []
  }, [data])

  /** Bir kişinin önümüzdeki 7 gündeki (yarından itibaren) vardiya sayısı. */
  const next7Of = (id: string) =>
    shiftsOf(id).filter(
      (s) => s.kind === 'vardiya' && s.work_date > now && s.work_date <= addDays(now, 7),
    ).length

  const workingToday = active.filter((e) =>
    shiftsOf(e.id).some((s) => s.work_date === now && s.kind === 'vardiya'),
  )
  const workingTomorrow = active.filter((e) =>
    shiftsOf(e.id).some((s) => s.work_date === next && s.kind === 'vardiya'),
  )
  const idleNextWeek = active.filter((e) => e.wage_mode !== 'odemesiz' && next7Of(e.id) === 0)

  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold text-stone-900">Ekip</h1>
          <p className="text-sm text-stone-500">Kim nerede, ne zamandır çalışıyor</p>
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
          <div className="grid grid-cols-3 gap-3">
            <Stat label="Aktif çalışan" value={active.length} />
            <Stat label="Bugün vardiyada" value={workingToday.length} sub="kişi" />
            <Stat label="Yarın vardiyada" value={workingTomorrow.length} sub="kişi" />
          </div>

          {idleNextWeek.length > 0 && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
              Önümüzdeki 7 günde vardiyası olmayan:{' '}
              <strong>{idleNextWeek.map((e) => e.full_name).join(', ')}</strong>.{' '}
              <Link to="/vardiya" className="font-semibold underline">
                Plana bak →
              </Link>
            </div>
          )}

          <Card title={`Aktif çalışanlar (${active.length})`}>
            {active.length === 0 ? (
              <Empty>Aktif çalışan yok. “Ekle / düzenle”den ekleyebilirsin.</Empty>
            ) : (
              <ul className="divide-y divide-stone-200">
                {active.map((e) => (
                  <EmployeeRow
                    key={e.id}
                    employee={e}
                    shifts={shiftsOf(e.id)}
                    lifetime={data.lifetime.get(e.id) ?? { firstDate: null, totalShifts: 0 }}
                    standName={standName}
                    isOpen={expanded === e.id}
                    onToggle={() => setExpanded(expanded === e.id ? null : e.id)}
                    onChanged={reload}
                  />
                ))}
              </ul>
            )}
          </Card>

          {passive.length > 0 && (
            <CollapsibleCard
              title={`Pasif çalışanlar (${passive.length})`}
              openLabel="göster"
              summary={<span className="text-stone-500">Ayrılmış ya da çalışmayan kişiler.</span>}
            >
              <ul className="divide-y divide-stone-100 text-sm">
                {passive.map((e) => {
                  const last = [...shiftsOf(e.id)].filter((s) => s.work_date <= now).pop()
                  return (
                    <li key={e.id} className="flex justify-between gap-3 py-2">
                      <span className="text-stone-600">{e.full_name}</span>
                      <span className="shrink-0 text-xs text-stone-500">
                        {last ? `son vardiya ${formatShort(last.work_date)}` : 'son 30 günde kaydı yok'}
                      </span>
                    </li>
                  )
                })}
              </ul>
              <p className="mt-2 text-xs text-stone-500">
                Tekrar aktifleştirmek için “Ekle / düzenle” → Çalışanlar.
              </p>
            </CollapsibleCard>
          )}
        </>
      )}
    </>
  )
}

/* ---------------------------------------------------------- Çalışan satırı */

function EmployeeRow({
  employee,
  shifts,
  lifetime,
  standName,
  isOpen,
  onToggle,
  onChanged,
}: {
  employee: Employee
  shifts: ShiftAssignment[]
  lifetime: Lifetime
  standName: (id: string) => string
  isOpen: boolean
  onToggle: () => void
  onChanged: () => void
}) {
  const now = today()
  const next = addDays(now, 1)

  const byDate = useMemo(() => {
    const map = new Map<string, ShiftAssignment[]>()
    for (const s of shifts) map.set(s.work_date, [...(map.get(s.work_date) ?? []), s])
    for (const list of map.values()) {
      list.sort((a, b) => hhmm(a.start_time).localeCompare(hhmm(b.start_time)))
    }
    return map
  }, [shifts])

  const dayText = (date: string) => {
    const list = byDate.get(date) ?? []
    if (list.length === 0) return null
    return list.map((s) => shiftText(s, standName(s.stand_id))).join(' + ')
  }

  const todayText = dayText(now)
  const tomorrowText = dayText(next)

  const past = shifts.filter((s) => s.work_date <= now)
  const pastShifts = past.filter((s) => s.kind === 'vardiya')
  const pastDays = new Set(pastShifts.map((s) => s.work_date)).size
  const next7 = shifts.filter(
    (s) => s.kind === 'vardiya' && s.work_date > now && s.work_date <= addDays(now, 7),
  ).length

  /** Son 30 günde stand stand kaç vardiya — "en çok nerede çalışıyor". */
  const perStand = useMemo(() => {
    const map = new Map<string, number>()
    for (const s of pastShifts) map.set(s.stand_id, (map.get(s.stand_id) ?? 0) + 1)
    return [...map.entries()].sort((a, b) => b[1] - a[1])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shifts])

  const trainings = past.filter((s) => s.kind === 'egitim').length
  const sinceDays = lifetime.firstDate ? daysBetween(lifetime.firstDate, now) : null

  return (
    <li className="py-3">
      <button onClick={onToggle} className="flex w-full items-start justify-between gap-3 text-left">
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="text-sm font-semibold text-stone-900">{employee.full_name}</span>
            {employee.wage_mode === 'odemesiz' && (
              <span className="rounded-md bg-stone-200 px-1.5 py-0.5 text-[10px] font-semibold text-stone-600">
                ödeme yok
              </span>
            )}
          </span>
          <span className="mt-1 block text-xs">
            <span className="text-stone-500">Bugün: </span>
            <span className={todayText ? 'font-medium text-stone-800' : 'text-stone-400'}>
              {todayText ?? 'vardiya yok'}
            </span>
          </span>
          <span className="block text-xs">
            <span className="text-stone-500">Yarın: </span>
            <span className={tomorrowText ? 'font-medium text-stone-800' : 'text-stone-400'}>
              {tomorrowText ?? 'vardiya yok'}
            </span>
          </span>
          <span className="mt-0.5 block text-[11px] text-stone-500">
            7 gün içinde {next7} vardiya · son 30 günde {pastShifts.length} vardiya
          </span>
        </span>
        <span className="shrink-0 pt-0.5 text-[11px] text-brand-700">{isOpen ? 'gizle ▴' : 'detay ▾'}</span>
      </button>

      {employee.phone && (
        <a
          href={`tel:${employee.phone.replace(/\s/g, '')}`}
          className="mt-2 inline-flex items-center gap-1 rounded-lg bg-stone-100 px-2.5 py-1.5 text-xs font-medium text-stone-700 active:bg-stone-200"
        >
          📞 {employee.phone}
        </a>
      )}

      {isOpen && (
        <div className="mt-3 space-y-3">
          {/* Önümüzdeki günler: nerede çalışacak */}
          <section className="rounded-xl bg-stone-50 p-2.5">
            <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-stone-500">
              Önümüzdeki {NEXT_DAYS} gün
            </h3>
            <ul className="space-y-0.5">
              {Array.from({ length: NEXT_DAYS }, (_, i) => addDays(now, i + 1)).map((date) => {
                const text = dayText(date)
                return (
                  <li key={date} className="flex gap-2 text-xs">
                    <span className="w-20 shrink-0 tabular-nums text-stone-500">
                      {formatWeekday(date)} {formatDayMonth(date)}
                    </span>
                    <span className={text ? 'text-stone-800' : 'text-stone-400'}>{text ?? '—'}</span>
                  </li>
                )
              })}
            </ul>
          </section>

          {/* Geçmiş ve genel bilgi */}
          <section className="grid grid-cols-2 gap-2 text-xs">
            <Info label="İlk vardiya">
              {lifetime.firstDate ? (
                <>
                  {formatShort(lifetime.firstDate)}
                  {sinceDays !== null && sinceDays >= 0 && (
                    <span className="block text-stone-500">{sinceDays} gündür</span>
                  )}
                </>
              ) : (
                'kayıt yok'
              )}
            </Info>
            <Info label="Toplam vardiya">{lifetime.totalShifts}</Info>
            <Info label="Son 30 gün">
              {pastShifts.length} vardiya · {pastDays} gün
              {trainings > 0 && <span className="block text-amber-700">{trainings} eğitim</span>}
            </Info>
            <Info label="Ücret">
              {employee.wage_mode === 'odemesiz'
                ? 'Ödeme yok'
                : employee.daily_wage !== null
                  ? `Kademeli · özel ${money(employee.daily_wage)}`
                  : 'Kademeli'}
            </Info>
          </section>

          {perStand.length > 0 && (
            <section className="text-xs">
              <h3 className="mb-1 font-semibold uppercase tracking-wide text-stone-500">
                Son 30 günde çalıştığı standlar
              </h3>
              <ul className="space-y-0.5">
                {perStand.map(([standId, count]) => (
                  <li key={standId} className="flex justify-between gap-2">
                    <span className="text-stone-700">{standName(standId)}</span>
                    <span className="tabular-nums text-stone-600">{count} vardiya</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <NoteEditor employee={employee} onSaved={onChanged} />

          <div className="flex flex-wrap gap-2">
            <Link
              to="/vardiya"
              className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700"
            >
              Vardiya planı →
            </Link>
            <Link
              to="/maas"
              className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700"
            >
              Maaş →
            </Link>
          </div>
        </div>
      )}
    </li>
  )
}

function Info({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-stone-200 px-2.5 py-2">
      <div className="text-[10px] font-medium uppercase tracking-wide text-stone-500">{label}</div>
      <div className="mt-0.5 font-medium text-stone-800">{children}</div>
    </div>
  )
}

/* -------------------------------------------------------------- Notlar */

/**
 * Kişi hakkında serbest not: adres, IBAN, beden, müsait olmadığı günler…
 * employees.note kolonu veritabanında başından beri vardı ama hiçbir ekran
 * kullanmıyordu; yeni tablo gerekmedi.
 */
function NoteEditor({ employee, onSaved }: { employee: Employee; onSaved: () => void }) {
  const [value, setValue] = useState(employee.note ?? '')
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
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
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
      invalidateRefData()
      onSaved()
    }
    setBusy(false)
  }

  return (
    <section>
      <label className="block">
        <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-stone-500">
          Notlar
        </span>
        <textarea
          value={value}
          onChange={(e) => setValue(e.target.value)}
          rows={3}
          placeholder="Adres, IBAN, müsait olmadığı günler, kişisel notlar…"
          className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-base text-stone-900 outline-none placeholder:text-stone-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 sm:text-sm"
        />
      </label>
      {error && (
        <div className="mt-2">
          <ErrorBox message={error} />
        </div>
      )}
      {(dirty || saved) && (
        <Button size="sm" className="mt-2" onClick={() => void save()} disabled={busy || !dirty}>
          {saved ? '✓ Kaydedildi' : 'Notu kaydet'}
        </Button>
      )}
    </section>
  )
}
