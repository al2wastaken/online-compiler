# Canlı Sunucu Kurulum Rehberi (`DEPLOY.md`)

Bu belge, **Online Compiler** uygulamasının **Windows Server 2025** sanal sunucusuna (VPS), **Cloudflare** arkasına (`compiler.al2.dev`) kurulumunu, güncellenmesini, yedeklenmesini ve sorun giderme adımlarını anlatır. Geliştirme ortamı kurulumu için [README.md](README.md) dosyasına bakın.

## İçindekiler

1. [Mimari özet](#1-mimari-özet)
2. [Sunucu gereksinimleri](#2-sunucu-gereksinimleri)
3. [Kurulumdan önce: anahtarları yenileyin](#3-kurulumdan-önce-anahtarları-yenileyin)
4. [Cloudflare hazırlığı](#4-cloudflare-hazırlığı)
5. [Adım adım kurulum](#5-adım-adım-kurulum)
6. [Güncelleme (yeni sürüm yayınlama)](#6-güncelleme-yeni-sürüm-yayınlama)
7. [İzleme, günlükler ve yedekleme](#7-izleme-günlükler-ve-yedekleme)
8. [Sorun giderme](#8-sorun-giderme)

---

## 1. Mimari özet

Docker Desktop, Windows Server üzerinde desteklenmediği ve masaüstü oturumu gerektirdiği için canlı sunucuda **WSL2 içindeki Ubuntu 24.04 (`OcDocker`) üzerinde doğrudan Docker Engine** kullanılır. Windows tarafında yalnızca komut satırı istemcisi (`docker.exe`) bulunur.

```
İnternet / Kullanıcı
   │  HTTPS + WebSocket (compiler.al2.dev)
   ▼
Cloudflare Proxy (SSL/TLS: Full strict, Turnstile, DDoS/WAF)
   │  80/443 (güvenlik duvarında yalnızca Cloudflare IP'lerine açık)
   ▼
IIS + ASP.NET (.NET Framework 4.8)  ──►  SQL Server 2022 Express (.\SQLEXPRESS)
   │  C:\inetpub\OnlineCompiler            OnlineCompilerDb (gece yedeği: C:\OcBackups)
   │
   │  C:\OcWork\<istek-id>\code, build, out
   │  docker.exe  (DOCKER_HOST = tcp://127.0.0.1:2375)
   │  DockerHostPathMap: C:\OcWork = /mnt/c/OcWork
   ▼
WSL2 — Ubuntu 24.04 ("OcDocker") — Docker Engine (127.0.0.1:2375)
   └─► Geçici Linux konteynerleri (--network none, 256 MB RAM, 0.5 CPU, salt okunur kök)
```

- **Yol çevirisi (`DockerHostPathMap`):** Web uygulaması geçici dosyaları `C:\OcWork` altına yazar; Linux içindeki Docker motoru Windows sürücü harflerini tanımadığı için `CodeRunner` bağlama (bind mount) yollarını otomatik olarak `/mnt/c/OcWork/...` biçimine çevirir.
- **Gerçek istemci IP'si (`ClientIp`):** Uygulama `CF-Connecting-IP` başlığını **yalnızca** bağlantı Cloudflare'ın IP aralıklarından (`TrustedProxies=cloudflare`) geliyorsa okur; ayrıca Windows Güvenlik Duvarı 80 ve 443 numaralı bağlantı noktalarını yalnızca Cloudflare IP'lerine açar.
- **Sertifika:** Let's Encrypt sertifikası **Posh-ACME** ve **Cloudflare DNS doğrulaması** (`DNS-01`) ile alınır; böylece Cloudflare proxy (turuncu bulut) açıkken de ilk alım ve otomatik yenileme sorunsuz çalışır.

---

## 2. Sunucu gereksinimleri

| Bileşen | Gereksinim |
|---|---|
| İşletim sistemi | **Windows Server 2025** (64 bit, derleme 26100+; Desktop Experience önerilir) |
| Sanallaştırma | **İç içe sanallaştırma (nested virtualization) AÇIK** VPS — WSL2 ve Linux konteynerler için zorunludur |
| İşlemci ve bellek | En az **4 vCPU** ve **8 GB RAM** (IIS + SQL Server Express + WSL2 + eşzamanlı konteynerler) |
| Disk | `C:` sürücüsünde kurulumdan önce en az **25 GB boş alan** (dil imajları ~3,7 GB, WSL diski, SQL Server, yedekler) |
| Ağ ve yetki | Sabit genel IPv4 adresi, dış internete çıkış (Ubuntu, Docker, SQL Express ve Let's Encrypt indirmeleri için), yerel **Administrator** hesabı |

> **Önemli:** VPS satın alırken sağlayıcının Windows üzerinde **Nested Virtualization / KVM CPU passthrough** desteklediğini doğrulayın. Desteklenmiyorsa WSL2 dağıtımı oluşturulamaz.

---

## 3. Kurulumdan önce: anahtarları yenileyin

Geliştirme sürecindeki önceki oturumlarda kullanılan **Gemini API anahtarı** ve **Cloudflare Turnstile gizli anahtarı** açık metin olarak paylaşıldığı için sızmış kabul edilmelidir. Canlı kuruluma geçmeden önce **her ikisini de yenileyin**:

1. **Gemini API anahtarı:**
   - [Google AI Studio](https://aistudio.google.com/apikey) üzerinden **yeni** bir API anahtarı oluşturun ve eski anahtarı silin.
   - Google Cloud Console → *APIs & Services → Credentials* ekranında yeni anahtara **API kısıtlaması** ekleyin (yalnızca *Generative Language API*).
   - Google Cloud *Billing → Budgets & alerts* bölümünden aylık **bütçe uyarısı** tanımlayın (uygulama içindeki `AiDailyLimit=500` sınırı ek güvencedir).
2. **Cloudflare Turnstile gizli anahtarı:**
   - Cloudflare paneli → *Turnstile* → widget'ınız → *Settings* → **Rotate Secret Key** düğmesiyle gizli anahtarı yenileyin.
   - Herkese açık olan *Site Key* `Web.Release.config` içindedir; gizli anahtar (*Secret Key*) depoda **tutulmaz**, sunucu kurulumunda sorulur ve `C:\inetpub\OnlineCompiler\Secrets.config` dosyasına yalnızca yöneticiler, `SYSTEM` ve uygulama havuzunun okuyabileceği izinlerle yazılır.

---

## 4. Cloudflare hazırlığı

`al2.dev` alan adının bulunduğu Cloudflare hesabında şu ayarları hazırlayın:

1. **DNS:** `compiler` adıyla sunucunun genel IPv4 adresini gösteren bir **A** kaydı ekleyin; **Proxy status: Proxied** (turuncu bulut) olsun.
2. **SSL/TLS → Overview:** Şifreleme modunu **Full (strict)** yapın (*Flexible* seçmeyin; `requireSSL="true"` nedeniyle giriş çerezleri çalışmaz).
3. **SSL/TLS → Edge Certificates:** **Always Use HTTPS** seçeneğini açın.
4. **Network:** **WebSockets** seçeneğinin açık olduğunu doğrulayın (etkileşimli terminal WebSocket kullanır).
5. **Turnstile:** Widget ayarlarındaki *Hostname Management* listesinde `compiler.al2.dev` alan adının ekli olduğunu kontrol edin (geliştirme için kullanılan `localhost` varsa yayında ayrı widget kullanmanız veya yalnızca yetkili alan adlarını tutmanız önerilir).
6. **Let's Encrypt için API Token oluşturma:**
   - Sağ üst menü → *My Profile → API Tokens → Create Token* → **Edit zone DNS** şablonunu seçin.
   - **Permissions:** `Zone` → `DNS` → `Edit`
   - **Zone Resources:** `Include` → `Specific zone` → `al2.dev`
   - Oluşturulan token'ı kopyalayın; kurulum sırasında bir kez sorulacaktır.

---

## 5. Adım adım kurulum

### 5.1. Geliştirme bilgisayarında kurulum paketini oluşturma

Proje kök klasöründe:

```powershell
powershell -ExecutionPolicy Bypass -File deploy\build-package.ps1
```

Bu komut siteyi `Release` yapılandırmasıyla yayımlar (`Web.Release.config` dönüşümünü uygular, `Secrets.config`'in pakete girmediğini doğrular, `wsl\setup-docker.sh` satır sonlarını LF yapar) ve `deploy\out\OnlineCompiler-kurulum-<tarih>.zip` dosyasını üretir.

### 5.2. Sunucuda kurulumu başlatma

1. Üretilen `.zip` dosyasını Windows Server 2025 sunucusuna kopyalayın ve bir klasöre çıkartın (ör. `C:\Kurulum\OnlineCompiler`).
2. Klasörün içindeki **`kurulum.bat`** dosyasına çift tıklayın (veya yönetici Komut İstemi'nden çalıştırın). Yönetici yetkisi ister ve `Install-Server.ps1` betiğini başlatır.
3. İlk çalıştırmada aşağıdaki bilgiler sorulur ve DPAPI ile şifrelenerek `C:\ProgramData\OnlineCompiler\answers.xml` dosyasına (yalnızca `Administrators` ve `SYSTEM` erişimli) kaydedilir:
   - **Let's Encrypt bildirim e-postası** (sertifika uyarıları için),
   - **Cloudflare API token** (`Zone > DNS > Edit`, `al2.dev`),
   - **Gemini API anahtarı** (yeni oluşturulmuş),
   - **Cloudflare Turnstile gizli anahtarı** (*Secret Key*),
   - **KVKK aydınlatma metni veri sorumlusu adı** (`PrivacyOwner`, ör. ad soyad) ve **iletişim e-postası** (`PrivacyContact`),
   - **Kurulumu çalıştıran Windows hesabının şifresi** (sunucu açılışında WSL2/Docker'ı başlatan `OnlineCompiler-DockerWSL` görevi için; şifre anında Windows'a doğrulatılır),
   - **E-posta (SMTP) ayarları:** sunucu, port (varsayılan 587), STARTTLS (E/h), kullanıcı adı, şifre ve gönderen adresi
     (ör. `Online Compiler <noreply@al2.dev>`). Hesapların e-posta adresini doğrulayan 6 haneli kodlar bununla gönderilir. Boş
     bırakılırsa kurulum sürer ama uyarı verir; sitede kullanıcılar adreslerini doğrulayamaz ve "SMTP ayarları yapılmamış" hatası görür.

   Bu bilgiler **iki ayrı dosyada** tutulur:
   - **Kurulum cevapları** (`C:\ProgramData\OnlineCompiler\answers.xml`, DPAPI ile şifreli): Let's Encrypt e-postası, Cloudflare
     token'ı, aydınlatma metni bilgileri, Windows şifresi. Bir kez sorulur; `-Reconfigure` yeniden sorar.
   - **Sitenin gizli ayarları** (`C:\inetpub\OnlineCompiler\Secrets.config`): Gemini, Turnstile, Google ve SMTP. Gemini, Turnstile,
     Google ve SMTP soruları **yalnızca bu dosya yoksa** sorulur ve cevaplar doğrudan bu dosyaya yazılır (`answers.xml`'e yazılmaz).
     Dosya varsa kurulum içeriğine **hiç dokunmaz** (`-Reconfigure` dahil); yalnızca okuyup eksik anahtar veya sorunlu SMTP ayarı
     (port 465, STARTTLS kapalı) varsa uyarır. Bu ayarları değiştirmek için dosyayı elle düzenleyip uygulama havuzunu yeniden
     başlatın; baştan oluşturmak için dosyayı silip kurulumu tekrar çalıştırın.
     `System.Net.Mail.SmtpClient` yalnızca STARTTLS'i destekler: **587** numaralı portu kullanın (465 çalışmaz). Birçok VPS
     sağlayıcısı 25 numaralı portu kapatır. Gönderen alan adı için SMTP sağlayıcınızın istediği SPF/DKIM kayıtlarını Cloudflare
     DNS'e ekleyin, yoksa kodlar spam klasörüne düşebilir.
4. **Yeniden başlatma (beklenen davranış):** İlk çalıştırmada IIS, WebSocket ve WSL2 / Sanal Makine Platformu özellikleri etkinleştirildiği için betik `3010` koduyla yeniden başlatma ister. Sunucuyu yeniden başlatın ve **aynı `kurulum.bat` dosyasını tekrar çalıştırın**.
5. İkinci çalıştırmada kaydedilen cevaplar yeniden sorulmaz; betik kaldığı yerden devam ederek sırasıyla şunları kurar:
   - WSL2 güncellemesi, `.wslconfig` bellek sınırı ve Ubuntu 24.04 (`OcDocker`) dağıtımı (SHA-256 doğrulamalı) + Docker Engine (`127.0.0.1:2375`),
   - Windows `docker.exe` istemcisi (`C:\Program Files\OnlineCompiler\docker\docker.exe`) ve `OnlineCompiler-DockerWSL` görevi,
   - SQL Server 2022 Express (`.\SQLEXPRESS`), `OnlineCompilerDb` veritabanı (`01_create.sql`, `02_seed.sql`) ve en az yetki ilkeli hesap izinleri (`IIS AppPool\OnlineCompiler`: yalnızca `db_datareader` + `db_datawriter`),
   - IIS uygulama havuzu (`AlwaysRunning`, `loadUserProfile=true`, `idleTimeout=0`, her gece 04:30 yenileme), site dosyaları (`C:\inetpub\OnlineCompiler`), `Secrets.config` (Gemini, Turnstile, Google, SMTP), `MaxConcurrentRuns` (CPU sayısına göre 3–8 arası),
   - Posh-ACME ile Let's Encrypt sertifikası ve IIS HTTPS (SNI, 443) bağlaması,
   - Windows Güvenlik Duvarı kuralları (80/443 yalnızca Cloudflare IP'lerine açık; 2375 dış ağa kapalı) ve `C:\OcWork` için Windows Defender tarama istisnası,
   - 5 dil imajının derlenmesi (`onlinecompiler-python`, `-gcc`, `-java`, `-csharp`, `-node`), `C:\OcWork` ↔ `/mnt/c/OcWork` bağlama testi ve bakım görevleri.

### 5.3. Kurulum sonrası doğrulama

1. Tarayıcıdan `https://compiler.al2.dev/Health.ashx` adresini açın; HTTP `200` ve aşağıdaki gibi bir yanıt görmelisiniz:
   ```json
   {"status":"ok","database":"ok","docker":"ok","disk":"ok","diskFreeGb":42.3,"checkedAtUtc":"..."}
   ```
2. `https://compiler.al2.dev` adresinde:
   - Python ile `matplotlib` grafiği çizen bir örnek ve derlenen bir dil (C veya Java) çalıştırın,
   - Kayıt sayfasında (`/Register`) Turnstile doğrulamasının göründüğünü, yeni hesap açınca e-posta adresinize 6 haneli kodun
     geldiğini (gelmediyse spam klasörü ve `C:\inetpub\OnlineCompiler\App_Data\Logs` günlüğündeki `[HATA] Doğrulama e-postası
     gönderilemedi` satırı), kodla doğrulandığını ve **Şifremi unuttum** ile e-postaya gelen kodla şifrenin değiştirilebildiğini kontrol edin,
   - Altbilgideki **Gizlilik ve Aydınlatma Metni** (`/Gizlilik`) sayfasında veri sorumlusu ve iletişim bilgilerinin doğru göründüğünü kontrol edin.
3. **Oturum açmadan yeniden başlama testi (önemli):** Sunucuyu bir kez yeniden başlatın, **RDP ile oturum açmadan** 2–3 dakika bekleyin ve kendi bilgisayarınızdan `https://compiler.al2.dev/Health.ashx` adresini yoklayın. `"docker":"ok"` dönüyorsa açılış görevi sorunsuz çalışıyordur; `"docker":"hata"` dönüyorsa [Sorun giderme → Docker açılışta başlamıyor](#docker-sunucu-açılışında-kendiliğinden-başlamıyor) bölümünü uygulayın.

---

## 6. Güncelleme (yeni sürüm yayınlama)

1. Geliştirme bilgisayarında yeni paketi oluşturun:
   ```powershell
   powershell -ExecutionPolicy Bypass -File deploy\build-package.ps1
   ```
2. Yeni `.zip` dosyasını sunucuda boş bir klasöre çıkartın.
3. Yönetici Komut İstemi veya PowerShell'de:
   - **Yalnızca web uygulaması veya veritabanı scriptleri değiştiyse** (hızlı güncelleme, ~10 sn):
     ```cmd
     kurulum.bat -SkipImages
     ```
   - **`docker\` altındaki Dockerfile'lar da değiştiyse:**
     ```cmd
     kurulum.bat
     ```
   - **API anahtarlarını veya SMTP ayarlarını değiştirmek için:** `C:\inetpub\OnlineCompiler\Secrets.config`'i yönetici olarak
     düzenleyin ve uygulama havuzunu yeniden başlatın (`Restart-WebAppPool -Name OnlineCompiler`). Kurulum bu dosyaya dokunmaz.
   - **Cloudflare token'ını, Let's Encrypt e-postasını, aydınlatma metni bilgilerini veya Windows şifresini değiştirmek için**
     (bu kurulum soruları yeniden sorulur):
     ```cmd
     kurulum.bat -Reconfigure -SkipImages
     ```

Güncelleme sırasında `C:\inetpub\OnlineCompiler\Secrets.config`, `App_Data\Logs` ve veritabanındaki kullanıcı verileri korunur.
Kurulum `Secrets.config`'in içeriğini hiçbir zaman değiştirmez (`-Reconfigure` dahil); dosya yalnızca yoksa oluşturulur.

---

## 7. İzleme, günlükler ve yedekleme

### İzleme
- Dış bir izleme servisini (ör. **UptimeRobot**, Better Stack vb.) `https://compiler.al2.dev/Health.ashx` adresini 5 dakikada bir kontrol edecek şekilde ayarlayın.
- Uç nokta veritabanını (`SELECT 1`), Docker motorunu (`docker version`) ve `C:\OcWork` sürücüsündeki boş alanı (en az 2 GB) denetler; sonucu 30 saniye önbellekte tutar. Her şey yolundaysa HTTP `200`, herhangi birinde sorun varsa HTTP `503` döner.

### Günlük konumları
| Konum | İçerik | Saklama |
|---|---|---|
| `C:\inetpub\OnlineCompiler\App_Data\Logs\yyyy-MM-dd.log` | Uygulama hataları (500), Docker / veritabanı / Gemini / Turnstile uyarıları, hesap işlemleri | 30 gün (`Maintenance.cs` otomatik siler) |
| `C:\ProgramData\OnlineCompiler\logs\kurulum_*.log` | `kurulum.bat` / `Install-Server.ps1` kurulum çıktıları | Kalıcı |
| `C:\ProgramData\OnlineCompiler\logs\docker-wsl.log` | WSL2 ve Docker motorunu açık tutan görevin günlüğü | 5 MB üstünde `.old` olarak döndürülür |
| `C:\ProgramData\OnlineCompiler\logs\backup.log` | Gece veritabanı yedeği kayıtları | Kalıcı |
| `C:\ProgramData\OnlineCompiler\logs\certificate.log` | Let's Encrypt sertifika yenileme kayıtları | Kalıcı |
| `C:\ProgramData\OnlineCompiler\logs\image-update.log` | Aylık Docker imajı güncelleme çıktıları | Kalıcı |

### Yedekleme ve geri yükleme
- `OnlineCompiler-Backup` zamanlanmış görevi her gece **03:00**'te `C:\OcBackups\OnlineCompilerDb_yyyyMMdd_HHmm.bak` dosyasını oluşturur (`WITH INIT, CHECKSUM`) ve **14 günden eski** `.bak` dosyalarını siler.
- **Kritik uyarı:** `C:\OcBackups` sunucuyla **aynı disktedir**. Sanal sunucunun veya diskin tamamen kaybolması durumunda bu yedekler de kaybolur. `.bak` dosyalarını düzenli olarak sunucu dışına (ör. `scp`/`rclone` ile bulut depolamaya ya da kendi bilgisayarınıza) kopyalayın.
- **Yedekten geri yükleme (yönetici PowerShell):**
  ```powershell
  Stop-WebAppPool -Name 'OnlineCompiler'
  sqlcmd -S ".\SQLEXPRESS" -E -Q "
    ALTER DATABASE [OnlineCompilerDb] SET SINGLE_USER WITH ROLLBACK IMMEDIATE;
    RESTORE DATABASE [OnlineCompilerDb] FROM DISK = N'C:\OcBackups\OnlineCompilerDb_YYYYMMDD_HHMM.bak' WITH REPLACE;
    ALTER DATABASE [OnlineCompilerDb] SET MULTI_USER;
  "
  Start-WebAppPool -Name 'OnlineCompiler'
  ```

---

## 8. Sorun giderme

### Sanallaştırma hatası (`WSL2 dağıtımı oluşturulamadı` / `0x80370102`)
`wsl --import` adımı başarısız oluyorsa sanal sunucuda **iç içe sanallaştırma (nested virtualization)** kapalıdır. VPS sağlayıcınızın yönetim panelinden bu özelliği açın veya sağlayıcıdan açmasını isteyin; açıldıktan sonra sunucuyu yeniden başlatıp `kurulum.bat`'ı tekrar çalıştırın.

### Docker sunucu açılışında kendiliğinden başlamıyor
Sunucu yeniden başlatıldıktan sonra RDP ile oturum açana kadar `/Health.ashx` `"docker":"hata"` döndürüyorsa:
1. `C:\ProgramData\OnlineCompiler\logs\docker-wsl.log` dosyasını ve Görev Zamanlayıcı'daki (`taskschd.msc`) `OnlineCompiler-DockerWSL` görevinin geçmişini inceleyin. Elle kontrol için:
   ```powershell
   wsl -d OcDocker -u root -- systemctl status docker
   ```
2. **Bilinen Windows Server 2025 davranışı:** WSL2'nin hiçbir etkileşimli kullanıcı oturumu açılmadan (`AtStartup` / Session 0) başlatılması Windows Server 2025'te topluluk tarafından sorunlu bildirilmiştir (bkz. https://github.com/microsoft/WSL/discussions/14261).
3. **Çözüm (otomatik oturum açma + kilitleme):**
   - Microsoft [Sysinternals Autologon](https://learn.microsoft.com/sysinternals/downloads/autologon) (`Autologon64.exe`) aracıyla kurulumu yaptığınız görev kullanıcısı için otomatik oturum açmayı etkinleştirin (şifre Windows LSA'da şifreli saklanır).
   - Sunucu açıldığında kullanıcı oturumu kendiliğinden açılır ve `OnlineCompiler-DockerWSL` görevinin **`AtLogOn`** tetikleyicisi WSL2 ile Docker'ı başlatır.
   - Konsol oturumu açık kalmasın diye aynı kullanıcıya `AtLogOn` tetikleyicili `rundll32.exe user32.dll,LockWorkStation` çalıştıran bir görev ekleyebilirsiniz (oturum kilitlenir ama WSL2 çalışmaya devam eder).

### Cloudflare 521 / 522 / 525 / 526 hataları
- **521 (Web server is down) / 522 (Connection timed out):**
  - IIS veya `OnlineCompiler` sitesi durmuş olabilir: `Start-WebAppPool OnlineCompiler; Start-Website OnlineCompiler`.
  - Cloudflare DNS `compiler` A kaydındaki IP adresi yanlış olabilir.
  - Güvenlik duvarındaki Cloudflare IP listesi eskimiş olabilir; `kurulum.bat -SkipImages` güncel listeyi indirip kuralı yeniler.
- **525 (SSL handshake failed) / 526 (Invalid SSL certificate):**
  - Cloudflare SSL/TLS modu *Full (strict)* iken IIS'teki 443 bağlamasında geçerli sertifika bulunamıyor veya sertifikanın süresi dolmuş demektir.
  - `C:\ProgramData\OnlineCompiler\logs\certificate.log` dosyasını kontrol edin ve yönetici PowerShell'de `C:\Program Files\OnlineCompiler\scripts\Renew-Certificate.ps1` betiğini çalıştırın.

### Sertifika hatası (Posh-ACME)
Sertifika alınamıyor veya yenilenemiyorsa Cloudflare API token'ının `al2.dev` bölgesi için **Zone → DNS → Edit** iznine sahip olduğunu ve iptal edilmediğini doğrulayın. Yeni bir token girmek için `kurulum.bat -Reconfigure -SkipImages` çalıştırın.

### `/Health.ashx` 503 dönüyor
Yanıt JSON'undaki alanlara bakın:
- `"database":"hata"` → `MSSQL$SQLEXPRESS` servisinin çalıştığını (`Get-Service 'MSSQL$SQLEXPRESS'`) ve `C:\inetpub\OnlineCompiler\App_Data\Logs\` altındaki hatayı kontrol edin.
- `"docker":"hata"` → `docker version` komutunu deneyin; yanıt yoksa `Start-ScheduledTask -TaskName 'OnlineCompiler-DockerWSL'` çalıştırın.
- `"disk":"az"` → `C:` sürücüsünde 2 GB'tan az boş alan kalmıştır. Eski yedekleri veya kullanılmayan Docker önbelleğini (`docker system prune -f`) temizleyin.

### Giriş yapılamıyor (girişten hemen sonra oturum kapanıyor)
Yayında `Web.Release.config`, oturum çerezini `requireSSL="true"` ile yalnızca HTTPS bağlantılarında gönderir. Cloudflare SSL/TLS modu **Flexible** olarak bırakıldıysa ya da siteye doğrudan `http://` ile erişiliyorsa giriş çerezi kabul edilmez. Cloudflare SSL/TLS modunun **Full (strict)** ve **Always Use HTTPS** ayarının açık olduğundan emin olun.

### E-posta doğrulama kodu gelmiyor
- Kullanıcı "SMTP ayarları yapılmamış" görüyorsa `Secrets.config`'te `SmtpHost` veya `SmtpFrom` boştur: dosyayı elle
  düzenleyip uygulama havuzunu yeniden başlatın.
- "Doğrulama e-postası gönderilemedi" görüyorsa ayrıntı `C:\inetpub\OnlineCompiler\App_Data\Logs\<tarih>.log` dosyasındadır
  (ör. `Kimlik doğrulama başarısız oldu` → kullanıcı adı/şifre; `Uzak sunucuya bağlanılamıyor` → sunucu adı, port veya sağlayıcının
  giden port engeli). Port 587 ve `SmtpEnableSsl=true` (STARTTLS) olmalıdır; 465 desteklenmez.
- SMTP ayarlarını siteden bağımsız denemek için (yönetici PowerShell; `Secrets.config`'i okur, siteyle aynı yöntemle gönderir,
  hata olursa tam metnini ve Message-ID'yi yazar):
  `powershell -ExecutionPolicy Bypass -File "C:\Program Files\OnlineCompiler\scripts\Send-TestEmail.ps1" -To adres@gmail.com`
- `Secrets.config` elle değiştirildiyse uygulama havuzu yeniden başlatılmalıdır (`Restart-WebAppPool -Name OnlineCompiler`);
  kurulum bu dosyanın içeriğini hiçbir zaman değiştirmez.
- E-posta gidiyor ama gelmiyorsa spam klasörüne ve gönderen alan adının SPF/DKIM/DMARC kayıtlarına bakın. Gmail, `Message-ID`
  başlığı olmayan postaları reddeder; `Mailer` bu başlığı kendisi ekler (`SmtpClient` eklemez).
- Kod istekleri sınırlıdır: iki kod arasında 60 sn, kullanıcı başına saatte 5 kod (`EmailSendLimitPerHour`), kod başına 5 deneme.
