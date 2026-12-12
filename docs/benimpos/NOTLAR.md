# BenimPOS API — Notlar

Kaynak: `https://www.benimpos.com/developers/openapi.tr.json` (OpenAPI 3.1.0, `info.version` = **1.3.1**).
Bu klasördeki `openapi.json` dosyası o dosyanın değiştirilmemiş kopyasıdır (indirme: 2026-12-12).
Belge sayfası (`/developers/?lang=tr`) Scalar ile bu JSON'u gösteren tek sayfalık bir uygulamadır.
Sürüm geçmişi: `https://www.benimpos.com/developers/changelog?lang=tr`.

Aşağıda tırnak içindeki ifadeler belgeden aynen alıntıdır. "Belgede yok" yazan konular spec'te ve sayfada bulunmuyor.

---

## 1. Base URL, kimlik doğrulama, ücret

- **Base URL:** `https://dev.benimpos.com` (`servers[0].url`).
  > "Bütün istekleri **`https://dev.benimpos.com`** adresine gönderin (örneğin `https://dev.benimpos.com/api/products`)."
- **Deneme ortamı:** > "Ayrı bir deneme ortamı yoktur: istekler mağazanızın gerçek verisini okur ve değiştirir." Ortak bir test hesabı var (giriş bilgileri belge sayfasında yazıyor; buraya kopyalanmadı).
- **Kimlik doğrulama:** her istekte üç HTTP başlığı (`components.securitySchemes`, hepsi `apiKey` / `in: header`):

  | Başlık | Açıklama |
  |---|---|
  | `Branch-ID` | Mağaza kodu (örn. `U123456789`) |
  | `Api-Key` | Api Key |
  | `Secret-Key` | Secret Key |

  > "Başlık adları büyük-küçük harfe duyarlı değildir. Eski entegrasyonlardaki `branch_id`, `api_key`, `secret_key` yazımları da kabul edilir; ancak bazı sunucu ve proxy'ler alt çizgi (`_`) içeren başlıkları sildiği için yeni entegrasyonlarda tire'li yazımı kullanın. Anahtarlar sorgu dizesinde (`?`) ya da gövdede gönderilmez."
- **Anahtarlar nasıl alınır:**
  > "BenimPOS'ta **Entegrasyonlar > API Entegrasyonu** satırından modülü etkinleştirin. **Mağaza kodu** (`Branch-ID`), **Api Key** ve **Secret Key** bu ekranda görünür."
  Token/OAuth akışı yok; anahtarlar sabit.
- **Tarayıcı kullanımı:** > "Anahtarlarınızı tarayıcıda çalışan koda (JavaScript) yazmayın; istekleri kendi sunucunuzdan gönderin."
- **Ücret / plan:**
  > "API Entegrasyonu modülü yıllık olarak alınır. Başarılı yanıtlardaki `X-BP-Expires-At` başlığı modülün bitiş tarihini (`YYYY-MM-DD`) verir. Süre dolduktan sonra servisler 3 gün daha çalışır ve yanıtlarda `X-BP-Warning` başlığı döner; bu sürenin sonunda istekler **403** ile reddedilir."
  Fiyat (TL tutarı): **belgede yok**.

### İstek / yanıt biçimi
- > "Bütün işlemler `POST` ile, `Content-Type: application/json` gövdesiyle yapılır. Hangi işlemin yapılacağını gövdedeki `processType` alanı belirler"
- > "`page` ve `limit` gövdenin kök düzeyindedir; işleme özel alanlar `data` içinde gönderilir"
- > "Gövde en fazla **2 MB** olabilir."
- > "Bu sayfadaki adreslerin sonundaki `#list`, `#create` gibi ekler yalnız işlemleri ayırt etmek içindir; sunucuya gönderilmez." → Gerçek adres `POST https://dev.benimpos.com/api/sales`.
- Başarı: `"status": true`; hata: `"status": false` + `message`.
- > "Bazı sayısal alanlar (toplam kayıt sayısı, `quantity` gibi) metin olarak dönebilir … Sayıları okurken metin ve sayı biçimini birlikte kabul edin."

---

## 2. Satış endpoint'leri (`POST /api/sales`)

