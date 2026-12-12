import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useQuery } from '../lib/useQuery'
import { fetchActiveStands, fetchAllEmployees } from '../lib/refData'
import { formatLong, today, tomorrow, weekDays } from '../lib/date'
import { buildShiftMessage, groupByStand, groupLabel } from '../lib/shiftMessage'
import type { Employee, ShiftAssignment, Stand } from '../lib/types'
import { useToast } from '../components/toast'
import { fetchPosSales, totals } from '../lib/benimpos'
import { fetchHedefler, standKey, yuzde } from '../lib/hedef'
import { fetchReminders } from '../lib/payments'
import { money } from '../lib/format'
import { PaymentReminders } from '../components/PaymentReminders'
import { GunSonuCard } from '../components/GunSonuCard'
import { StandName, Button, Card, Empty, ErrorBox, Skeleton, Spinner } from '../components/ui'

type Data = {
  stands: Stand[]
  employees: Employee[]
  tomorrowShifts: ShiftAssignment[]
  weekShifts: number
  soldTodayStandIds: Set<string>
}

async function load(): Promise<Data> {
  const day = today()
  const next = tomorrow()
  const week = weekDays(day)

  const [stands, employees, shifts, weekRows, sales] = await Promise.all([
    fetchActiveStands(),
    fetchAllEmployees(),
    supabase.from('shift_assignments').select('*').eq('work_date', next),
    supabase
      .from('shift_assignments')
      .select('kind')
      .gte('work_date', week[0])
      .lte('work_date', week[6]),
    supabase.from('stock_sales').select('stand_id').eq('sale_date', day),
  ])

  const err = shifts.error ?? weekRows.error ?? sales.error
  if (err) throw err

  return {
    stands,
    employees,
    tomorrowShifts: (shifts.data ?? []) as ShiftAssignment[],
    weekShifts: (weekRows.data ?? []).filter((r) => r.kind !== 'egitim').length,
    soldTodayStandIds: new Set((sales.data ?? []).map((s) => s.stand_id)),
  }
}

