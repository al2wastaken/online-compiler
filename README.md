<div align="center">

# Online Compiler

**Tarayıcıda kod yaz, çalıştır, yapay zekâyla geliştir.**<br>
Kurulum ve hesap gerekmez; her program kendi yalıtılmış konteynerinde çalışır.

[**compiler.al2.dev →**](https://compiler.al2.dev)

<p>
  <img alt="Python 3.12" src="https://img.shields.io/badge/Python_3.12-3776AB?style=flat-square&amp;logo=python&amp;logoColor=white">
  <img alt="C17" src="https://img.shields.io/badge/C17-5C6BC0?style=flat-square&amp;logo=c&amp;logoColor=white">
  <img alt="C++20" src="https://img.shields.io/badge/C%2B%2B20-00599C?style=flat-square&amp;logo=cplusplus&amp;logoColor=white">
  <img alt="Java 25" src="https://img.shields.io/badge/Java_25-E76F00?style=flat-square&amp;logo=openjdk&amp;logoColor=white">
  <img alt="C# · .NET 10" src="https://img.shields.io/badge/C%23_%C2%B7_.NET_10-512BD4?style=flat-square&amp;logo=dotnet&amp;logoColor=white">
  <img alt="JavaScript · Node 24" src="https://img.shields.io/badge/JavaScript_%C2%B7_Node_24-5FA04E?style=flat-square&amp;logo=nodedotjs&amp;logoColor=white">
  <img alt="Rust 2024" src="https://img.shields.io/badge/Rust_2024-B7410E?style=flat-square&amp;logo=rust&amp;logoColor=white">
  <img alt="SQL · 4 lehçe" src="https://img.shields.io/badge/SQL_%C2%B7_4_leh%C3%A7e-003B57?style=flat-square&amp;logo=sqlite&amp;logoColor=white">
</p>

<img alt="Python kodu, terminal çıktısı ve grafik paneli" src="docs/img/run_result.jpg" width="900">

</div>

## İçindekiler

[Özellikler](#özellikler) · [Diller](#diller-ve-hazır-kütüphaneler) · [Teknolojiler](#teknolojiler) ·
[Nasıl çalışır](#nasıl-çalışır) · [Güvenlik](#güvenlik) · [Yerel geliştirme](#yerel-geliştirme) · [Testler](#testler) ·
[Yayınlama](#yayınlama) · [Lisans](#lisans)

## Özellikler

**Editör**
- Sözdizimi renklendirme, canlı hata kontrolü ve proje dosyalarından otomatik tamamlama
- Klasörlü dosya ağacı, sürükle bırak yükleme, hızlı dosya açma (`Ctrl+P`)
- Taşınabilen, bölünebilen ve sekme yapılabilen paneller; 11 tema; telefona uygun görünüm
- Chrome ve Edge'de "Uygulamayı yükle" ile bilgisayara veya telefona kurulur: kendi penceresi ve temayla aynı renkte
  başlık çubuğu, görev çubuğunda dil kısayolları; Windows'ta `.py`, `.cpp`, `.zip` gibi dosyalar "Birlikte aç" ile
  açılır

**Çalıştırma**
- `input()`, `scanf()` ve `Scanner` ile canlı etkileşim kurulan terminal
- Matplotlib grafiklerini gösteren ayrı panel
- Programın yazdığı dosyaları fark olarak gösterip onayla kaydetme

**SQL**
- PostgreSQL, MySQL, SQL Server ve SQLite sözdizimi; her çalışma ortamında kalıcı veritabanı
- Hazır Northwind örneği; `.db` dosyası indirme ve yükleme

**AI Chat**
- Kodu okur, değiştirir, konteynerde dener ve sonucu görür; değişiklikler ancak sen "Uygula" deyince kaydedilir
- SQL sorgularını veritabanının geçici bir kopyasında dener
- Ana sayfadaki sohbetten tek onayla yeni çalışma ortamı açar

**Dosyalar ve hesap**
- Zip olarak indirme, zip'ten açma ve tümünü yedekleme; zip'e `requirements.txt`, `pom.xml`, `Cargo.toml` gibi proje
  dosyaları da eklenir
- Misafirin çalışmaları tarayıcıda durur, giriş yapınca hesaba taşınır
- Üyeler çalışma ortamını salt okunur bir bağlantıyla paylaşır

| Ana sayfa | SQL ve Northwind |
|:---:|:---:|
| <img alt="Ana sayfa: AI sohbeti, hızlı başlangıç ve son çalışma ortamları" src="docs/img/home.jpg"> | <img alt="SQL sorguları ve sonuç tabloları" src="docs/img/sql_northwind.jpg"> |

## Diller ve hazır kütüphaneler

Konteynerlerin internet erişimi olmadığından paket kurulamaz; sık kullanılan kütüphaneler hazır gelir.

| Dil | Hazır kütüphaneler |
|---|---|
| **Python 3.12** | NumPy, SciPy, pandas, Matplotlib, seaborn, scikit-learn, SymPy, statsmodels, Pillow, openpyxl, NetworkX, Rich, Beautiful Soup |
| **C** (gcc, C17) | Standart kütüphane |
| **C++** (g++, C++20) | nlohmann/json, {fmt} |
| **Java 25** | Gson, Jackson, Guava, Apache Commons (Lang3, Math3, IO), JUnit 6 |
| **C#** (.NET 10) | Newtonsoft.Json, MathNet.Numerics |
| **JavaScript** (Node 24) | lodash, dayjs, mathjs |
| **Rust** (2024) | rand, serde, serde_json, regex, itertools |
| **SQL** | Motor SQLite'tır; sorgular seçilen lehçeden çevrilir |
| **Not** | Çalıştırılmayan düz metin (`.txt`) |

<details>
<summary><b>SQL'de neler desteklenir?</b></summary>

- **Sözdizimi:** `SERIAL`, `AUTO_INCREMENT`, `IDENTITY`, `TOP`, `::`, `ILIKE`, `N'...'`
- **Tarih:** `YEAR`, `EXTRACT`, `DATEPART`, `DATE_TRUNC`, `DATEDIFF`, `EOMONTH`
- **Listeleme:** `SHOW TABLES`, `DESCRIBE`, `\dt`, `sp_help`, `.tables`, `information_schema`
- **Desteklenmeyen:** değişken (`DECLARE`), `IF` / `WHILE`, saklı yordam, `USE`

</details>

<details>
<summary><b>Sınırlar</b></summary>

| Sınır | Varsayılan |
|---|---|
| Çalışma ortamı | üye başına 50 |
| Çalışma ortamı içeriği | 20 dosya, toplam 100 KB, en fazla 3 düzey klasör |
| SQL veritabanı | 2 MB |
| Etkileşimli çalışma süresi | 60 sn |
| Derleme süresi | 30 sn |
| Çalışırken bellek / işlemci | 256 MB / 0,5 çekirdek |

Süre, bellek ve işlemci sınırları ortam değişkenleriyle değiştirilir (`apps/server/src/config.ts`).

</details>

## Teknolojiler

| Katman | Araçlar |
|---|---|
| **Arayüz** | <img alt="Svelte 5" src="https://img.shields.io/badge/Svelte_5-FF3E00?style=flat-square&amp;logo=svelte&amp;logoColor=white"> <img alt="SvelteKit 3" src="https://img.shields.io/badge/SvelteKit_3-FF3E00?style=flat-square&amp;logo=svelte&amp;logoColor=white"> <img alt="TypeScript 6" src="https://img.shields.io/badge/TypeScript_6-3178C6?style=flat-square&amp;logo=typescript&amp;logoColor=white"> <img alt="CodeMirror 6" src="https://img.shields.io/badge/CodeMirror_6-D30707?style=flat-square&amp;logo=codemirror&amp;logoColor=white"> <img alt="Vite 8" src="https://img.shields.io/badge/Vite_8-646CFF?style=flat-square&amp;logo=vite&amp;logoColor=white"> |
| **Sunucu** | <img alt="Node.js 24" src="https://img.shields.io/badge/Node.js_24-5FA04E?style=flat-square&amp;logo=nodedotjs&amp;logoColor=white"> <img alt="Fastify 5" src="https://img.shields.io/badge/Fastify_5-000000?style=flat-square&amp;logo=fastify&amp;logoColor=white"> <img alt="Zod 4" src="https://img.shields.io/badge/Zod_4-3E67B1?style=flat-square&amp;logo=zod&amp;logoColor=white"> <img alt="WebSocket" src="https://img.shields.io/badge/WebSocket-444444?style=flat-square"> |
| **Veri** | <img alt="PostgreSQL 17" src="https://img.shields.io/badge/PostgreSQL_17-4169E1?style=flat-square&amp;logo=postgresql&amp;logoColor=white"> <img alt="Kysely" src="https://img.shields.io/badge/Kysely-6E56CF?style=flat-square"> <img alt="SQLite" src="https://img.shields.io/badge/SQLite-003B57?style=flat-square&amp;logo=sqlite&amp;logoColor=white"> <img alt="sqlglot" src="https://img.shields.io/badge/sqlglot-5A5A5A?style=flat-square"> |
| **Kod çalıştırma** | <img alt="Docker Engine" src="https://img.shields.io/badge/Docker_Engine-2496ED?style=flat-square&amp;logo=docker&amp;logoColor=white"> <img alt="gVisor (runsc)" src="https://img.shields.io/badge/gVisor_%28runsc%29-4285F4?style=flat-square"> |
| **Yapay zekâ** | <img alt="Gemini" src="https://img.shields.io/badge/Gemini-8E75B2?style=flat-square&amp;logo=googlegemini&amp;logoColor=white"> <img alt="Groq" src="https://img.shields.io/badge/Groq-F55036?style=flat-square"> <img alt="Workers AI" src="https://img.shields.io/badge/Workers_AI-F38020?style=flat-square&amp;logo=cloudflare&amp;logoColor=white"> |
| **Yayın** | <img alt="Ubuntu 24.04" src="https://img.shields.io/badge/Ubuntu_24.04-E95420?style=flat-square&amp;logo=ubuntu&amp;logoColor=white"> <img alt="Caddy" src="https://img.shields.io/badge/Caddy-1F88C0?style=flat-square&amp;logo=caddy&amp;logoColor=white"> <img alt="systemd" src="https://img.shields.io/badge/systemd-30D475?style=flat-square"> <img alt="Cloudflare" src="https://img.shields.io/badge/Cloudflare-F38020?style=flat-square&amp;logo=cloudflare&amp;logoColor=white"> |
| **Geliştirme** | <img alt="pnpm" src="https://img.shields.io/badge/pnpm-F69220?style=flat-square&amp;logo=pnpm&amp;logoColor=white"> <img alt="Vitest 5" src="https://img.shields.io/badge/Vitest_5-6E9F18?style=flat-square&amp;logo=vitest&amp;logoColor=white"> <img alt="ESLint 10" src="https://img.shields.io/badge/ESLint_10-4B32C3?style=flat-square&amp;logo=eslint&amp;logoColor=white"> <img alt="Prettier 3" src="https://img.shields.io/badge/Prettier_3-F7B93E?style=flat-square&amp;logo=prettier&amp;logoColor=black"> |

## Nasıl çalışır

```mermaid
flowchart LR
  T["Tarayıcı<br>SvelteKit SPA"] -->|HTTPS| C["Cloudflare + Caddy"]
  C -->|"statik dosyalar"| W["Arayüz derlemesi"]
  C -->|"/api · /ws"| F["Fastify"]
  F --> P[("PostgreSQL")]
  F --> D["Konteyner havuzu<br>Docker + gVisor"]
  F --> A["Gemini · Groq · Workers AI"]
```

1. **Çalıştır**'a basılınca dosyalar WebSocket ile sunucuya gider.
2. Sunucu havuzdan o dile ait kullanılmamış bir konteyner alır ve dosyaları içine kopyalar.
3. Program derlenip çalışır; çıktı ve girdi terminale anlık akar.
4. Grafikler, yazılan dosyalar ve SQL veritabanı geri okunur, konteyner silinir.

```text
apps/server        Fastify API, WebSocket terminali, konteyner yönetimi, AI Chat, migration ve örnekler
apps/web           SvelteKit arayüzü; dil tanıtım sayfaları derlemede HTML olarak üretilir
packages/shared    Sunucu ve tarayıcının ortak kuralları: dosya sınırları, temalar, panel düzeni
docker             Dil imajları ve derleme betikleri
deploy             Ubuntu kurulumu, Caddy, systemd, yedekleme
tests/load-test    Eşzamanlı kullanım için yük testi
```

## Güvenlik

- **Yalıtım:** Konteynerde ağ yoktur, kök dosya sistemi salt okunurdur, Linux yetkileri kapalıdır ve program ayrıcalıksız
  kullanıcıyla çalışır. Sunucuda ayrıca gVisor kullanılır.
- **Tek kullanım:** Her çalıştırma yeni bir konteyner alır. Ana makineyle klasör paylaşılmaz, dosyalar kopyalanır.
- **Sınırlar:** Süre, bellek, işlemci, süreç sayısı, çıktı boyutu ve dakikadaki istek sayısı sınırlıdır.
- **Hesaplar:** Argon2id şifre özeti, e-posta doğrulama, Google ile giriş (OIDC + PKCE), Turnstile ve CSRF koruması vardır.
- **Gizlilik:** AI kullanım kayıtları 90, kullanım ölçümü 180 gün sonra silinir (varsayılan). Ölçümde misafirin IP adresi
  yerine anahtarlı özeti tutulur.

## Yerel geliştirme

**Gerekenler:** Node.js 24+, pnpm (`corepack enable`) ve Docker.

```bash
pnpm install
docker compose -f docker-compose.dev.yml up -d     # PostgreSQL, 127.0.0.1:5433
bash docker/build-images.sh                        # dil imajları; ilk seferde uzun sürer
```

Windows'ta imajlar için:

```powershell
powershell -ExecutionPolicy Bypass -File docker\build-images.ps1
```

Ardından iki ayrı terminalde:

```bash
pnpm dev:server    # http://127.0.0.1:8090
pnpm dev:web       # http://localhost:5173
```

Veritabanı tabloları ve örnekler sunucu açılırken kurulur. Tek bir dil imajı yeterliyse `--only python` (Windows'ta
`-Only python`) kullanın.

**Ayarlar:** Çekirdek özellikler ayar gerektirmez. Diğerleri için `apps/server/.env.example` dosyasını
`apps/server/.env` olarak kopyalayıp doldurun:

| Özellik | Değişkenler |
|---|---|
| AI Chat (biri yeterli) | `GEMINI_API_KEY` · `GROQ_API_KEY` · `CLOUDFLARE_ACCOUNT_ID` + `CLOUDFLARE_API_TOKEN` |
| Google ile giriş | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` |
| E-posta gönderimi | `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` |
| Bot koruması | `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET` |

SMTP ayarlı değilse doğrulama kodları sunucu günlüğüne yazılır.

> **Windows:** `pnpm` PATH'te değilse `corepack pnpm --filter @oc/server dev` gibi paket adıyla çalıştırın; kök komutlar
> kendi içinde `pnpm` çağırdığı için hata verir.

<details>
<summary><b>Yeni dil eklemek</b></summary>

1. `docker/<dil>/Dockerfile` dosyasını yazın ve imajı `build-images.sh` ile `build-images.ps1` listelerine ekleyin.
2. Dili ve komutlarını `apps/server/src/db/seed/languages.ts`, örneklerini `examples.json` dosyasına ekleyin.
3. Güvenlik testlerini çalıştırın; tüm örnekler gerçek konteynerde denenir.

</details>

## Testler

```bash
pnpm typecheck && pnpm lint
pnpm test                                 # birim ve API testleri (PostgreSQL açık olmalı)
pnpm --filter @oc/server test:security    # gerçek konteynerlerle yalıtım ve örnek testleri (imajlar gerekir)
```

## Yayınlama

`deploy/install.sh`, boş bir Ubuntu 24.04 sunucusuna Docker, gVisor, PostgreSQL, Node.js ve Caddy'yi kurup siteyi yayınlar;
güncellemede yeniden çalıştırılır. Cloudflare ayarları, yedekleme ve eski sürümden veri taşıma: **[DEPLOY.md](DEPLOY.md)**.

## Lisans

Copyright © 2026 Altuğ Şimşek. Kod [PolyForm Noncommercial 1.0.0](LICENSE.md) lisanslıdır: kişisel, eğitim ve ticari
olmayan amaçlarla kullanabilir, değiştirebilir ve paylaşabilirsiniz. Ticari kullanım için izin gerekir. Bu lisans, deponun
geçmişindeki önceki sürümler için de geçerlidir. Üçüncü taraf içerikler ve kütüphaneler kendi lisanslarına tabidir.

## Üçüncü taraf içerikler

- **Northwind** verisi: Microsoft [sql-server-samples](https://github.com/microsoft/sql-server-samples), MIT
  ([lisans](apps/web/static/samples/LICENSE.txt))
- **Model logoları:** [lobehub/lobe-icons](https://github.com/lobehub/lobe-icons), MIT
- **Dil logoları** (uygulama kısayolları): [Devicon](https://github.com/devicons/devicon), MIT
  ([lisans](apps/web/static/shortcuts/LICENSE.md))