| `processType` | Özet | Puan |
|---|---|---|
| `list` | Satışları listele | 30 (önbellek 30 sn) |
| `create` | Satış oluştur | 15 |
| `cancel` | Satışı iptal et | 15 |
| `pavoInvoice` | Satışın e-Arşiv faturası (Pavo) | 15 (önbellek 300 sn) |

### 2.1 `list` — Satışları listele (`operationId: sales_list`)

Açıklama (aynen):
> "Verilen tarih-saat aralığındaki satışları ürün satırlarıyla yeniden eskiye döner. Dört tarih-saat alanı da zorunludur.
> - **İptal edilen satışlar da listede yer alır:** tutarları ve miktarları 0, ürün listeleri boş döner. Ayrı bir iptal alanı yoktur; iptalleri `amount: 0` ve boş `products` ile ayırt edin.
> - Liste satışın kendi tarihine göre süzülür; daha sonra iptal edilen bir satış, eski tarihli aralıkta görünmeye devam eder.
> - Bu işlemde satış kodu alanının adı `saleCode`dur (diğer işlemlerde `salesCode`).
> - `discountAmount` tutar değil, **yüzde** iskonto oranıdır."

**İstek gövdesi** (şemaya göre bütün alanlar **kök düzeyde**, `data` içinde değil):

| Alan | Tip | Zorunlu | Açıklama |
|---|---|---|---|
| `processType` | string | evet | `"list"` |
| `page` | integer | hayır | "Sayfa numarası (1'den başlar). 1'den küçük değerler 1 sayılır." Varsayılan 1 |
| `limit` | integer | hayır | "Sayfa başına kayıt. En fazla 1000." Varsayılan 1000 |
| `startDate` | string | evet | "YYYY-MM-DD" (örn. `2026-10-01`) |
| `startTime` | string | evet | "HH:MM:SS" (örn. `00:00:00`) |
| `endDate` | string | evet | "YYYY-MM-DD" (örn. `2026-10-19`) |
| `endTime` | string | evet | "HH:MM:SS" (örn. `23:59:59`) |

- **Tarih + saat aralığı filtresi:** VAR (`startDate`/`startTime`/`endDate`/`endTime`, dördü zorunlu).
- **Şube / mağaza / depo filtresi:** **belgede yok.** Satışlar istekteki `Branch-ID` başlığındaki mağazaya ait; satış listesinde şube parametresi yok.
- **Kullanıcı / kasiyer filtresi:** **belgede yok** (yanıtta `staffID`/`staffName` var, filtre yok).
- **Sayfalama:** `page` + `limit` (en fazla 1000); yanıtta `page`, `totalPage`, `totalSalesCount`.

Örnek istek (belgedeki `gun` örneği):
```json
{
  "processType": "list",
  "startDate": "2026-10-19",
  "startTime": "00:00:00",
  "endDate": "2026-10-19",
  "endTime": "23:59:59"
}
```

Hata örnekleri (400):
- "Başlangıç tarihi geçersiz. Format: YYYY-MM-DD (Örn: 2025-01-15)"
- "Başlangıç saati geçersiz. Format: HH:MM:SS (Örn: 09:30:00)"
- "Bitiş tarihi başlangıç tarihinden küçük olamaz."

### 2.2 Satış kaydının yanıt alanları (`list`)

Kök: `status` (boolean), `message` (string), `page` (number), `totalPage` (number — "Bazı uçlarda `2.0` gibi ondalıklı yazılabilir; sayı olarak okuyun."), `totalSalesCount` (string — "Toplam kayıt sayısı (metin olarak döner)."), `data` (array).

`data[]` (satış başlığı):

