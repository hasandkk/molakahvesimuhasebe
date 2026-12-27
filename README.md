# ☕ Mola Kahvesi — Stand Yönetim Paneli

Kahve standları için vardiya planlama, stok takibi ve maaş hesabı uygulaması.
React + Vite + TypeScript + Tailwind, arka planda Supabase (Postgres + Auth).

## Ne yapar

| Ekran        | İçerik |
|--------------|--------|
| **Özet**     | Yarınki planın tamamı (hangi standda kim, hangi saatte) ve **gruba atılacak mesajı tek dokunuşla kopyalama** · atama yapılmamış stand uyarısı · satışı girilmemiş standlar |
| **Vardiya**  | **Gün** görünümünde plan yapılır, **Hafta** görünümünde tüm hafta tek ekranda görülür. Standart vardiyalar 08:00–15:30 ve 15:30–23:00; saatler değiştirilebilir. Aynı vardiyada birden fazla kişi çalışabilir, eğitime gelenler ayrı tür olarak yazılır. Saat çakışması uyarı verir. Mesaj stand bazlı veya toplu kopyalanır |
| **Harcama**  | İşletme harcamaları. Girerken **Hasan** ya da **Akın** seçilir, tutar ve serbest açıklama yazılır; ay sonunda kim ne kadar harcamış tek ekranda. PDF olarak da çıkar |
| **Maaş**     | Haftalık ödeme listesi (pazartesi ödemesi), prim ve **ön ödeme (avans)** girişi, ücret kademeleri. PDF olarak imza sütunlu ödeme listesi çıkarır |
| **Ekip**     | Her stand bir kart, içinde **genelde o standa giden** aktif çalışanlar. Kişi, son 30 günde en çok vardiya yaptığı standda görünür; istenirse elle bir standa **sabitlenir** (📌). Telefona dokununca arar, kişi başına serbest not. İleri tarihli vardiya bilerek gösterilmez — plan sık değişiyor |
| **Stok**     | **Günlük satış** girişi (asıl günlük iş) · **Sayım** ile ara sıra fiziki kontrol ve fire/kayıp tespiti · depodan standa **transfer** |
| **Raporlar** | Üç sekme: **Özet** (stand ve çalışan başına vardiya sayıları) · **Vardiya geçmişi** (gün gün kim hangi standda, hangi saatte; çalışana göre süzülebilir) · **Satış geçmişi** (hangi gün hangi standda ne satıldı + sayım farkları). Her sekme **PDF olarak yazdırılabilir** |
| **Tanımlar** | Stand ve çalışan ekleme, **isim/bilgi düzenleme**, pasifleştirme; çalışan silme (geçmişi varsa uyarır) · kahve çeşidi yönetimi |

Telefonda alt menüde sık kullanılanlar var: **Özet · Vardiya · Ekip · Maaş ·
Diğer**. Şu an az kullanılan **Stok, Harcama ve Rapor** “Diğer” düğmesinin
arkasında; dokununca alt barın üstünde küçük bir panelde açılır. Bu
ekranlardan birindeyken düğme o ekranın adını ve ikonunu alır. Ayda bir
açılan **Tanımlar** başlıktaki dişlide. Masaüstünde hepsi kenar menüsünde açık.

Stand sayısı sabit değil — “Tanımlar” ekranından istediğin kadar stand ekler,
kullanmadığını pasifleştirirsin. Tüm ekranlar aktif standları otomatik takip eder.

### Stok mantığı

Günlük iş **satış girmektir**, stok saymak değil:

```
teorik stok = son fiziki sayım
              + gelen transferler − giden transferler
              − o tarihe kadarki satışlar
```

Her akşam “Günlük satış” sekmesinden o gün kaç sattığını yazarsın; stok
kendiliğinden düşer. Toplam stoğu her gün saymana gerek yok.

**Sayım** ara sıra yapılan fiziki kontroldür:

```
fark = sayılan − teorik stok      (eksi = fire / kayıp / girilmemiş satış)
```

Bir standın ilk sayımı baz oluşturur, sapma sayılmaz — öncesinde
karşılaştıracak bir şey yoktur.

