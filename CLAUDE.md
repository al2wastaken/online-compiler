# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Proje

Çok dilli online compiler. Kullanıcı tarayıcıda workspace'lerde (çok dosyalı projeler) kod yazar; kod yalıtılmış Docker
konteynerinde çalışır. Diller: Python (ana odak, bilimsel kütüphanelerle), C, C++, Java, C#, JavaScript (Node), Rust.
Hedef üretim ortamı: Ubuntu 24.04 LTS üzerinde Caddy + systemd + PostgreSQL 17 + Docker Engine (`runsc` / gVisor),
Cloudflare proxy arkasında (`compiler.al2.dev`). Ayrıntılı belgeler: `README.md` ve `DEPLOY.md`.

## Kurallar

- **Yığın:** Backend **Node.js 24 LTS + Fastify 5 + TypeScript (strict)**, veritabanı **PostgreSQL 17 + Kysely** (yalnızca
  parametreli sorgular), frontend **Svelte 5 + SvelteKit 3** (`adapter-static`, `#lib` import'ları, CodeMirror 6),
  kod çalıştırma **Docker Engine API (`dockerode`)** + `tar-stream` + gVisor (`runsc`).
- Kod yorumları, belgeler ve kullanıcıya görünen metinler **Türkçe**; dosya, sınıf, değişken ve veritabanı adları **İngilizce**
  (veritabanında `snake_case`).
- Bir şeyi gerçekten çalıştırıp doğrulamadan "çalışıyor" deme; denenemeyen adımları açıkça belirt.
- Gizli anahtarlar (Gemini, Groq, Cloudflare Workers AI, Turnstile, Google OAuth, SMTP, `COOKIE_SECRET`, `DATABASE_URL`) yalnızca geliştirmede
  `apps/server/.env` (gitignored), sunucuda `/etc/onlinecompiler/secrets.env` (640 izinli) içinde durur. Repoya,
  belgelere veya günlüklere yazma.
- Kullanıcıya görünen metinlerde (arayüz, sunucu hata mesajları, AI'ın Türkçe cevapları, yasal ve dil sayfaları)
  "workspace" yerine **"çalışma ortamı"** yazılır (ör. "çalışma ortamına", "Çalışma ortamları"); kod adları
  (`Workspace`, `workspaces` tablosu, `/api/workspaces`) İngilizce kalır.
- Sunucudaki/AI'dan gelen metin tarayıcıda yalnızca düz metin olarak çizilir (Svelte `{...}` kaçışlı; `{@html}` kullanılmaz).
- `docker/` altındaki dil imajları (C# dahil) kullanıcı kodlarını derlemek/çalıştırmak içindir ve korunur.
- Dil imajlarındaki hazır kütüphanelerin listesi dört yerde aynı tutulur: `docker/<dil>/Dockerfile` (Rust:
  `docker/rust/libs/Cargo.toml`), AI talimatı (`ai/agent.ts` `bundledLibraries`), zip dışa aktarımı
  (`web/src/lib/ide/project-files.js`) ve dil sayfaları (`lib/seo/languages.ts`). Güvenlik testinde her dil için bir
  "Hazır kütüphane" senaryosu vardır.

## Komutlar

```bash
# Geliştirme veritabanı (PostgreSQL 17, port 5433)
docker compose -f docker-compose.dev.yml up -d

# Bağımlılıklar ve geliştirme sunucuları (veya .claude/launch.json ile)
pnpm install
pnpm dev:server          # Fastify API + WebSocket, http://127.0.0.1:8090
pnpm dev:web             # SvelteKit Vite, http://localhost:5173 (/api ve /ws -> 8090)

# Veritabanı migration + seed (diller ve örnekler)
pnpm --filter @oc/server db:migrate

# Eski SQL Server dışa aktarımını (deploy/export-sqlserver.ps1) PostgreSQL'e aktarma
pnpm --filter @oc/server db:import-legacy <export.json>

# Kullanım raporu (daily_activity: misafir/üye açılış, çalıştırma, AI mesajı; son N gün)
pnpm --filter @oc/server stats 30

# Denetim, derleme ve testler
pnpm typecheck
pnpm lint
pnpm build
pnpm test                                 # birim + API testleri (vitest; Postgres gerekir)
pnpm --filter @oc/server test:security    # gerçek Docker konteynerleriyle güvenlik ve örnek testleri

# Dil imajları (tek imaj: --only python / -Only python; taban imaj güncelleme: --pull / -Pull)
bash docker/build-images.sh                                        # Linux
powershell -ExecutionPolicy Bypass -File docker\build-images.ps1   # Windows

# Yük testi (RATE_LIMIT_PER_MINUTE ve MAX_SESSIONS_PER_CLIENT geçici yükseltilmeli)
node tests/load-test/loadtest.mjs http://localhost:5173 1,3,6,12,24 sonuc.json
```

(Windows'ta `pnpm` doğrudan PATH'te değilse `corepack pnpm ...` kullanın.)

## Mimari

- **Monorepo (`pnpm-workspace.yaml`):**
  - `packages/shared`: `WorkspaceRules` (dosya yolu/klasör derinliği/uzantı/sayı/boyut beyaz listesi; klasörler ayrı
    saklanmaz, `lib/util.py` gibi dosya yollarından çıkar), `THEMES` listesi ve panel düzeni
    modeli (`layout.ts`: panel ağacı, doğrulama/onarım, taşıma/gizleme, hazır düzenler) — hem sunucu hem tarayıcı aynı
    kuralları kullanır.
  - `apps/server`: Fastify 5 API + WebSocket + Dockerode runner.
  - `apps/web`: SvelteKit 3 statik SPA (`adapter-static`, `fallback: '200.html'`).
    Dil tanıtım sayfaları (`routes/[dil=dil]`, içerik `lib/seo/languages.ts`) istisnadır: derlemede `build/python.html`
    gibi HTML'e çizilir (prerender, SEO); Caddy `try_files {path} {path}.html /200.html` ile sunar. Eşleyici
    `src/params.ts` (`defineParams`), site haritası `routes/sitemap.xml`. Sunucuda çizilen kod `window`/`document`'a
    modül seviyesinde dokunmamalı (`$app/env` `browser`).
    Yüklenebilir uygulama (PWA): `static/manifest.webmanifest`, ikonlar (`web/scripts/build-icons.py` üretir) ve
    `src/service-worker/` (kendi `tsconfig.json`'ı, `tsc` ile denetlenir). Service worker yalnızca derlenmiş paketleri
    ve `static/` dosyalarını önbelleğe alır (`samples/` hariç); sayfalar ağdan gelir, çevrimdışı yedek `200.html`'dir.
    `/api` ve `/ws` isteklerine dokunmaz. Kurulmuş uygulamada başlık çubuğu üst menüdür (`window-controls-overlay`,
    `site.css` `@media (display-mode: window-controls-overlay)`, pencere düğmeleri için `env(titlebar-area-*)`);
    `theme-color` seçili temanın `--surface` rengine eşitlenir (`theme.svelte.ts` `syncThemeColor`). Görev çubuğu
    kısayolları `/?dil=<slug>`; "Birlikte aç" (`file_handlers`) ve açık pencereye gelen açılışlar `lib/pwa.ts`
    (`launchQueue`, `launch_handler: focus-existing`) → `file-actions.ts` `openLaunchedFiles` (zip'ler "Zip'ten aç",
    kaynak dosyalar tek çalışma ortamı; tek dosya ana dosya olur).
- **Ayarlar (`apps/server/src/config.ts`):** Ortam değişkenleri Zod ile başlangıçta doğrulanır. Geliştirmede `.env`
  otomatik yüklenir (`process.loadEnvFile`). Yayında `COOKIE_SECRET` varsayılan bırakılamaz.
- **Veritabanı (`apps/server/src/db/`):** Kysely + `pg`. `migrations/0001_init.ts` 11 tabloyu oluşturur (`users`,
  `languages`, `examples`, `workspaces`, `workspace_files`, `email_codes`, `password_codes`, `sessions`, `ai_usage`,
  `ai_conversations`, `ai_messages`); `0002_daily_activity.ts` kullanım ölçümü, `0003_shares.ts` paylaşım bağlantıları,
  `0004_ui_layout.ts` kullanıcı panel düzeni (`users.ui_layout`) ve `layout_presets` tablosunu, `0005_ai_pinned.ts`
  sohbet sabitleme sütununu (`ai_conversations.pinned`), `0006_ai_general_chats.ts` workspace'siz genel sohbetleri
  (`ai_conversations.user_id`, `workspace_id` NULL, `ai_messages.proposed_workspace`), `0007_notes_kind.ts` dil türünü
  (`languages.kind`: `code` / `notes`), `0008_sql_workspaces.ts` SQL dillerini (`kind = 'sql'`, `languages.sql_dialect`) ve
  `workspace_databases` tablosunu (workspace başına en fazla 2 MB SQLite dosyası, `bytea`),
  `0009_example_databases.ts` örneğin hazır veritabanını (`examples.sample_database`) ekler. Diller veridir
  (`seed/languages.ts` + `seed/examples.json`).
- **Not workspace'i (`kind = 'notes'`, dil 8):** Yalnızca `.txt` notlar; uzantı arayüzde gizlenir ve seçilemez
  (`NOTE_NAME_PATTERN`), ana dosya yoktur ama en az bir not kalır. Çalıştırılmaz (runner ve terminal reddeder),
  Terminal/Grafikler paneli kapanır; AI Chat `run_program` olmadan notları okur ve düzenler.
- **SQL workspace'i (`kind = 'sql'`, diller 9-12: PostgreSQL, MySQL, SQL Server, SQLite lehçeleri):**
  - Motor SQLite'tır; `docker/sql/run.py` (imaj `onlinecompiler-sql`, Python + sqlglot) her komutu sqlglot ile seçilen
    lehçeden SQLite'a çevirir, lehçeye özel komutları (`SHOW TABLES`, `DESCRIBE`, `\dt`, `sp_help`, `.tables`,
    `information_schema`) karşılar ve sonuçları tablo olarak yazar. Prosedürel komutlar (DECLARE, IF, saklı yordam, USE)
    Türkçe hatayla reddedilir; `ATTACH` (dosya) ve sınır PRAGMA'ları `set_authorizer` ile kapalıdır.
  - Çalıştır, editörde açık `.sql` dosyasını çalıştırır (çalıştırma komutunda `{dosya}`). Kalıcı veritabanı
    (`MAX_DATABASE_BYTES` = 2 MB) konteynere exec ile parça parça `/tmp/oc.db` olarak yazılır, değiştiyse sonuçla geri
    döner (WebSocket `database` mesajı).
  - Üyenin veritabanı `workspace_databases`'te (`GET/PUT/DELETE /api/workspaces/:id/database`), misafirinki tarayıcının
    IndexedDB'sinde (`web/src/lib/ide/databases.svelte.ts`) durur; girişte hesaba aktarılır. Dosya menüsünde
    veritabanını indir (.db), yükle (.db) ve sıfırla.
  - Northwind örneği: `web/static/samples/northwind.db` (Microsoft, MIT; `web/scripts/build-northwind.py` üretir). Dört
    lehçenin "Northwind" örneği ve Dosya menüsü bu dosyayı çalışma ortamının veritabanı yapar.
  - Tarih fonksiyonları (`YEAR`, `EXTRACT`, `DATEDIFF`...) `run.py` `_fix_dates` içinde SQLite'ın yerleşik
    fonksiyonlarına çevrilir; Python'da tanıtılan fonksiyonlar görünümlerde çalışmaz.
  - AI Chat'te `run_program` yerine `run_sql` vardır: sorgular veritabanının kopyasında çalışır, değişiklik saklanmaz.
- **Panel düzeni (`apps/web/src/lib/ide/dock/`, `apps/server/src/routes/layout.ts`):** Workspace'ler, Dosyalar, Editör,
  Terminal, AI Chat ve Grafikler ayrı panellerdir; DOM havuzunda bir kez oluşturulup düzendeki yuvalarına taşınırlar.
  Üyenin düzeni ve en fazla 10 kendi düzeni `/api/layout` ile hesapta tutulur, misafir düzenleri girişte aktarılır.
  `< 700 px` ekranlarda kayıtlı düzen korunarak alt sekme çubuğu gösterilir.
- **Kod çalıştırma (`apps/server/src/runner/`):**
  - Bind mount (`-v`) yok: dosyalar `tar-stream` ile konteynere (`putArchive`) kopyalanır, Python matplotlib figürleri
    `/out`'tan `getArchive` ile okunur.
  - Program `/code`'a (4 MB tmpfs) dosya yazabilir; bitince `/code` okunur, `WorkspaceRules` ile süzülür
    (`runner/archive.ts` `readWrittenFiles`) ve terminalde fark kartı olarak "Uygula / Yok say" diye sorulur.
    Kök dosya sistemi salt okunur kalır.
  - Konteyner yalıtımı: `NetworkMode: 'none'`, `ReadonlyRootfs: true` (+ tmpfs `/build`, `/out`, `/tmp`), `CapDrop: ['ALL']`,
    `no-new-privileges`, `User: '10001:10001'`, bellek/CPU/PID sınırı ve sunucuda `RUNNER_RUNTIME=runsc` (gVisor).
  - Konteyner havuzu (`pool.ts`): dil başına `RUNNER_POOL_SIZE` kadar hazır konteyner tutar; her çalıştırma taze bir
    konteyner alır ve bitince siler (yeniden kullanılmaz). Eşzamanlılık semaforu (`semaphore.ts`) + sınırlı çıktı
    okuyucu (`limited-output.ts`).
- **Kimlik ve güvenlik (`apps/server/src/security/`, `src/http/`):**
  - Şifreler `@node-rs/argon2` (argon2id). SQL Server'dan taşınan `pbkdf2-sha256$...` özetleri ilk başarılı girişte
    otomatik argon2id'ye yükseltilir.
  - Oturumlar `sessions` tablosunda SHA-256 özetiyle tutulur, 60 sn bellek önbelleği vardır; şifre sıfırlamada tüm
    oturumlar kapatılır.
  - CSRF: POST/PUT/DELETE isteklerinde `X-OC-Request: 1` + aynı `Origin` zorunlu (`http/csrf.ts`).
  - E-posta doğrulama (6 haneli kod, 15 dk, 5 deneme), şifre sıfırlama (kod → jeton), Google OIDC (`openid-client`,
    yalnızca `sub` eşleştirmesi), Cloudflare Turnstile, hız sınırları (`rate-limiter.ts`).
  - Paylaşım bağlantısı (`services/shares.ts`, `routes/shares.ts`, web `routes/s/[code]`): üye, kaydedilmiş workspace'in
    o anki kopyasını `/s/<10 karakterli kod>` ile paylaşır (workspace başına bir bağlantı; "Güncelle" kodu değiştirmez).
    Herkese açık `GET /api/shares/:code` paylaşanın kimliğini göndermez. "Editörde aç" kopyayı `sessionStorage` ile
    editöre taşır, yeni workspace olur.
  - Kullanım ölçümü (`services/activity.ts`, `src/stats.ts`): `daily_activity` tablosunda kişi ve gün başına tek satır
    (editör açılışı `POST /api/visit`, çalıştırma, AI mesajı). Misafir IP'si yazılmaz, `COOKIE_SECRET` anahtarlı HMAC
    özeti tutulur; `ACTIVITY_RETENTION_DAYS` (180) gün sonra silinir.
  - Periyodik temizlik (`services/cleanup.ts`): 6 saatte bir eski `ai_usage` kayıtlarını (`AI_USAGE_RETENTION_DAYS`),
    boşta süresi dolmuş oturumları ve süresi dolmuş doğrulama/sıfırlama kodlarını siler.
- **AI Chat (`apps/server/src/ai/`, `src/routes/ai.ts`):**
  - Gemini `streamGenerateContent` uç noktasına doğrudan `fetch` ile bağlanır (düşünme özeti ve `thoughtSignature`
    parçaları değiştirilmeden geri gönderilir).
  - Groq ve Cloudflare Workers AI OpenAI uyumlu `/chat/completions` ile (`ai/openai-compatible.ts`). Sohbet içeride Gemini
    biçiminde tutulur ve istemci çevirir; bu yüzden bir turun ortasında sağlayıcı değiştirilebilir. `AI_MODELS`'te
    `groq:` / `cloudflare:` öneki (Cloudflare'de hesap kimliği + jeton gerekir); anahtarı olmayan sağlayıcının modelleri listelenmez. Gemma `thinkingLevel` almaz.
  - Model menüsü (`ModelPicker.svelte`): şirket logosu + seçilemeyen sağlayıcı etiketi; logolar `static/ai-logos`
    (lobehub/lobe-icons, MIT).
  - Araçlar: workspace modunda `write_file`, `delete_file`, `run_program` (SQL'de `run_sql`; sunucudaki geçici kopya üzerinde; kullanıcı "Uygula" deyince
    workspace'e yazılır); karşılama ekranındaki genel (workspace'siz) sohbette yalnızca `create_workspace` (tek tık onay kartı;
    onaylanınca workspace oluşturulur ve sohbet o workspace'e taşınır).
  - Tarayıcıya SSE ile akar (15 sn kalp atışı), koparsa `status` sorgusuna düşer. Token bütçesi (`ai_usage`) ve
    model RPM/TPM/RPD sınırları takip edilir; model dolunca sıradakine geçer.
- **Dağıtım (`deploy/`):** `deploy/install.sh` (Ubuntu 24.04), `deploy/Caddyfile`, `deploy/oc-server.service`,
  `deploy/backup.sh`, `deploy/update-images.sh`, `deploy/export-sqlserver.ps1`.

## Bilinen tuzaklar

- Geliştirme bilgisayarındaki antivirüs (Bitdefender) fork bombası güvenlik testini engelleyebilir; `/code/main.py` için
  `PermissionError` Docker hatası değildir.
- `apps/web` içinde SvelteKit 3 `#lib` (package.json `imports`) kullanır ve `.ts` import'larında uzantı gerekir.
