import { Link } from 'react-router-dom'
import { useQuery } from '../lib/useQuery'
import { fetchReminders } from '../lib/payments'
import { fetchAllStands } from '../lib/refData'
import { money } from '../lib/format'
import { formatShort } from '../lib/date'
import { Card, StandDot } from './ui'

/**
 * Özet ekranındaki hatırlatma: geciken ve önümüzdeki 7 gün içindeki
 * ödemeler. Ödeme kaydı Harcama ekranında yapılıyor; burası sadece uyarır.
 * Tablolar yoksa (betik çalışmamış) sessizce gizlenir.
 */
export function PaymentReminders() {
  const { data } = useQuery(async () => {
    try {
      const [items, stands] = await Promise.all([fetchReminders(), fetchAllStands()])
      return { items, stands }
    } catch {
      return { items: [], stands: [] }
    }
  }, [])

  if (!data || data.items.length === 0) return null
  const overdue = data.items.filter((i) => i.status === 'gecikti')
  const standName = (id: string | null) => data.stands.find((s) => s.id === id)?.name ?? null

  return (
    <Card
      title={overdue.length ? `${overdue.length} geciken ödeme` : 'Yaklaşan ödemeler'}
      className={overdue.length ? 'border-red-200' : ''}
      collapseKey="ozet-odemeler"
      action={
        <Link to="/harcama" className="text-xs font-medium text-brand-700 hover:underline">
          Harcamalar →
        </Link>
      }
    >
      <ul className="divide-y divide-stone-100">
        {data.items.map((i) => (
          <li key={i.key}>
            <Link to="/harcama" className="flex items-center justify-between gap-3 py-2">
              <span className="min-w-0">
                <span className="flex items-center gap-1.5">
                  {i.stand_id && <StandDot name={standName(i.stand_id)} />}
                  <span className="truncate text-sm font-medium text-stone-800">{i.name}</span>
                </span>
                <span
                  className={`text-xs font-medium ${
                    i.status === 'gecikti' ? 'text-red-700' : i.status === 'bugun' ? 'text-amber-800' : 'text-stone-500'
                  }`}
                >
                  {i.status === 'gecikti'
                    ? `${-i.daysLeft} gün gecikti`
                    : i.status === 'bugun'
                      ? 'Bugün'
                      : `${i.daysLeft} gün kaldı`}{' '}
                  · {formatShort(i.due_date)}
                </span>
              </span>
              <span className="shrink-0 text-sm font-bold tabular-nums text-stone-900">
                {i.amount === null ? <span className="font-medium text-stone-400">tutar ?</span> : money(i.amount)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  )
}
