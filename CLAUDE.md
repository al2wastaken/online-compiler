# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Proje

Çok dilli online compiler (Görsel Programlama II ödevi). Kullanıcı tarayıcıda workspace'lerde (çok dosyalı projeler) kod
yazar; kod Docker konteynerinde çalışır. Diller: Python (ana odak, bilimsel kütüphanelerle), C, C++, Java, C#, Node.
Canlı sürüm: Windows Server 2025 VPS üzerinde `compiler.al2.dev` (Cloudflare proxy arkasında). Ayrıntılı belgeler:
`README.md` (geliştirme, mimari, güvenlik modeli), `DEPLOY.md` (sunucu kurulumu), `tests/SECURITY_REPORT.md`.

## Kurallar (kullanıcının kararları)

- Web: ASP.NET Web Forms, .NET Framework 4.8, C#. Veritabanı: SQL Server (geliştirmede LocalDB, sunucuda SQL Express),
  ADO.NET, **yalnızca parametreli sorgular**. Web uygulaması Docker'a girmez; yalnızca kullanıcı kodu konteynerde çalışır ve
  konteynerler `docker` CLI'ı `System.Diagnostics.Process` ile çağrılarak yönetilir. Bu kararlardan sapmak gerekirse önce sor.
- Kod yorumları, README ve kullanıcıya görünen metinler **Türkçe**; sınıf/değişken adları **İngilizce**. Kod ders seviyesinde
  okunabilir kalsın, gereksiz soyutlama ekleme.
- Bir şeyi gerçekten çalıştırıp doğrulamadan "çalışıyor" deme; denenemeyen adımları açıkça belirt.
- Gizli anahtarlar (Gemini, Turnstile, Cloudflare, Google, SMTP şifresi) yalnızca `OnlineCompiler/Secrets.config`'te durur. Bu dosya bilerek
  `.csproj`'a ve yayın paketine eklenmez; sunucuda `Install-Server.ps1` oluşturur. Belgelere, günlüklere, pakete yazma.
- Geliştirme bilgisayarında sistem ayarı değiştirme; sunucudaki değişiklikler yalnızca `deploy/Install-Server.ps1` üzerinden.
- İlk spesifikasyondan onaylı sapmalar:
  çalıştırma için giriş zorunlu değil (giriş yalnızca bulut kaydı için), çalıştırma geçmişi/`Submissions` yerine workspace'ler,
  stdin kutusu yerine WebSocket terminali, dosya adları kullanıcıdan gelir ama `WorkspaceRules` beyaz listesinden geçer.

## Komutlar

Bunlar Windows komutlarıdır (PowerShell). MSBuild yolu: `C:\Program Files\Microsoft Visual Studio\18\Community\MSBuild\Current\Bin\MSBuild.exe`.

```powershell
# Derleme. Debug build, csproj'daki OnlineCompilerSetup hedefiyle önce setup.ps1'i çalıştırır
# (Docker Desktop + LocalDB + 01/02 SQL + imajlar; imaj build'i obj\setup.stamp ile atlanır). Atlamak için -p:SkipSetup=true
& $msbuild OnlineCompiler.slnx -restore

# Yerelde çalıştırma (.claude/launch.json'daki "iisexpress" de aynısı)
& "C:\Program Files\IIS Express\iisexpress.exe" /path:"$PWD\OnlineCompiler" /port:8090

# Veritabanı (iki script de tekrar çalıştırılabilir; şema değişiklikleri IF COL_LENGTH ... ALTER olarak 01'e eklenir)
sqlcmd -S "(localdb)\MSSQLLocalDB" -f 65001 -b -i Database\01_create.sql
sqlcmd -S "(localdb)\MSSQLLocalDB" -f 65001 -b -i Database\02_seed.sql
# Ad-hoc DELETE/UPDATE için sqlcmd'ye -I ekle (filtrelenmiş indeksler QUOTED_IDENTIFIER ister)

# Dil imajları (tek imaj: -Only python|gcc|java|csharp|node, taban imajları güncellemek: -Pull)
powershell -ExecutionPolicy Bypass -File docker\build-images.ps1
powershell -ExecutionPolicy Bypass -File docker\python\run-smoke-test.ps1

# Güvenlik testleri (gerçek konteynerlerde, CodeRunner ile; rapor tests\SECURITY_REPORT.md, başarısızlıkta çıkış kodu 1)
tests\OnlineCompiler.SecurityTests\bin\Debug\net48\OnlineCompiler.SecurityTests.exe
#   --only-terminal (yalnızca terminal testleri), --only-examples (Ornekler tablosundaki tüm örnekler),
#   --db "<bağlantı>", --docker "<docker.exe>", --report "<dosya.md>"

# Yük testi (Node 22+; önce RateLimitPerMinute ve MaxSessionsPerClient geçici olarak yükseltilmeli)
node tests\load-test\loadtest.mjs http://localhost:8090 1,3,6,12,24 sonuc.json

# Sunucu kurulum paketi: Release yayımlar, deploy\out\ klasörünü silip OnlineCompiler-kurulum-<tarih>.zip üretir
powershell -ExecutionPolicy Bypass -File deploy\build-package.ps1
```