**Programda hiçbir yerde para/ciro hesabı yoktur.** Kampanya ve çoklu satış
olduğu için adet × fiyat gerçek ciroyu vermez. Ürün fiyatı alanı bilgi
amaçlıdır, hiçbir hesaba girmez. (Ciro takibi ayrı bir mobil programda yapılıyor.)

### Vardiya mantığı

Bir atama ya **vardiya** ya da **eğitim** olur:

- **Vardiya** — normal çalışan, saatleri bellidir. Aynı standın aynı vardiyasına
  istediğin kadar kişi yazabilirsin. Aynı kişi sabah bir standda, akşam başka
  standda çalışabilir.
- **Eğitim** — vardiyadaki birinin yanına gelen kişi. Tam vardiya durmadığı için
  saat girmek zorunlu değil; istersen saat de verebilirsin. Aynı anda birden
  fazla kişi eğitimde olabilir.

Eğitim kayıtları vardiya sayılmaz: bir standda sadece eğitim varsa Özet ekranı
o standı hâlâ “atama yok” diye uyarır, Raporlar da vardiya ile eğitimi ayrı sayar.

### Çakışma kuralı

Aynı kişi aynı gün farklı standlarda çalışabilir — sabah birinde, akşam
diğerinde. Yasak olan **saatlerin çakışması**. Bitişik vardiyalar (12:00'de
biten ve 12:00'de başlayan) çakışma sayılmaz. Çakışan kişi ekleme listesinde
seçilemez ve sebebi yazar; kayıtlı planda çakışma varsa ekranın üstünde
kırmızı uyarı çıkar.

### Silme ve pasifleştirme

Bir **standı** silmek, o standın tüm satış, sayım ve vardiya geçmişini de
siler (foreign key cascade). Bu yüzden stand silme yoktur; kullanılmayan stand
**pasifleştirilir** — ekranlarda görünmez, geçmişi durur.

**Çalışan** silinebilir, ama silmeden önce kaç vardiya ve prim kaydı olduğu
gösterilir. Kayıt varsa uyarı çıkar ve pasifleştirme önerilir; silmek geçmiş
maaş hesaplarını değiştirir. Hiç kaydı olmayan biri (yanlış eklenmiş isim gibi)
uyarısız silinebilir.

### Maaş mantığı

```
ilk N gün (varsayılan 3) -> kademe 1 ücreti (varsayılan 1.000 ₺)
devamı                   -> kademe 2 ücreti (varsayılan 1.500 ₺)
```

İlk gün de normal vardiya sayılır — ayrı bir ücretsiz eğitim günü yoktur.
Sayılan, takvim günü değil **çalışılan** gündür: araya izin girerse 3 gün dolana
kadar düşük ücret sürer.

**İşe başlama günü**, çalışanın programa kaydedildiği gündür
(`employees.ise_baslama`, Türkiye saati). Ekip, Maaş ve Tanımlar ekranlarında
görünür; veritabanı kendisi yazar ve yedekle birlikte taşınır.
Yemek ücreti hesaba katılmaz.

Tutarların hepsi “Maaş → Ücret kademeleri” ekranından değiştirilebilir.

Her çalışan için **ücret modeli** seçilir (“Tanımlar → Çalışanlar”):

- **Kademeli** — yukarıdaki sıra uygulanır. Varsayılan ve normal durum.
- **Ödeme yok** — yevmiye 0. Ortaklar ve ücretsiz çalışanlar için.
  Kişi listede görünür ama tutarı sıfırdır; yine de prim yazılabilir.

Eskiden bir de **“ilk günden tam ücret”** modu vardı: program kurulmadan önce
çalışmaya başlamış kişiler kademe sayacında yeniden 1. güne düşmesin diye.
Onların kayıtlı çalışma günü 3'ü geçtiği için kademeli mod zaten tam ücreti
veriyor; mod kaldırıldı. Betik, eski `tam` kayıtlarını kısıt eklenmeden önce
`kademeli`ye çeviriyor.

Bir çalışana özel tutar vermek istersen aynı ekrandaki yevmiye alanını doldur;
o kişi son kademede genel tutar yerine kendi ücretini alır.

### Prim ve avans girişi

İkisi de **çalışanın kendi satırından** giriliyor: ödeme listesinde kişiye
dokunup satırı aç, “+ Prim” ya da “+ Avans”a bas. Kişi zaten belli olduğu
için açılır listeden seçmek gerekmiyor, kaydedince satırın toplamı gözünün
önünde değişiyor ve üstte yeşil bir onay çıkıyor.

Çalışma kaydı olmayan aktif çalışanlar da listede (₺0 olarak) durur — o
hafta çalışmamış birine de prim/avans yazabilmek için. Ödeme listesine ve
PDF'e sadece kaydı olanlar girer.

Güne özel **prim** yazılabilir; eksi değer kesinti anlamına gelir. Aynı
kişiye aynı gün **birden fazla** prim ya da avans yazılabilir; üst üste
yazmaz, ayrı kayıt olur ve toplanır.

**Sayı yazımı:** Türkçe biçim desteklenir. `1.500`, `1500`, `1.500,50` ve
`1500,50` girişlerinin hepsi doğru okunur. Anlaşılmayan bir şey yazılırsa
sessizce 0 kaydedilmez, uyarı çıkar (bkz. `parseAmount`, `src/lib/format.ts`).

### Ön ödeme (avans)

Çalışan hafta ortasında para isteyip alabiliyor. Bu tutar çalışanın satırından
“+ Avans” ile yazılır ve o dönemin hakedişinden düşülür:

```
ödenecek = yevmiye + prim − avans
```

Avans **verildiği tarihin düştüğü ödeme döneminde** kesilir. Tutar her zaman
pozitif girilir, hesapta eksi olarak işlenir.

**Bilinen sınır:** avans o haftanın hakedişini aşarsa kişinin tutarı eksiye
düşer ve bu fark **kendiliğinden gelecek haftaya devretmez**. Ekran bunu
kırmızı bir uyarıyla söyler; kalan tutarı sonraki dönemde elle avans olarak
yazman gerekir. Otomatik devir, ödemelerin “yapıldı” olarak işaretlenmesini
gerektiriyor; program şu an ödeme durumu tutmuyor.

### Haftalık ödeme

Ödeme her pazartesi yapılır ve **bir önceki pazartesi–pazar** dönemini kapsar.
Maaş sekmesindeki “Haftalık ödeme” görünümü bunu doğrudan gösterir: üstte ödeme
günü ve kapsanan dönem, altta çalışan başına ödenecek tutar ve genel toplam.
Liste tek tuşla metin olarak kopyalanabilir.

Varsayılan olarak **yaklaşan ödeme** açılır — hafta ortasında bakınca içinde
bulunulan hafta (bugün dahil) görünür. “Seçili aralık” sekmesiyle istediğin
tarih aralığı için de hesaplatabilirsin.

İki önemli davranış:

- **Kademe sayacı kişinin işe başladığı ilk günden işler**, seçilen dönemden
  değil. Yoksa her ödeme döneminde herkes yeniden “ilk gün” olurdu.
- **Aynı gün iki vardiya çalışılsa da bir gün sayılır** — ücret günlük.

### Harcamalar ve ödemeler

Harcama ekranı tek kişinin yönettiği tek liste (eskiden Hasan/Akın diye
ikiye ayrılıyordu; o kayıtlar `payments`'a taşındı, harcayan kişi nota yazıldı).

Üç tür kayıt:

- **Düzenli ödeme** (`recurring_payments`): her ayın belli günü (kira) ya da
  her haftanın belli günü (haftalık maaş). Tutar boş bırakılabilir — her
  seferinde değişen ödemeler için; öderken yazılır. Her dönem kendiliğinden
  “bekliyor” olarak düşer; “Ödendi” deyince `payments`'a o dönem için kayıt
  yazılır (`recurring_id + due_date` tekil). Tutar sonradan değişirse geçmiş
  dönemler ödenen tutarla kalır. Eklendiği aydan önceki dönemler borç sayılmaz.
- **İleri tarihli ödeme**: bir kerelik, `paid_date` boş; günü gelince hatırlatılır.
- **Harcama**: yapılmış bir kerelik ödeme (benzin, malzeme, cihaz…).

Kategoriler: kira, maaş, fatura, vergi/SGK, malzeme, yakıt/ulaşım, ekipman, diğer.

**Hatırlatma**
- Özet ve Harcama ekranlarının üstünde geciken ve 7 gün içindeki ödemeler.
- “📅 Takvime ekle” düzenli ödemeleri `.ics` olarak indirir; telefonun
  takvimi her ödemeden bir gün önce ve o sabah 09:00'da bildirim verir
  (sunucu gerekmeden gerçek bildirim). 31 gibi günler kısa aylarda son güne düşer.

**Maaş bağlantısı**: Maaş ekranında (haftalık) “Ödendi olarak kaydet” o
pazartesinin toplamını “Haftalık maaş” düzenli ödemesinin o dönemine yazar;
Harcamalar'da ödendi görünür, hatırlatma kalkar.

Kurulu düzenli ödemeler: Zümrütevler 20.000 (1'i), Ziyade 17.000 (11'i,
12.000 + 5.000), İş yeri Yeniyer Sok. 25.000 (13'ü), Kelkit Vadisi 60.000
(14'ü), Gökkuşağı 45.000 (20'si), Ev 33.000 (28'i), Haftalık maaş (pazartesi,
değişken).

### Marka

Renkler ürün ambalajından alındı: gövde rengi **derin bordo** (`brand-700`,
`#6b1f32`), vurgu **altın** (`gold-500`, `#c9a259`). Tailwind teması
`src/index.css` içindeki `@theme` bloğunda.

Logo: bordo zemin üzerinde kahvesini yudumlayan kadın silueti (altın).
Kaynak görsel `design/logo-kaynak.jpg` (2048×2048, zemin `#6c1a30`). Tüm
simgeler ondan kırpılıp küçültüldü:

| Dosya | Kullanım | Kırpma |
|---|---|---|
| `icon-v2-192/512.png` | PWA genel simge | figür ~%80, köşeler yuvarlak |
| `icon-v2-maskable-192/512.png` | Android ana ekran | daha geniş — Android daireye kırpınca el/buhar kesilmesin |
| `apple-touch-icon-v2.png` | iPhone ana ekran | tam kare (köşeleri iOS yuvarlar) |
| `favicon-v2-32/64.png` | tarayıcı sekmesi | sıkı kırpma |
| `logo-v2-256/512.webp` | uygulama içi rozet, açılış ekranı | — |

Dosya adları sürümlü (`-v2`): Android ana ekran simgesini ilk eklendiği
günkü haliyle saklıyordu (ağustostaki fincan simgesi); ad değişince yenisini
çekiyor. Logo değişirse `-v3` yap, `index.html` ve `manifest.webmanifest`'i güncelle.

Açılış ekranı: `index.html` içinde, uygulama kodu inene kadar bordo zemin
üzerinde logo; oturum kontrolü sürerken `src/components/Splash.tsx` aynısını
gösterir. Manifest `background_color` aynı bordo — ana ekrandan açılırken
Android'in kendi açılış ekranı da bununla uyumlu.

Altın, beyaz üzerinde metin için yeterli
kontrastı vermediğinden yazıda kullanılmaz; sadece işarette durur.

Menü ikonları tek renk çizgi ikonlar (`src/components/icons.tsx`). Önceden
emoji kullanılıyordu; her işletim sisteminde farklı görünüyor ve markayla
ilgisiz renkler taşıyorlardı.

### Görünüm

- **Stand renkleri:** her standın kalıcı bir rengi var — Feneryolu camgöbeği,
  Kelkit Vadisi çivit, Ziyade Opet turuncu. Vardiya, Ekip, Özet ve Rapor
  ekranlarında adın yanında nokta, stand kartlarının üstünde ince şerit olarak
  görünür, kart başlığı da hafifçe o renge boyanır. Renk addan bulunur
  (`src/lib/standColor.ts`); yeni açılan stand otomatik olarak boştaki bir
  rengi alır. Gece modunda aynı renklerin daha parlak tonları kullanılıyor
  (`--stand-0…7`) — koyu zeminde gündüz tonları sönük kalıyordu.
- **Logo** (sol üst) Özet sayfasına götürür.
- **Çıkış** başlıktan kaldırıldı (yanlışlıkla basılıyordu); Tanımlar ekranının
  en altındaki “Hesap” kartında.
- **Çalışan arama:** Tanımlar → Çalışanlar listesinin üstünde. Türkçe harf
  farkını yok sayar (“sevval” → Şevval); 3+ rakamla telefona göre de bulur.
- **Baş harf yuvarlakları:** çalışan adları Vardiya, Ekip ve Maaş listelerinde
  renkli baş harfleriyle görünür; aynı kişi her ekranda aynı renktedir.
- **Rakamlar:** özet kutularındaki ve maaş listesindeki tutarlar iri ve kalın —
  güneş altında telefondan okunabilsin diye.
- **Yazı tipi:** sayfa ve kart başlıkları logodaki geometrik MOLA yazısına yakın
  *Jost*; gövde metni telefonun kendi yazı tipi. Jost pakete gömülü
  (`@fontsource-variable/jost`), dışarıdan indirilmiyor, Türkçe harfleri var.
- **Altın vurgular:** seçili alt menü sekmesinin üstünde, seçili sekmenin
  altında ve başlık çizgisinde ince altın çizgi.
- **Gece modu:** başlığın sağ üstündeki ay/güneş düğmesiyle açılıp kapanır;
  seçim o cihazda hatırlanır. Hiç seçilmediyse telefonun temasına uyar.
  `html[data-theme="dark"]` ile çalışıyor (`src/lib/theme.ts`, ilk ayar
  açılışta renk zıplamasın diye `index.html`'deki küçük betikte).
  `src/index.css` sonunda renk değişkenleri yeniden tanımlanıyor;
  PDF/yazdırma her zaman açık renkli kalır. Bordo/yeşil zemin üstündeki yazılar
  için `text-white` yerine `text-onbrand` kullanılıyor — gece modunda beyaz
  zemin rengi koyulaştığı için.

### PDF raporları

“Raporlar” ve “Maaş” ekranlarındaki **PDF / Yazdır** düğmesi, o an açık olan
raporu A4 düzeninde çıkarır. Menü, filtre ve düğmeler çıktıya karışmaz:
ekrandaki mobil kartlar yerine yazdırmaya özel tablolar basılır.

Çıktı tarayıcının yazdırma penceresinden üretilir — hedef olarak
“PDF olarak kaydet” seçilirse dosya olarak iner. Telefonda da çalışır
(iOS'ta Paylaş → Yazdır, Android'de Chrome → Yazdır → PDF olarak kaydet).
Bu yol seçildiği için Türkçe karakterler sorunsuz çıkar ve uygulamaya ek
bir PDF kütüphanesi yüklenmez.

Maaş ekranının çıktısı bir **ödeme listesidir**: çalışan başına gün sayısı,
yevmiye, prim, ödenecek tutar ve elden imzalatmak için bir **imza sütunu**
içerir. Teknik tarafı `src/components/print.tsx` ve `src/index.css`
içindeki `@media print` bloğunda.

## Kurulum

### 1. Veritabanı

Supabase panelinde **SQL Editor**’ü aç ve sırayla çalıştır:

1. `supabase/migrations/0001_init.sql` — tablolar, fonksiyonlar, RLS politikaları
2. Sonra ikisinden **birini** seç:
   - `supabase/seed.sql` — boş başlangıç: 3 stand ve tek kahve çeşidi
     (Mola Kahvesi, 5 gramajda), başka veri yok
   - `supabase/demo_data.sql` — **deneme verisi**: son 21 günün stok sayımları,
     satışları ve vardiya planları. Uygulamayı dolu görmek için bunu kullan. Tarihler `current_date`'e göre üretildiği için
     "bugün" ve "yarın" ekranları hep dolu gelir.

Deneme verisini sonradan silmek için: `supabase/demo_data_temizle.sql`

**Gerçek kullanıma geçerken:** `supabase/gercek_veri.sql` her şeyi sıfırlayıp
gerçek standları (Feneryolu, Kelkit Vadisi, Ziyade Opet), çalışanları ve açılış
stok sayımını yükler. Bundan sonra `demo_data.sql` çalıştırılmamalı.

### 2. Kullanıcılar

Uygulamada kayıt ekranı **yoktur**; hesaplar panelden açılır.

1. **Authentication → Users → Add user** ile kendine ve ortağına birer hesap aç
   (e-posta + şifre, “Auto Confirm User” işaretli).
2. **Authentication → Sign In / Providers → Allow new users to sign up** seçeneğini **kapat**.
   Böylece dışarıdan kimse kayıt olup verilere erişemez.

RLS politikaları “giriş yapmış her kullanıcı her şeye erişir” şeklindedir; güvenlik
kayıt olmanın kapalı olmasına dayanır, bu yüzden 2. adım önemlidir.

### 3. Uygulama

```bash
cp .env.example .env      # Supabase URL + anon key'i gir
npm install
npm run dev               # http://localhost:5173
```

`VITE_SUPABASE_ANON_KEY` değerini Supabase’de **Project Settings → API → anon public**
alanından alırsın. Anon key gizli değildir, tarayıcıya gitmesi normaldir; asıl koruma RLS’tedir.
**service_role** anahtarını asla bu dosyaya koyma.

### 4. Yayına alma

Vercel veya Netlify’a bağlaman yeterli:

- Build komutu: `npm run build`, çıktı klasörü: `dist`
- Ortam değişkenleri: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`
- SPA yönlendirmesi için `vercel.json` ve `public/_redirects` hazır

### 5. Yedek ve başka bir Supabase projesine taşıma

Tanımlar ekranının altındaki **Yedek** kartı:

- **Bağlı veritabanı** satırı uygulamanın hangi Supabase projesine bağlı
  olduğunu gösterir (`xxxx.supabase.co` — baştaki kısım proje kimliği).
- **Yedek al** bütün tabloları tek bir `mola-yedek-TARİH.json` dosyasına
  indirir (1000+ satırlık tablolar sayfa sayfa okunur).
- **Yedeği yükle** dosyayı *şu an bağlı olan* veritabanına yazar. Kimlikler
  korunur; aynı kayıt varsa üzerine yazılır, hiçbir şey silinmez — yarıda
  kalırsa tekrar yüklemek güvenli.

Eski sürümden gelen yedek de yüklenir: olmayan tablolar atlanır, “tam” ücret
modu kademeliye çevrilir, yeni şemada olmayan sütunlar atlanıp raporlanır,
`created_by` (eski projenin kullanıcıları) çıkarılır.

Taşıma adımları:

1. Eski bağlantıyla açık uygulamada **Yedek al** → dosyayı sakla.
2. Yeni Supabase projesi aç; SQL Editor'da **yalnızca** `0001_init.sql`
   çalıştır (seed/demo verisi yükleme — isim çakışması olur).
3. Authentication → Users'tan kullanıcıları (Hasan, Akın) yeniden oluştur.
4. Vercel → Settings → Environment Variables: `VITE_SUPABASE_URL` ve
   `VITE_SUPABASE_ANON_KEY`'i yeni projeninkilerle değiştir, yeniden yayınla.
   Ya da Vercel'in Supabase entegrasyonunu bağla: uygulama entegrasyonun
   eklediği `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY`'i de
   okur (`vite.config.ts`). İkisi birden varsa `VITE_` olanlar geçerli.
   Entegrasyonun gizli değerleri (service role, JWT secret, Postgres)
   tarayıcı paketine bilerek alınmıyor.
   Hiçbir değişken derlemeye ulaşmazsa `vite.config.ts`'deki varsayılan
   (Mola'nın Supabase projesi) kullanılır — adres ve anon anahtar gizli
   değildir, zaten tarayıcı paketine gömülür; veriyi RLS korur.
5. Uygulamaya yeni kullanıcıyla gir → Tanımlar → **Yedeği yükle**.

Akış yerel Postgres + PostgREST ile denendi: 1882 kayıt aktarıldı, tablolar
satır satır aynı, maaş hesabı iki tarafta aynı sonucu verdi.

## Claude Code ile geliştirme

Depoda Supabase MCP sunucusu proje düzeyinde tanımlı (`.mcp.json`) ve Supabase'in
resmî agent skill'leri kurulu (`.agents/skills/`, `.claude/skills/` altından sembolik
bağlantılı). Depoyu klonlayıp Claude Code'u açtığında ikisi de hazır gelir; tek yapman
gereken MCP sunucusunda kimlik doğrulaması:

```bash
claude /mcp      # supabase sunucusunu seç → Authenticate
```

Bunu normal bir terminalde çalıştır (IDE eklentisi içinde değil), çünkü tarayıcıda
OAuth akışı açılıyor. Kimlik doğrulandıktan sonra Claude Code migration çalıştırma,
sorgu atma ve log inceleme işlerini doğrudan yapabilir.

Skill'leri güncellemek için: `npx skills add supabase/agent-skills`

## Günlük kullanım akışı

1. **Akşam** — Stok ekranında her stand için o günün satışını gir.
2. **Akşam** — Vardiya ekranında yarının planını yap (“Dünkünü kopyala” çoğu günü tek dokunuşla halleder), sonra Özet ekranından “Gruba atılacak mesajı kopyala”.
3. **Ara ara** — Stok → Sayım ile fiziki stoğu say, fire/kayıp var mı bak.
4. **Pazartesi** — Raporlar → Maaş’ta haftanın ödeme listesini çıkar, istersen PDF olarak yazdır.

## Mobil

Uygulama telefon öncelikli tasarlandı — akşam satış girişi ve vardiya planı
standın başında telefonla yapılıyor.

- Form alanları 16px: iOS bundan küçük yazı tipli bir alana odaklanınca sayfayı
  otomatik yakınlaştırıyor, bu engellendi.
- Sayım ve rapor tabloları dar ekranda karta dönüşüyor; hiçbir sayfa yana kaymıyor.
- Kaydet düğmeleri mobilde ekranın altına yapışıyor, uzun listede başa dönmek gerekmiyor.
- Dokunma hedefleri en az 36-44px.
- **Gün şeridi:** Vardiya ve Stok ekranlarında tarih, haftanın 7 günü olarak
  yan yana duruyor (Pzt 30 · Sal 1 …). Tek dokunuşla gün seçilir, oklar bir
  hafta kaydırır, “Bugün” geri getirir, takvim simgesi uzak tarihler için
  telefonun kendi tarih seçicisini açar. Bugün altın çerçeveyle işaretli.
- **Tek tip onay:** kaydet, sil, kopyala — her başarılı işlemden sonra başlığın
  hemen altında aynı yeşil bant çıkar ve 2,5 saniyede kaybolur (dokununca hemen
  kapanır). Alttaki yapışkan düğmelerle çakışmasın diye üstte. Hatalar ise
  ilgili formun içinde kalır, kendiliğinden kaybolmaz.
- Ana ekrana eklenebilir (manifest + simgeler): tarayıcı çubuğu olmadan uygulama gibi açılır.

Chromium ile 390×844 (iPhone 12) ölçüsünde doğrulandı: yatay taşma yok,
form alanları 16px, düğmeler 44px, konsol hatası yok.

## Hız

- Sayfalar ayrı paketlere bölündü (`React.lazy`), kütüphaneler `vendor` ve
  `supabase` paketlerinde. Uygulama kodu değiştiğinde tarayıcı sadece ~5 KB
  yeniden indiriyor, 145 KB değil.
- Menüdeki sayfalar tarayıcı boşa düştüğünde önceden indiriliyor; geçişler beklemesiz.
- Stand ve çalışan listesi gibi nadiren değişen veriler 60 saniye bellekte
  tutuluyor (`src/lib/refData.ts`), her sayfa geçişinde yeniden çekilmiyor.
  Tanımlar ekranı bir değişiklik yaptığında önbellek düşürülüyor.
- Stok ekranı açılışta iki tur istek atıyordu, tek tura indirildi.

## Komutlar

```bash
npm run dev        # geliştirme sunucusu
npm run build      # tip kontrolü + üretim derlemesi
npm run typecheck  # sadece tip kontrolü
npm run preview    # derlenmiş sürümü yerelde çalıştır
```

## Yapı

```
src/
  components/   Layout (menü) ve ortak arayüz parçaları
  lib/          Supabase istemcisi, auth, tipler, tarih/para yardımcıları
  pages/        Dashboard, Shifts, Cash, Stock, Reports, Settings, Login
supabase/
  migrations/            0001_init.sql — şema, fonksiyonlar, RLS
  seed.sql               boş başlangıç verisi
  demo_data.sql          denemek için 21 günlük gerçekçi veri
  demo_data_temizle.sql  deneme verisini geri alır
  gercek_veri.sql        her şeyi sıfırlar, gerçek standları/çalışanları/stoğu yükler
```
