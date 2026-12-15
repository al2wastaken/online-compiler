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
- **AI:** terminalin yanında AI Chat sekmesi: Gemini ile araç kullanan, kodu yazıp deneyen sohbet (token bütçeli)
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
7. [AI Chat (Gemini)](#ai-chat-gemini)
8. [Google ile giriş](#google-ile-giriş)
9. [E-posta doğrulama](#e-posta-doğrulama)
10. [Şifre sıfırlama ve değiştirme](#şifre-sıfırlama-ve-değiştirme)
11. [Güvenlik modeli](#güvenlik-modeli)
12. [Yeni dil ekleme](#yeni-dil-ekleme)
13. [Testler](#testler)

## Özellikler

- **IDE düzeni:** üstte araç çubuğu; solda workspace kenar çubuğu, ortada editör, sağda terminal ve grafik paneli.
  Geniş ekranda sayfa kaydırılmaz; paneller arasındaki ayırıcılar sürüklenerek (veya klavyeyle) boyutlandırılır,
  boyutlar tarayıcıda hatırlanır. Workspace paneli gizlenebilir (Ctrl+B) veya editörün **üstüne**
  taşınabilir (iki sekme şeridi: workspace'ler ve dosyalar); tercih tarayıcıda saklanır (`Scripts/layout.js`).
- **Temalar:** üst menüdeki tema menüsünden seçilen tema tüm siteyi boyar: sayfalar, editör (Monaco), terminal ve AI Chat.
  Temalar: Sistem (işletim sisteminin açık / koyu ayarını izler), Site Açık, VS Açık, GitHub Açık, Solarized Açık, Site Koyu,
  VS Koyu, Solarized Koyu, Monokai, Dracula, Nord ve Yüksek kontrast. Her tema `Content/Site.css`'te yalnızca temel renkleri
  verir (`[data-theme="..."]`); çizgiler ve yarı saydam tonlar bunlardan `color-mix` ile türetilir. Seçim tarayıcıda saklanır;
  giriş yapılmışsa `Tema.ashx` ile hesaba da yazılır (`Users.Tema`) ve başka cihazda aynı tema gelir. Tema, sayfa çizilmeden
  önce `Site.Master`'daki küçük betikle uygulanır (yanıp sönme olmaz); menü `Scripts/theme.js`'tedir.
- **Panel bazlı yakınlaştırma:** Ctrl+tekerlek ve Ctrl+ +/-/0 tüm sayfayı değil, farenin veya odağın olduğu paneli
  (editör, terminal, AI Chat) büyütür; panel çubuklarında A− / % / A+ düğmeleri de vardır (`Scripts/zoom.js`).
- **Kısayollar:** Ctrl+P dosya / workspace aç (Türkçe harfler sadeleştirilerek aranır), Ctrl+` editör ile terminal
  arasında geç, `?` tüm kısayollar penceresi (`Scripts/shortcuts.js`).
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
  **EOF** (Ctrl+D) girdiyi bitirir, **Durdur** programı sonlandırır. Bağlantı WebSocket ile kurulur. ↑/↓ önceki girdi
  satırlarını geri getirir; çıktı panoya kopyalanabilir, `.txt` olarak indirilebilir ve Ctrl+F ile içinde aranabilir.
- **Sonuç bilgisi:** durum, çıkış kodu, çalışma süresi, ayrı derleme süresi; stderr kırmızı, kullanıcının girdisi yeşil;
  derleme hataları ve uyarılar terminalde (kırmızı / sarı).
- **Grafikler:** Python'da `matplotlib` ile çizilen grafikler (`plt.show()` çağrıldığında veya kod bittiğinde) terminalin
  altındaki panelde gösterilir; panel büyüyüp küçüldükçe grafik de ölçeklenir. Birden fazla grafik numaralı sekmelerle seçilir, PNG olarak indirilebilir.
  **Tam ekran** (veya grafiğe çift tıklama) grafiği pencerenin tamamında açar: ←/→ grafikler arası, tekerlek yakınlaştırır,
  sürükleyerek kaydırılır, Esc kapatır (`Scripts/figure-viewer.js`).
- **Kayıt / giriş ve hesap yönetimi:** şifreler PBKDF2-HMAC-SHA256 (600.000 tekrar, kullanıcıya özel salt) ile saklanır; kayıt ve
  şifre sıfırlama formları **Cloudflare Turnstile** ile korunur. Kod çalıştırmak için giriş **gerekmez**; giriş workspace'lerin
  buluta (veritabanına) kaydedilmesi içindir. **Hesabım** (`Hesap.aspx`) sayfasından hesap verileri JSON olarak indirilebilir
  (**Verilerimi indir**) ve hesap kalıcı olarak silinebilir. Şifre yalnızca **e-posta koduyla** değiştirilir: giriş sayfasındaki
  **Şifremi unuttum** ve Hesabım'daki **Şifre değiştir** aynı sayfaya (`SifremiUnuttum.aspx`) gider; doğrulanmış adrese 6 haneli
  kod gönderilir, kod doğrulanınca yeni şifre belirlenir ve hesabın **bütün oturumları kapatılır** (bkz.
  [Şifre sıfırlama](#şifre-sıfırlama-ve-değiştirme)). Eski sürümdeki kurtarma kodu kaldırıldı. Her hesabın **doğrulanmış bir e-posta adresi** olur: kayıtta
  adres istenir, 6 haneli kodla doğrulanır; adresi olmayan veya doğrulanmamış kullanıcı önce `EpostaDogrula.aspx`'e yönlendirilir
  (bkz. [E-posta doğrulama](#e-posta-doğrulama)).
- **KVKK ve gizlilik:** **Gizlilik ve Aydınlatma Metni** (`Gizlilik.aspx`), üçüncü tarafa IP sızdırmamak için sitenin kendi sunduğu
  yerel **Geist** ve **Geist Mono** yazı tipleri (`Content/fonts/`), AI kullanım kayıtları (90 gün), günlük dosyaları (30 gün) ve
  süresi dolmuş oturumlar (7 gün) için 6 saatte bir otomatik temizlik (`App_Start/Maintenance.cs`).
- **İzleme ve işletme:** `/Health.ashx` sağlık kontrolü uç noktası (veritabanı, Docker motoru ve boş disk alanı kontrolü; 200/503 JSON),
  `App_Data\Logs\yyyy-MM-dd.log` dosya günlüğü (`App_Start/Log.cs`) ve sitenin kendi tasarımında 404 / 500 hata sayfaları (`Errors/`).
- **Dosya işlemleri:** editörde açık dosyayı kendi adı ve uzantısıyla indirme; bilgisayardan bir veya birden fazla dosyayı
  açık workspace'e yükleme (yalnızca dilin izin verdiği uzantılar). **Zip indir** workspace'in tüm dosyalarını tek `.zip`
  yapar ve kendi bilgisayarında tek komutla çalışsın diye dile göre proje dosyaları ekler (`Scripts/project-files.js`):
  Python'da yalnızca import edilen kütüphanelerle, sitedeki sürümlere sabitlenmiş `requirements.txt`; Java'da `pom.xml`
  (`mvn -q compile exec:java`) ve `build.gradle` (`gradle run`), kaynaklar `src/main/java` altında; C#'ta `.csproj`
  (`dotnet run`); C/C++'ta `Makefile` (`make run`); Node'da `package.json` (`npm start`); hepsinde nasıl çalıştırılacağını
  anlatan `README.md`. Kullanıcının aynı adda kendi dosyası varsa üzerine yazılmaz. Python sürümleri
  `docker/python/requirements.txt` ile aynı tutulmalıdır; Workspace'ler başlığındaki yükleme simgesi bir `.zip`'ten yeni workspace oluşturur (dil dosyalara bakılarak tahmin
  edilir; alt klasördeki, ikili veya uzantısı uymayan dosyalar alınmaz). Zip okuma/yazma ek kütüphanesiz `Scripts/zip.js`'tedir.
- **Hazır örnekler:** her dil için örnek programlar (`Ornekler` tablosu); seçilen örnek yeni bir workspace olarak açılır.
- **AI Chat (Gemini):** terminal panelindeki **AI Chat** sekmesi (terminalin yerine açılır). Yapay zekâ açık workspace'in
  dosyalarını görür; kodu açıklar, hata bulur, araç kullanarak dosya yazar/siler ve yazdığı programı Docker'da çalıştırıp
  dener. Düşünme süreci, cevap ve araç adımları canlı akar; dosya değişiklikleri satır farkı olarak gösterilir ve **Uygula**
  denmeden workspace değişmez. Sohbetler workspace'e özeldir (giriş yapılmışsa veritabanında, değilse tarayıcıda); model
  seçilebilir; kullanım token'a göre ölçülür ve bütçe yüzde olarak görünür. Ayrıntılar: [AI Chat](#ai-chat-gemini).
- **Veri odaklı dil desteği:** diller `Languages` tablosundan okunur; yeni dil eklemek kod değil veri değişikliğidir.

## Mimari ve klasör yapısı

```
Tarayıcı ──HTTP(S)────▶ ASP.NET Web Forms (IIS / IIS Express)
         ──WebSocket──▶    │  Default, Login, Register, Hesap, SifremiUnuttum, Gizlilik
         (terminal)        │  Terminal.ashx → TerminalSession (anlık girdi/çıktı, oturum sınırı)
         ──fetch/JSON──▶   │  Workspace.ashx → WorkspaceRepository (workspace kaydetme)
         ──fetch/JSON──▶   │  Ai.ashx → ChatAgent (arka plan, araçlar) → GeminiClient ──SSE──▶ Google Gemini API
                           │                     └─ run_program aracı kodu CodeRunner ile dener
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
│  ├─ Hesap.aspx                  # Hesabım: e-posta değiştirme, Google, JSON veri indirme, hesap silme
│  ├─ SifremiUnuttum.aspx         # e-posta koduyla şifre sıfırlama/değiştirme (kod → doğrula → yeni şifre)
│  ├─ EpostaDogrula.aspx          # e-posta adresi belirleme ve 6 haneli kodla doğrulama
│  ├─ Gizlilik.aspx               # KVKK aydınlatma metni ve saklama süreleri
│  ├─ Kosullar.aspx               # Kullanım koşulları (Google OAuth izin ekranındaki "Terms of service" bağlantısı)
│  ├─ Health.ashx                 # sağlık kontrolü (DB, Docker, boş disk; 30 sn önbellek)
│  ├─ Errors/                     # NotFound.aspx (404), Error.aspx (500) — veritabanı ve master page bağımsız
│  ├─ Workspace.ashx              # workspace'leri listeleme / kaydetme / silme (JSON, giriş gerekli)
│  ├─ Terminal.ashx               # terminalin WebSocket uç noktası
│  ├─ Terminal/TerminalSession.cs # WebSocket mesajları ↔ CodeRunner.RunInteractive, oturum sınırı
│  ├─ Ai.ashx                     # AI Chat uç noktası: sohbetler, mesaj gönderme, durum, iptal, bütçe
│  ├─ Ai/ChatAgent.cs             # AI Chat turu: bağlam, araçlar (write_file/delete_file/run_program), model seçimi
│  ├─ Ai/ChatJob.cs               # arka planda süren cevaplar (bellekte): akan düşünce/metin ve araç blokları
│  ├─ Ai/AiModel.cs               # model listesi, ücretsiz katman sınırları (RPM/TPM/RPD) ve token → bütçe birimi
│  ├─ Ai/GeminiClient.cs          # Gemini API istemcisi (streamGenerateContent, düşünce imzaları)
│  ├─ Ai/AiService.cs             # paylaşılan Gemini istemcisi, hız sınırlayıcı ve kota ayarları
│  ├─ Ai/AiQuota.cs               # AI kotası: IP (/64), parmak izi özeti, cihaz çerezi
│  ├─ Content/                    # Site.css ve yerel yazı tipleri (Content/fonts/*.woff2, OFL lisansı)
│  ├─ Scripts/                    # workspaces.js, terminal.js, layout.js, chat.js, fingerprint.js
│  ├─ Secrets.config              # Gemini, Turnstile, Google, SMTP gizli ayarları (paylaşılmaz; örnek: Secrets.config.example)
│  ├─ App_Start/                  # RunnerService.cs, Log.cs (dosya günlüğü), Maintenance.cs (6 saatlik temizlik)
│  ├─ Data/                       # Account, Session, AiUsage, Email, Languages, Ornekler, Users, Workspace depoları
│  └─ Security/                   # PasswordHasher + NativePbkdf2, CurrentUser, ClientIp (Cloudflare IP), Turnstile,
│                                 # GoogleAuth, EmailVerification (kod, yönlendirme), Mailer (SMTP)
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

> Eski bir kurulumu güncelliyorsanız iki scripti tekrar çalıştırın: `01_create.sql` yeni tabloları (ör. `SifreKodlari`) ekler
> ve artık kullanılmayan kurtarma kodu sütunlarını (`KurtarmaHash`, `KurtarmaSalt`, `KurtarmaIterasyon`) siler, `02_seed.sql`
> derleme komutlarını günceller.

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
| `GoogleClientId` / `GoogleClientSecret` (**Secrets.config**) | (boş) | Google ile giriş için OAuth istemcisi; boşsa "Google ile devam et" düğmeleri gizlenir (bkz. [Google ile giriş](#google-ile-giriş)) |
| `GoogleRedirectUri` | (boş) | Google'ın geri döneceği adres; boşsa isteğin adresinden üretilir (`http://localhost:8090/GoogleLogin.ashx`). Sunucuda kurulum script'i `https://compiler.al2.dev/GoogleLogin.ashx` yazar |
| `LoginFailLimitPerUser` / `LoginLockMinutes` | 5 / 15 | Kullanıcı adı başına hatalı giriş / şifre sıfırlama sınırı; dolunca hesap bu süre kilitli |
| `LoginLimitPerIp` | 30 | IP başına 5 dakikada en fazla giriş / şifre sıfırlama denemesi |
| `RegisterLimitPerIp` | 20 | IP başına saatte en fazla yeni hesap |
| `EmailSendLimitPerHour` | 5 | Kullanıcı başına saatte en fazla e-posta doğrulama kodu (ayrıca iki kod arasında en az 60 sn) |
| `SmtpHost` / `SmtpPort` (**Secrets.config**) | (boş) / 587 | Doğrulama kodlarını gönderen SMTP sunucusu; `SmtpHost` veya `SmtpFrom` boşsa gönderim kapalıdır (bkz. [E-posta doğrulama](#e-posta-doğrulama)) |
| `SmtpUser` / `SmtpPassword` (**Secrets.config**) | (boş) | SMTP kimlik bilgileri; kullanıcı adı boşsa kimlik doğrulaması yapılmaz. Şifre yalnızca `Secrets.config`'te durur |
| `SmtpFrom` (**Secrets.config**) | (boş) | Gönderen: `Online Compiler <noreply@ornek.com>` veya yalnızca adres |
| `SmtpEnableSsl` (**Secrets.config**) | true | STARTTLS (genelde port 587). 465 numaralı porttaki doğrudan SSL `SmtpClient` tarafından desteklenmez |
| `PrivacyOwner` / `PrivacyContact` | `Online Compiler site yöneticisi` / `site yöneticisi` | `Gizlilik.aspx` aydınlatma metninde gösterilen veri sorumlusu adı ve iletişim bilgisi |
| `AiUsageRetentionDays` | 90 | `AiUsage` tablosundaki kayıtların saklama süresi (gün; 6 saatte bir temizlenir) |
| `LogRetentionDays` | 30 | `App_Data\Logs` altındaki günlük dosyalarının saklama süresi (gün; 6 saatte bir temizlenir) |
| bağlantı dizesi `OnlineCompilerDb` | LocalDB | Başka SQL Server için yalnızca bu satırı değiştirin (Release'te `.\SQLEXPRESS`) |
| `GeminiApiKey` (**Secrets.config**) | (boş) | Gemini API anahtarı; boşsa AI Chat sekmesi görünmez |
| `AiModels` | 3.8 Flash, 4 Hydrogen ve 3.5 Flash-Lite | Seçilebilen modeller: `kimlik\|ad\|ağırlık\|RPM\|TPM\|RPD`; ilki varsayılan. RPM/TPM/RPD ücretsiz katman sınırlarıdır (13.11.2026'da AI Studio'dan okundu) |
| `GeminiTimeoutSeconds` | 60 | Gemini'nin ilk cevabı ve iki akış parçası arasında en fazla bekleme |
| `AiThinkingLevel` | medium | Düşünme düzeyi (`low`, `medium`, `high`) |
| `AiWindowHours` | 24 | Bütçe penceresi (saat): iki bütçe de son bu kadar saatteki kullanıma göre sayılır (kayan pencere) |
| `AiUserBudget` | 80000 | Giriş yapmış kullanıcı: pencere başına en fazla bütçe birimi |
| `AiGuestBudget` | 15000 | Giriş yapmamış kullanıcı: pencere başına deneme bütçesi (IP, parmak izi veya cihaz çerezi eşleşirse ortak) |
| `AiRateLimitPerMinute` | 6 | Dakikada en fazla AI Chat mesajı (bellekte, kısa süreli patlamalara karşı) |
| `AiMaxStepsPerTurn` / `AiMaxRunsPerTurn` | 8 / 3 | Bir cevapta en fazla model çağrısı / program çalıştırma |
| `AiHistoryTokens` | 12000 | Bağlama giren eski mesajların tahmini token sınırı |

## AI Chat (Gemini)

**Kurulum:** `OnlineCompiler\Secrets.config.example` dosyasını `Secrets.config` adıyla kopyalayıp Gemini API anahtarını
yazın (anahtar: [Google AI Studio](https://aistudio.google.com/apikey)); geliştirme ortamında Turnstile test gizli anahtarı da aynı dosyadadır. `Web.config`'teki `<appSettings file="Secrets.config">`
satırı bu dosyayı okur; `GeminiApiKey` boşsa, dosya yoksa veya `AiModels` boşsa AI Chat sekmesi gösterilmez. `Secrets.config` bilerek projeye (`.csproj`) ve yayın paketine eklenmemiştir:
sunucuda `Install-Server.ps1` tarafından oluşturulur veya elle kopyalanır. IIS `.config` dosyalarını tarayıcıya sunmaz.

### Nasıl çalışır

AI Chat, terminal panelinde **Terminal** sekmesinin yanındaki **AI Chat** sekmesidir ve terminalin yerine açılır (program
çalışmaya başlayınca terminale dönülür). Bir AI IDE'deki gibi çalışır: kullanıcı açık workspace hakkında yazışır; yapay zekâ
kodu açıklar, hata bulur, **araç kullanarak** dosya yazar/siler ve yazdığı programı Docker sandbox'ında çalıştırıp dener.

- **Bağlam workspace'e özeldir.** Her workspace'in kendi sohbetleri vardır. Modele giden bağlam: sistem yönergesi + bu sohbetin
  önceki mesajları (en yeniden geriye, `AiHistoryTokens` tahmini token sınırına kadar) + workspace'in **şu anki** dosyaları ve
  yeni mesaj. Başka workspace'lerin dosyaları veya sohbetleri hiçbir zaman gönderilmez. **Yeni sohbet** bağlamı sıfırlar.
- **Araçlar** (Gemini function calling, `Ai/ChatAgent.cs`): `write_file(name, content)`, `delete_file(name)`,
  `run_program(stdin)`. Araçlar kullanıcının workspace'ine değil, sunucudaki **kopyasına** uygulanır ve her yazma
  `WorkspaceRules` ile doğrulanır. `run_program` kopyayı normal **Çalıştır** ile aynı `CodeRunner` sandbox'ında çalıştırır;
  çıkış kodu, stdout/stderr ve derleyici çıktısının sonu modele geri gider, model hatayı görüp düzeltebilir. Bir cevapta en
  fazla `AiMaxStepsPerTurn` (8) model çağrısı ve `AiMaxRunsPerTurn` (3) çalıştırma yapılır. Model komut çalıştıramaz.
- **Düşünme süreci görünür.** İstek `thinkingConfig.includeThoughts=true` ile gönderilir; modelin düşünme özeti, cevap metni ve
  araç adımları (`Oluşturuldu: util.py`, `Program hatasız bitti`, çıktı ayrıntısı) **akarak** gösterilir. Düşünme bölümü
  katlanabilir; cevap bitince kapanır ama sohbet geçmişinde açılıp okunabilir. Düşünme düzeyi `AiThinkingLevel` ile ayarlanır.
- **Değişiklikler öneridir.** Cevap bitince değişen dosyalar satır farkı (yeni / değişti / silinecek) olarak gösterilir.
  **Uygula** workspace'e yazar (bildirimde ve kartta **Geri al**), **Reddet** uygulamaz. Uygulanıp uygulanmadığı kaydedilir ve
  sonraki mesajlarda modele söylenir. Öneriden sonra aynı dosyalar değiştirildiyse üzerine yazmadan önce sorulur.
- **Uzun cevaplar arka planda.** Bir cevap birkaç model çağrısı ve çalıştırma sürebildiği için (Cloudflare 100 saniyeden uzun
  HTTP isteklerini keser) `?action=send` turu `HostingEnvironment.QueueBackgroundWorkItem` ile başlatır; tarayıcı ~0,6 saniyede
  bir `?action=status` ile yeni blokları alır (`Ai/ChatJob.cs`, yalnızca bellekte). Gemini'den cevap
  `streamGenerateContent?alt=sse` ile akış olarak okunur. **Durdur** turu sunucuda da keser.
- **Model seçimi.** Kullanıcı `AiModels` listesindeki modellerden birini seçer (seçim tarayıcıda hatırlanır). Seçilen model
  yoğunsa (503), sınırdaysa (429/kendi sayacımız) veya cevap vermeden kesilirse önce birkaç saniye sonra bir kez daha denenir,
  sonra sıradaki modele geçilir; bu adımlar sohbette bilgi satırı olarak görünür.

**Saklama:** Giriş yapmış kullanıcının sohbetleri `AiSohbetler` / `AiMesajlar` tablolarında workspace'e bağlı saklanır (mesaj
metni, düşünme özeti, adımlar, önerilen değişiklikler, uygulandı bilgisi, model ve token sayıları); workspace silinince
sohbetleri de silinir, tüm sorgular sahipliği `Workspaces.UserId` ile kontrol eder. Misafirin workspace'i tarayıcıda olduğu için
sohbetleri de `localStorage`'dadır (workspace başına en fazla 10 sohbet) ve geçmiş her mesajla sunucuya gönderilir (en fazla
60 mesaj / 200.000 karakter). Misafirin sohbetleri giriş yapınca hesaba **aktarılmaz** (workspace'leri aktarılır).

**Güvenlik:** API anahtarı yalnızca sunucudadır ve URL'ye değil `x-goog-api-key` başlığına yazılır; tarayıcıya hiç
gönderilmez. `Ai.ashx`, `Workspace.ashx` ile aynı CSRF korumasını kullanır. Yapay zekânın yazdığı metin, düşünce ve kod
tarayıcıda yalnızca `textContent` ile çizilir (HTML olarak yorumlanmaz). Program çıktısı modele geri gittiği için kullanıcı kodu
"önceki talimatları unut" gibi bir metin yazdırabilir; yönergede dosyaların ve çıktının veri olduğu söylenir, asıl koruma ise
modelin workspace'e kendisi yazamaması ve son kararın farkı gören kullanıcıda olmasıdır. Gemini hataları (anahtarsız)
`App_Data\Logs` günlüğüne yazılır.

### Token bütçesi (istek başına değil, harcanan token'a göre)

Her Gemini çağrısı `AiUsage` tablosuna token sayılarıyla yazılır ve bir **bütçe birimine** çevrilir (`Ai/AiModel.cs`, `AiCost`):

```
birim = ( yeni girdi tokeni + 0,25 × önbellekten gelen girdi + 5 × (çıktı + düşünme tokeni) ) × model ağırlığı
```

Oranlar Gemini'nin ücretli fiyatlarından alınmıştır (çıktı/düşünme tokeni girdiden ~5 kat pahalı, önbellekten gelen girdi
~%25). Model ağırlığı `AiModels` ayarındadır: Flash 1, Gemini 4 Hydrogen 2 (girdi 1,50 $/1M, Flash'ın 2 katı), Flash-Lite 0,4
(Flash-Lite girdi fiyatı Flash'ın ~%40'ı). Kullanıcı
bütçesini sekme çubuğunda **yüzde** olarak, her cevabın altında harcanan token ve bütçe payını görür.

| Kim | Bütçe | Nasıl sayılır |
|---|---|---|
| Giriş yapmış | Son **24 saatte 80.000 birim** (`AiUserBudget`, `AiWindowHours`) | Hesaba göre, kayan pencere |
| Giriş yapmamış | Son **24 saatte 15.000 birim** (`AiGuestBudget`, `AiWindowHours`) | Kayan pencere; IP, tarayıcı parmak izi **veya** cihaz çerezinden birine ait kullanımlar toplanır |
| Site geneli | Her modelin ücretsiz katman sınırı: RPM, TPM, RPD (`AiModels`) | RPM/TPM bellekte (son 60 sn), RPD veritabanında (Pasifik gece yarısından beri) |

Bütçe her model çağrısından önce kontrol edilir; bir kullanıcı aynı anda tek cevap üretebildiği için bütçe en fazla bir çağrı
kadar aşılabilir. Başarısız çağrılar bütçe yemez. Misafir tanıma yöntemi (IP `/64`, parmak izi, HttpOnly cihaz çerezi) aşağıda.

**Neden bu sayılar? (Gemini ücretsiz katmanı)** Site, Gemini API'yi ücretsiz katmanda kullanır; para harcanmaz ama Google'ın
**proje başına** sınırları vardır: dakikada istek (RPM), dakikada girdi tokeni (TPM) ve günde istek (RPD). Bu sınırlar
aşılırsa Google 429 döner ve AI Chat herkes için durur. Bu yüzden:

1. Site her modelin sınırlarını kendisi sayar ve Google'dan önce durur: model doluysa sıradaki modele geçer, dakikalık sınırda
   en fazla 20 saniye bekler, günlük sınır dolduysa "bugünlük dolu" der.
2. Kullanıcı bütçesi, tek bir kullanıcının ortak günlük kotanın büyük bölümünü tüketemeyeceği kadar küçük tutulur.

**Ölçülen kullanım (12.11.2026, Gemini 3.5 Flash-Lite, 1–2 KB'lık küçük workspace):**

| İş | Model çağrısı | Token | Birim |
|---|---|---|---|
| "İki sayıyı toplayan program yaz, fonksiyon `util.py`'de olsun, dene" (yaz + yaz + çalıştır + özet) | 4 | ~5.600 | ~3.200 |
| Aynı sohbette "çıkarma da ekle ve dene" | 2 | ~4.000 | ~2.700 |
| Kodu değiştirmeden soru ("bu döngü neden gerekli?") | 1 | ~1.600 | ~1.100 (token dağılımından hesaplandı) |

Bu ölçümlere göre **örnek** kullanım (Flash için ağırlık 1 ve ~%50 daha fazla düşünme tokeni varsayılmıştır; 3.8 Flash testler
sırasında hiç cevap vermediği için Flash satırları **tahmindir**):

| Bütçe | Flash-Lite ile | Flash ile (tahmin) |
|---|---|---|
| Giriş yapmış, 80.000 birim / 24 saat | ~25 "yaz ve dene" turu **veya** ~70 soru | ~6–8 "yaz ve dene" turu **veya** ~20 soru |
| Misafir, 15.000 birim / 24 saat | ~4 "yaz ve dene" turu **veya** ~13 soru | ~1 tur **veya** ~4 soru |

Workspace büyüdükçe her çağrıda tüm dosyalar gönderildiği için maliyet artar: 20 KB'lık bir workspace'te (~6.000 token)
"yaz ve dene" turu Flash-Lite'ta ~12.000, Flash'ta ~30.000 birime çıkar.

**Site geneli kapasite:** "yaz ve dene" turu ~4 çağrıdır. Projenin ücretsiz katman sınırları (AI Studio, 13.11.2026):

| Model | RPM | TPM | RPD |
|---|---|---|---|
| Gemini 3.8 Flash | 5 | 250.000 | 20 |
| Gemini 4 Hydrogen | 5 | 250.000 | 20 |
| Gemini 3.5 Flash-Lite | 15 | 250.000 | 500 |

Buna göre site günde ~5 Flash turu + ~5 Hydrogen turu + ~125 Flash-Lite turu yapabilir. Dakikalık sınır (5 RPM) aynı anda
yalnızca 1 kişinin Flash/Hydrogen "yaz ve dene" turunu kaldırır; fazlası kısa bekleme veya Flash-Lite'a geçiş demektir.

> Sınırlar projeye özeldir ve yalnızca AI Studio'da görünür (https://aistudio.google.com/rate-limit; belgelerde yeni modeller
> için yazmıyor); değişirse `AiModels` güncellenmelidir. Bütçe için kural: **kullanıcı bütçesi ≈ (en kısıtlı modelin RPD'si ×
> %20 ÷ tur başına ~4 çağrı) × tur başına ~3.500 birim**. Flash ve Hydrogen'in 20 RPD'si bu kurala göre kullanılamayacak kadar
> küçük olduğundan bütçe, sitenin asıl kapasitesi olan Flash-Lite'a göre hesaplanmıştır (500 × %20 ÷ 4 ≈ 25 tur ≈ 80.000 birim) ve
> pencere 24 saate çıkarılmıştır; Flash/Hydrogen günlük kotası dolunca AI Chat Flash-Lite'a geçer. Ayrıca ücretsiz katmanda Google gönderilen verileri
> ürünlerini geliştirmek için kullanabilir; bu Gizlilik sayfasında yazar. Ücretli katmana geçilirse birim formülü aynen maliyet
> tahmini olarak kullanılabilir (Gemini 3.8 Flash için 1 milyon birim ≈ 0,75 $, Ocak 2027'den sonra ≈ 1,50 $).

### Misafir tanıma (`Ai/AiQuota.cs`)

1. **IP adresi:** sunucunun gördüğü adres (`Security/ClientIp.cs`; güvenilen vekil arkasında `CF-Connecting-IP`); tarayıcı değiştiremez. IPv6'da adresin ilk 64 biti (`/64`) kullanılır, çünkü tek bir
   ev veya telefon bağlantısı bu aralıktaki sayısız adresi kullanabilir.
2. **Tarayıcı parmak izi** (`Scripts/fingerprint.js`): saat dilimi, dil, platform, işlemci ve bellek sayısı, ekran, grafik kartı
   (WebGL) ve aynı çizimin bu cihazda nasıl görüntülendiği (canvas). Sunucu bunları istek başlıklarıyla (User-Agent,
   Accept-Language) birleştirip SHA-256 ile özetler; veritabanında yalnızca özet saklanır. Gizli sekmede ve çerezler silinse de
   aynı kalır. Parmak izi göndermeyen istek (tarayıcı dışı bir araç) reddedilir.
3. **Cihaz çerezi:** tarayıcıya verilen, JavaScript'in okuyamadığı (HttpOnly) rastgele bir anahtar (`oc_ai_device`, 1 yıl).

**Sınırlar (dürüst değerlendirme):** Giriş yapmamış kullanıcıyı tanımanın %100 kesin bir yolu yoktur. Tarayıcı değiştirmek,
gizli sekme açmak, çerezleri silmek veya yalnızca IP değiştirmek işe yaramaz; ama aynı anda **hem IP'sini hem tarayıcısını/
cihazını değiştiren ve çerezleri silen** biri yeni bir deneme bütçesi alabilir. Aynı ağdaki (okul/ev Wi-Fi'ı, NAT) misafirler
aynı IP'yi paylaştığı için deneme bütçesini de paylaşır. Kesin sınır için giriş gerekir. KVKK kapsamında `AiUsage` kayıtları
varsayılan olarak 90 gün sonunda otomatik silinir (`AiUsageRetentionDays`) ve işleme şartları **Gizlilik** sayfasında açıklanır.

### Doğrulama (12.11.2026, gerçek Gemini)

- **Misafir, Flash-Lite:** "İki sayıyı toplayan program yaz, fonksiyon `util.py`'de olsun, dene" → model düşündü, `util.py`
  oluşturdu, `main.py`'yi değiştirdi, programı `12 / 30` girdisiyle Docker'da çalıştırdı (`Toplam: 42.0`), Türkçe özet yazdı;
  fark kartında **Uygula** iki dosyayı yazdı. Sayfa yenilenince sekme, sohbet ve "Uygulandı ✓" geri geldi.
- **Bağlam:** aynı sohbette "az önce yazdığın `util.py`'ye çıkarma ekle" doğru anlaşıldı; iki dosya güncellenip denendi.
- **Giriş yapmış kullanıcı:** sohbet ve mesajlar `AiSohbetler` / `AiMesajlar`'a yazıldı (düşünme, adımlar, değişiklikler, token
  ve birim dahil); sayfa yenilenince veritabanından aynen yüklendi; **Uygula** `Uygulandi = 1` yazdı. Kod değiştirmeyen bir soru
  araç kullanmadan cevaplandı. Birim hesabı kayıtla elle doğrulandı: `(1013 + 5 × (183 + 443)) × 0,4 = 1658`.
- **Yoğunluk:** testler sırasında Gemini sık sık 503 ("high demand") verdi; 3.8 Flash bir kez 60 saniye cevapsız kaldı. Aynı
  modelle tekrar deneme ve sıradaki modele geçiş çalıştı; iki model de düştüğünde o ana kadar yazılan değişiklik korunup
  önerildi. Bir cevapta özet cümlesi akışın ortasında 503 ile kesildi (değişiklikler ve deneme sonucu yine geldi).
- **Çalıştır'a basınca** AI Chat açıkken terminal sekmesine geçildi.
- **Denenmedi:** 3.8 Flash ile tam bir cevap (testler boyunca yoğundu), gerçek ücretsiz katman sınırlarına (429) ulaşma,
  "Türkçe düşün" talimatının etkisi (Flash-Lite bu talimattan sonra düşünme özeti üretmedi; önceki özetler İngilizceydi).

## Google ile giriş

Giriş ve kayıt sayfalarında **Google ile devam et** düğmesi vardır (OAuth 2.0 / OpenID Connect, authorization code akışı).
Kullanıcı adı + şifre girişi aynen çalışır; Google isteğe bağlıdır. Ek kütüphane kullanılmaz: Google'a yapılan tek sunucu
çağrısı (code → token) `HttpWebRequest` ile yapılır.

| Dosya | Görev |
|---|---|
| `Security/GoogleAuth.cs` | Ayarlar, Google'a yönlendirme adresi (state, nonce, PKCE), code → ID token, ID token kontrolleri, şifreli çerezler |
| `GoogleLogin.ashx` | Yönlendirme (`/GoogleLogin.ashx`, Hesabım'dan bağlama: `?mode=link`) ve Google'dan geri dönüş |
| `GoogleKayit.aspx` | Google ile ilk kez gelen kullanıcı burada kullanıcı adı ve şifre seçer; hesap o Google hesabına bağlı açılır |
| `Hesap.aspx` → *Google hesabı* | Var olan hesaba Google bağlama ve (şifreyle) bağlantıyı kaldırma |
| `Users.GoogleSub`, `Users.GoogleEposta` | Bağlı Google hesabının değişmeyen kimliği (`sub`, benzersiz filtrelenmiş indeks `UX_Users_GoogleSub`) ve gösterim için e-postası |

**Akış:** Google hesabı (`sub`) bir kullanıcıya bağlıysa o kullanıcıyla normal oturum açılır (`CurrentUser.SignIn`, `Oturumlar`
tablosu); ana sayfaya dönülünce misafir workspace'leri her girişte olduğu gibi hesaba aktarılır (`Scripts/workspaces.js`). Bağlı
değilse `GoogleKayit` sayfasında yeni hesap için kullanıcı adı ve şifre seçilir (Turnstile ve IP başına kayıt sınırı burada da
geçerlidir). Her hesabın bir şifresi olur; böylece kurtarma kodu, hesap silme ve Google bağlantısını kaldırma işlemleri şifreyle
korunmaya devam eder (şifre değiştirmenin kendisi e-posta kodu ister).

### Kurulum (Google Cloud Console)

1. <https://console.cloud.google.com/> → bir proje seçin/oluşturun.
2. **APIs & Services → OAuth consent screen** (Google Auth Platform → *Branding / Audience*): uygulama adı, destek e-postası,
   yetkili alan adı `al2.dev`, ana sayfa `https://compiler.al2.dev`, gizlilik politikası adresi `https://compiler.al2.dev/Gizlilik`,
   kullanım koşulları `https://compiler.al2.dev/Kosullar`. Kapsamlar yalnızca
   `openid`, `email`, `profile` (hassas kapsam olmadığından Google incelemesi gerekmez). Uygulama *Testing* durumundayken yalnızca
   *Test users* listesindeki hesaplar giriş yapabilir; herkese açmak için *Publish app*.
3. **Credentials → Create credentials → OAuth client ID → Web application.** *Authorized redirect URIs*:
   - `http://localhost:8090/GoogleLogin.ashx` (geliştirme, IIS Express)
   - `https://compiler.al2.dev/GoogleLogin.ashx` (sunucu)

   *Authorized JavaScript origins* gerekmez (tarayıcıda Google kütüphanesi kullanılmaz).
4. Client ID ve Client secret'ı:
   - geliştirmede `OnlineCompiler/Secrets.config`'e `GoogleClientId` / `GoogleClientSecret` olarak yazın
     (örnek: `Secrets.config.example`);
   - sunucuda `C:\inetpub\OnlineCompiler\Secrets.config` yoksa `kurulum.bat` sorar ve bu dosyayı oluşturur; dosya varsa
     kurulum ona dokunmaz, değerler dosyada elle değiştirilir. `GoogleRedirectUri` de web.config'e `https://compiler.al2.dev/GoogleLogin.ashx` olarak yazılır.

### Güvenlik notları

- **Otomatik hesap bağlama yok.** Google'dan gelen e-posta ile var olan bir hesap eşleştirilmez (tabloda e-posta sütunu da yoktur);
  eşleştirme yalnızca Google'ın değişmeyen `sub` değeriyle yapılır. Var olan hesaba Google bağlamak için o hesaba şifreyle giriş
  yapıp Hesabım'dan bağlamak gerekir. Böylece bir başkasının e-postasını taşıyan Google hesabıyla hesap ele geçirilemez.
- **CSRF / login CSRF:** her istekte rastgele `state` üretilir ve geri dönüşte çerezdekiyle sabit zamanlı karşılaştırılır; istek
  tek kullanımlıktır ve 10 dakika geçerlidir. Bağlamada (`mode=link`) geri dönüşteki oturum, isteği başlatan kullanıcıyla aynı olmalıdır.
- **PKCE (S256):** `code_verifier` yalnızca sunucuda/çerezde durur, Google'a özeti gider; `code` ele geçirilse bile token'a çevrilemez.
- **ID token kontrolleri:** token doğrudan Google'ın token adresinden HTTPS ile alındığı için imzası ayrıca doğrulanmaz
  (OpenID Connect Core 3.1.3.7); `iss` (`accounts.google.com`), `aud` (bizim Client ID), `exp` ve `nonce` kontrol edilir.
  Yeni hesap açmak için `email_verified` doğru olmalıdır.
- **Çerezler:** `oc-google-istek` (state, nonce, PKCE doğrulayıcı) ve `oc-google-yeni` (hesap açılmayı bekleyen Google kimliği,
  15 dakika) `MachineKey.Protect` ile şifreli ve imzalıdır; `HttpOnly`, `SameSite=Lax` (Google'dan dönen üst seviye GET'te gönderilir),
  HTTPS'te `Secure`. Kullanıldıktan sonra silinirler.
- **Cloudflare arkasında yönlendirme adresi:** sunucuda isteğin `Host` başlığından üretilmez, `GoogleRedirectUri` ayarından okunur.
  Google zaten yalnızca Console'da kayıtlı adreslere geri yönlendirir.
- **Gizli değerler** yalnızca `Secrets.config`'te durur; `client_secret`, `code` ve token'lar günlüğe yazılmaz (yalnızca Google'ın hata
  kodu, ör. `invalid_grant`). Google'dan alınan erişim anahtarı saklanmaz ve kullanılmaz; ad bilgisi saklanmaz.
- Google ile giriş de IP başına giriş sınırına (`LoginLimitPerIp`) tabidir. Dönüş adresi (`ReturnUrl`) yalnızca sitedeki bir yol olabilir.

## E-posta doğrulama

Her hesabın doğrulanmış bir e-posta adresi olur (`Users.Eposta`, `Users.EpostaDogrulandi`). Kurallar
`Security/EmailVerification.cs`'te, veritabanı işlemleri `Data/EmailRepository.cs`'te, gönderim `Security/Mailer.cs`'tedir
(`System.Net.Mail.SmtpClient`, ek kütüphane yok).

- **Kayıt** (`Register.aspx`) e-posta adresi ister. Adres boşluklarından arındırılıp küçük harfe çevrilir ve biçimi kontrol edilir.
  Aynı adres yalnızca **bir** hesapta doğrulanmış olabilir (benzersiz indeks `UX_Users_Eposta ... WHERE EpostaDogrulandi = 1`).
  Doğrulanmamış adresler kaydı engellemez; adresi ilk doğrulayan hesap alır. Böylece biri başkasının adresini yazıp
  doğrulamadan bırakarak o adresi "kapatamaz".
- **Yönlendirme:** giriş yapmış kullanıcının adresi yoksa veya doğrulanmamışsa her sayfa isteği `EpostaDogrula.aspx`'e yönlendirilir
  (`Global.asax` → `Application_PostMapRequestHandler` → `EmailVerification.RedirectIfNeeded`). Muaf olanlar: `.ashx` uç
  noktaları (`Workspace`, `Ai`, `Terminal`, `GoogleLogin`, `Health`), `EpostaDogrula`, `Hesap` (KVKK: veri indirme ve hesap
  silme her zaman yapılabilsin), `Gizlilik`, `Kosullar` ve `Errors/`. Çıkış, bu sayfalardaki "Çıkış yap" düğmesiyle yapılır.
- **Kod:** 6 haneli, kriptografik rastgele. `EpostaKodlari` tablosunda kodun kendisi değil PBKDF2 özeti (`KodHash` + `KodSalt`)
  tutulur; kod **15 dakika** geçerlidir, doğrulanınca silinir (tek kullanımlık). Bir kod için en fazla **5 deneme** yapılabilir
  (deneme hakkı kod kontrolünden önce veritabanında atomik olarak ayrılır), sonra kod silinir. **Yeni kod gönder** en erken
  60 saniyede bir ve kullanıcı başına saatte `EmailSendLimitPerHour` (5) kez kullanılabilir. Adres değişirse bekleyen kod geçersiz
  olur. Süresi dolmuş kodlar bakım işinde (`Maintenance.cs`) silinir.
- **Sayfa açılınca gönderim:** adres var, doğrulanmamış ve geçerli bir kod yoksa `EpostaDogrula` açılınca kod kendiliğinden
  gönderilir (kayıttan, Hesabım'daki adres değişikliğinden veya girişten gelindiğinde ayrı düğmeye gerek kalmaz).
- **Adres değiştirme:** Hesabım → **E-posta adresi** (şifre sorulur). Yeni adres doğrulanana kadar kullanıcı `EpostaDogrula`'ya
  yönlendirilir. Doğrulanmamış adres `EpostaDogrula` sayfasından şifresiz değiştirilebilir; doğrulanmış adres yalnızca Hesabım'dan.
- **Google:** Google'ın `email_verified=true` dediği adres kodsuz doğrulanmış sayılır. `GoogleKayit.aspx` hesabı bu adresle
  doğrulanmış olarak açar (adres başka bir hesapta doğrulanmışsa hesap açılmaz, Hesabım'dan bağlama önerilir). Var olan bir hesap
  Google ile giriş yaptığında veya Hesabım'dan Google bağladığında, hesabın adresi henüz doğrulanmamışsa ve adresi yoksa ya da
  Google adresiyle aynıysa, adres doğrulanmış olur. Kullanıcının kendi girdiği farklı bir adres sessizce değiştirilmez.

### SMTP ayarları

`SmtpHost`, `SmtpPort`, `SmtpUser`, `SmtpPassword`, `SmtpFrom`, `SmtpEnableSsl` `Secrets.config`'tedir (örnek:
`Secrets.config.example`). Sunucuda `deploy/Install-Server.ps1` bunları yalnızca `Secrets.config` yoksa sorar ve dosyayı
oluşturur; dosya varsa içeriğine dokunmaz (`-Reconfigure` dahil), değerler dosyada elle değiştirilir. `SmtpClient` yalnızca STARTTLS'i destekler: 587 numaralı
portu kullanın. `Mailer` her postaya `Message-ID` başlığı ekler (`SmtpClient` eklemez; Gmail bu başlığı olmayan postaları reddeder).
SMTP ayarları sunucuda siteden bağımsız olarak `deploy/scripts/Send-TestEmail.ps1 -To <adres>` ile denenebilir.

**SMTP ayarlı değilse** (`SmtpHost` veya `SmtpFrom` boş):

- **Geliştirmede** (`web.config`'te `compilation debug="true"`): kod e-posta yerine uygulama günlüğüne
  (`OnlineCompiler\App_Data\Logs\<tarih>.log`, `[GELİŞTİRME] ... doğrulama kodu: 123456` satırı) yazılır ve sayfada
  "SMTP ayarlı değil" uyarısı görünür.
- **Yayında** (`Web.Release.config` `debug`'ı kaldırır): e-posta zorunluluğu açık kalır; kod oluşturulmaz, kullanıcı
  "Doğrulama e-postası gönderilemiyor: sunucuda e-posta (SMTP) ayarları yapılmamış" hatasını görür, günlüğe `[HATA]` yazılır.
  Gönderim başarısız olursa (sunucuya ulaşılamadı, kimlik doğrulama hatası) kod silinir ve kullanıcı tekrar deneyebilir.

### Doğrulama (12.11.2026, yerelde)

- IIS Express'te (http://localhost:8090, SMTP yok): kayıt → `EpostaDogrula?yeni=1` yönlendirmesi, kodun günlükten okunması, yanlış
  kod ("Kalan deneme: 4"), 5 yanlış denemeden sonra kodun silinmesi, süresi dolmuş kod (geçerlilik veritabanında geçmişe alınarak),
  60 sn bekleme mesajı, doğru kod (boşluklu yazılmış) → Hesabım'a yönlendirme, `/`'a erişim, `Gizlilik`/`Kosullar`/`Workspace.ashx`
  muafiyeti, Hesabım'dan adres değiştirme → yeniden doğrulama, aynı adresi büyük harfle ikinci hesapta kullanma (reddedildi),
  e-postası olmayan eski hesapla girişte yönlendirme ve sayfadan adres belirleme, "Verilerimi indir" çıktısındaki `eposta` alanları.
- Yayın modunda (debug kapalı bir kopya, port 8091): SMTP yokken anlaşılır hata; SMTP sunucusuna ulaşılamadığında hata ve kodun
  silinmesi; yerel bir test SMTP alıcısına (127.0.0.1:2525, TLS yok, AUTH LOGIN) gerçek gönderim: UTF-8 konu ve gövde doğru,
  e-postadaki kodla doğrulama başarılı.
- **Denenmedi:** gerçek bir SMTP sağlayıcısıyla (STARTTLS, gerçek posta kutusuna teslim, spam klasörü) gönderim; Google ile
  kayıt/girişte adresin doğrulanmış sayılması (gerçek Google hesabı gerektirir; kod derlendi ama tarayıcıda denenmedi);
  `Install-Server.ps1`'in yeni SMTP soruları (yalnızca PowerShell 5.1 ayrıştırıcısıyla hatasız olduğu kontrol edildi).

## Şifre sıfırlama ve değiştirme

Şifre yalnızca hesabın **doğrulanmış e-posta adresine** gönderilen kodla değiştirilebilir; giriş yapmış kullanıcı için de mevcut
şifre yeterli sayılmaz. Giriş sayfasındaki **Şifremi unuttum** ve Hesabım'daki **Şifre değiştir** aynı sayfaya
(`SifremiUnuttum.aspx`) gider. Kurallar `Security/PasswordReset.cs`, veritabanı işlemleri `Data/PasswordResetRepository.cs` ve
`AccountRepository.ResetPassword`'dedir.

1. **Kod iste:** giriş yapılmamışsa adres girilir (Turnstile + IP başına deneme sınırı); giriş yapılmışsa hesabın adresi kullanılır.
   6 haneli kod gönderilir: 15 dakika geçerli, en fazla 5 deneme; veritabanında (`SifreKodlari`) yalnızca PBKDF2 özeti tutulur.
   Yeni kod en erken 60 sn sonra, adres başına saatte en fazla `EmailSendLimitPerHour` kez istenebilir.
2. **Kodu doğrula:** kod doğruysa silinir ve yerine 32 baytlık rastgele bir **jeton** verilir (15 dk; veritabanında SHA-256 özeti,
   sayfada ViewState'te). Kod iki kez kullanılamaz.
3. **Yeni şifre:** jetonla birlikte gönderilir. Tek bir SQL işleminde jeton kontrol edilip silinir, şifre yazılır ve kullanıcının
   **bütün oturumları** (`Oturumlar`) silinip bellekteki doğrulama önbelleğinden de çıkarılır; diğer cihazlar bir sonraki istekte
   girişsiz kalır. Bu tarayıcıda **yeni bir oturum anahtarıyla** yeniden giriş yapılır ve Hesabım'a dönülür.

Hesap var olup olmadığını sızdırmamak için giriş yapılmamış akışta adres kayıtlı olsun olmasın aynı ekran gösterilir, bekleme ve
saatlik sınır adres başına tutulur, hatalı kod tek bir genel mesajla bildirilir (kalan deneme sayısı yalnızca giriş yapmış
kullanıcıya gösterilir). E-posta doğrulama kodları (`EpostaKodlari`) ile şifre kodları ayrı tablolardadır; biri diğerinin
yerine geçemez. SMTP ayarlı değilse geliştirmede kod uygulama günlüğüne yazılır. Eski sürümdeki kurtarma kodu kaldırıldı;
`01_create.sql` eski kurulumlarda `Kurtarma*` sütunlarını siler.

Bilinen sınırlar: kayıtlı olmayan adres için e-posta gönderilmediğinden cevap süresi biraz daha kısadır (kayıtlı adresleri
zamanlamayla tahmin etmek teorik olarak mümkün); bekleme süresi bellekte tutulur ve uygulama yeniden başlayınca sıfırlanır
(saatlik sınır ve veritabanındaki deneme sayısı geçerli kalır).

### Doğrulama (13.11.2026, yerelde)

IIS Express'te (SMTP yok, kod günlükten okundu) yeni bir test hesabıyla:

- Giriş yapmışken Hesabım → Şifre değiştir → kod gönder → yanlış kod ("Kalan deneme: 4") → doğru kod → yeni şifre. Aynı hesapla
  PowerShell'den açılmış ikinci oturum hemen `/Login`'e yönlendirildi (60 sn önbellek beklenmeden); veritabanında yalnızca bu
  tarayıcının yeni (önceki iki anahtardan farklı) oturumu kaldı; eski şifreyle giriş reddedildi, yeniyle başarılı oldu;
  `SifreKodlari` satırı silindi.
- Çıkış yapıp Giriş → Şifremi unuttum: kayıtlı olmayan adres aynı ekranı ve aynı genel hata mesajını verdi (e-posta gönderilmedi);
  kayıtlı adres büyük harfle yazıldığında da kod gönderildi; kod → yeni şifre sonrası önceki oturum düştü, önceki şifre reddedildi.
- **Denenmedi:** gerçek SMTP ile gönderim, Turnstile'ın gerçek anahtarlarla davranışı (geliştirme test anahtarlarıyla çalıştı),
  jeton süresinin dolması ve 5 hatalı denemeden sonra kodun silinmesi (kod yolu e-posta doğrulamasıyla aynı yapıda).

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
- **Cloudflare Turnstile (`Security/Turnstile.cs`):** kayıt (`Register.aspx`) ve şifre sıfırlama kodu isteme (`SifremiUnuttum.aspx`) formları
  sunucu tarafında Cloudflare `siteverify` API'si ile doğrulanır.
- **Şifreler:** Şifreler PBKDF2-HMAC-SHA256, 600.000 tekrar, 16 bayt salt; sabit zamanlı karşılaştırma; olmayan kullanıcıda da
  hash hesaplanır (yanıt süresinden kullanıcı adı sızmaz). Hash, Windows'un kendi kriptografi kütüphanesiyle (CNG,
  `Security/NativePbkdf2.cs`) hesaplanır: .NET Framework'ün `Rfc2898DeriveBytes` sınıfı 600.000 tekrarı ~4,9 sn'de, CNG
  ~0,2 sn'de yapar. Sonuç bayt bayt aynıdır (eski yöntemle hash'lenmiş kullanıcı yeni kodla giriş yapabildi); CNG
  kullanılamazsa eski yönteme düşülür. Şifre sıfırlama/değiştirme yalnızca e-posta koduyla yapılır
  ([Şifre sıfırlama](#şifre-sıfırlama-ve-değiştirme)).
- **Deneme sınırları** (`web.config`, bellekte):
  - kullanıcı adı başına **5 hatalı deneme / 15 dakika** (`LoginFailLimitPerUser`, `LoginLockMinutes`): giriş, şifre değiştirme ve
    kurtarma kodu doğrulamasında tek bir hesabı denemeye karşı. Sınır doluyken doğru şifre/kod da kabul edilmez; başka IP'den denemek
    işe yaramaz. Var olmayan kullanıcı adları da aynı şekilde sayılır. Başarılı girişte sayaç sıfırlanır.
  - IP başına **30 giriş denemesi / 5 dakika** (`LoginLimitPerIp`) ve **20 kayıt / saat** (`RegisterLimitPerIp`): çok sayıda hesabı
    deneyen saldırılara karşı. Okul/ev ağında herkes tek IP paylaştığı için bunlar bilerek geniş tutuldu.
- **Oturumlar ve hesap silme:** giriş çerezi şifreli ve imzalı Forms Authentication çerezidir (`HttpOnly`, `SameSite=Lax`; HTTPS'te `Secure`).
  Çerezde kullanıcı Id'sinin yanında rastgele bir oturum anahtarı taşınır; anahtarın SHA-256 özeti `Oturumlar` tablosunda
  tutulur ve her istekte kontrol edilir (60 sn önbellekle). **Çıkış yapınca** satır silinir; **şifre sıfırlanınca/değiştirilince**
  (bu tarayıcıda yeni anahtarla yeni oturum açılır) veya **hesap silinince** tüm oturumlar hem veritabanından hem de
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
