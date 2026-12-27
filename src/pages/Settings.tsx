import { useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { errorMessage } from '../lib/errors'
import { useToast } from '../components/toast'
import { useQuery } from '../lib/useQuery'
import { invalidateRefData } from '../lib/refData'
import {
  countRows,
  databaseHost,
  downloadBackup,
  exportAll,
  importAll,
  parseBackup,
  type Backup,
  type TableResult,
} from '../lib/backup'
import { formatTarih } from '../lib/date'
import { money, parseNumber } from '../lib/format'
import { WAGE_MODE_LABELS, type Employee, type Product, type ProductVariant, type Stand, type WageMode } from '../lib/types'
import {
  Button,
  Card,
  CollapsibleCard,
  Empty,
  ErrorBox,
  Field,
  Input,
  Select,
  Spinner,
  Tabs,
} from '../components/ui'

type Tab = 'standlar' | 'calisanlar' | 'urunler'

const DEFAULT_VARIANTS = [
  { size_label: '100g', unit: 'adet' as const, grams: 100, sort_order: 1 },
  { size_label: '250g', unit: 'adet' as const, grams: 250, sort_order: 2 },
  { size_label: '500g', unit: 'adet' as const, grams: 500, sort_order: 3 },
  { size_label: '1kg', unit: 'adet' as const, grams: 1000, sort_order: 4 },
  { size_label: 'Dökme', unit: 'kg' as const, grams: null, sort_order: 5 },
]

export default function Settings() {
  const [tab, setTab] = useState<Tab>('standlar')
  const { displayName, signOut } = useAuth()

  return (
    <>
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-stone-900">Tanımlar</h1>
        <p className="text-sm text-stone-500">Standlar, çalışanlar, ürünler, yedek ve hesap</p>
      </div>

      <Tabs
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'standlar', label: 'Standlar' },
          { id: 'calisanlar', label: 'Çalışanlar' },
          { id: 'urunler', label: 'Ürünler' },
        ]}
      />

      {tab === 'standlar' && <StandsPanel />}
      {tab === 'calisanlar' && <EmployeesPanel />}
      {tab === 'urunler' && <ProductsPanel />}

      <BackupCard />

      {/* Çıkış başlıkta yanlışlıkla basılıyordu; ayda bir gerekiyor, buraya alındı. */}
      <Card title="Hesap">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs text-stone-500">Giriş yapan</div>
            <div className="truncate text-sm font-medium text-stone-800">{displayName}</div>
          </div>
          <Button variant="danger" size="sm" className="shrink-0" onClick={() => void signOut()}>
            Çıkış yap
          </Button>
        </div>
      </Card>
    </>
  )
}