Ayrı bir birim test çatısı veya linter yok. Tek bir test çalıştırma seçeneği yok; testler `tests/OnlineCompiler.SecurityTests/TestCases.cs`
ve `InteractiveTests.cs` içinde tanımlı, yukarıdaki bayraklarla gruplanır. JS dosyaları derlenmez; sözdizimi için `node --check`.

## Mimari

- **`OnlineCompiler.Core`** (UI'dan bağımsız, testler de bunu kullanır): `CodeRunner` istek başına geçici klasör açar
  (`code/` salt okunur, `build/`, `out/`), `docker run --rm -i --network none --memory ... --read-only --cap-drop ALL
  --user 10001:10001 ...` çağırır, zaman aşımında `docker kill` yapar, çıktıyı asenkron ve sınırlı okur, `SemaphoreSlim` ile
  eşzamanlılığı sınırlar, klasörleri `finally`'de siler. Derlenen dillerde derleme ve çalıştırma ayrı konteynerlerdir.
  `RunInteractive` + `InteractiveIO` terminal içindir. `WorkspaceRules` dosya adı/uzantı/sayı/boyut kurallarını tek yerde tutar;
  çalıştırma, kaydetme ve AI uç noktaları aynı kontrolü kullanır.
- **Diller veridir:** `Languages` tablosu (imaj, `DosyaAdi`, `DerleKomutu`, `CalistirKomutu`, `IzinliUzantilar`). Komutlar
  boşluktan bölünür (kabuk yok); `{kaynaklar}` aynı uzantılı dosyaların yollarına açılır; derleme çıktısı `/build`'e yazılır.
  Yeni dil = `docker/<dil>/Dockerfile` (UID 10001 `runner` kullanıcısı) + `Languages` satırı; kod değişikliği gerekmez.
- **Web (`OnlineCompiler/`):** sayfalar az; asıl iş `.ashx` uç noktalarında ve `Scripts/*.js`'te.
  - `Default.aspx` tek sayfalık IDE; sunucu verisini `#appData` JSON'u olarak gömer (`Default.aspx.cs`).
  - `Scripts/workspaces.js` workspace durumunun sahibidir: giriş yoksa `localStorage`, varsa `Workspace.ashx` (gecikmeli
    otomatik kayıt). Giriş yapınca misafir workspace'leri hesaba aktarılır. Diğer scriptler `window.OcWorkspaces` API'sini kullanır.
  - `Terminal.ashx` → `Terminal/TerminalSession.cs`: WebSocket ↔ `CodeRunner.RunInteractive`.
  - AI Chat (`Ai.ashx` + `Scripts/chat.js`): terminal panelinde "AI Chat" sekmesi. `Ai/ChatAgent.cs` bir turu arka planda
    (`ChatJob`, bellekte) yürütür: Gemini `streamGenerateContent` (düşünme özeti açık) + araçlar `write_file`/`delete_file`/
    `run_program` (workspace'in sunucudaki kopyasına; `run_program` = `CodeRunner.Run`). Tarayıcı `?action=status` ile akan
    blokları sorar (Cloudflare 100 sn sınırı). Araç çağrılı turlarda modelin parçaları (`thoughtSignature` dahil) aynen geri
    gönderilmeli. Değişiklikler diff olarak gösterilir, "Uygula" ile `OcWorkspaces.applyChanges` yazar. Sohbetler workspace'e
    özel: giriş varsa `AiSohbetler`/`AiMesajlar` (sahiplik `Workspaces.UserId` ile), misafirde localStorage. Tarayıcıda her
    metin yalnızca `textContent` ile çizilir.
  - Bütçe token'a göre (`Ai/AiModel.cs`: `AiCost.Units`, model listesi `AiModels` = kimlik|ad|ağırlık|RPM|TPM|RPD). Her Gemini
    çağrısı `AiUsage`'a bir satır (Birim + token sayıları). Site, Gemini ücretsiz katmanının RPM/TPM (bellekte) ve RPD
    (veritabanı) sınırlarını kendisi sayar, dolu modelden sıradakine geçer. `Workspaces.Anlatim*` sütunları eski "Anlat"tan
    kalmıştır, kullanılmıyor.
  - POST JSON uç noktalarında CSRF kontrolü `WorkspaceHandler.IsTrustedPost`'tur (`X-OC-Request: 1` + JSON + aynı Origin).
  - `GoogleLogin.ashx` + `Security/GoogleAuth.cs`: Google ile giriş (OIDC code akışı, state + nonce + PKCE, ek kütüphane yok).
    Eşleştirme yalnızca `Users.GoogleSub` ile; otomatik e-posta bağlama yok. Hesabı olmayan `GoogleKayit.aspx`'te kullanıcı adı +
    şifre seçer; var olan hesap Google'ı `Hesap.aspx`'ten bağlar. Anahtarlar yoksa düğmeler gizlenir.
  - E-posta doğrulama (`Security/EmailVerification.cs`, `Data/EmailRepository.cs`, `Security/Mailer.cs`, `EpostaDogrula.aspx`):
    `Users.Eposta` küçük harfle, benzersizlik yalnızca doğrulanmış adreslerde (filtreli indeks). 6 haneli kod `EpostaKodlari`'nda
    PBKDF2 özetiyle, 15 dk, 5 deneme, 60 sn yeniden gönderme + `EmailSendLimitPerHour`. Doğrulanmamış kullanıcı
    `Global.asax` `Application_PostMapRequestHandler` ile `EpostaDogrula`'ya yönlendirilir; `.ashx`, `Hesap`, `Gizlilik`,
    `Kosullar`, `Errors/` muaf. SMTP ayarları `Secrets.config`'te; ayarlı değilse geliştirmede (`debug="true"`) kod günlüğe
    yazılır, yayında kullanıcıya hata gösterilir. Google `email_verified` adresi kodsuz doğrulanmış sayılır.
  - Şifre sıfırlama/değiştirme (`Security/PasswordReset.cs`, `Data/PasswordResetRepository.cs`, `SifremiUnuttum.aspx`): yalnızca
    doğrulanmış adrese giden 6 haneli kodla; giriş yapmışken de aynı sayfa (Hesabım'da eski şifre formu yok). Kod → jeton
    (`SifreKodlari`) → `AccountRepository.ResetPassword` tek işlemde şifreyi yazar ve TÜM oturumları siler; sonra yeni oturum açılır.
    Misafir akışında adresin kayıtlı olup olmadığı belli edilmez. Kurtarma kodu kaldırıldı (`Kurtarma*` sütunları 01'de silinir).
  - `Security/CurrentUser`: oturumlar `Oturumlar` tablosunda; doğrulama 60 sn önbelleklenir. Oturum veya kullanıcı uygulama
    dışından (doğrudan SQL ile) silinirse önbellek temizlenmez.
  - `App_Start/RunnerService.cs` ayarları `web.config` appSettings'ten okur; `Health.ashx` DB + Docker + disk kontrolü yapar.
- **Geliştirme ve sunucu farkı (`Web.Release.config` dönüşümü):** geliştirmede Docker Desktop. Sunucuda Docker Engine,
  WSL2 dağıtımı "OcDocker" içinde `tcp://127.0.0.1:2375`'te çalışır. Windows `docker.exe` (`DockerHost`) ile çağrılır ve
  geçici klasörler `DockerHostPathMap` ile çevrilir (`C:\OcWork=/mnt/c/OcWork`). Ayrıca sunucuda `TrustedProxies=cloudflare`,
  HTTPS-only çerezler ve SQL Express var. Sunucuda `docker run` çağrısı `-i` olmadan çıktı vermiyor; `CodeRunner` `-i` kullanır.
- **Python imajı:** `docker/python/runner.py` kullanıcı kodunu sarar; kod bitince veya `plt.show()` çağrılınca figürleri
  `/out/figure_N.png` olarak kaydeder (`oc_backend.py`). Web uygulaması bunları base64 ile gösterir.
- **Dağıtım:** `deploy/build-package.ps1` → zip → sunucuda `kurulum.bat` → `Install-Server.ps1` (PowerShell 5.1, UTF-8 BOM'lu
  kalmalı, Türkçe Windows'ta çalışır). Tekrar çalıştırmak güvenlidir: tamamlanan adımlar atlanır, `01_create.sql` her seferinde
  uygulanır. Kurulum cevapları (`answers.xml`: Let's Encrypt, Cloudflare token, aydınlatma metni,
  Windows şifresi) ile sitenin gizli ayarları (`Secrets.config`) ayrıdır: `Secrets.config` yalnızca yoksa sorularla oluşturulur,
  varsa kurulum içeriğine hiç dokunmaz (`-Reconfigure` dahil), yalnızca okuyup uyarır; değerler sunucuda elle değiştirilir. Bakım görevleri `deploy/scripts/` altındadır.

## Bilinen tuzaklar

- Geliştirme bilgisayarındaki antivirüs (Bitdefender) fork bombası test dosyasını engelleyebilir; `/code/main.py` için
  `PermissionError` Docker hatası değildir.
- Windows PowerShell 5.1'de `Invoke-WebRequest` Content-Type'sız cevaplarda `.Content`'i `byte[]` döndürür;
  `Install-Server.ps1` bunun için `Get-WebText` kullanır.
- `deploy/out/` her paket build'inde silinir; `deploy/out/package/` içindeki dosyaları elle düzenleme.
