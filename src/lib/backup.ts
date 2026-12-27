import { supabase } from './supabase'

/**
 * Tüm veriyi tek bir JSON dosyasına yedekleme ve geri yükleme.
 *
 * Neden var: uygulamanın bağlı olduğu Supabase projesi, sahibinin erişebildiği
 * hesaplarda bulunamadı. Uygulamaya giriş yapılabildiği için veri uygulamanın
 * içinden okunup dosyaya indiriliyor; yeni projeye bağlandıktan sonra aynı
 * dosya geri yükleniyor. Ayrıca düzenli yedek almak için de kullanılabilir.
 *
 * Sıra önemli: önce başka tabloların işaret ettiği tablolar (stand, çalışan,
 * ürün), sonra onlara bağlı olanlar. Kimlikler (id) aynen korunur, bu yüzden
 * tablolar arası bağlar bozulmaz ve geri yükleme iki kez yapılsa da kopya
 * oluşmaz (aynı id'li satırın üzerine yazılır).
 */
export const BACKUP_TABLES = [
  'stands',
  'employees',
  'products',
  'product_variants',
  'payroll_settings',
  'shift_assignments',
  'employee_bonuses',
  'employee_advances',
  'expenses',
  'recurring_payments',
  'payments',
  'revenue_targets',
  'prim_onerileri',
  'asistan_geri_bildirim',
  'prim_defteri',
  'daily_revenues',
  'cash_movements',
  'cash_counts',
  'stock_counts',
  'stock_count_items',
  'stock_sales',
  'stock_sale_items',
  'stock_transfers',
  'stock_transfer_items',
] as const

type Row = Record<string, unknown>

export type Backup = {
  app: 'mola-kahvesi'
  version: 1
  exported_at: string
  /** Yedeğin alındığı veritabanının adresi — eski projeyi bulmak için ipucu. */
  source: string
  tables: Record<string, Row[]>
}

export type TableResult = { table: string; rows: number; note?: string }

const PAGE = 1000

function isMissingTable(message: string) {
  return /does not exist|schema cache|could not find the table/i.test(message)
}

/** Uygulamanın şu an bağlı olduğu Supabase adresi (sadece alan adı). */
export function databaseHost(): string {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
  if (!url) return 'tanımlı değil'
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

export async function exportAll(
  onProgress?: (table: string) => void,
): Promise<{ backup: Backup; results: TableResult[] }> {
  const tables: Record<string, Row[]> = {}
  const results: TableResult[] = []

  for (const table of BACKUP_TABLES) {
    onProgress?.(table)
    const rows: Row[] = []
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase
        .from(table)
        .select('*')
        .order('id')
        .range(from, from + PAGE - 1)
      if (error) {
        if (isMissingTable(error.message)) {
          results.push({ table, rows: 0, note: 'bu veritabanında yok' })
          break
        }
        throw new Error(`${table}: ${error.message}`)
      }
      rows.push(...((data ?? []) as Row[]))
      if (!data || data.length < PAGE) {
        tables[table] = rows
        results.push({ table, rows: rows.length })
        break
      }
    }
  }

  return {
    backup: {
      app: 'mola-kahvesi',
      version: 1,
      exported_at: new Date().toISOString(),
      source: databaseHost(),
      tables,
    },
    results,
  }
}

export function downloadBackup(backup: Backup) {
  const blob = new Blob([JSON.stringify(backup)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `mola-yedek-${backup.exported_at.slice(0, 10)}.json`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

export function parseBackup(text: string): Backup {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('Dosya okunamadı. Uygulamadan indirilen yedek dosyasını seç.')
  }
  const b = parsed as Partial<Backup>
  if (b?.app !== 'mola-kahvesi' || typeof b.tables !== 'object' || b.tables === null) {
    throw new Error('Bu dosya bir Mola Kahvesi yedeği değil.')
  }
  return b as Backup
}

export function countRows(backup: Backup) {
  return Object.values(backup.tables).reduce((s, rows) => s + rows.length, 0)
}

/**
 * Eski sürümden gelen satırı yeni şemaya uydur.
 * - created_by eski projedeki kullanıcıyı gösteriyor; yeni projede o kullanıcı
 *   yok. Alan çıkarılınca veritabanı yükleyen kişiyi yazar.
 * - "İlk günden tam ücret" modu kaldırıldı; kayıtlı çalışma günü zaten 3'ü
 *   geçtiği için kademeli mod aynı ücreti veriyor (migration da aynısını yapıyor).
 * - İşe başlama tarihi alanından önce alınmış yedeklerde tarih, çalışanın
 *   kaydedildiği günden doldurulur; yoksa herkes "bugün başlamış" görünürdü.
 */
function adapt(table: string, row: Row): Row {
  const { created_by: _ignored, ...rest } = row
  void _ignored
  if (table === 'employees' && rest.wage_mode === 'tam') rest.wage_mode = 'kademeli'
  if (table === 'employees' && !rest.ise_baslama && typeof rest.created_at === 'string')
    rest.ise_baslama = new Date(rest.created_at).toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' })
  return rest
}

export async function importAll(
  backup: Backup,
  onProgress?: (table: string) => void,
): Promise<TableResult[]> {
  const results: TableResult[] = []

  for (const table of BACKUP_TABLES) {
    const rows = backup.tables[table]
    if (!rows || rows.length === 0) continue
    onProgress?.(table)

    let clean = rows.map((row) => adapt(table, row))
    const dropped: string[] = []

    for (let i = 0; i < clean.length; i += 500) {
      // Eski veritabanında olup yenisinde olmayan bir sütun varsa PostgREST
      // "Could not find the 'x' column" der: o sütunu atıp aynı parçayı tekrar dene.
      for (let attempt = 0; ; attempt++) {
        const { error } = await supabase
          .from(table)
          .upsert(clean.slice(i, i + 500), { onConflict: 'id' })
        if (!error) break
        const col = /could not find the '([^']+)' column/i.exec(error.message)?.[1]
        if (col && attempt < 20) {
          dropped.push(col)
          clean = clean.map((row) => {
            const { [col]: _gone, ...rest } = row
            void _gone
            return rest
          })
          continue
        }
        if (isMissingTable(error.message)) {
          results.push({ table, rows: 0, note: 'yeni veritabanında tablo yok — önce 0001_init.sql' })
          break
        }
        throw new Error(`${table}: ${error.message}`)
      }
      if (results.some((r) => r.table === table)) break
    }
    if (!results.some((r) => r.table === table)) {
      results.push({
        table,
        rows: rows.length,
        note: dropped.length ? `${rows.length} (atlanan eski alan: ${dropped.join(', ')})` : undefined,
      })
    }
  }

  return results
}