export default function Dashboard() {
  const { data, loading, error } = useQuery(load, [])
  const toast = useToast()

  const nameOf = useMemo(() => {
    const map = new Map((data?.employees ?? []).map((e) => [e.id, e.full_name]))
    return (a: ShiftAssignment) => map.get(a.employee_id) ?? '—'
  }, [data])

  const groups = useMemo(
    () => groupByStand(data?.tomorrowShifts ?? [], nameOf),
    [data, nameOf],
  )

  /** Eğitim vardiya sayılmaz: sadece eğitim varsa stand hâlâ "atama yok". */
  const emptyStands = (data?.stands ?? []).filter(
    (s) => !(groups.get(s.id) ?? []).some((g) => g.kind !== 'egitim'),
  )
  const missingSales = (data?.stands ?? []).filter((s) => !data?.soldTodayStandIds.has(s.id))

  const message = data ? buildShiftMessage(tomorrow(), data.stands, groups, nameOf) : ''

  async function copyMessage() {
    try {
      await navigator.clipboard.writeText(message)
      toast('Mesaj kopyalandı — gruba yapıştırabilirsin')
    } catch {
      /* pano yoksa sessiz geç */
    }
  }

  return (
    <>
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-stone-900">Özet</h1>
        <p className="text-sm text-stone-500">{formatLong(today())}</p>
      </div>

      {error && <ErrorBox message={error} />}
      {loading && !data && <Spinner />}

      <BugunSeridi
        tomorrowLabel={data ? `${data.stands.length - emptyStands.length}/${data.stands.length}` : '—'}
        tomorrowOk={!!data && emptyStands.length === 0}
      />

      <PaymentReminders />

      <GunSonuCard />

      {data && (
        <>
          {emptyStands.length > 0 && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
              Yarın <strong>{emptyStands.map((s) => s.name).join(', ')}</strong> için kimse
              atanmamış.{' '}
              <Link to="/vardiya" className="font-semibold underline">
                Planı yap →
              </Link>
            </div>
          )}

          {/* Asıl günlük iş: yarının planını görüp gruba atmak. */}
          <Card
            title={`Yarın — ${formatLong(tomorrow())}`}
            collapseKey="ozet-yarin"
            action={
              <Link to="/vardiya" className="text-xs font-medium text-brand-700 hover:underline">
                Düzenle →
              </Link>
            }
          >
            {data.stands.length === 0 ? (
              <Empty>Henüz stand tanımlanmamış.</Empty>
            ) : (
              <ul className="space-y-2">
                {data.stands.map((stand) => {
                  const list = groups.get(stand.id) ?? []
                  return (
                    <li key={stand.id} className="rounded-xl bg-stone-50 px-3 py-2">
                      <div className="text-sm font-medium text-stone-800">
                        <StandName name={stand.name} />
                      </div>
                      {list.length === 0 ? (
                        <div className="text-sm font-medium text-red-700">atama yok</div>
                      ) : (
                        <ul className="mt-0.5 space-y-0.5">
                          {list.map((g) => (
                            <li
                              key={g.id}
                              className={`text-xs ${
                                g.kind === 'egitim' ? 'text-amber-700' : 'text-stone-600'
                              }`}
                            >
                              <span className="tabular-nums">{groupLabel(g)}</span>
                              {' · '}
                              {g.items.map(nameOf).join(', ')}
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}

            {data.stands.length > 0 && (
              <Button className="mt-3 w-full" onClick={() => void copyMessage()}>
                Gruba atılacak mesajı kopyala
              </Button>
            )}
          </Card>

          <Card
            title="Bugün satış girilmeyen standlar"
            collapseKey="ozet-satis-girilmeyen"
            action={
              <Link to="/stok" className="text-xs font-medium text-brand-700 hover:underline">
                Gir →
              </Link>
            }
          >
            {data.stands.length > 0 && missingSales.length === 0 ? (
              <p className="text-sm text-emerald-700">Tüm standların satışı girilmiş ✓</p>
            ) : (
              <ul className="space-y-1 text-sm text-stone-700">
                {missingSales.map((s) => (
                  <li key={s.id}>• {s.name}</li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </>
  )
}

/**
 * Özetin en üstündeki tek satır: bugünkü ciro (hedefe göre), yarının
 * planı, geciken ödemeler. Kaydırmadan en önemli üç bilgi.
 */
function BugunSeridi({ tomorrowLabel, tomorrowOk }: { tomorrowLabel: string; tomorrowOk: boolean }) {
  const { data } = useQuery(async () => {
    const day = today()
    const [pos, hedef, stands, reminders] = await Promise.all([
      fetchPosSales({ startDate: day, startTime: '00:00:00', endDate: day, endTime: '23:59:59' }).catch(() => null),
      fetchHedefler().catch(() => new Map<string, number>()),
      fetchActiveStands(),
      fetchReminders().catch(() => []),
    ])
    const ciro = pos ? totals(pos.sales).revenue : null
    const hedefToplam = stands.reduce((n, st) => n + (hedef.get(standKey(st.id)) ?? 0), 0)
    return { ciro, hedefToplam, overdue: reminders.filter((i) => i.status === 'gecikti').length }
  }, [])

  const tile = 'min-w-0 rounded-2xl border border-stone-200 bg-white px-3 py-2.5 shadow-sm active:bg-stone-50'
  return (
    <div className="grid grid-cols-3 gap-2">
      <Link to="/ciro" className={tile}>
        <span className="block text-[11px] font-medium text-stone-500">Bugün ciro</span>
        <span className="block truncate text-base font-bold tabular-nums text-stone-900">
          {data ? (data.ciro === null ? '—' : money(Math.round(data.ciro))) : <Skeleton className="mt-1 h-5 w-16" />}
        </span>
        <span className="block truncate text-[11px] text-stone-500">
          {data?.ciro != null && data.hedefToplam > 0 ? `hedef %${yuzde(data.ciro, data.hedefToplam)}` : 'şu ana kadar'}
        </span>
      </Link>
      <Link to="/vardiya" className={tile}>
        <span className="block text-[11px] font-medium text-stone-500">Yarın</span>
        <span className={`block text-base font-bold tabular-nums ${tomorrowOk ? 'text-emerald-700' : 'text-amber-700'}`}>{tomorrowLabel}</span>
        <span className="block truncate text-[11px] text-stone-500">stand atandı</span>
      </Link>
      <Link to="/harcama" className={tile}>
        <span className="block text-[11px] font-medium text-stone-500">Ödemeler</span>
        <span className={`block text-base font-bold tabular-nums ${data?.overdue ? 'text-red-700' : 'text-emerald-700'}`}>
          {data ? data.overdue : <Skeleton className="mt-1 h-5 w-8" />}
        </span>
        <span className="block truncate text-[11px] text-stone-500">{data?.overdue ? 'gecikmiş' : 'gecikme yok'}</span>
      </Link>
    </div>
  )
}