| Alan | Tip | Belgedeki açıklama / not |
|---|---|---|
| `saleCode` | string | Satış kodu (örn. `2610190003-KT`). Diğer işlemlerde adı `salesCode`. |
| `customerCode` | string | "Müşterisiz satışta boş." |
| `paymentTypeID` | string | "`Nakit`, `Pos`, `Açık Hesap`, `Parçalı`, `Etkisiz` ya da özel ödeme tipi ID'si." |
| `paymentTypeName` | string | — |
| `date` | string | Açıklama yok; örnek `"2026-10-19"` (YYYY-MM-DD) |
| `time` | string | Açıklama yok; örnek `"14:22:05"` (HH:MM:SS) |
| `staffID` | string | Satışı yapan kullanıcı; açıklama yok. Örnekte `"U123456789"` (mağaza koduyla aynı biçimde) |
| `staffName` | string | Açıklama yok; örnek `"Yönetici"` |
| `salesNote` | string | — |
| `quantity` | number | — |
| `amount` | number | "İskontolar düşülmüş toplam." |
| `discountAmount` | number | "Satış iskonto oranı (%)." |
| `serviceFee` | number | — |
| `profit` | number | — |
| `application` | string | Açıklama yok; örnek `"Site"` (satışın geldiği uygulama/kanal olduğu tahmin edilebilir, belgede tanımı yok) |
| `products` | array | Satır kalemleri (aşağıda) |
| `paymentDetails` | array | "Parçalı ödemelerin dağılımı." |

