export type Stand = {
  id: string
  name: string
  location: string | null
  sort_order: number
  is_active: boolean
}

/**
 * 'kademeli' — ilk günler düşük yevmiye, sonrasında tam ücret
 * 'odemesiz' — hiç yevmiye yok (ortaklar, ücretsiz çalışanlar).
 *              Prim girilirse yine de hesaba katılır.
 *
 * Eskiden bir de 'tam' modu vardı; program kurulmadan önce başlamış
 * kişiler kademe sayacında yeniden 1. güne düşmesin diye. Kayıtlı çalışma
 * günleri 3'ü geçtiği için kademeli mod zaten tam ücreti veriyor, mod
 * kaldırıldı.
 */
export type WageMode = 'kademeli' | 'odemesiz'

export const WAGE_MODE_LABELS: Record<WageMode, string> = {
  kademeli: 'Kademeli (ilk günler düşük → sonra tam)',
  odemesiz: 'Ödeme yok (yevmiye 0)',
}

export type Employee = {
  id: string
  full_name: string
  phone: string | null
  daily_wage: number | null
  wage_mode: WageMode
  note: string | null
  is_active: boolean
  /**
   * İşe başlama tarihi (YYYY-MM-DD). Kural: programa kaydedildiği gün işe
   * başladığı gündür; yeni kayıtta veritabanı kendisi yazar (Türkiye saati).
   */
  ise_baslama: string
  /**
   * Elle sabitlenmiş "genelde gittiği" stand. Kolon 0001_init.sql tekrar
   * çalıştırılana kadar veritabanında yok; o zaman alan hiç gelmez ve Ekip
   * ekranı geçmiş vardiyalardan hesaplar.
   */
  home_stand_id?: string | null
}

export type Product = {
  id: string
  name: string
  sort_order: number
  is_active: boolean
}

export type VariantUnit = 'adet' | 'kg'

export type ProductVariant = {
  id: string
  product_id: string
  size_label: string
  unit: VariantUnit
  grams: number | null
  price: number | null
  sort_order: number
  is_active: boolean
}

/** 'vardiya' = normal çalışan · 'egitim' = eğitime gelen, tam vardiya durmaz */
export type ShiftKind = 'vardiya' | 'egitim'

export type ShiftAssignment = {
  id: string
  work_date: string
  stand_id: string
  employee_id: string
  kind: ShiftKind
  /** "HH:MM:SS" — Postgres time. Eğitim kayıtlarında boş olabilir. */
  start_time: string | null
  end_time: string | null
  role: string | null
  note: string | null
}

/** Standart vardiyalar. Saatler atama bazında değiştirilebilir. */
export const SHIFT_PRESETS = [
  { id: 'sabah', label: 'Sabah', start: '08:00', end: '15:30' },
  { id: 'aksam', label: 'Akşam', start: '15:30', end: '23:00' },
] as const

export type StockCount = {
  id: string
  count_date: string
  stand_id: string
  note: string | null
}

export type StockTransfer = {
  id: string
  transfer_date: string
  stand_id: string
  direction: 'in' | 'out'
  note: string | null
  created_at: string
}

/** stand_stock_report() RPC satırı — bir standın bir tarihteki stok durumu */
export type StockReportRow = {
  variant_id: string
  product_id: string
  product_name: string
  size_label: string
  unit: VariantUnit
  price: number | null
  /** Karşılaştırmanın dayandığı son fiziki sayım; yoksa null */
  prev_date: string | null
  prev_qty: number
  transfer_in: number
  transfer_out: number
  /** Son sayımdan sonra, bu tarihten ÖNCE satılan */
  sold_before: number
  /** Bu tarihte satılan */
  sold_today: number
  /** Gün başındaki teorik stok */
  on_hand_before: number
  /** Gün sonundaki teorik stok */
  on_hand: number
  /** Bu tarihte fiziki sayım yapıldıysa sayılan miktar */
  counted_qty: number | null
  /** sayılan − teorik. Eksi = kayıp/fire */
  variance: number | null
}

/** stock_daily_sales() RPC satırı — o gün o standda satılan */
export type StockSaleRow = {
  sale_date: string
  stand_id: string
  stand_name: string
  variant_id: string
  product_name: string
  size_label: string
  unit: VariantUnit
  quantity: number
  amount: number
}

/** stock_count_variance() RPC satırı — sayımın teorik stoktan sapması */
export type StockVarianceRow = {
  count_date: string
  stand_id: string
  stand_name: string
  variant_id: string
  product_name: string
  size_label: string
  unit: VariantUnit
  on_hand: number
  counted_qty: number
  variance: number
  variance_amount: number
}

/** payroll() RPC satırı — bir çalışanın bir çalışma günü */
export type PayrollRow = {
  employee_id: string
  full_name: string
  work_date: string
  /** Kişinin işe başlamasından itibaren kaçıncı çalışma günü (1'den başlar) */
  day_index: number
  shifts: number
  is_training: boolean
}

/**
 * Tabloda first_day_wage / first_day_meal / meal_wage kolonları hâlâ duruyor
 * ama artık kullanılmıyor: ilk gün de normal vardiya, yemek ücreti yok.
 */
export type PayrollSettings = {
  tier1_days: number
  tier1_wage: number
  tier2_wage: number
}

/**
 * Çalışana verilen ön ödeme. Tarihinin düştüğü ödeme döneminde hakedişten
 * düşülür. Tutar her zaman pozitiftir; hesapta eksi olarak işlenir.
 */
export type EmployeeAdvance = {
  id: string
  paid_date: string
  employee_id: string
  amount: number
  note: string | null
}

export type EmployeeBonus = {
  id: string
  work_date: string
  employee_id: string
  amount: number
  note: string | null
}


/* ------------------------------------------------ Harcamalar ve ödemeler */
/* Eski Hasan/Akın "expenses" tablosu kullanılmıyor; kayıtlar payments'ta. */

export type PaymentCategory = 'kira' | 'maas' | 'fatura' | 'vergi' | 'malzeme' | 'ulasim' | 'ekipman' | 'diger'

export const PAYMENT_CATEGORY_LABELS: Record<PaymentCategory, string> = {
  kira: 'Kira',
  maas: 'Maaş',
  fatura: 'Fatura',
  vergi: 'Vergi / SGK',
  malzeme: 'Malzeme / ürün',
  ulasim: 'Yakıt / ulaşım',
  ekipman: 'Ekipman',
  diger: 'Diğer',
}

export type RecurringPayment = {
  id: string
  name: string
  category: PaymentCategory
  /** Boşsa tutar her seferinde değişir (maaş gibi); öderken girilir. */
  amount: number | null
  frequency: 'aylik' | 'haftalik'
  day_of_month: number | null
  /** 1 = pazartesi … 7 = pazar */
  weekday: number | null
  stand_id: string | null
  note: string | null
  is_active: boolean
  created_at: string
}

export type Payment = {
  id: string
  recurring_id: string | null
  name: string
  category: PaymentCategory
  amount: number
  due_date: string
  /** Boşsa henüz ödenmemiş (planlanan) tek seferlik ödeme. */
  paid_date: string | null
  stand_id: string | null
  note: string | null
  created_at: string
}
