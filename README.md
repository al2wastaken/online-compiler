# Online Compiler

**[compiler.al2.dev](https://compiler.al2.dev)** · Tarayıcıda **Python (bilimsel kütüphanelerle)**, **C**, **C++**, **Java**,
**C#**, **JavaScript (Node.js)**, **Rust** ve **SQL** yazıp çalıştırabileceğiniz çevrimiçi geliştirme ortamı. Kod, çok
dosyalı çalışma ortamlarında durur ve yalıtılmış Docker konteynerlerinde, etkileşimli terminalle çalışır. Hesap açmadan
kullanılabilir.

![Python kodu, terminal ve grafik paneli](docs/img/run_result.jpg)

| Ana sayfa | SQL çalışma ortamı (Northwind örneği) |
|---|---|
| ![Ana sayfa: AI sohbeti, hızlı başlangıç ve son çalışma ortamları](docs/img/home.jpg) | ![SQL sorguları ve sonuç tabloları](docs/img/sql_northwind.jpg) |

## Özellikler

### Diller ve kütüphaneler

Konteynerlerin ağ erişimi yoktur; bu yüzden sık kullanılan kütüphaneler imajlarda hazır gelir.

| Dil | Hazır kütüphaneler |
|---|---|
| Python 3.12 | NumPy, SciPy, pandas, Matplotlib, seaborn, scikit-learn, SymPy, statsmodels, Pillow, openpyxl, NetworkX, Rich, Beautiful Soup |
| C (gcc, C17) | Standart kütüphane |
| C++ (g++, C++20) | nlohmann/json, {fmt} |
| Java 25 | Gson, Jackson, Apache Commons (Lang3, Math3, IO), Guava, JUnit 6 |
| C# (.NET 10) | Newtonsoft.Json, MathNet.Numerics |
| JavaScript (Node 24) | lodash, dayjs, mathjs |
| Rust (2024) | rand, serde, serde_json, regex, itertools |
| SQL | PostgreSQL, MySQL, SQL Server ve SQLite lehçeleri |
| Not (düz metin) | Çalıştırılmayan `.txt` notlar; AI Chat notları okuyup düzenleyebilir |

Her dilin hazır başlangıç örnekleri vardır.

### SQL çalışma ortamları

- Motor SQLite'tır. Sorgular sqlglot ile seçilen lehçeden çevrilir: `SERIAL`, `AUTO_INCREMENT`, `IDENTITY`, `TOP`, `::`,
  `ILIKE`, `N'...'`; `YEAR`, `EXTRACT`, `DATEPART`, `DATE_TRUNC`, `DATEDIFF` gibi tarih fonksiyonları; `SHOW TABLES`,
  `DESCRIBE`, `\dt`, `sp_help`, `.tables` gibi listeleme komutları ve `information_schema`.
- Değişken, `IF` / `WHILE`, saklı yordam ve `USE` desteklenmez; açıklayıcı bir hata gösterilir.
- Her çalışma ortamının kalıcı bir veritabanı vardır (en fazla 2 MB): üyede sunucuda, misafirde tarayıcıda (IndexedDB).
  Dosya menüsünden `.db` olarak indirilir, yüklenir veya sıfırlanır. `.sql` dökümü dosya olarak yüklenip çalıştırılabilir.
- **Northwind örnek veritabanı** hazırdır (13 tablo, 16 görünüm): başlangıç örneği olarak seçilir ya da Dosya menüsünden
  yüklenir.

### Editör ve çalışma ortamları

- **CodeMirror 6 editörü:** sözdizimi renklendirme, canlı hata kontrolü, proje dosyalarından otomatik tamamlama, 11 açık /
  koyu tema (ya da işletim sistemine uyma) ve klavye kısayolları.
- **Dosya ağacı:** iç içe klasörler (en fazla 3 düzey), sürükleyip bırakarak yükleme, hızlı dosya açma (`Ctrl+P`).
- **Dosya menüsü:** yeni dosya / klasör, dosya ve klasör yükleme, dosyayı veya çalışma ortamını zip olarak indirme, zip'ten
  açma ve tüm çalışma ortamlarını yedekleme. İnen zip'e dile göre `requirements.txt`, `pom.xml` / `build.gradle`,
  `.csproj`, `Makefile`, `package.json` veya `Cargo.toml` eklenir.
- **Etkileşimli terminal:** `input()`, `scanf()`, `Scanner` gibi girdi bekleyen programlarla canlı etkileşim (WebSocket).
  Matplotlib grafikleri Grafikler panelinde açılır; programın yazdığı dosyalar fark olarak gösterilip onayla kaydedilir.
- **Panel düzeni:** çalışma ortamları, dosyalar, editör, terminal, AI Chat ve grafikler ayrı panellerdir; Görünüm menüsünden
  taşınır, bölünür, sekme yapılır veya gizlenir. Hazır düzenler ve en fazla 10 kişisel düzen vardır. Telefonda (< 700 px)
  alt sekme çubuğuna geçilir.
- **Misafir ve üye:** misafirin çalışma ortamları tarayıcıda saklanır, giriş yapınca hesaba aktarılır. Üyede dosyalar, tema
  ve panel düzeni hesapla eşitlenir.
- **Paylaşım bağlantısı:** üyeler çalışma ortamının salt okunur bir kopyasını `/s/<kod>` bağlantısıyla paylaşır; açan kişi
  kopyayı kendi editöründe açabilir.

### AI Chat

- Google Gemini ve Gemma, Groq ve Cloudflare Workers AI modelleri. Bir modelin sınırı dolunca sıradakine geçilir;
  kullanım, kişi başına token bütçesiyle sınırlıdır.
- Kodu okur, dosya yazar ve programı konteynerde deneyip sonucu görür (`write_file`, `delete_file`, `run_program`). SQL'de
  sorguları veritabanının geçici bir kopyasında çalıştırır (`run_sql`). Değişiklikler satır farkı olarak gösterilir ve
  "Uygula" denince kaydedilir; geri alınabilir.
- Ana sayfadaki genel sohbetten tek onayla yeni çalışma ortamı oluşturabilir.
- Sohbetler aranabilir, sabitlenebilir ve yeniden adlandırılabilir.

### Hesap ve güvenlik

Argon2id şifre özetleme, 6 haneli kodla e-posta doğrulama ve şifre sıfırlama, Google ile giriş (OIDC + PKCE), Cloudflare
Turnstile, CSRF koruması ve hız sınırları. Kodun nasıl yalıtıldığı [Güvenlik Modeli](#güvenlik-modeli) bölümündedir.

## Teknoloji Yığını

| Katman | Teknoloji |
|---|---|
| Backend | Node.js 24 LTS, Fastify 5, TypeScript, Zod |
| Frontend | Svelte 5, SvelteKit 3 (`adapter-static`), CodeMirror 6 |
| Veritabanı | PostgreSQL 17, Kysely (yalnızca parametreli sorgular) |
| Kod Çalıştırma | Docker Engine API (`dockerode`), `tar-stream`, konteyner havuzu, gVisor (`runsc`) |
| SQL | SQLite, sqlglot (lehçe çevirisi) |
| AI | Gemini API, Groq ve Cloudflare Workers AI (OpenAI uyumlu) |
| Üretim | Ubuntu 24.04 LTS, Caddy, systemd, Cloudflare |
| Test | Vitest (birim, API ve gerçek konteynerli güvenlik testleri) |

## Proje Yapısı

```
apps/
  server/             Fastify API, WebSocket terminali, Dockerode runner, AI Chat, Kysely migration/seed
  web/                SvelteKit 3 statik SPA (IDE, hesap ve paylaşım sayfaları) ve önceden çizilen dil sayfaları
packages/
  shared/             Paylaşılan WorkspaceRules (dosya yolu/klasör/uzantı/boyut kuralları), tema listesi ve panel düzeni modeli
docker/               Dil imajları (python, gcc, java, csharp, node, rust, sql) ve build betikleri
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
cp apps/server/.env.example apps/server/.env   # AI Chat için GEMINI_API_KEY, GROQ_API_KEY ... buraya yazılır

# 5. İki ayrı terminalde sunucu ve arayüzü başlatın
pnpm dev:server   # API + WebSocket → http://127.0.0.1:8090
pnpm dev:web      # SvelteKit UI    → http://localhost:5173
```

Sunucu açılışta migration ve başlangıç verilerini (diller ve örnek programlar) otomatik uygular. SMTP ayarlı değilse
geliştirme ortamında e-posta doğrulama/sıfırlama kodları sunucu günlüğüne yazılır. Tüm ayarlar ve varsayılanları
`apps/server/src/config.ts` dosyasındadır.

Windows'ta `pnpm` PATH'te değilse komutları `corepack pnpm ...` olarak çalıştırın. Kök komutlar kendi içinde `pnpm`
çağırdığı için bu durumda paket paket çalıştırılır (ör. `corepack pnpm --filter @oc/web typecheck`).

### Yeni dil eklemek

`docker/<dil>/Dockerfile` ekleyip imajı build betiklerine, dili `apps/server/src/db/seed/languages.ts` dosyasına ve
örneklerini `examples.json` dosyasına yazın. Derleme ve çalıştırma komutları veritabanından okunur.

## Test ve Doğrulama

```bash
pnpm typecheck                            # Tüm paketlerde TypeScript + svelte-check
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
  sonunda periyodik temizlik göreviyle otomatik silinir. Kullanım ölçümü (`daily_activity`) 180 gün tutulur; misafirin IP
  adresi yazılmaz, yalnızca anahtarlı özeti saklanır.

## Sunucu Kurulumu

Ubuntu 24.04 LTS kurulumu, Caddy/Cloudflare yapılandırması ve eski SQL Server veritabanından veri taşıma adımları için
[DEPLOY.md](DEPLOY.md) dosyasına bakın.

## Üçüncü Taraf İçerikler

- Northwind örnek veritabanı Microsoft'un [sql-server-samples](https://github.com/microsoft/sql-server-samples) deposundan
  üretilmiştir (MIT; [lisans](apps/web/static/samples/LICENSE.txt)). Üreten betik: `apps/web/scripts/build-northwind.py`.
- Model logoları [lobehub/lobe-icons](https://github.com/lobehub/lobe-icons) paketindendir (MIT).