- **Saat dilimi:** **belgede yok** (UTC/Europe/Istanbul/offset ifadesi geçmiyor; `date` ve `time` ayrı, offset'siz metin).
- **Şube / mağaza / kasa alanı:** satış kaydında **belgede yok** (yalnızca `application` var).
- **İptal / iade durumu:** ayrı alan **yok** — iptal edilen satış `amount: 0` ve boş `products` ile döner (yukarıdaki alıntı). İade için ayrı alan/işlem belgede yok (yalnız `stockChanges` açıklamasında "iade" stok değişikliği olarak geçiyor).
- **Ödeme tipi:** `paymentTypeID`, `paymentTypeName`, parçalıysa `paymentDetails[]`.

`products[]` (satır kalemi):

| Alan | Tip | Açıklama |
|---|---|---|
| `barcode` | string | — |
| `name` | string | Ürün adı (örn. `"Çay 500g"`) |
| `quantity` | number | Adet/miktar |
| `price` | number | Birim fiyat (açıklama yok) |
| `amount` | number | "Miktar × fiyat (iskonto öncesi)." |
| `taxRate` | number \| string | "Ürün kartındaki güncel KDV oranı." |
| `notes` | string | — |
| `discounts` | array | `{ unit: "percent" \| "currency", value: number \| string }` |

- **Varyant / gramaj:** satır kaleminde ayrı alan **belgede yok** (örnekte gramaj ürün adının içinde: `"Çay 500g"`, `"Şeker 1kg"`). Varyant bilgisi yalnızca ürün listesinde (`variantCode`, `variants[]`) var.

`paymentDetails[]`: `paymentTypeID` (string), `paymentTypeName` (string \| null), `paymentAmount` (number).

### 2.3 Örnek yanıt (belgeden aynen)

```json
{
  "status": true,
  "message": "İstek başarılı",
  "page": 1,
  "totalPage": 1,
  "totalSalesCount": "1",
  "data": [
    {
      "saleCode": "2610190003-KT",
      "customerCode": "AHMET YILMAZ",
      "paymentTypeID": "Açık Hesap",
      "paymentTypeName": "Açık Hesap",
      "date": "2026-10-19",
      "time": "14:22:05",
      "staffID": "U123456789",
      "staffName": "Yönetici",
      "salesNote": "Sipariş #10045",
      "quantity": 3,
      "amount": 500,
      "discountAmount": 0,
      "serviceFee": 0,
      "profit": 120,
      "application": "Site",
      "products": [
        {
          "barcode": "8690000000017",
          "name": "Çay 500g",
          "quantity": 2,
          "price": 150,
          "amount": 300,
          "taxRate": "20",
          "notes": "",
          "discounts": []
        },
        {
          "barcode": "8690000000024",
          "name": "Şeker 1kg",
          "quantity": 1,
          "price": 200,
          "amount": 200,
          "taxRate": "1",
          "notes": "",
          "discounts": []
        }
      ],
      "paymentDetails": []
    }
  ]
}
```

### 2.4 `create` ve `cancel` (kısaca — yazma işlemleri)

- `create`: `data.externalRef` (≤100 karakter, tekrar koruması), `data.paymentType` (`CASH` varsayılan, `CREDITCARD`, `OPENACCOUNT` ya da ödeme tipi ID'si), `data.date` ("Varsayılan bugün (YYYY-MM-DD)."), `data.time` ("HH:MM:SS. Varsayılan şimdi."), `data.customerCode`, `data.discountRate` (0–100), `data.note`, `data.products[]` (`barcode`, `price`, `quantity` zorunlu; `taxRate`, `buyingPrice`), en fazla 500 satır. Personel/şube alanı gönderilmiyor.
- `cancel`: `data.salesCode` zorunlu. > "Satışı iptal eder: satış ve satırları pasif olur, stok geri gelir, satışa bağlı tahsilatlar iptal edilir. Satışın notu \"Satış API servisi üzerinden iptal edildi\" olarak değişir."

---

## 3. Ürün, kullanıcı/personel, şube/mağaza listeleri

Tam işlem listesi (spec'teki bütün `paths`):

| Adres | `processType` | Özet |
|---|---|---|
| `/api/products` | `list`, `stockChanges`, `add`, `update`, `updateQuantity`, `delete`, `createPurchaseInvoice`, `purchaseInvoices`, `purchaseMovements` | Ürünler |
| `/api/customers` | `list`, `create`, `getCustomerTransactions`, `addPayment` | Müşteriler |
| `/api/sales` | `list`, `create`, `cancel`, `pavoInvoice` | Satışlar |
| `/api/firms` | `list`, `getFirmTransactions`, `addPayment` | Tedarikçiler |
| `/api/categories` | `list` | Kategoriler |
| `/api/paymentTypes` | `list` | Ödeme tipleri |
| `/api/incomeExpenses` | `list`, `categories` | Gelir-gider |

### Ürünler — `POST /api/products`, `processType: "list"`
> "Ürünleri stok bilgisiyle sayfa sayfa döner. Sayfa başına en fazla 1000 ürün (`includeBranches` ile 200). `quantity` ana mağazanın stoğudur. Şube stokları için `includeBranches: true` gönderin."

İstek (kök düzey): `page`, `limit` (≤1000), `orderByColumn` (`barcode`|`name`|`salePrice1`|`salePrice2`|`buyingPrice`), `orderByType` (yalnız tam `"ASC"` artan), `includeBranches`, `onlineProducts`, `variantProducts`, `inStockProducts`. Maliyet 15 puan (`includeBranches` ile 90, `inStockProducts` ile 60), önbellek 60 sn.

Yanıt `data[]` alanları: `barcode`, `name`, `salePrice1`, `salePrice2`, `buyingPrice`, `salePrice1Currency`, `salePrice2Currency`, `buyingPriceCurrency`, `quantity` (string, "3 ondalıklı metin (örn. `\"7.000\"`). Eksi olabilir."), `taxRate`, `stockCode`, `categoryID`, `categoryName`, `image`, `criticalQuantity`, `origin`, `unitValue` ("Birim adı.", örn. `"Adet"`), `updatedDate`, `lastQuantityChangeDate`, `lastQuantityChangeTime`, `note`, `isOnline`, `variantCode`, `variants[]` (`subVariantCode`, `variantName`, `variantValue`), `quantityInBranches[]` (`branchID`, `branchName`, `quantity`). Toplam: `totalProductsCount` (string).

Ayrıca `stockChanges`: `since` ("Biçim `YYYY-AA-GG SS:DD:ss`") ile değişen ürünler; yanıtta `serverTime`, `changedAt`.

### Kullanıcı / personel listesi
**Belgede yok.** Personel bilgisi yalnızca satış kayıtlarında (`staffID`, `staffName`) ve müşteri hareketlerinde (`getCustomerTransactions` → `staffID`, `staffName`) geçiyor.

### Şube / mağaza listesi
**Belgede yok** (ayrı endpoint yok). Şube kimlik/adları yalnızca `products#list` + `includeBranches: true` yanıtındaki `quantityInBranches[].branchID` / `branchName` alanlarında görünüyor. Örnek: `{"branchID": "U123456789", "branchName": "Merkez"}`, `{"branchID": "U987654321", "branchName": "Şube 2"}`. Her şubenin satışını çekmek için o şubenin `Branch-ID`'siyle (ve anahtarlarıyla) istek atmak gerekip gerekmediği **belgede yazmıyor**.

### Ödeme tipleri — `POST /api/paymentTypes`, `processType: "list"`
Yanıt: `paymentTypeID`, `paymentTypeName`, `mainPaymentType` ("`Nakit`, `Pos` ya da `Harici Kasa`."). 1 puan, önbellek 300 sn.

### Kategoriler — `POST /api/categories`, `processType: "list"`
Yanıt: `categoryID`, `name`, `parentCategoryID`, `parentCategoryName`, `showOnSalesPage`, `isOnline`, `isActive`, `productCount`.

---

## 4. Rate limit, webhook, IP, CORS

- **Rate limit** (aynen):
  > "Her istek, işleme göre belirli bir **puan** harcar … Varsayılan limitler: Saniyede istek 10 · Dakikada puan 3.000 · Günde puan 800.000"
  Yanıt başlıkları: `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`, `X-RateLimit-Cost`. Aşılırsa **429** + `Retry-After`; `X-RateLimit-Scope` = `second` | `minute` | `ip` | `day`.
  Satış listesi 30 puan → dakikada en fazla ~100 `sales#list` isteği.
- **Önbellek:** > "Listeleme işlemlerinin yanıtları kısa süre önbellekte tutulur … `X-Cache: HIT` … `ETag` değerini `If-None-Match` başlığıyla gönderirseniz veri değişmediyse **304** (boş gövde) döner. Önbellekten dönen yanıtlar da puan harcar."
- **Tekrar deneme kuralları:** 400/401/403/404/409/413/422 tekrar gönderilmez; 429/503'te `Retry-After` beklenir; bağlantı hatası/500'de artan aralıklarla birkaç kez. > "Başarısız istekleri aralıksız ve sınırsız tekrar göndermek hesabınızın geçici olarak durdurulmasına yol açar." `X-BP-Error: SUSPENDED` gelirse durulmalı.
- **Webhook:** **belgede yok.** (Değişiklik takibi için önerilen yol `products#stockChanges` yoklaması: "Dakikada bir sorgulamak yeterlidir.")
- **IP kısıtı / IP izin listesi:** **belgede yok.** Yalnızca: > "Kısa sürede çok sayıda hatalı anahtarla istek gönderen IP adresi 30 dakika engellenir." ve 401 için "Aynı hatalı anahtar çifti 60 sn boyunca reddedilmeye devam eder."
- **CORS:** **belgede yok.** Ancak anahtarların tarayıcı koduna yazılmaması, isteklerin sunucudan gönderilmesi isteniyor (yukarıda alıntı).

## 5. Hata kodları (özet)

| HTTP | Anlamı |
|---|---|
| 400 | Geçersiz istek / doğrulama hatası |
| 401 | Anahtarlar hatalı (`X-BP-Auth` sebebi söyler) |
| 403 | API modül süresi doldu |
| 404 | `processType` gönderilmedi |
| 409 | Aynı kayıt zaten var |
| 413 | Gövde 2 MB'tan büyük |
| 422 | Faturadaki ürünler bulunamadı |
| 429 | Limit aşıldı / erişim durduruldu |
| 500 | Kimlik başlıkları eksik (`X-BP-Missing`) ya da sunucu hatası |
| 503 | Servis geçici olarak yanıt veremiyor |

Destek: `entegrasyon@benimpos.com`.

---

## 6. Bizim için önemli çıkarımlar (belgeye dayalı)

1. Satış listesi tarih **ve** saat aralığıyla çekilebiliyor; vardiya/saat bazlı rapor mümkün. Saat dilimi belirtilmemiş — gerçek veride doğrulanmalı.
2. Kasiyer bilgisi `staffID` / `staffName` olarak geliyor ama bu alana göre filtre yok; istemci tarafında süzülmeli. Personel listesi endpoint'i yok.
3. Şube filtresi ve satış kaydında şube alanı yok; satışlar `Branch-ID` başlığındaki mağazaya ait.
4. İptaller ayrı alan olmadan `amount: 0` + boş `products` ile geliyor; hesaplamada bunlar elenmeli. İade alanı belgede yok.
5. Satır kaleminde varyant/gramaj alanı yok; yalnızca `name` ve `barcode` var. Ürün eşleştirmesi `barcode` üzerinden yapılmalı.
6. Sayısal alanlar metin dönebilir (`totalSalesCount`, `taxRate`); `totalPage` `2.0` gibi gelebilir.