function StandsPanel() {
  const toast = useToast()
  const [name, setName] = useState('')
  const [location, setLocation] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState({ name: '', location: '' })
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  const { data, loading, error, reload } = useQuery(async () => {
    const { data, error } = await supabase.from('stands').select('*').order('sort_order').order('name')
    if (error) throw error
    return (data ?? []) as Stand[]
  }, [])

  async function run(fn: () => Promise<{ error: { message: string } | null }>, done: string) {
    setBusy(true)
    setActionError(null)
    const { error } = await fn()
    if (error) setActionError(errorMessage(error))
    else {
      toast(done)
      invalidateRefData()
      reload()
    }
    setBusy(false)
    return !error
  }

  async function add() {
    if (!name.trim()) return
    const ok = await run(async () =>
      supabase
        .from('stands')
        .insert({ name: name.trim(), location: location.trim() || null, sort_order: (data?.length ?? 0) + 1 }),
      `${name.trim()} eklendi`,
    )
    if (ok) {
      setName('')
      setLocation('')
    }
  }

  function startEdit(stand: Stand) {
    setEditing(stand.id)
    setDraft({ name: stand.name, location: stand.location ?? '' })
    setActionError(null)
  }

  async function saveEdit(stand: Stand) {
    if (!draft.name.trim()) {
      setActionError('Stand adı boş olamaz.')
      return
    }
    const ok = await run(async () =>
      supabase
        .from('stands')
        .update({ name: draft.name.trim(), location: draft.location.trim() || null })
        .eq('id', stand.id),
      'Stand güncellendi',
    )
    if (ok) setEditing(null)
  }

  async function toggle(stand: Stand) {
    await run(
      async () => supabase.from('stands').update({ is_active: !stand.is_active }).eq('id', stand.id),
      stand.is_active ? `${stand.name} pasife alındı` : `${stand.name} aktif`,
    )
  }

  return (
    <>
      <CollapsibleCard title="Yeni stand" openLabel="ekle">
        {actionError && <div className="mb-3"><ErrorBox message={actionError} /></div>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Stand adı">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Örn: Kızılay Standı" />
          </Field>
          <Field label="Konum (isteğe bağlı)">
            <Input value={location} onChange={(e) => setLocation(e.target.value)} />
          </Field>
        </div>
        <Button className="mt-3" onClick={() => void add()} disabled={busy}>
          Stand ekle
        </Button>
      </CollapsibleCard>

      <Card title="Standlar">
        {error && <ErrorBox message={error} />}
        {loading && !data && <Spinner />}
        {data && data.length === 0 && <Empty>Henüz stand yok.</Empty>}
        <ul className="divide-y divide-stone-100">
          {data?.map((stand) => (
            <li key={stand.id} className="py-2.5 text-sm">
              {editing === stand.id ? (
                <div className="space-y-2">
                  <Field label="Stand adı">
                    <Input
                      value={draft.name}
                      onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                    />
                  </Field>
                  <Field label="Konum">
                    <Input
                      value={draft.location}
                      onChange={(e) => setDraft((d) => ({ ...d, location: e.target.value }))}
                    />
                  </Field>
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => void saveEdit(stand)} disabled={busy}>
                      Kaydet
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => setEditing(null)} disabled={busy}>
                      Vazgeç
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div
                      className={`truncate ${stand.is_active ? 'text-stone-800' : 'text-stone-400 line-through'}`}
                    >
                      {stand.name}
                    </div>
                    {stand.location && <div className="text-xs text-stone-500">{stand.location}</div>}
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <Button variant="secondary" size="sm" onClick={() => startEdit(stand)} disabled={busy}>
                      Düzenle
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => void toggle(stand)} disabled={busy}>
                      {stand.is_active ? 'Pasifleştir' : 'Aktifleştir'}
                    </Button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-stone-500">
          Stand silme yoktur: silinseydi o standın tüm satış, sayım ve vardiya geçmişi de silinirdi.
          Kullanmadığın standı <strong>pasifleştir</strong> — ekranlarda görünmez ama geçmişi durur.
        </p>
      </Card>
    </>
  )
}

/** Silme onayı için: bu çalışana bağlı kaç kayıt var? */
type DeleteTarget = { id: string; name: string; shifts: number; bonuses: number }

/** Arama için: büyük/küçük harf ve Türkçe harf farkını yok say ("sevval" → Şevval). */
function normalize(text: string) {
  return text
    .toLocaleLowerCase('tr')
    .replace(/ç/g, 'c')
    .replace(/ğ/g, 'g')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ş/g, 's')
    .replace(/ü/g, 'u')
    .trim()
}

function EmployeesPanel() {
  const toast = useToast()
  const [query, setQuery] = useState('')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [wage, setWage] = useState('')
  const [mode, setMode] = useState<WageMode>('kademeli')
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState({ name: '', phone: '', wage: '' })
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  const { data, loading, error, reload } = useQuery(async () => {
    const { data, error } = await supabase.from('employees').select('*').order('full_name')
    if (error) throw error
    return (data ?? []) as Employee[]
  }, [])

  async function run(fn: () => Promise<{ error: { message: string } | null }>, done: string) {
    setBusy(true)
    setActionError(null)
    const { error } = await fn()
    if (error) setActionError(errorMessage(error))
    else {
      toast(done)
      invalidateRefData()
      reload()
    }
    setBusy(false)
    return !error
  }

  async function add() {
    if (!name.trim()) return
    const ok = await run(async () =>
      supabase.from('employees').insert({
        full_name: name.trim(),
        phone: phone.trim() || null,
        daily_wage: wage.trim() ? parseNumber(wage) : null,
        wage_mode: mode,
      }),
      `${name.trim()} eklendi`,
    )
    if (ok) {
      setName('')
      setPhone('')
      setWage('')
      setMode('kademeli')
    }
  }

  function startEdit(employee: Employee) {
    setEditing(employee.id)
    setDeleteTarget(null)
    setDraft({
      name: employee.full_name,
      phone: employee.phone ?? '',
      wage: employee.daily_wage === null ? '' : String(employee.daily_wage),
    })
    setActionError(null)
  }

  async function saveEdit(employee: Employee) {
    if (!draft.name.trim()) {
      setActionError('Ad soyad boş olamaz.')
      return
    }
    const ok = await run(async () =>
      supabase
        .from('employees')
        .update({
          full_name: draft.name.trim(),
          phone: draft.phone.trim() || null,
          daily_wage: draft.wage.trim() ? parseNumber(draft.wage) : null,
        })
        .eq('id', employee.id),
      'Çalışan güncellendi',
    )
    if (ok) setEditing(null)
  }

  async function changeMode(employee: Employee, next: WageMode) {
    await run(
      async () => supabase.from('employees').update({ wage_mode: next }).eq('id', employee.id),
      'Ücret türü değişti',
    )
  }

  async function toggle(employee: Employee) {
    await run(async () =>
      supabase.from('employees').update({ is_active: !employee.is_active }).eq('id', employee.id),
      employee.is_active ? `${employee.full_name} pasife alındı` : `${employee.full_name} aktif`,
    )
  }

  /** Silmeden önce neyin gideceğini say — vardiya ve primler cascade ile silinir. */
  async function askDelete(employee: Employee) {
    setBusy(true)
    setActionError(null)
    setEditing(null)
    const [shifts, bonuses] = await Promise.all([
      supabase
        .from('shift_assignments')
        .select('id', { count: 'exact', head: true })
        .eq('employee_id', employee.id),
      supabase
        .from('employee_bonuses')
        .select('id', { count: 'exact', head: true })
        .eq('employee_id', employee.id),
    ])
    if (shifts.error || bonuses.error) {
      setActionError(errorMessage(shifts.error ?? bonuses.error))
      setBusy(false)
      return
    }
    setDeleteTarget({
      id: employee.id,
      name: employee.full_name,
      shifts: shifts.count ?? 0,
      bonuses: bonuses.count ?? 0,
    })
    setBusy(false)
  }

  const filtered = useMemo(() => {
    const list = data ?? []
    const q = normalize(query)
    if (!q) return list
    const digits = q.replace(/\D/g, '')
    return list.filter(
      (e) =>
        normalize(e.full_name).includes(q) ||
        (digits.length >= 3 && (e.phone ?? '').replace(/\D/g, '').includes(digits)),
    )
  }, [data, query])

  async function confirmDelete() {
    if (!deleteTarget) return
    const ok = await run(
      async () => supabase.from('employees').delete().eq('id', deleteTarget.id),
      `${deleteTarget.name} silindi`,
    )
    if (ok) setDeleteTarget(null)
  }

  return (
    <>
      <CollapsibleCard title="Yeni çalışan" openLabel="ekle">
        {actionError && <div className="mb-3"><ErrorBox message={actionError} /></div>}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Ad soyad">
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Telefon">
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" />
          </Field>
          <Field label="Yevmiye (₺)" hint="Boş bırakırsan genel son kademe ücreti geçerli">
            <Input value={wage} onChange={(e) => setWage(e.target.value)} inputMode="decimal" />
          </Field>
        </div>
        <Field label="Ücret modeli" className="mt-3">
          <Select value={mode} onChange={(e) => setMode(e.target.value as WageMode)}>
            {(Object.keys(WAGE_MODE_LABELS) as WageMode[]).map((k) => (
              <option key={k} value={k}>
                {WAGE_MODE_LABELS[k]}
              </option>
            ))}
          </Select>
        </Field>
        <p className="mt-1 text-xs text-stone-500">
          Kaydettiğin gün <strong>işe başlama günü</strong> olarak tutulur. Yeni çalışan{' '}
          <strong>kademeli</strong> başlar: çalıştığı ilk günler düşük yevmiye, sonrası tam ücret
          (tutarlar Maaş → Ücret kademeleri'nde). Ortaklar ve ücretsiz çalışanlar için “ödeme yok” seç — o kişiye yevmiye
          hesaplanmaz, sadece prim yazılabilir.
        </p>
        <Button className="mt-3" onClick={() => void add()} disabled={busy}>
          Çalışan ekle
        </Button>
      </CollapsibleCard>

      <Card
        title="Çalışanlar"
        action={
          data && data.length > 0 ? (
            <span className="text-xs text-stone-500">
              {filtered.length === data.length ? `${data.length} kişi` : `${filtered.length} / ${data.length}`}
            </span>
          ) : undefined
        }
      >
        {error && <ErrorBox message={error} />}
        {loading && !data && <Spinner />}
        {data && data.length === 0 && <Empty>Henüz çalışan yok.</Empty>}
        {data && data.length > 0 && (
          <div className="relative mb-2">
            <svg
              viewBox="0 0 24 24"
              aria-hidden
              className="pointer-events-none absolute left-3 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-stone-400"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.8}
              strokeLinecap="round"
            >
              <circle cx="11" cy="11" r="6.5" />
              <path d="m16 16 4.5 4.5" />
            </svg>
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="İsim ya da telefon ara"
              aria-label="Çalışan ara"
              className="pl-10"
            />
          </div>
        )}
        {data && data.length > 0 && filtered.length === 0 && (
          <Empty>“{query}” ile eşleşen çalışan yok.</Empty>
        )}
        <ul className="divide-y divide-stone-100">
          {filtered.map((employee) => (
            <li key={employee.id} className="py-2.5 text-sm">
              {editing === employee.id ? (
                <div className="space-y-2">
                  <Field label="Ad soyad">
                    <Input
                      value={draft.name}
                      onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                    />
                  </Field>
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="Telefon">
                      <Input
                        value={draft.phone}
                        inputMode="tel"
                        onChange={(e) => setDraft((d) => ({ ...d, phone: e.target.value }))}
                      />
                    </Field>
                    <Field label="Yevmiye (₺)">
                      <Input
                        value={draft.wage}
                        inputMode="decimal"
                        onChange={(e) => setDraft((d) => ({ ...d, wage: e.target.value }))}
                      />
                    </Field>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => void saveEdit(employee)} disabled={busy}>
                      Kaydet
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => setEditing(null)} disabled={busy}>
                      Vazgeç
                    </Button>
                  </div>
                </div>
              ) : deleteTarget?.id === employee.id ? (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3">
                  <p className="text-sm font-semibold text-red-800">
                    {deleteTarget.name} silinsin mi?
                  </p>
                  {deleteTarget.shifts + deleteTarget.bonuses > 0 ? (
                    <>
                      <p className="mt-1 text-xs text-red-800">
                        Bu kişinin <strong>{deleteTarget.shifts} vardiya kaydı</strong>
                        {deleteTarget.bonuses > 0 && (
                          <>
                            {' '}
                            ve <strong>{deleteTarget.bonuses} prim kaydı</strong>
                          </>
                        )}{' '}
                        var. Silersen bunlar da silinir ve geçmiş maaş hesapları değişir.
                      </p>
                      <p className="mt-1 text-xs text-red-700">
                        İşten ayrıldıysa silmek yerine <strong>pasifleştir</strong>: listelerde
                        görünmez ama geçmişi korunur.
                      </p>
                    </>
                  ) : (
                    <p className="mt-1 text-xs text-red-800">
                      Bu kişiye bağlı vardiya veya prim kaydı yok, güvenle silinebilir.
                    </p>
                  )}
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button variant="secondary" size="sm" onClick={() => setDeleteTarget(null)} disabled={busy}>
                      Vazgeç
                    </Button>
                    {deleteTarget.shifts + deleteTarget.bonuses > 0 && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setDeleteTarget(null)
                          void toggle(employee)
                        }}
                        disabled={busy}
                      >
                        Pasifleştir
                      </Button>
                    )}
                    <Button variant="danger" size="sm" onClick={() => void confirmDelete()} disabled={busy}>
                      {deleteTarget.shifts + deleteTarget.bonuses > 0 ? 'Yine de sil' : 'Sil'}
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div
                        className={`truncate ${employee.is_active ? 'text-stone-800' : 'text-stone-400 line-through'}`}
                      >
                        {employee.full_name}
                      </div>
                      <div className="text-xs text-stone-500">
                        {employee.phone ?? '—'}
                        {employee.daily_wage ? ` · ${money(employee.daily_wage)}/gün` : ''}
                      </div>
                      <div className="text-xs text-stone-500">
                        İşe başlama: {formatTarih(employee.ise_baslama)}
                      </div>
                    </div>
                    <div className="flex shrink-0 gap-2">
                      <Button variant="secondary" size="sm" onClick={() => startEdit(employee)} disabled={busy}>
                        Düzenle
                      </Button>
                      <Button variant="secondary" size="sm" onClick={() => void toggle(employee)} disabled={busy}>
                        {employee.is_active ? 'Pasifleştir' : 'Aktifleştir'}
                      </Button>
                      <Button variant="danger" size="sm" onClick={() => void askDelete(employee)} disabled={busy}>
                        Sil
                      </Button>
                    </div>
                  </div>
                  <Select
                    className="mt-2 py-1.5 text-xs"
                    value={employee.wage_mode}
                    disabled={busy}
                    onChange={(e) => void changeMode(employee, e.target.value as WageMode)}
                  >
                    {(Object.keys(WAGE_MODE_LABELS) as WageMode[]).map((k) => (
                      <option key={k} value={k}>
                        {WAGE_MODE_LABELS[k]}
                      </option>
                    ))}
                  </Select>
                </>
              )}
            </li>
          ))}
        </ul>
      </Card>
    </>
  )
}

