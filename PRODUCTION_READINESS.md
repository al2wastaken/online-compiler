# Canlıya alma hazırlık notu

**Tarih:** 06.11.2026 (güncellendi) · **Kapsam:** kod, ayarlar (`Web.config`, `Web.Release.config`), veritabanı, Docker imajları,
sunucu kurulum paketi (`deploy/`), belgeler (`DEPLOY.md`, `README.md`) ve yerel ortamda (IIS Express `http://localhost:8090`,
LocalDB, Docker 29.9.2) canlı doğrulama.

## Sonuç

**Uygulama kodu, güvenlik/maliyet korumaları, KVKK ve hesap yönetimi ile sunucu kurulum paketi canlıya hazır hale getirildi ve
yerel ortamda çalıştırılarak doğrulandı.**

Canlıya çıkmadan önce kalan adımlar yalnızca **operasyonel ve gerçek sunucuya özgü** adımlardır:

1. Önceki sohbette açık metin olarak paylaşılan **Gemini API anahtarını** ve **Cloudflare Turnstile gizli anahtarını** yenilemek,
   Google Cloud'da bütçe uyarısı ve API kısıtlaması tanımlamak.
2. ✅ `deploy\build-package.ps1` ile üretilen kurulum paketi (`kurulum.bat` / `Install-Server.ps1`) gerçek bir **Windows Server 2025**
   sunucusunda çalıştırıldı; site **https://compiler.al2.dev** adresinde yayında. Aşağıdaki 🟡 maddelerden zamanlanmış görevler
   (yedekleme, sertifika yenileme, imaj güncelleme) ve yeniden başlatma sonrası WSL2 açılışı ayrıca kontrol edilmelidir.

| Durum | Anlamı |
|---|---|
| ✅ Doğrulandı | Kod yazıldı ve yerel ortamda çalıştırılarak test edildi |
| 🟡 Sunucuda denenecek | Kod / betik hazır ve incelendi; yalnızca Windows Server 2025 üzerinde çalışacak kısmı henüz gerçek sunucuda denenmedi |
| 🔴 Kullanıcı işlemi | Canlıya çıkmadan önce hesap / panel üzerinden yapılması gereken işlem |

---

## Önceki engelleyicilerin durumu

### 1. Sunucu altyapısı: Docker Desktop yerine WSL2 içinde Docker Engine — 🟡 Sunucuda denenecek
- **Nasıl çözüldü:** Sunucuda masaüstü oturumu ve lisans gerektiren Docker Desktop yerine **WSL2 Ubuntu 24.04 (`OcDocker`) içinde
  Docker Engine** (`tcp://127.0.0.1:2375`) mimarisine geçildi. `CodeRunner` ve `CodeRunnerSettings`'e `DockerHost` (`DOCKER_HOST`
  ortam değişkeni) ve Windows yollarını WSL yollarına çeviren `DockerHostPathMap` (`MapHostPath`, örn. `C:\OcWork=/mnt/c/OcWork`)
  eklendi. `deploy/wsl/setup-docker.sh` motoru kurar, `deploy/scripts/Start-DockerWsl.ps1` ise WSL dağıtımını açık tutar.
  Güvenlik duvarı `2375` portunu yerel geri döngü (`127.0.0.1` / `::1`) hariç dış ağa kapatır.
- **Test durumu:**
  - ✅ `DockerHostPathMap` (`C:\OcWorkTest=/run/desktop/mnt/host/c/OcWorkTest`) ile Python (`matplotlib` PNG üretimi ve salt okunur
    `/code` kontrolü dahil), C ve Java çalıştırmaları ile `CodeRunner.MapHostPath` kenar durumları (kök klasör, büyük/küçük harf,
    benzer ön ekli kardeş klasör, kök dışı sürücü) yerelde çalıştırılarak **doğrulandı**.
  - 🟡 WSL2 dağıtımının içe aktarılması (`wsl --import`), `setup-docker.sh` ve Windows Server 2025'te kullanıcı oturumu açılmadan
    WSL başlatma davranışı (`AtStartup` / gerekirse Sysinternals Autologon; bkz. [DEPLOY.md](DEPLOY.md)) **gerçek sunucuda henüz denenmedi**.

### 2. HTTPS ve sertifika — 🟡 Sunucuda denenecek
- **Nasıl çözüldü:** `Web.Release.config` hem Forms hem uygulama çerezlerinde `requireSSL="true"` zorlar ve HSTS
  (`Strict-Transport-Security`) başlığı ekler. `deploy/Install-Server.ps1` IIS'te *WebSocket Protokolü* özelliğini açar,
  **Posh-ACME** ve Cloudflare DNS-01 doğrulamasıyla Let's Encrypt sertifikası alır, IIS SNI bağlamasını oluşturur ve
  `deploy/scripts/Renew-Certificate.ps1` ile günlük yenileme görevi kurar (yenilemede ve tekrar kurulumda mevcut SSL bağlamasını
  hatasız değiştirmesi için `RemoveSslCertificate` kontrolü eklendi).
