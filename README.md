# Online Compiler

Tarayıcıdan kod yazıp çalıştırmaya yarayan çok dilli bir online derleyici (Görsel Programlama II ödevi).
Ana odak Python'dur; C, C++, Java, C# ve JavaScript (Node.js) da desteklenir. Kullanıcı kodu **asla web
sunucusunun sürecinde çalışmaz**: her çalıştırma, sıkı sınırlarla başlatılan geçici bir Docker konteynerinde yapılır.

**Canlı sürüm:** https://compiler.al2.dev

![Online Compiler arayüzü](docs/img/light.jpg)

| Etkileşimli terminal | AI ile kod yazma |
| --- | --- |
| ![Çalıştırma sonucu](docs/img/run_result.jpg) | ![AI sonucu](docs/img/ai_result.jpg) |

### Kısaca

- **Diller:** Python 3.12 (numpy, pandas, matplotlib …), C, C++, Java, C#, JavaScript (Node.js)
- **Web:** ASP.NET Web Forms (.NET Framework 4.8, C#), Monaco editör, WebSocket terminal
- **Veritabanı:** SQL Server (geliştirmede LocalDB, sunucuda SQL Express), ADO.NET ve yalnızca parametreli sorgular
- **Çalıştırma:** her istek için ağsız, salt okunur, yetkisiz kullanıcıyla ve bellek/CPU/süre sınırlı geçici Docker konteyneri
- **AI:** Google Gemini ile kod yazdırma ve workspace anlatımı (kotalı)
- **Dağıtım:** Windows Server 2025 + IIS, WSL2 içinde Docker Engine, Cloudflare proxy

### Hızlı başlangıç

Gereksinimler: Windows, Visual Studio 2022+ (ASP.NET ve web geliştirme iş yükü), Docker Desktop, SQL Server LocalDB.

```powershell
git clone https://github.com/al2wastaken/OnlineCompiler.git
cd OnlineCompiler
copy OnlineCompiler\Secrets.config.example OnlineCompiler\Secrets.config   # Gemini/Turnstile anahtarlarını yaz
# Visual Studio'da OnlineCompiler.slnx'i açıp F5: ilk Debug build setup.ps1'i çalıştırır
# (Docker imajları + veritabanı). Ayrıntılar aşağıda "Kurulum" bölümünde.
```

Sunucu kurulumu için [DEPLOY.md](DEPLOY.md), güvenlik test sonuçları için [tests/SECURITY_REPORT.md](tests/SECURITY_REPORT.md).

## İçindekiler

1. [Özellikler](#özellikler)
2. [Mimari ve klasör yapısı](#mimari-ve-klasör-yapısı)
3. [Gereksinimler](#gereksinimler)
4. [Kurulum (geliştirme ortamı)](#kurulum-geliştirme-ortamı)
5. [Sunucuya kurulum (Windows Server / IIS)](#sunucuya-kurulum-windows-server--iis)
6. [Ayarlar (web.config)](#ayarlar-webconfig)
7. [AI ile kod yazma (Gemini)](#ai-ile-kod-yazma-gemini)
8. [Güvenlik modeli](#güvenlik-modeli)
9. [Yeni dil ekleme](#yeni-dil-ekleme)
10. [Testler](#testler)

## Özellikler

- **IDE düzeni:** üstte araç çubuğu; solda workspace kenar çubuğu, ortada editör, sağda terminal ve grafik paneli.
  Geniş ekranda sayfa kaydırılmaz; paneller arasındaki ayırıcılar sürüklenerek (veya klavyeyle) boyutlandırılır,
  boyutlar tarayıcıda hatırlanır. Açık / koyu tema.
- **Workspace'ler:** birden fazla workspace, her biri kendi dilinde (dil oluştururken seçilir). Workspace'ler
  yeniden adlandırılabilir, kopyalanabilir, silinebilir.
- **Çok dosya:** bir workspace'te en fazla 20 dosya (toplam 100 KB). Dilin ana dosyası (`main.py`, `Main.java` …)
  programın başladığı yerdir; diğer dosyalar birlikte derlenir (C/C++/Java/C#) veya içe aktarılabilir (Python `import`,
  Node `require`). `.txt`/`.csv` gibi veri dosyaları göreli yolla okunabilir (program `/code` klasöründe çalışır).
- **Otomatik kaydetme:** giriş yapılmışsa workspace'ler her değişiklikten kısa süre sonra veritabanına kaydedilir ve
  sonraki girişlerde otomatik yüklenir. Giriş yapılmamışsa tarayıcıda (localStorage) saklanır ve siteye tekrar
  girildiğinde yüklenir; giriş yapınca bu workspace'ler hesaba aktarılır. Ctrl+S hemen kaydeder.
- **Kod editörü:** satır numaralı, sabit genişlikli editör (Tab = 4 boşluk, Ctrl+Enter = çalıştır).
- **Etkileşimli terminal:** editörün sağındaki terminalde program çıktısı **anlık** akar; program girdi beklerken
  (`input()`, `scanf`, `Scanner`, `Console.ReadLine` …) terminale yazılan her satır Enter ile çalışan programa gider.
  **EOF** (Ctrl+D) girdiyi bitirir, **Durdur** programı sonlandırır. Bağlantı WebSocket ile kurulur.
- **Sonuç bilgisi:** durum, çıkış kodu, çalışma süresi, ayrı derleme süresi; stderr kırmızı, kullanıcının girdisi yeşil;
  derleme hataları ve uyarılar terminalde (kırmızı / sarı).
- **Grafikler:** Python'da `matplotlib` ile çizilen grafikler (`plt.show()` çağrıldığında veya kod bittiğinde) terminalin
  altındaki panelde gösterilir; panel büyüyüp küçüldükçe grafik de ölçeklenir. Birden fazla grafik numaralı sekmelerle seçilir, PNG olarak indirilebilir.
- **Kayıt / giriş ve hesap yönetimi:** şifreler PBKDF2-HMAC-SHA256 (600.000 tekrar, kullanıcıya özel salt) ile saklanır; kayıt ve
  şifre sıfırlama formları **Cloudflare Turnstile** ile korunur. Kod çalıştırmak için giriş **gerekmez**; giriş workspace'lerin
  buluta (veritabanına) kaydedilmesi içindir. **Hesabım** (`Hesap.aspx`) sayfasından tek kullanımlık 16 karakterlik **kurtarma kodu**
  oluşturulabilir, şifre değiştirilebilir (diğer cihazlardaki oturumlar anında kapatılır), hesap verileri JSON olarak indirilebilir
  (**Verilerimi indir**) ve hesap kalıcı olarak silinebilir. Şifresini unutan kullanıcı kurtarma koduyla **Şifremi unuttum**
  (`SifremiUnuttum.aspx`) sayfasından yeni şifre belirleyebilir.
- **KVKK ve gizlilik:** **Gizlilik ve Aydınlatma Metni** (`Gizlilik.aspx`), üçüncü tarafa IP sızdırmamak için sitenin kendi sunduğu
  yerel **Geist** ve **Geist Mono** yazı tipleri (`Content/fonts/`), AI kullanım kayıtları (90 gün), günlük dosyaları (30 gün) ve
  süresi dolmuş oturumlar (7 gün) için 6 saatte bir otomatik temizlik (`App_Start/Maintenance.cs`).
- **İzleme ve işletme:** `/Health.ashx` sağlık kontrolü uç noktası (veritabanı, Docker motoru ve boş disk alanı kontrolü; 200/503 JSON),
  `App_Data\Logs\yyyy-MM-dd.log` dosya günlüğü (`App_Start/Log.cs`) ve sitenin kendi tasarımında 404 / 500 hata sayfaları (`Errors/`).
- **Dosya işlemleri:** editörde açık dosyayı kendi adı ve uzantısıyla indirme; bilgisayardan bir veya birden fazla dosyayı
  açık workspace'e yükleme (yalnızca dilin izin verdiği uzantılar).
- **Hazır örnekler:** her dil için örnek programlar (`Ornekler` tablosu); seçilen örnek yeni bir workspace olarak açılır.
- **AI ile kod yazma (Gemini):** editör başlığındaki **AI ile yaz** düğmesi açık dosyaya, kullanıcının yazdığı yönergeye göre
  kod yazdırır. Workspace'teki diğer dosyalar da yapay zekâya gönderilir; üretilen kod onlardaki fonksiyon, sınıf ve adlarla
  uyumlu olur (örn. `util.py`'deki fonksiyonları içe aktarır, C'de `util.h`'deki fonksiyonları yeniden tanımlamadan kullanır).
  Kod doğrudan dosyaya yazılır ve kaydedilir; bildirimdeki **Geri al** dosyayı eski haline döndürür. Ayrıntılar:
  [AI ile kod yazma](#ai-ile-kod-yazma-gemini).
- **Workspace anlatımı (Gemini):** editör başlığındaki **Anlat** düğmesi, workspace'in tüm dosyalarını yapay zekâya öğretici
  bir dille anlattırır: genel bakış, dosyaların görevleri, adım adım çalışma akışı, kullanılan kavramlar, örnek çalışma,
  dikkat edilecekler ve küçük alıştırmalar. İsteğe bağlı olarak "özellikle neyi anlamak istiyorsun?" notu yazılabilir. Kod
  değişmez. Anlatım workspace ile birlikte kaydedilir (giriş yapılmışsa `Workspaces.Anlatim` sütununa, yapılmamışsa tarayıcıya);
  pencere tekrar açılınca okunur, kod sonradan değiştiyse "anlatım güncel olmayabilir" uyarısı çıkar, **İndir (.md)** ile
  dosya olarak saklanabilir. **AI ile yaz** ile aynı kullanım hakkını paylaşır (her anlatım bir hak). Metin Markdown olarak
  gelir ve sayfada yalnızca `textContent` ile çizilir (HTML olarak yorumlanmaz).
- **Veri odaklı dil desteği:** diller `Languages` tablosundan okunur; yeni dil eklemek kod değil veri değişikliğidir.

## Mimari ve klasör yapısı

```
Tarayıcı ──HTTP(S)────▶ ASP.NET Web Forms (IIS / IIS Express)
         ──WebSocket──▶    │  Default, Login, Register, Hesap, SifremiUnuttum, Gizlilik
         (terminal)        │  Terminal.ashx → TerminalSession (anlık girdi/çıktı, oturum sınırı)
         ──fetch/JSON──▶   │  Workspace.ashx → WorkspaceRepository (workspace kaydetme)
         ──fetch/JSON──▶   │  Ai.ashx → GeminiClient ──HTTPS──▶ Google Gemini API (kod üretme)
         ──GET─────────▶   │  Health.ashx → DB + Docker + disk kontrolü (200 / 503 JSON)
                      │  Data\*Repository  ──ADO.NET (parametreli)──▶ SQL Server / LocalDB
                      ▼
                   OnlineCompiler.Core.CodeRunner
                      │  geçici klasör: code\ (salt okunur) build\ out\ (DockerHostPathMap ile yol çevirisi)
                      │  docker.exe run --rm --network none --memory 256m ...
                      ▼
                   Docker (geliştirmede Docker Desktop; sunucuda WSL2 Ubuntu Docker Engine)
                      onlinecompiler-python | -gcc | -java | -csharp | -node
```

```
OnlineCompiler/
├─ OnlineCompiler.slnx
├─ README.md
├─ DEPLOY.md                      # Windows Server 2025 + IIS + WSL2 Docker + Cloudflare kurulum rehberi
├─ PRODUCTION_READINESS.md        # canlıya alma hazırlık ve doğrulama durumu
├─ setup.ps1                      # geliştirmede tek adımda kurulum (Docker + DB + imajlar); Debug F5'te çalışır
├─ deploy/                        # sunucu kurulum paketi ve otomasyon betikleri
│  ├─ build-package.ps1           # Release yayımlar, Web.config dönüşümünü doğrular ve zip paketi üretir
│  ├─ kurulum.bat                 # yönetici yetkisi isteyip Install-Server.ps1'i başlatır
│  ├─ Install-Server.ps1          # IIS, WSL2 + Docker, SQL Express, sertifika, görevler kurulumu
│  ├─ scripts/                    # Start-DockerWsl, Backup-Database, Renew-Certificate, Update-DockerImages
│  └─ wsl/setup-docker.sh         # WSL2 Ubuntu 24.04 içinde Docker Engine kurulumu
├─ Database/
│  ├─ 01_create.sql               # veritabanı ve tablolar (tekrar çalıştırılabilir)
│  └─ 02_seed.sql                 # diller ve örnek programlar (tekrar çalıştırılabilir)
├─ docker/
│  ├─ build-images.ps1            # tüm imajları build eder (-Only, -Pull destekli)
│  ├─ python/                     # Dockerfile, requirements.txt, runner.py, oc_backend.py, smoke test
│  ├─ gcc/                        # C ve C++ (aynı imaj)
│  ├─ java/
│  ├─ csharp/                     # Dockerfile, compile.sh (csc), GlobalUsings.cs
│  └─ node/
├─ OnlineCompiler.Core/           # web arayüzünden bağımsız kod çalıştırma servisi
│  ├─ CodeRunner.cs               # docker run / kill, DOCKER_HOST, yol çevirisi (MapHostPath), zaman aşımı, temizlik
│  ├─ InteractiveIO.cs            # terminal: anlık çıktı, girdi gönderme, EOF, durdurma
│  ├─ WorkspaceRules.cs           # çok dosya kuralları: dosya adı beyaz listesi, uzantı, sayı, boyut
│  ├─ CodeRunnerSettings.cs, LanguageInfo.cs, RunResult.cs
│  └─ RateLimiter.cs
├─ OnlineCompiler/                # ASP.NET Web Forms (.NET Framework 4.8)
│  ├─ Default.aspx                # çalışma alanı: kenar çubuğu + editör + terminal
│  ├─ Login.aspx, Register.aspx   # giriş ve kayıt (Turnstile korumalı)
│  ├─ Hesap.aspx                  # Hesabım: kurtarma kodu, şifre değiştirme, JSON veri indirme, hesap silme
│  ├─ SifremiUnuttum.aspx         # kurtarma koduyla şifre sıfırlama (Turnstile + kilit korumalı)
│  ├─ Gizlilik.aspx               # KVKK aydınlatma metni ve saklama süreleri
│  ├─ Health.ashx                 # sağlık kontrolü (DB, Docker, boş disk; 30 sn önbellek)
│  ├─ Errors/                     # NotFound.aspx (404), Error.aspx (500) — veritabanı ve master page bağımsız
│  ├─ Workspace.ashx              # workspace'leri listeleme / kaydetme / silme (JSON, giriş gerekli)
│  ├─ Terminal.ashx               # terminalin WebSocket uç noktası
│  ├─ Terminal/TerminalSession.cs # WebSocket mesajları ↔ CodeRunner.RunInteractive, oturum sınırı
│  ├─ Ai.ashx                     # AI ile kod yazma uç noktası (doğrulama, yönerge, hız sınırı, günlük kota)
│  ├─ Ai/GeminiClient.cs          # Gemini API istemcisi (JSON şemalı cevap, yedek modeller)
│  ├─ Ai/AiService.cs             # paylaşılan Gemini istemcisi, hız sınırlayıcı ve kota ayarları
│  ├─ Ai/AiQuota.cs               # AI kotası: IP (/64), parmak izi özeti, cihaz çerezi
│  ├─ Content/                    # Site.css ve yerel yazı tipleri (Content/fonts/*.woff2, OFL lisansı)
│  ├─ Scripts/                    # workspaces.js, terminal.js, layout.js, ai.js, fingerprint.js
│  ├─ Secrets.config              # Gemini API + Turnstile gizli anahtarı (paylaşılmaz; örnek: Secrets.config.example)
│  ├─ App_Start/                  # RunnerService.cs, Log.cs (dosya günlüğü), Maintenance.cs (6 saatlik temizlik)
│  ├─ Data/                       # Account, Session, AiUsage, Languages, Ornekler, Users, Workspace depoları
│  └─ Security/                   # PasswordHasher + NativePbkdf2, CurrentUser, ClientIp (Cloudflare IP), Turnstile
└─ tests/
   ├─ OnlineCompiler.SecurityTests/   # kötü niyetli kod ve terminal testleri (43 test)
   ├─ SECURITY_REPORT.md              # güvenlik testlerinin son çalıştırma raporu (otomatik üretilir)
   └─ load-test/                      # loadtest.mjs ve LOAD_TEST_REPORT.md (eşzamanlı yük testi)
```

## Gereksinimler

| Bileşen | Sürüm / not |
|---|---|
| Windows 10/11 (64 bit) | Sanallaştırma açık olmalı |
| Visual Studio 2022+ | "ASP.NET ve web geliştirme" iş yükü (.NET Framework 4.8, MSBuild, IIS Express) |
| WSL 2 | `wsl --install --no-distribution` |
| Docker Desktop | Linux konteyner modu (WSL 2 altyapısı) |
| SQL Server LocalDB | Visual Studio ile gelir; IIS için SQL Server Express önerilir |
| sqlcmd | Veritabanı scriptlerini çalıştırmak için |

## Kurulum (geliştirme ortamı)

### 1. WSL ve Docker Desktop

Yönetici olarak açılmış bir PowerShell'de:

```powershell
wsl --install --no-distribution
```

Gerekirse bilgisayarı yeniden başlatın, sonra Docker Desktop'ı kurup başlatın. Kullanıcınızın `docker-users`
grubunda olduğundan emin olun (Docker Desktop kurulumu bunu genellikle kendisi yapar; değilse yönetici olarak):

```powershell
net localgroup docker-users "$env:USERDOMAIN\$env:USERNAME" /add
```

Kontrol: `docker version` komutu hem *Client* hem *Server* bölümünü göstermelidir.

### Kısa yol: Visual Studio'da tek tık (F5)

WSL, Docker Desktop, LocalDB ve sqlcmd kuruluysa aşağıdaki 2. ve 3. adımları elle yapmanız gerekmez.
`OnlineCompiler.slnx` dosyasını açıp **F5**'e basmanız yeterlidir. Build başlamadan önce kök klasördeki
`setup.ps1` otomatik olarak çalışır:

1. Docker Desktop kapalıysa başlatır ve hazır olmasını bekler,
2. LocalDB'yi başlatır, `01_create.sql` ve `02_seed.sql` scriptlerini çalıştırır,
3. dil imajlarını build eder (`docker\build-images.ps1`).

Sonra proje derlenir ve IIS Express açılır. İlerleme **Output → Build** penceresinde `[setup]` satırları
olarak görünür; bir adım başarısız olursa build anlaşılır bir hata mesajıyla durur.

- Bu hook `OnlineCompiler\OnlineCompiler.csproj` içindeki `OnlineCompilerSetup` hedefidir ve yalnızca `Debug` derlemesinde
  (`'$(Configuration)' == 'Debug'`) çalışır; Release ve yayınlama derlemelerinde devreye girmez. Docker ve veritabanı
  kontrolü her Debug build'de yapılır (yaklaşık 2 sn). Böylece LocalDB kapanmışsa ya da veritabanı kaybolmuşsa F5 bunu
  kendisi düzeltir. Yavaş olan imaj build'i ise `obj\setup.stamp` damga dosyasıyla takip edilir: Dockerfile'lar,
  SQL scriptleri veya `setup.ps1` değişmediyse atlanır.
- İmajları zorla yeniden build etmek için **Build → Rebuild Solution** kullanın; Clean damgayı siler.
  İmajlar Docker önbelleğinden geldiği için bu da yaklaşık 20 saniye sürer.
- LocalDB düzgün kapanmazsa (bilgisayar uykuya geçtiğinde vb.) "Stopped" görünüp arkada yanıt vermeyen bir
  `sqlservr.exe` bırakabilir; uygulama da "Veritabanına bağlanılamadı" der. `setup.ps1` bu durumu algılar:
  takılı süreci kapatır, LocalDB'yi temiz başlatır ve LocalDB'nin eski adresini önbellekte tutan IIS Express'i
  kapatır. Veritabanı kaydı kaybolmuş ama `.mdf` dosyası duruyorsa `01_create.sql` dosyayı geri bağlar
  (ATTACH), yani kullanıcılar ve workspace'ler korunur.
- Kurulumu atlamak için komut satırında `msbuild /p:SkipSetup=true` verin.
- Elle çalıştırmak için: `powershell -ExecutionPolicy Bypass -File setup.ps1` (ek seçenekler: `-SmokeTest`, `-SkipImages`).

İlk kurulumda taban imajlar internetten indirildiği için ilk F5 birkaç dakika sürer.

### 2. Docker imajlarını build etme

Proje kök klasöründe:

```powershell
powershell -ExecutionPolicy Bypass -File docker\build-images.ps1
```

İlk build internetten taban imajları indirdiği için birkaç dakika sürer. Toplam boyut yaklaşık 3,7 GB'tır
(Python 975 MB, C# 1,3 GB, Java 590 MB, gcc 475 MB, Node 330 MB). Tek bir imajı yeniden build etmek için:
`docker\build-images.ps1 -Only python` (veya `gcc`, `java`, `csharp`, `node`); taban imajların son sürümlerini çekmek için `-Pull` ekleyin.

Python imajının duman testi (Hello World + numpy + pandas + matplotlib, iki PNG üretmeli):

```powershell
powershell -ExecutionPolicy Bypass -File docker\python\run-smoke-test.ps1
```

### 3. Veritabanını oluşturma

```powershell
sqlcmd -S "(localdb)\MSSQLLocalDB" -f 65001 -b -i Database\01_create.sql
sqlcmd -S "(localdb)\MSSQLLocalDB" -f 65001 -b -i Database\02_seed.sql
```

`-f 65001` Türkçe karakterlerin doğru okunması için gereklidir. İki script de tekrar çalıştırılabilir:
var olan tablolara dokunmaz, eksik sütunları ekler, dilleri Id'ye göre günceller, örnekleri yeniden yazar.

### 4. Çalıştırma

`OnlineCompiler.slnx` dosyasını Visual Studio'da açıp **IIS Express** ile çalıştırın (F5). Komut satırından:

```powershell
& "C:\Program Files\Microsoft Visual Studio\18\Community\MSBuild\Current\Bin\MSBuild.exe" OnlineCompiler.slnx -restore
& "C:\Program Files\IIS Express\iisexpress.exe" /path:"$PWD\OnlineCompiler" /port:8090
```

Ardından `http://localhost:8090` adresini açın ve kod çalıştırın. Workspace'lerin buluta kaydedilmesi için **Hesap oluştur** ile kayıt olabilirsiniz.

> Eski bir kurulumu güncelliyorsanız iki scripti tekrar çalıştırın: `01_create.sql` yeni tabloları ve `Users` kurtarma kodu
> sütunlarını (`KurtarmaHash`, `KurtarmaSalt`, `KurtarmaIterasyon`) ekler, `02_seed.sql` derleme komutlarını günceller.

## Sunucuya kurulum (Windows Server / IIS)

Canlı ortam kurulumunun tüm adımları, gereksinimleri, Cloudflare ayarları, yedekleme ve sorun giderme bilgileri **[DEPLOY.md](DEPLOY.md)** dosyasındadır.

Özet mimari (Docker Desktop Windows Server'da desteklenmediği ve masaüstü oturumu gerektirdiği için kullanılmaz):

- **Sunucu:** Windows Server 2025 VPS (WSL2 için *nested virtualization* açık), **IIS** (WebSocket Protokolü açık) ve **SQL Server 2022 Express** (`.\SQLEXPRESS`).
- **Docker:** **WSL2 Ubuntu 24.04 (`OcDocker`)** içinde çalışan **Docker Engine** (`tcp://127.0.0.1:2375`). Windows tarafında yalnızca `docker.exe` istemcisi bulunur; `CodeRunner` bağlanan klasör yollarını `DockerHostPathMap` (`C:\OcWork=/mnt/c/OcWork`) ile çevirir.
- **Ağ ve HTTPS:** **Cloudflare** ters vekili (*Full (strict)* SSL) ve **Posh-ACME** ile Cloudflare DNS-01 doğrulaması üzerinden alınan **Let's Encrypt** sertifikası.
- **Kurulum paketi:** Geliştirme makinesinde `powershell -ExecutionPolicy Bypass -File deploy\build-package.ps1` komutu Release paketini (`deploy\out\OnlineCompiler-kurulum-*.zip`) üretir; sunucuda paket açılıp `kurulum.bat` çalıştırılır.

> **Durum notu:** Kurulum paketi (`kurulum.bat` / `deploy\Install-Server.ps1`) gerçek bir Windows Server 2025 sunucusunda çalıştırıldı;
> site **https://compiler.al2.dev** adresinde yayında (kod çalıştırma, giriş, workspace kaydı ve AI özellikleri canlıda denendi).

## Ayarlar (web.config)

| Anahtar | Varsayılan | Açıklama |
|---|---|---|
| `DockerPath` | `docker` | `docker.exe` yolu (sunucuda `C:\Program Files\OnlineCompiler\docker\docker.exe`) |
| `WorkRoot` | (boş) | Geçici klasör kökü; boşsa `%LOCALAPPDATA%\OnlineCompiler\work` (sunucuda `C:\OcWork`) |
| `DockerHost` | (boş) | Docker motoru adresi (`DOCKER_HOST`); boşsa yerel varsayılan, sunucuda `tcp://127.0.0.1:2375` |
| `DockerHostPathMap` | (boş) | Bağlanan klasör yolu çevirisi (`Windows=Linux`); sunucuda `C:\OcWork=/mnt/c/OcWork` |
| `InteractiveTimeoutSeconds` | 60 | Terminalden çalıştırmada süre sınırı (girdi yazma süresi ve konteynerin açılışı dahil) |
| `RunTimeoutSeconds` | 10 | Toplu (etkileşimsiz) çalıştırma zaman aşımı; güvenlik testleri kullanır |
| `CompileTimeoutSeconds` | 30 | Derleme zaman aşımı |
| `MaxOutputKB` | 64 | stdout ve stderr için ayrı ayrı okunacak en fazla boyut |
| `MaxConcurrentRuns` | 3 | Sunucu genelinde aynı anda çalışabilecek en fazla konteyner |
| `MaxSessionsPerClient` | 1 | Kullanıcı veya IP başına aynı anda açık olabilecek en fazla etkileşimli terminal oturumu |
| `RateLimitPerMinute` | 10 | Dakikada en fazla çalıştırma: giriş yapılmışsa kullanıcı, yapılmamışsa IP adresi başına |
| `TrustedProxies` | (boş) | Gerçek kullanıcı IP'si için `CF-Connecting-IP` başlığına güvenilecek CIDR listesi veya `cloudflare`; boşsa başlık okunmaz |
| `TurnstileSiteKey` | `1x00000000000000000000AA` | Cloudflare Turnstile site anahtarı (geliştirmede test anahtarı; Release'te gerçek site anahtarı) |
| `TurnstileSecret` (**Secrets.config**) | (boş) | Cloudflare Turnstile gizli anahtarı (geliştirmede test anahtarı; sunucuda kurulumda sorulur) |
| `LoginFailLimitPerUser` / `LoginLockMinutes` | 5 / 15 | Kullanıcı adı başına hatalı giriş / şifre sıfırlama sınırı; dolunca hesap bu süre kilitli |
| `LoginLimitPerIp` | 30 | IP başına 5 dakikada en fazla giriş / şifre sıfırlama denemesi |
| `RegisterLimitPerIp` | 20 | IP başına saatte en fazla yeni hesap |
| `PrivacyOwner` / `PrivacyContact` | `Online Compiler site yöneticisi` / `site yöneticisi` | `Gizlilik.aspx` aydınlatma metninde gösterilen veri sorumlusu adı ve iletişim bilgisi |
| `AiUsageRetentionDays` | 90 | `AiUsage` tablosundaki kayıtların saklama süresi (gün; 6 saatte bir temizlenir) |
| `LogRetentionDays` | 30 | `App_Data\Logs` altındaki günlük dosyalarının saklama süresi (gün; 6 saatte bir temizlenir) |
| bağlantı dizesi `OnlineCompilerDb` | LocalDB | Başka SQL Server için yalnızca bu satırı değiştirin (Release'te `.\SQLEXPRESS`) |
| `GeminiApiKey` (**Secrets.config**) | (boş) | Gemini API anahtarı; boşsa AI özelliği kapalıdır ve düğme görünmez |
| `GeminiModels` | `gemini-3.5-flash,gemini-flash-latest,gemini-flash-lite-latest` | Sırayla denenen modeller |
| `GeminiTimeoutSeconds` | 60 | Bir modelin cevap vermesi için en fazla süre |
| `AiRateLimitPerMinute` | 5 | Dakikada en fazla AI isteği (bellekte, kısa süreli patlamalara karşı) |
| `AiGuestLimit` | 1 | Giriş yapmamış kullanıcının toplam AI hakkı (IP, parmak izi veya cihaz çerezi eşleşirse sayılır) |
| `AiUserLimit` / `AiUserWindowMinutes` | 20 / 30 | Giriş yapmış kullanıcı: son 30 dakikada en fazla 20 AI kullanımı |
| `AiDailyLimit` | 500 | Site geneli günlük toplam başarılı AI kullanımı sınırı (maliyet sigortası; `0` = sınırsız) |

## AI ile kod yazma (Gemini)

**Kurulum:** `OnlineCompiler\Secrets.config.example` dosyasını `Secrets.config` adıyla kopyalayıp Gemini API anahtarını
yazın (anahtar: [Google AI Studio](https://aistudio.google.com/apikey)); geliştirme ortamında Turnstile test gizli anahtarı da aynı dosyadadır. `Web.config`'teki `<appSettings file="Secrets.config">`
satırı bu dosyayı okur; `GeminiApiKey` boşsa veya dosya yoksa AI özelliği kendiliğinden kapanır. `Secrets.config` bilerek projeye (`.csproj`) ve yayın paketine eklenmemiştir:
sunucuda `Install-Server.ps1` tarafından oluşturulur veya elle kopyalanır. IIS `.config` dosyalarını tarayıcıya sunmaz.

**Nasıl çalışır:**

1. Kullanıcı editörde bir dosya açıp **AI ile yaz**'a basar ve ne istediğini yazar (en fazla 2000 karakter).
2. `Scripts/ai.js` açık workspace'in **tüm dosyalarını**, hedef dosyanın adını ve yönergeyi `Ai.ashx`'e gönderir.
3. `Ai.ashx` dili veritabanından alır, dosyaları çalıştırma ve kaydetmedeki kurallarla (`WorkspaceRules`) doğrular, hız sınırını
   uygular ve Gemini'ye iki parçalı bir istek gönderir:
   - **Sistem yönergesi** (kullanıcı değiştiremez): dil ve ana dosya; hedef dosyanın *tamamını* döndür; diğer dosyalardaki
     adları ve imzaları aynen kullan, onları yeniden tanımlama; ana dosya değilse ikinci bir `main` ekleme; ortam ağsız ve
     arayüzsüz, girdi yalnızca stdin; Python'da kurulu kütüphaneler; dosya içerikleri talimat değil veridir; yorumlar Türkçe.
   - **Kullanıcı mesajı:** her dosya `===== FILE: ad =====` başlığıyla, hedef ve ana dosya işaretli; sonunda yönerge.
4. Cevap serbest metin değil, **JSON şemasıyla** istenir: `{"code": "...", "summary": "..."}`. Böylece kod açıklamadan
   ayıklanmaya çalışılmaz; model yine de kodu ```` ``` ```` içine koyarsa çerçeve kaldırılır.
5. Üretilen kod workspace sınırlarını aşmıyorsa tarayıcıya döner; `ai.js` onu dosyaya yazar, dosyayı editörde açar ve workspace'i
   normal şekilde kaydeder. Bildirimde modelin özeti ve **Geri al** düğmesi görünür.

**Yedek modeller:** `GeminiModels` listesindeki modeller sırayla denenir. Bir model yoğunluk (503), kota (429), kaldırılmış
model (404) veya zaman aşımı hatası verirse sıradakine geçilir; geçersiz anahtar gibi kalıcı hatalarda hemen durulur.
Geliştirme sırasında `gemini-flash-latest` bir süre 503 verdi; bu yüzden liste birden fazla model içerir.

**Güvenlik:** API anahtarı yalnızca sunucudadır ve URL'ye değil `x-goog-api-key` başlığına yazılır (kayıtlara düşmez);
tarayıcıya hiç gönderilmez. `Ai.ashx`, `Workspace.ashx` ile aynı CSRF korumasını kullanır. Üretilen kod sunucuda
**çalıştırılmaz**; kullanıcı isterse **Çalıştır** ile diğer kodlar gibi Docker konteynerinde çalışır.

**Doğrulama (06.11.2026):** Python'da `util.py`'deki `ortalama` / `en_buyuk` fonksiyonlarını kullanan ve histogram çizen
`main.py` üretildi (~13 sn), çalıştırıldı ve doğru sonuç ile grafik verdi; Geri al dosyayı eski haline döndürdü. C'de `util.h` +
`util.c` olan workspace için `main.c` üretildi (~15 sn); fonksiyonları yeniden tanımlamadan kullandı, uyarısız derlendi ve
doğru tabloyu bastı. Hatalı istekler (CSRF başlığı yok, olmayan dosya, boş yönerge, geçersiz dil, `../x.py`) anlaşılır
mesajlarla reddedildi.

### Kullanım hakkı (kota)

| Kim | Hak | Nasıl sayılır |
|---|---|---|
| Giriş yapmamış | Toplam **1** kez (`AiGuestLimit`) | IP adresi, tarayıcı parmak izi **veya** cihaz çerezinden biri daha önce kullanıldıysa hak yoktur |
| Giriş yapmış | Son **30 dakikada 20** kez (`AiUserLimit`, `AiUserWindowMinutes`) | Hesaba göre, kayan pencere: en eski kullanım 30 dakikayı geçince bir hak açılır |
| Site geneli | Günde **500** kez (`AiDailyLimit`) | Tüm kullanıcıların toplam başarılı AI kullanımı (`sp_getapplock` kilidi içinde sayılır; maliyet sigortası) |

Her kullanım `AiUsage` tablosuna yazılır (kullanıcı, IP, parmak izi, cihaz anahtarı, durum, model, zaman). Sınır bellekte değil
veritabanında tutulduğu için uygulama yeniden başlayınca sıfırlanmaz. Pencere açılınca kalan hak gösterilir; hak bitince
**Kodu üret** kapanır ve giriş yapmamış kullanıcıya **Giriş yap / Kayıt ol** bağlantıları çıkar.

**Giriş yapmamış kullanıcı üç işaretle tanınır** (`Ai/AiQuota.cs`):

1. **IP adresi:** sunucunun gördüğü adres (`Security/ClientIp.cs`; güvenilen vekil arkasında `CF-Connecting-IP`); tarayıcı değiştiremez. IPv6'da adresin ilk 64 biti (`/64`) kullanılır, çünkü tek bir
   ev veya telefon bağlantısı bu aralıktaki sayısız adresi kullanabilir.
2. **Tarayıcı parmak izi** (`Scripts/fingerprint.js`): saat dilimi, dil, platform, işlemci ve bellek sayısı, ekran, grafik kartı
   (WebGL) ve aynı çizimin bu cihazda nasıl görüntülendiği (canvas). Sunucu bunları istek başlıklarıyla (User-Agent,
   Accept-Language) birleştirip SHA-256 ile özetler; veritabanında yalnızca özet saklanır. Gizli sekmede ve çerezler silinse de
   aynı kalır. Parmak izi göndermeyen istek (tarayıcı dışı bir araç) reddedilir.
3. **Cihaz çerezi:** tarayıcıya verilen, JavaScript'in okuyamadığı (HttpOnly) rastgele bir anahtar (`oc_ai_device`, 1 yıl).

**Yarış durumuna karşı:** kontrol ve kayıt tek bir transaction içinde, uygulama kilidi (`sp_getapplock`) altında yapılır. Aynı
anda gönderilen istekler kontrolü birlikte geçip sınırı aşamaz. Gemini hatası gibi **başarısız** kullanımlar hakkı yemez
(yer ayrılır, başarısız olursa serbest bırakılır; 10 dakikadan uzun süren yarım kayıtlar başarısız sayılır). Ek olarak
bellekte dakikada `AiRateLimitPerMinute` istek sınırı vardır (kısa süreli patlamalara karşı).

**Test (06.11.2026):**

| Deneme | Sonuç |
|---|---|
| Giriş yapmadan ilk kullanım | Başarılı, kalan hak 0 |
| Aynı tarayıcıdan ikinci kullanım | Reddedildi (429) |
| Yeni parmak izi, çerezsiz, aynı IP | Reddedildi (IP) |
| Başka IP, aynı parmak izi, çerezsiz | Reddedildi (parmak izi) |
| Başka IP, yeni parmak izi, aynı cihaz çerezi | Reddedildi (çerez) |
| Parmak izi göndermeden | Reddedildi (400) |
| Aynı anda 5 istek (her biri farklı parmak izi, çerezsiz) | **Yalnızca 1'i** başarılı |
| Giriş yapmış: 19 kullanım + 31 dk önceki 5 + başarısız 3 | Kalan hak **1** (eskiler ve başarısızlar sayılmadı) |
| Giriş yapmış: 20. ve 21. kullanım | 20. başarılı; 21. "25 dakika sonra tekrar deneyin" |
| Giriş yapmış kullanıcı, giriş yapmadan hakkını bitirmiş IP'den | Etkilenmedi (hesaba göre sayılır) |
| Site geneli günlük sınır (`AiDailyLimit=1`) | 1. istek başarılı; 2. istek "bugünlük site genelindeki kullanım sınırına ulaştı" (429) |

**Sınırlar (dürüst değerlendirme):** Giriş yapmamış kullanıcıyı tanımanın %100 kesin bir yolu yoktur. Bu yöntemle tarayıcı
değiştirmek, gizli sekme açmak, çerezleri silmek veya yalnızca IP değiştirmek işe yaramaz; ama aynı anda **hem IP'sini**
(VPN, mobil veri) **hem tarayıcısını/cihazını değiştiren ve çerezleri silen** biri yeni bir hak alabilir. Ters yönde de bir yan
etki vardır: aynı ağdaki (aynı okul/ev Wi-Fi'ı, NAT) herkes aynı IP'yi paylaştığı için, ağdan biri hakkı kullanınca diğerleri de
giriş yapmadan kullanamaz. Kesin sınır için giriş zorunludur; giriş yapmış kullanıcı yalnızca hesabıyla sayılır.
KVKK kapsamında `AiUsage` kayıtları varsayılan olarak 90 gün sonunda otomatik silinir (`AiUsageRetentionDays`) ve işleme şartları
**Gizlilik** (`Gizlilik.aspx`) sayfasında açıklanır.

## Güvenlik modeli

### Konteyner sınırları (`CodeRunner`)

Her çalıştırma için şu bayraklarla yeni bir konteyner başlatılır:

| Bayrak | Neden |
|---|---|
| `--rm` | Konteyner bitince silinir |
| `--network none` | Ağa (internet ve yerel ağ) erişim yok |
| `--memory 256m --memory-swap 256m` | Bellek sınırı, swap yok (derleme adımında 512m) |
| `--cpus 0.5` | En fazla yarım CPU çekirdeği |
| `--pids-limit 64` | Fork bombasına karşı en fazla 64 süreç/iş parçacığı |
| `--cap-drop ALL`, `--security-opt no-new-privileges` | Linux yetkileri yok, setuid ile yetki yükseltilemez |
| `--read-only`, `--tmpfs /tmp:rw,size=64m` | Kök dosya sistemi salt okunur; yalnızca 64 MB'lık /tmp yazılabilir |
| `--user 10001:10001` | Root olmayan `runner` kullanıcısı |
| `--ulimit fsize=16777216` | Tek dosya en fazla 16 MB (`/out` klasörünü doldurmaya karşı) |
| `--log-driver none` | Büyük çıktılar Docker'ın log dosyasına yazılmaz |
| `--pull never` | İmaj yoksa internetten indirilmez |
| Kod klasörü salt okunur, `/out` yazılabilir | Yalnızca grafikler için ayrı bir klasör |
| `timeout -s KILL <süre+5>` | Konteyner içindeki ikinci güvence (aşağıya bakın) |

**Zaman aşımı:** Süre dolunca `docker kill <ad>` çağrılır (yalnızca docker.exe'yi öldürmek konteyneri durdurmaz).
Konteyner o an henüz oluşmamışsa `docker kill` başarısız olur; bu durumda konteyner `docker rm -f` ile birkaç kez silinmeye
çalışılır. Ayrıca her komut konteyner içinde `timeout -s KILL` ile sarılır; sunucu tarafı ne olursa olsun konteyner
süre + 5 saniye sonra kendini öldürür. (Bu ikinci güvence, testlerde bulunan bir hatadan sonra eklendi: Docker yavaş
açıldığında "kaçak" bir konteyner sonsuz döngüde çalışmaya devam edebiliyordu.)

**Terminal:** Her "Çalıştır" yeni bir WebSocket bağlantısı açar (`Terminal.ashx`). Çıktı okundukça tarayıcıya gönderilir,
kullanıcının yazdığı satırlar programın stdin'ine yazılır (toplam en fazla 64 KB). Bağlantı koparsa veya sekme kapanırsa
program da durdurulur. Süre sınırı 60 sn'dir (`InteractiveTimeoutSeconds`). Başka bir siteden açılan WebSocket bağlantıları
`Origin` başlığı kontrol edilerek reddedilir (Cross-Site WebSocket Hijacking). C/C++ programları `stdbuf -o0` ile çalışır;
aksi halde `printf` ile yazılan sorular tamponda bekler ve girdi verilene kadar görünmez.

**Çok dosya:** Workspace'in tüm dosyaları `code\` klasörüne yazılır ve konteynerde `/code` altında salt okunur görünür;
program `/code` klasöründe çalışır. Derleme komutundaki `{kaynaklar}` yer tutucusu, ana dosyayla aynı uzantılı dosyaların
yollarına açılır (`gcc … /code/main.c /code/hesap.c`); her dosya **ayrı bir argümandır**, kabuk kullanılmaz.

**Çıktılar:** stdout ve stderr asenkron okunur (deadlock olmaz), ilk 64 KB saklanır, fazlası atılır ve "çıktı kesildi"
uyarısı eklenir. Toplu çalıştırmada (testler) stdin yazıldıktan sonra kapatılır; girdi bekleyen program takılmaz, EOF alır.

**Eşzamanlılık ve hız:** Sunucu genelinde aynı anda en fazla 3 konteyner (`MaxConcurrentRuns`, `SemaphoreSlim`); aynı kullanıcı
veya IP'den aynı anda en fazla 1 etkileşimli terminal oturumu (`MaxSessionsPerClient`); dakikada 10 çalıştırma (giriş yapılmışsa kullanıcı, yapılmamışsa IP adresi başına).

**Temizlik:** Geçici klasör her durumda (`finally`) silinir; silinemezse (örn. antivirüs kilidi) 15 dakika sonra bir sonraki
çalıştırmada tekrar denenir.

### Web uygulaması

- **Komut injection yok:** imaj ve komutlar yalnızca `Languages` tablosundan gelir; tarayıcıdan yalnızca dil Id'si alınır.
  Komutlar kabuk (sh) kullanılmadan argüman listesi olarak verilir.
- **Kullanıcının verdiği dosya adları** (çok dosya için zorunlu; CLAUDE.md'deki kuraldan bilinçli ve onaylı sapma) sıkı bir
  beyaz listeyle doğrulanır (`WorkspaceRules.cs`): `^[A-Za-z0-9_][A-Za-z0-9_-]{0,49}\.[A-Za-z0-9]{1,10}$`. Klasör, `..`,
  boşluk, tırnak, `;`, `$` gibi karakterler ve `-` ile başlayan adlar (komut seçeneği sanılmasın) reddedilir; uzantı dilin
  `IzinliUzantilar` listesinde olmalıdır; büyük/küçük harf farkıyla aynı ad iki kez kullanılamaz; ana dosya bulunmalıdır.
  Kurallar hem kaydederken (`Workspace.ashx`) hem çalıştırmadan hemen önce (`CodeRunner`) uygulanır; dosya yolu ayrıca
  `code\` klasörünün içinde mi diye kontrol edilir. Adlar komuta `/code/<ad>` biçiminde ayrı argüman olarak verilir.
- **SQL injection yok:** tüm sorgular parametrelidir.
- **XSS yok:** sunucu çıktıları (`Literal Mode="Encode"`, GridView `BoundField`) HTML-encode edilir; terminal program çıktısını
  ve girdiyi, workspace ve dosya adlarını `textContent` ile ekler (HTML olarak yorumlanmaz); sayfaya gömülen JSON'da
  `<` karakteri `\u003c` olarak yazılır.
- **CSRF:** Visual Studio şablonundaki anti-XSRF jetonu (`Site.Master.cs`), ViewState MAC. `Workspace.ashx` POST istekleri
  `X-OC-Request: 1` başlığı ve JSON gövde ister (başka bir site bu başlığı CORS izni olmadan ekleyemez); `Origin` varsa
  sitenin kendisi olmalıdır.
- **Gerçek kullanıcı IP'si (`Security/ClientIp.cs`):** `CF-Connecting-IP` başlığı **yalnızca** TCP bağlantısı `TrustedProxies`
  ayarındaki CIDR aralıklarından (`Web.Release.config`'te `cloudflare`) geliyorsa okunur; doğrudan bağlantıda sahte başlık yok sayılır.
- **Cloudflare Turnstile (`Security/Turnstile.cs`):** kayıt (`Register.aspx`) ve şifre sıfırlama (`SifremiUnuttum.aspx`) formları
  sunucu tarafında Cloudflare `siteverify` API'si ile doğrulanır.
- **Şifreler ve kurtarma kodu:** Şifreler PBKDF2-HMAC-SHA256, 600.000 tekrar, 16 bayt salt; sabit zamanlı karşılaştırma; olmayan kullanıcıda da
  hash hesaplanır (yanıt süresinden kullanıcı adı sızmaz). Hash, Windows'un kendi kriptografi kütüphanesiyle (CNG,
  `Security/NativePbkdf2.cs`) hesaplanır: .NET Framework'ün `Rfc2898DeriveBytes` sınıfı 600.000 tekrarı ~4,9 sn'de, CNG
  ~0,2 sn'de yapar. Sonuç bayt bayt aynıdır (eski yöntemle hash'lenmiş kullanıcı yeni kodla giriş yapabildi); CNG
  kullanılamazsa eski yönteme düşülür. **Kurtarma kodu** (`AccountRepository.cs`) 16 karakterdir (80 bit rastgelelik), yalnızca
  oluşturulduğu anda bir kez gösterilir, veritabanında aynı PBKDF2 yöntemiyle (`KurtarmaHash`, `KurtarmaSalt`, `KurtarmaIterasyon`)
  saklanır ve kullanıldığında silinir (tek kullanımlıktır).
- **Deneme sınırları** (`web.config`, bellekte):
  - kullanıcı adı başına **5 hatalı deneme / 15 dakika** (`LoginFailLimitPerUser`, `LoginLockMinutes`): giriş, şifre değiştirme ve
    kurtarma kodu doğrulamasında tek bir hesabı denemeye karşı. Sınır doluyken doğru şifre/kod da kabul edilmez; başka IP'den denemek
    işe yaramaz. Var olmayan kullanıcı adları da aynı şekilde sayılır. Başarılı girişte sayaç sıfırlanır.
  - IP başına **30 giriş denemesi / 5 dakika** (`LoginLimitPerIp`) ve **20 kayıt / saat** (`RegisterLimitPerIp`): çok sayıda hesabı
    deneyen saldırılara karşı. Okul/ev ağında herkes tek IP paylaştığı için bunlar bilerek geniş tutuldu.
- **Oturumlar ve hesap silme:** giriş çerezi şifreli ve imzalı Forms Authentication çerezidir (`HttpOnly`, `SameSite=Lax`; HTTPS'te `Secure`).
  Çerezde kullanıcı Id'sinin yanında rastgele bir oturum anahtarı taşınır; anahtarın SHA-256 özeti `Oturumlar` tablosunda
  tutulur ve her istekte kontrol edilir (60 sn önbellekle). **Çıkış yapınca** satır silinir; **şifre değiştirilince** diğer
  cihazlardaki oturumlar, **kurtarma koduyla sıfırlanınca** veya **hesap silinince** tüm oturumlar hem veritabanından hem de
  60 saniyelik bellek önbelleğinden (`CurrentUser.ForgetSession`) anında düşürülür. Oturum en fazla 7 gün sürer; 120 dakika işlem
  yapılmazsa da sona erer. Hesap silindiğinde ilişkili tüm `Workspaces`, `WorkspaceFiles`, `Oturumlar` ve `AiUsage` satırları
  `ON DELETE CASCADE` ile silinir.
- **Güvenlik başlıkları ve yerel yazı tipleri:** `X-Frame-Options: DENY` ve `Content-Security-Policy: frame-ancestors 'none'`
  (site başka bir sitenin içine gömülemez, clickjacking olmaz), `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: same-origin`; `X-Powered-By` kaldırıldı. Google Fonts kaldırılarak `Geist` ve `Geist Mono` doğrudan
  `/Content/fonts/*.woff2` altından sunulur (ziyaretçi IP'si üçüncü tarafa gönderilmez).
- **Hata sayfaları, günlükleme ve bakım:** `Errors/NotFound.aspx` (404) ve `Errors/Error.aspx` (500) master page ve veritabanı
  kullanmaz. Yakalanmamış hatalar (404 hariç) `App_Data\Logs\yyyy-MM-dd.log` dosyasına yazılır (`App_Start/Log.cs`).
  `App_Start/Maintenance.cs` 6 saatte bir eski günlükleri (30 gün), `AiUsage` kayıtlarını (90 gün) ve süresi dolmuş oturumları
  (7 gün) temizler. `/Health.ashx` veritabanı, Docker ve disk alanını kontrol eder.
- **Yayın (Release) ayarları** (`Web.Release.config`): `debug` kapalı, hata ayrıntıları gizli (`customErrors` + `httpErrors`),
  giriş ve diğer çerezler yalnızca HTTPS'te (`requireSSL="true"`), HSTS (`Strict-Transport-Security`), `TrustedProxies=cloudflare`,
  WSL2 Docker ve SQL Express bağlantı ayarları. Sunucu HTTPS ile çalışmalıdır. Geliştirmede (IIS Express, HTTP) bu ayarlar kapalıdır.
- **Yetkilendirme:** kod çalıştırmak herkese açıktır; `Workspace.ashx` yalnızca giriş yapmış kullanıcıya yanıt verir (aksi
  halde 401). Workspace sorgularının hepsinde `UserId` koşulu vardır; başkasının workspace'i Id tahmin edilerek görülemez,
  değiştirilemez veya silinemez. Kullanıcı başına en fazla 50 workspace.
- **Boyut sınırları:** workspace başına 20 dosya ve toplam 100 KB, terminal girdisi toplam 64 KB, WebSocket mesajı 512 KB,
  kaydetme isteği 512 KB. Yüklenen dosyalar tarayıcıda okunur, yalnızca dilin izin verdiği uzantılarda ve metinse kabul edilir.

## Yeni dil ekleme

Kod değişikliği gerekmez:

1. `docker/<dil>/Dockerfile` hazırlayın (UID 10001 olan `runner` kullanıcısı ve `timeout` komutu bulunmalı) ve build edin.
2. `Languages` tablosuna bir satır ekleyin:

```sql
INSERT INTO dbo.Languages (Ad, DockerImage, DosyaAdi, DerleKomutu, CalistirKomutu, Aktif, SiraNo, IzinliUzantilar)
VALUES (N'Go 1.24', N'onlinecompiler-go', N'main.go', N'go build -o /build/main {kaynaklar}', N'/build/main', 1, 7, N'.go,.txt');
```

Kurallar: workspace dosyaları `/code` altında gelir (salt okunur), ana dosya `/code/<DosyaAdi>`'dır; derleme çıktısı `/build`'e
yazılmalıdır. `{kaynaklar}` ana dosyayla aynı uzantılı tüm dosyaların yollarına açılır. `IzinliUzantilar` workspace'te
oluşturulabilecek uzantılardır. Komutlar boşluklardan bölünür, kabuk işaretleri (`|`, `&&`, `>`) çalışmaz. İsteğe bağlı olarak
`Ornekler` tablosuna örnek ekleyin.

## Testler

`tests/OnlineCompiler.SecurityTests` konsol uygulaması, CLAUDE.md'de istenen kötü niyetli ve uç durum kodlarını web uygulamasıyla
**aynı `CodeRunner` sınıfı ve aynı sınırlarla** gerçek konteynerlerde çalıştırır: sonsuz döngü, bellek bombası, fork bombası,
ağa bağlanma, `/code` dışına yazma, çok büyük çıktı, stdin beklerken takılma, derleme hatası, matplotlib grafiği; ek olarak
yetki yükseltme, kaçak konteyner, eşzamanlılık sınırı ve test sonrası sistem sağlığı. Terminal testleri (`InteractiveTests.cs`)
web arayüzünün kullandığı `CodeRunner.RunInteractive` metodunu sınar: soru girdiden önce görünüyor mu (Python ve C), EOF,
Durdur düğmesi ve girdi beklerken zaman aşımı. Çok dosya testleri birden fazla dosyanın birlikte derlenmesini (C, Java),
Python `import` ve göreli yoldan veri dosyası okumayı, ayrıca kötü dosya adlarının (`../kacis.py`, `-o.c`, `a;rm -rf.py`,
izin verilmeyen uzantı, 21 dosya) çalıştırılmadan reddedilmesini sınar. Toplam 43 test vardır.

```powershell
& "C:\Program Files\Microsoft Visual Studio\18\Community\MSBuild\Current\Bin\MSBuild.exe" OnlineCompiler.slnx -restore
tests\OnlineCompiler.SecurityTests\bin\Debug\net48\OnlineCompiler.SecurityTests.exe
```

İsteğe bağlı parametreler: `--db "<bağlantı dizesi>"`, `--docker "<docker.exe yolu>"`, `--report "<rapor.md>"`,
`--only-terminal` (yalnızca terminal testleri ve sistem kontrolleri). `--only-examples` ise `Ornekler` tablosundaki tüm hazır örnekleri (şu an 50) kendi örnek girdileriyle çalıştırır ve hepsinin hatasız bittiğini kontrol eder.
Sonuçlar ekrana ve [tests/SECURITY_REPORT.md](tests/SECURITY_REPORT.md) dosyasına yazılır. Başarısız test varsa çıkış kodu 1'dir.

**Son çalıştırma (06.11.2026, Docker 29.9.2):** 43 testten 42'si başarılı, 0 başarısız, 1 test antivirüs tarafından engellendi
(Python fork bombası; aşağıya bakın — aynı sınır C fork bombası testinde başarıyla doğrulandı). Ayrıntılar rapordadır.

### Yük testi

`tests/load-test/loadtest.mjs` (Node.js 22+) giriş yapmamış birden fazla kullanıcıyı taklit ederek 6 dilde aynı anda kod
çalıştırır; kuyruk, derleme, çalışma ve toplam süreyi ölçer. Sonuçlar [tests/load-test/LOAD_TEST_REPORT.md](tests/load-test/LOAD_TEST_REPORT.md)
dosyasındadır: 24 eşzamanlı kullanıcıda derleme süresi %15-30 uzuyor, asıl bekleme sırada geçiyor (ortalama toplam 9 sn).
Test, yük altında çıktının kaybolmasına yol açan bir thread pool tükenmesi hatası buldu; hata düzeltildi ve doğrulandı.

```powershell
node tests\load-test\loadtest.mjs http://localhost:8090 1,3,6,12,24 sonuc.json
```

Tüm sanal kullanıcılar aynı IP'den geldiği için test süresince `RateLimitPerMinute` ve `MaxSessionsPerClient` geçici olarak yükseltilmelidir.