type ProductWithVariants = Product & { product_variants: ProductVariant[] }

function ProductsPanel() {
  const toast = useToast()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [prices, setPrices] = useState<Record<string, string>>({})

  const { data, loading, error, reload } = useQuery(async () => {
    const { data, error } = await supabase
      .from('products')
      .select('*, product_variants(*)')
      .order('sort_order')
      .order('name')
    if (error) throw error
    const list = (data ?? []) as ProductWithVariants[]
    for (const product of list) {
      product.product_variants.sort((a, b) => a.sort_order - b.sort_order)
    }
    return list
  }, [])

  async function addProduct() {
    if (!name.trim()) return
    setBusy(true)
    setActionError(null)

    const { data: product, error: productError } = await supabase
      .from('products')
      .insert({ name: name.trim(), sort_order: (data?.length ?? 0) + 1 })
      .select('id')
      .single()

    if (productError || !product) {
      setActionError(productError ? errorMessage(productError) : 'Ürün eklenemedi.')
      setBusy(false)
      return
    }

    const { error: variantError } = await supabase
      .from('product_variants')
      .insert(DEFAULT_VARIANTS.map((v) => ({ ...v, product_id: product.id as string })))

    if (variantError) setActionError(errorMessage(variantError))
    else {
      toast(`${name.trim()} eklendi`)
      setName('')
      invalidateRefData()
      reload()
    }
    setBusy(false)
  }

  async function savePrice(variant: ProductVariant) {
    const raw = prices[variant.id]
    if (raw === undefined) return
    setBusy(true)
    setActionError(null)
    const { error } = await supabase
      .from('product_variants')
      .update({ price: raw.trim() === '' ? null : parseNumber(raw) })
      .eq('id', variant.id)
    if (error) setActionError(errorMessage(error))
    else {
      toast(`${variant.size_label} fiyatı kaydedildi`)
      invalidateRefData()
      reload()
    }
    setBusy(false)
  }

  async function toggleProduct(product: Product) {
    setBusy(true)
    const { error } = await supabase
      .from('products')
      .update({ is_active: !product.is_active })
      .eq('id', product.id)
    if (error) setActionError(errorMessage(error))
    else {
      toast(product.is_active ? `${product.name} pasife alındı` : `${product.name} aktif`)
      invalidateRefData()
      reload()
    }
    setBusy(false)
  }

  return (
    <>
      <Card title="Yeni kahve çeşidi">
        {actionError && <div className="mb-3"><ErrorBox message={actionError} /></div>}
        <Field label="Ürün adı" hint="100g / 250g / 500g / 1kg / Dökme gramajları otomatik oluşturulur.">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Örn: Dibek Kahvesi" />
        </Field>
        <Button className="mt-3" onClick={() => void addProduct()} disabled={busy}>
          Ürün ekle
        </Button>
      </Card>

      {error && <ErrorBox message={error} />}
      {loading && !data && <Spinner />}
      {data && data.length === 0 && (
        <Card>
          <Empty>Henüz ürün yok.</Empty>
        </Card>
      )}

      {data?.map((product) => (
        <Card
          key={product.id}
          title={product.is_active ? product.name : `${product.name} (pasif)`}
          action={
            <Button variant="secondary" size="sm" onClick={() => void toggleProduct(product)} disabled={busy}>
              {product.is_active ? 'Pasifleştir' : 'Aktifleştir'}
            </Button>
          }
        >
          <p className="mb-3 text-xs text-stone-500">
            Fiyat bilgi amaçlıdır; kampanya ve çoklu satış olduğu için hiçbir yerde hesaba
            katılmaz.
          </p>
          <ul className="space-y-2">
            {product.product_variants.map((variant) => (
              <li key={variant.id} className="flex items-center gap-2 text-sm">
                <span className="w-24 shrink-0 text-stone-700">
                  {variant.size_label}
                  <span className="ml-1 text-xs text-stone-400">{variant.unit}</span>
                </span>
                <Input
                  inputMode="decimal"
                  className="min-w-0 flex-1 px-2 py-2 text-right"
                  placeholder={variant.price === null ? 'fiyat yok' : ''}
                  value={prices[variant.id] ?? (variant.price === null ? '' : String(variant.price))}
                  onChange={(e) => setPrices((p) => ({ ...p, [variant.id]: e.target.value }))}
                />
                <Button
                  variant="secondary"
                  size="sm"
                  className="shrink-0"
                  onClick={() => void savePrice(variant)}
                  disabled={busy}
                >
                  Kaydet
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      ))}
    </>
  )
}

const TABLE_LABELS: Record<string, string> = {
  stands: 'Standlar',
  employees: 'Çalışanlar',
  products: 'Ürünler',
  product_variants: 'Gramajlar',
  payroll_settings: 'Ücret kademeleri',
  shift_assignments: 'Vardiyalar',
  employee_bonuses: 'Primler',
  employee_advances: 'Avanslar',
  expenses: 'Harcamalar (eski)',
  recurring_payments: 'Düzenli ödemeler',
  payments: 'Harcama / ödeme kayıtları',
  revenue_targets: 'Ciro hedefleri',
  prim_onerileri: 'Prim önerileri',
  asistan_geri_bildirim: 'Asistan geri bildirimleri',
  prim_defteri: 'Prim defteri',
  daily_revenues: 'Günlük ciro (eski)',
  cash_movements: 'Kasa hareketleri (eski)',
  cash_counts: 'Kasa sayımları (eski)',
  stock_counts: 'Stok sayımları',
  stock_count_items: 'Sayım satırları',
  stock_sales: 'Günlük satışlar',
  stock_sale_items: 'Satış satırları',
  stock_transfers: 'Transferler',
  stock_transfer_items: 'Transfer satırları',
}

/**
 * Yedek al / yedeği yükle. Veriyi başka bir Supabase projesine taşımak ve
 * düzenli yedek almak için. Ayrıntı: src/lib/backup.ts
 */
function BackupCard() {
  const toast = useToast()
  const fileRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [results, setResults] = useState<{ title: string; list: TableResult[] } | null>(null)
  const [pending, setPending] = useState<Backup | null>(null)

  async function takeBackup() {
    setError(null)
    setResults(null)
    setBusy('Okunuyor…')
    try {
      const { backup, results } = await exportAll((t) => setBusy(`Okunuyor: ${TABLE_LABELS[t] ?? t}`))
      downloadBackup(backup)
      setResults({ title: `Yedek indirildi — ${countRows(backup)} kayıt`, list: results })
      toast('Yedek dosyası indirildi')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
    setBusy(null)
  }

  async function pickFile(file: File | undefined) {
    if (!file) return
    setError(null)
    setResults(null)
    try {
      setPending(parseBackup(await file.text()))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
    if (fileRef.current) fileRef.current.value = ''
  }

  async function restore() {
    if (!pending) return
    setError(null)
    setBusy('Yükleniyor…')
    try {
      const list = await importAll(pending, (t) => setBusy(`Yükleniyor: ${TABLE_LABELS[t] ?? t}`))
      invalidateRefData()
      setResults({ title: `Yedek yüklendi — ${countRows(pending)} kayıt`, list })
      setPending(null)
      toast('Yedek yüklendi')
    } catch (e) {
      setError(
        `Yükleme yarıda kaldı: ${e instanceof Error ? e.message : String(e)}. ` +
          'Sorunu giderip tekrar yükleyebilirsin; yüklenen kayıtlar kopyalanmaz, üzerine yazılır.',
      )
    }
    setBusy(null)
  }

  return (
    <Card title="Yedek">
      <p className="text-xs text-stone-500">
        Bağlı veritabanı: <span className="font-mono text-stone-700">{databaseHost()}</span>
      </p>
      <p className="mt-2 text-sm text-stone-600">
        Bütün kayıtları (stand, çalışan, vardiya, maaş, stok, harcama) tek bir dosyaya indirir. Aynı dosya
        başka bir veritabanına geri yüklenebilir.
      </p>

      {error && (
        <div className="mt-3">
          <ErrorBox message={error} />
        </div>
      )}

      {pending ? (
        <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-semibold">Bu yedek yüklensin mi?</p>
          <p className="mt-1">
            {new Date(pending.exported_at).toLocaleString('tr-TR')} tarihli, {countRows(pending)} kayıt
            {pending.source ? ` (${pending.source})` : ''}. Şu an bağlı olan{' '}
            <strong>{databaseHost()}</strong> veritabanına yazılacak. Aynı kayıtlar varsa üzerine yazılır,
            hiçbir şey silinmez.
          </p>
          <div className="mt-3 flex gap-2">
            <Button size="sm" onClick={() => void restore()} disabled={busy !== null}>
              Evet, yükle
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setPending(null)} disabled={busy !== null}>
              Vazgeç
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" onClick={() => void takeBackup()} disabled={busy !== null}>
            Yedek al (indir)
          </Button>
          <Button variant="secondary" size="sm" onClick={() => fileRef.current?.click()} disabled={busy !== null}>
            Yedeği yükle
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => void pickFile(e.target.files?.[0])}
          />
        </div>
      )}

      {busy && <p className="mt-3 text-sm text-stone-500">{busy}</p>}

      {results && (
        <div className="mt-3">
          <p className="text-sm font-semibold text-stone-800">{results.title}</p>
          <ul className="mt-1 divide-y divide-stone-100 text-xs">
            {results.list.map((r) => (
              <li key={r.table} className="flex justify-between gap-3 py-1">
                <span className="text-stone-600">{TABLE_LABELS[r.table] ?? r.table}</span>
                <span className="tabular-nums text-stone-800">{r.note ?? r.rows}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  )
}