- **Test durumu:**
  - ✅ Release paketi içindeki `Web.config` dönüşümü ve Posh-ACME komut/parametre imzaları doğrulandı.
  - 🟡 Gerçek Cloudflare API token'ı ile canlı Let's Encrypt sertifikası alma ve IIS HTTPS bağlaması **gerçek sunucuda henüz denenmedi**.

### 3. Veritabanı: SQL Server Express ve yedekleme — 🟡 Sunucuda denenecek
- **Nasıl çözüldü:** `Web.Release.config` bağlantı dizesini `.\SQLEXPRESS` olarak değiştirir. `Install-Server.ps1` SQL Server 2022
  Express kurar (`3010` yeniden başlatma çıkış kodu ele alındı), `Database\01_create.sql` ve `02_seed.sql` betiklerini çalıştırır,
  `IIS APPPOOL\OnlineCompiler` kimliğine `db_datareader` / `db_datawriter` yetkisi verir ve her gece 03:00'te `C:\OcBackups`
  altına sıkıştırmalı + `CHECKSUM` doğrulamalı yedek alan `deploy/scripts/Backup-Database.ps1` görevini (14 gün saklamalı) kurar.
- **Test durumu:**
  - ✅ `Install-Server.ps1` içindeki `Invoke-SqlFile` fonksiyonu ayrı bir PowerShell 5.1 oturumunda LocalDB üzerindeki geçici bir
    veritabanında (`01_create.sql` + `02_seed.sql`, hem ilk kurulum hem tekrar çalıştırma) **test edilip doğrulandı**.
  - 🟡 SQL Server 2022 Express sessiz kurulumu ve `Backup-Database.ps1` görevi **gerçek sunucuda henüz denenmedi**. Yedeklerin
    sunucu dışına kopyalanması sunucu yöneticisinin sorumluluğundadır.

### 4. Gemini API anahtarı ve Turnstile gizli anahtarı — 🔴 Kullanıcı işlemi gerekli
- **Nasıl çözüldü:** `Secrets.config` kaynak kontrolüne ve `deploy/build-package.ps1` ile üretilen zip paketine girmez.
  `Install-Server.ps1` anahtarları kurulum sırasında sorar, `C:\inetpub\OnlineCompiler\Secrets.config` dosyasına yazar ve ACL
  izinlerini yalnızca `SYSTEM`, `Administrators` ve `IIS AppPool\OnlineCompiler` okuyacak biçimde kısıtlar.
- **Test durumu:** ✅ Üretilen zip paketinde `Secrets.config` bulunmadığı doğrulandı.
- **Canlıya çıkmadan önce yapılacak:** Önceki sohbette açık metin paylaşılan **Gemini API anahtarı** (Google AI Studio) ve
  **Turnstile gizli anahtarı** (Cloudflare → Rotate secret) mutlaka yenilenmeli; Google Cloud'da yalnızca *Generative Language API*
  kısıtlaması ve bütçe uyarısı eklenmelidir ([DEPLOY.md](DEPLOY.md)).

