# Online Compiler

Tarayıcı üzerinden **Python (bilimsel kütüphanelerle)**, **C**, **C++**, **Java**, **C#** ve **JavaScript (Node.js)**
kodlarını çok dosyalı projelerde (workspace) yazıp, yalıtılmış Docker konteynerlerinde etkileşimli terminal ile
çalıştırabileceğiniz çok dilli çevrimiçi derleyici ve geliştirme ortamı.

![Çalıştırma sonucu](docs/img/run_result.jpg)

## Özellikler

- **7 dil, veri odaklı yapı:** Python 3.12 (`numpy`, `matplotlib`, `pandas`, `scipy`, `sympy`, `pillow`, `scikit-learn`,
  `networkx`, `rich`, `bs4` ...), C (gcc), C++ (g++), Java 25, C# (.NET 10), JavaScript (Node 24), Rust. Yeni dil eklemek =
  `docker/<dil>/Dockerfile` + `languages` tablosuna bir satır.
- **Hazır kütüphaneler (ağsız konteynerde paket kurulamadığı için imajda):** C++ nlohmann/json ve {fmt}; Java Gson,
  Jackson, Apache Commons Lang3/Math3/IO, Guava, JUnit 6 (`/opt/java/lib`, classpath'te); C# Newtonsoft.Json ve
  MathNet.Numerics (`/opt/csharp/lib`); Node lodash, dayjs, mathjs (`/node_modules`); Rust rand, serde, serde_json, regex,
  itertools (imaj derlenirken önceden derlenir, `@/opt/rust/extern.args`). Sürümler Maven Central / NuGet'ten SHA-256
  doğrulamasıyla indirilir; zip dışa aktarımı kullanılanları pom.xml, .csproj, package.json, Cargo.toml'a yazar.
- **SQL çalışma ortamları:** PostgreSQL, MySQL, SQL Server ve SQLite lehçeleri. Sorgular SQLite üzerinde çalışır; sqlglot
  lehçeye özel sözdizimini (SERIAL, AUTO_INCREMENT, IDENTITY, TOP, `LIMIT a,b`, `::`, ILIKE, `N'...'` ...) ve listeleme
  komutlarını (`SHOW TABLES`, `DESCRIBE`, `\dt`, `sp_help`, `.tables`, `information_schema`) çevirir. Her çalışma ortamının
  kalıcı veritabanı vardır (en fazla 2 MB; üyede sunucuda, misafirde IndexedDB'de); `.db` olarak indirilip yüklenebilir,
  `.sql` dökümü dosya olarak yüklenip çalıştırılabilir.
- **Etkileşimli WebSocket terminali:** `input()`, `scanf()`, `Scanner` gibi standart girdi bekleyen programlarla canlı
  etkileşim; Python `matplotlib` grafiklerinin otomatik yakalanıp tam ekran görüntülenmesi.
- **Çok dosyalı workspace'ler:** Giriş yapmadan tarayıcıda (`localStorage`) çalışma; giriş yapılınca misafir
  workspace'lerinin otomatik buluta aktarılması; yeni workspace oluştururken dile göre başlangıç örneği seçimi; ZIP
  indirme/yükleme; hızlı dosya açma (`Ctrl+P`).
- **Özelleştirilebilir panel düzeni:** Workspace'ler, Dosyalar, Editör, Terminal, AI Chat ve Grafikler ayrı panellerdir.
  Görünüm menüsünden düzenleme modu açılarak paneller sürüklenip bölünebilir veya sekme olarak üst üste bindirilebilir;
  hazır düzenler ve en fazla 10 kullanıcı düzeni (preset) hesapla senkronize edilir. Telefonda (< 700 px) alt sekme
  çubuğuna geçer.
- **CodeMirror 6 editörü:** 12 açık/koyu tema (hesapla senkron), sözdizimi renklendirme, canlı hata kontrolü, proje
  dosyalarından otomatik tamamlama, yakınlaştırma ve klavye kısayolları.
- **AI Chat (Google Gemini ve Gemma, Groq, Cloudflare Workers AI):** Logolu model menüsü (şirket + sağlayıcı), düşünme özeti akışı,
  tarih gruplu ve aranabilir sohbet listesi (sabitleme, yeniden adlandırma), `write_file` / `delete_file` / `run_program` araçlarıyla kodu
  düzenleyip konteynerde test etme, önerilen değişiklikleri satır farkı (diff) olarak görüp "Uygula / Reddet / Geri al",
  karşılama ekranında workspace'siz genel sohbet ve onay kartıyla tek tıkla workspace oluşturma (`create_workspace`),
  token tabanlı bütçe ve otomatik model geçişi.
- **Hesap ve güvenlik:** Argon2id şifre özetleme, e-posta doğrulama (6 haneli kod), kodla şifre sıfırlama, Google ile
  giriş (OIDC + PKCE), Cloudflare Turnstile, CSRF koruması ve hız sınırları.

## Teknoloji Yığını

| Katman | Teknoloji |
|---|---|
| Backend | Node.js 24 LTS, Fastify 5, TypeScript, Zod |
| Frontend | Svelte 5, SvelteKit 3 (`adapter-static`), CodeMirror 6 |
| Veritabanı | PostgreSQL 17, Kysely (yalnızca parametreli sorgular) |
| Kod Çalıştırma | Docker Engine API (`dockerode`), `tar-stream`, konteyner havuzu, gVisor (`runsc`) |
| Üretim | Ubuntu 24.04 LTS, Caddy, systemd |
| Test | Vitest (birim, API ve gerçek konteynerli güvenlik testleri) |

## Proje Yapısı

```
apps/
  server/             Fastify API, WebSocket terminali, Dockerode runner, AI Chat, Kysely migration/seed
  web/                SvelteKit 3 statik SPA (IDE + hesap sayfaları)
packages/
  shared/             Paylaşılan WorkspaceRules (dosya yolu/klasör/uzantı/boyut kuralları), tema listesi ve panel düzeni modeli
docker/               Dil imajları (python, gcc, java, csharp, node, rust) ve build betikleri
deploy/               Ubuntu 24.04 kurulum betiği (install.sh), Caddyfile, systemd, yedek, SQL Server dışa aktarma
tests/load-test/      Eşzamanlı WebSocket yük testi
```

## Yerel Geliştirme

Gereksinimler: **Node.js 24+**, **pnpm** (`corepack enable`), **Docker** (Docker Desktop veya Docker Engine).

```bash
# 1. Bağımlılıkları kurun
pnpm install

# 2. Geliştirme PostgreSQL veritabanını başlatın (127.0.0.1:5433)
docker compose -f docker-compose.dev.yml up -d

# 3. Dil imajlarını derleyin (ilk seferde)
bash docker/build-images.sh                                        # Linux / macOS
powershell -ExecutionPolicy Bypass -File docker\build-images.ps1   # Windows

# 4. İsteğe bağlı: ortam değişkenleri için örnek dosyayı kopyalayın
cp apps/server/.env.example apps/server/.env

# 5. İki ayrı terminalde sunucu ve arayüzü başlatın
pnpm dev:server   # API + WebSocket → http://127.0.0.1:8090
pnpm dev:web      # SvelteKit UI    → http://localhost:5173
```

Sunucu açılışta migration ve başlangıç verilerini (diller ve örnek programlar) otomatik uygular. SMTP ayarlı değilse
geliştirme ortamında e-posta doğrulama/sıfırlama kodları sunucu günlüğüne yazılır.

## Test ve Doğrulama

```bash
pnpm typecheck                            # Tüm workspace'lerde TypeScript + svelte-check
pnpm lint                                 # ESLint
pnpm build                                # Sunucu (tsup) ve arayüz (Vite) üretim derlemesi
pnpm test                                 # Birim ve API testleri (Postgres gerekir)
pnpm --filter @oc/server test:security    # Gerçek konteynerlerle güvenlik ve örnek testleri
```

## Güvenlik Modeli

- **Konteyner yalıtımı:** Her çalıştırma `--network none`, salt okunur kök dosya sistemi (`ReadonlyRootfs`), tüm Linux
  yetkileri kapalı (`CapDrop: ALL`, `no-new-privileges`), ayrıcalıksız kullanıcı (`10001:10001`), bellek/CPU/PID sınırı
  ve sunucuda **gVisor (`runsc`)** ile çalışır. Konteynerler iş bitince silinir, asla yeniden kullanılmaz.
- **Bind mount yok:** Kullanıcı dosyaları konteynere `tar` akışıyla (`putArchive`) yazılır; ana makine dosya sistemiyle
  klasör paylaşılmaz.
- **Çıktı ve süre sınırları:** Zaman aşımı (`RUN_TIMEOUT_SECONDS`, `INTERACTIVE_TIMEOUT_SECONDS`, `COMPILE_TIMEOUT_SECONDS`),
  çıktı boyutu (`MAX_OUTPUT_KB`), eşzamanlı çalıştırma semaforu ve IP/kullanıcı başına hız sınırları uygulanır.
- **Veri saklama:** `ai_usage` kayıtları KVKK politikasına uygun olarak `AI_USAGE_RETENTION_DAYS` (varsayılan 90 gün)
  sonunda periyodik temizlik göreviyle otomatik silinir.

## Sunucu Kurulumu

Ubuntu 24.04 LTS kurulumu, Caddy/Cloudflare yapılandırması ve eski SQL Server veritabanından veri taşıma adımları için
[DEPLOY.md](DEPLOY.md) dosyasına bakın.