### 5. Ters proxy / CDN arkasında gerçek IP adresi — ✅ Doğrulandı
- **Nasıl çözüldü:** `OnlineCompiler/Security/ClientIp.cs` eklendi. Yalnızca TCP bağlantısı `TrustedProxies` ayarındaki CIDR
  aralıklarından (`Web.Release.config`'te `cloudflare` = Cloudflare IPv4/IPv6 listeleri) geliyorsa `CF-Connecting-IP` başlığı
  kabul edilir; doğrudan bağlantılarda sahte başlık yok sayılır. Giriş, kayıt, terminal ve AI kotası `ClientIp.Get` kullanır.
- **Test durumu:** ✅ `TrustedProxies=""` iken sahte `CF-Connecting-IP` başlığının yok sayıldığı; `TrustedProxies="127.0.0.1/32"`
  verildiğinde ise farklı `CF-Connecting-IP` başlıklarının hız sınırında ayrı istemciler olarak sayıldığı canlı testle doğrulandı.

### 6. AI maliyeti ve toplu hesap açma koruması — ✅ Doğrulandı
- **Nasıl çözüldü:**
  1. `AiUsageRepository` ve `AiService` içine `sp_getapplock` kilidi altında sayılan site geneli günlük AI sınırı (`AiDailyLimit`,
     varsayılan 500) eklendi.
  2. `Register.aspx` ve `SifremiUnuttum.aspx` sayfalarına sunucu doğrulamalı **Cloudflare Turnstile** (`Security/Turnstile.cs`)
     eklendi (`Web.config`'te Cloudflare test anahtarı, `Web.Release.config`'te gerçek site anahtarı).
- **Test durumu:** ✅ `AiDailyLimit="1"` ile ilk AI isteğinin (200) geçtiği, ikincisinin 429 (`"Yapay zekâ bugünlük site genelindeki
  kullanım sınırına ulaştı..."`) ile reddedildiği; Turnstile jetonu olmadan kayıt/şifre sıfırlama POST isteklerinin reddedildiği ve
  test jetonuyla Cloudflare `siteverify` doğrulamasının geçtiği canlı testle doğrulandı.

### 7. Derleme sırasında kurulum script'inin çalışması — ✅ Doğrulandı
- **Nasıl çözüldü:** `OnlineCompiler/OnlineCompiler.csproj` içindeki `OnlineCompilerSetup` hedefine `'$(Configuration)' == 'Debug'`
  koşulu eklendi.
- **Test durumu:** ✅ Release derleme ve `deploy/build-package.ps1` paketleme adımı `setup.ps1`'i tetiklemeden çalışıyor.

---

## Önceki önemli maddelerin durumu

### 8. Günlükleme ve sağlık izleme (`/Health.ashx`) — ✅ Doğrulandı
- **Nasıl çözüldü:** `App_Start/Log.cs` (`App_Data\Logs\yyyy-MM-dd.log`) ve `Global.asax.cs` (`Application_Error`, 404 hariç;
  uygulama başlangıç/bitiş kaydı) eklendi. `/Health.ashx` veritabanını (`SELECT 1`), Docker motorunu (`CodeRunner.CheckDocker`) ve
  boş disk alanını (en az 2 GB) 30 saniye önbellekle kontrol edip HTTP 200 veya 503 JSON döndürür.
- **Test durumu:** ✅ Normal çalışmada HTTP 200 + `"status":"ok"`, Docker Desktop durdurulduğunda HTTP 503 + `"docker":"hata"` ve
  `App_Data\Logs` kaydı, Docker yeniden başlatıldığında tekrar HTTP 200 döndüğü; ayrıca 500 hatalarının günlüğe yazılıp 404'lerin
  yazılmadığı doğrulandı.

### 9. Hata sayfaları (404 ve 500) — ✅ Doğrulandı
- **Nasıl çözüldü:** Master page ve veritabanı kullanmayan `Errors/NotFound.aspx` (404) ve `Errors/Error.aspx` (500) sayfaları
  hazırlandı; `customErrors` ve `httpErrors` ayarları eklendi.
- **Test durumu:** ✅ `customErrors mode="On"` ve `httpErrors errorMode="Custom"` ile olmayan `.aspx` adresi (404), olmayan statik
  dosya (404) ve bozuk `__VIEWSTATE` ile POST isteği (500, iç hata ayrıntısı sızdırmadan) doğrulandı.

### 10. Kapasite ve terminal oturumları — ✅ Doğrulandı
- **Nasıl çözüldü:** `TerminalSession.cs` içine kullanıcı/IP başına eşzamanlı terminal oturumu sınırı (`MaxSessionsPerClient`,
  varsayılan 1) eklendi. `Install-Server.ps1` sunucunun CPU sayısına göre `MaxConcurrentRuns` değerini otomatik ayarlar.
- **Test durumu:** ✅ Aynı IP'den açılan 2. eşzamanlı WebSocket oturumunun `"Aynı anda yalnızca 1 program çalıştırabilirsiniz..."`
  hatasıyla reddedildiği, ilki kapanınca yenisinin çalıştığı ve 1–24 eşzamanlı kullanıcı yük testinin %100 başarı ve sıfır çıktı
  kaybıyla tamamlandığı doğrulandı.

### 11. Kişisel veriler (KVKK) ve gizlilik — ✅ Doğrulandı
- **Nasıl çözüldü:**
  - `Gizlilik.aspx` aydınlatma metni eklendi (`PrivacyOwner`, `PrivacyContact` ve saklama süreleri `Web.config`'ten okunur;
    sunucuda kurulum betiği sorar).
  - Google Fonts kaldırıldı; `Geist` ve `Geist Mono` yerel `Content/fonts/*.woff2` dosyalarından sunuluyor (OFL lisansı eklendi).
  - `App_Start/Maintenance.cs` 6 saatte bir eski `AiUsage` (90 gün), günlük (30 gün) ve `Oturumlar` (7 gün) kayıtlarını siler.
  - `Hesap.aspx` üzerinden JSON veri indirme (**Verilerimi indir**) ve kalıcı hesap silme (`ON DELETE CASCADE`) sağlandı.
- **Test durumu:** ✅ Gerçek tarayıcıda (Headless Chrome) Google Fonts'a sıfır istek yapıldığı, yerel `.woff2` yazı tiplerinin 200
  döndüğü, 375 px mobil genişlikte tüm sayfalarda yatay taşma olmadığı, JSON çıktısının şifre/kurtarma özeti içermediği ve hesap
  silmenin `Workspaces`, `WorkspaceFiles`, `Oturumlar`, `AiUsage` satırlarını sildiği doğrulandı.

### 12. Hesap yönetimi — ✅ Doğrulandı (bulunan önbellek hatası düzeltildi)
- **Nasıl çözüldü:** `Hesap.aspx` (hesap bilgileri, tek kullanımlık 16 karakterlik / 80 bit PBKDF2 kurtarma kodu üretme, şifre
  değiştirme, JSON veri indirme, hesap silme) ve `SifremiUnuttum.aspx` (kurtarma kodu + Turnstile + hesap kilidi ile sıfırlama)
  eklendi (`Data/AccountRepository.cs`).
- **Test sırasında bulunan ve düzeltilen hata:** Şifre değiştirme, kurtarma koduyla sıfırlama ve hesap silme işlemleri `Oturumlar`
  tablosundaki satırları silmesine karşın `CurrentUser` içindeki 60 saniyelik `HttpRuntime.Cache` oturum önbelleğini
  temizlemiyordu; başka cihazdaki oturum 60 saniye boyunca geçerli kalıyordu. `CurrentUser.ForgetSession` eklendi ve silinen
  oturum özetleri (`OUTPUT deleted.AnahtarOzeti`) önbellekten anında düşürüldü.
- **Test durumu:** ✅ Düzeltme sonrası tüm hesap, kilit, tek kullanımlık kurtarma kodu ve anında oturum düşürme (401) senaryoları
  (50/50 kontrol) doğrulandı.

### 13. IIS ayarları ve kurulum belgeleri — 🟡 Sunucuda denenecek
- **Nasıl çözüldü:** Adım adım kurulum, güncelleme, yedekleme ve sorun giderme rehberi [DEPLOY.md](DEPLOY.md) dosyasına yazıldı;
  [README.md](README.md) güncellendi. `Install-Server.ps1` uygulama havuzu ayarlarını (`LoadUserProfile=true`,
  `startMode=AlwaysRunning`, `idleTimeout=0`) ve Windows Defender `C:\OcWork` dışlamasını otomatik yapar. İnceleme sırasında
  `kurulum.bat` boş argümanla yönetici yükseltme hatası ve güvenlik duvarı `2375` kuralının yerel geri döngüyü engelleme sorunu
  düzeltildi.
- **Test durumu:** 🟡 Paket oluşturma ve tekil bileşenler yerelde doğrulandı; `Install-Server.ps1`'in gerçek bir Windows Server 2025
  makinesinde uçtan uca çalıştırılması ilk canlı kurulumda yapılacaktır.

### 14. Docker imajlarının bakımı — 🟡 Sunucuda denenecek
- **Nasıl çözüldü:** `docker/build-images.ps1` betiğine `-Pull` parametresi eklendi; her Pazar 04:00'te taban imajları güncelleyip
  yeniden build eden, Python duman testini çalıştıran ve `docker image prune -f` yapan `deploy/scripts/Update-DockerImages.ps1`
  hazırlandı.
- **Test durumu:** 🟡 `build-images.ps1` yerelde çalışıyor; zamanlanmış güncelleme görevi **gerçek sunucuda henüz denenmedi**.

---

## İyileştirme (ileride yapılabilecekler)

- **İçerik Güvenlik Politikası (CSP):** şu an `frame-ancestors 'none'` var; satır içi `<script>` blokları ayrı dosyalara taşınırsa
  tam `script-src` CSP politikası eklenebilir.
- **Bellekteki hız ve eşzamanlılık sınırları:** tek sunucu (tek IIS worker process) için tasarlanmıştır; birden fazla sunucuya
  çıkılırsa Redis/SQL tabanlı paylaşımlı sayaç gerekir.
- **machineKey:** tek sunucuda otomatik anahtar yeterlidir; sunucu taşındığında mevcut giriş çerezleri bir kez yenilenir.
- **Şablondan kalan kullanılmayan paketler:** `Modernizr`, `Antlr`, `WebGrease` ileride temizlenebilir.
