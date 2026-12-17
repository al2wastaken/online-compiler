# Yük testi raporu

Bu raporda iki ölçüm var:

1. [**Canlı sunucu (17.12.2026)**](#canlı-sunucu-testi-17122026): Node.js sürümü, `compiler.al2.dev`, gVisor.
2. [**Yerel geliştirme makinesi (06.11.2026)**](#yerel-test-06112026-aspnet-sürümü): eski ASP.NET sürümü.

---

# Canlı sunucu testi (17.12.2026)

**Ortam:** `https://compiler.al2.dev` (Cloudflare → Caddy → Fastify), Ubuntu 24.04, VMware sanal makinesi, 6 vCPU,
16 GB RAM (bkz. [bellek notu](#bellek)), Docker + gVisor (`runsc`) · **Script:** [`loadtest.mjs`](loadtest.mjs),
test kendi bilgisayarımızdan internet üzerinden çalıştırıldı.

## Soru

Canlı sunucu kaç eşzamanlı kullanıcıyı kaldırıyor, ve `MAX_CONCURRENT_RUNS` 3'ten 6'ya çıkarılırsa bekleme kısalır mı?

## Kısa cevap

- **Hata yok:** Her iki ayarla da 1, 3, 6, 12, 24 eşzamanlı kullanıcının bütün çalıştırmaları başarılı oldu ve doğru
  çıktıyı verdi (iki testte toplam 92 eşzamanlı çalıştırma, ayrıca taban çizgisi). Cloudflare bağlantıları engellemedi.
- **24 kullanıcıda ortalama 11,4 sn, en uzun 22,5 sn.** Sürenin çoğu sırada geçiyor (ort. 9,1 sn).
- **6 eşzamanlı çalıştırma hızlandırmadı:** Programlar aynı anda çalışınca her biri yavaşladı (24 kullanıcıda C# ve
  Java derlemesi ~2 kat) ve kuyrukta kazanılan süreyi geri yedi. 12 kullanıcıda ortalama 3,6 sn'den 5,2 sn'ye çıktı.
  Ayar **3'te bırakıldı**.
- **RAM sorun değil:** 24 kullanıcı yaklaşık 0,4–0,5 GB ek bellek harcadı.

## Yöntem

- Yöntem ve programlar yerel testle aynı (aşağıya bakın); sanal kullanıcılar `wss://compiler.al2.dev/ws/terminal`'e
  bağlanır. Bu yüzden süreler internet ve Cloudflare gecikmesini de içerir (tek kullanıcıda kuyruk ~0,9 sn görünmesinin
  sebebi bağlantı kurulumudur, gerçek bekleme değil).
- Tüm sanal kullanıcılar aynı IP'den geldiği için test süresince `/etc/onlinecompiler/secrets.env` içinde
  `RATE_LIMIT_PER_MINUTE=1000` ve `MAX_SESSIONS_PER_CLIENT=50` yapıldı, test bitince eski değerlere (10 ve 1) dönüldü.
- Diğer ayarlar canlının varsayılanlarıydı: `RUN_CPUS=0.5`, `RUN_MEMORY_MB=256`, `COMPILE_MEMORY_MB=512`,
  `QUEUE_WAIT_SECONDS=20`, `RUNNER_POOL_SIZE=1`.
- Test sırasında sunucuda 3 sn'de bir `uptime`, `free -m` ve çalışan konteyner sayısı kaydedildi.

## Sonuç 1: Tek kullanıcı (taban çizgisi)

`MAX_CONCURRENT_RUNS=3`, iki ölçümün ortalaması (ms):

| Dil | Derleme | Çalışma | Toplam (kullanıcının gördüğü) |
|---|---:|---:|---:|
| Python 3.12 | – | 179 | 1160 |
| C (gcc) | 246 | 47 | 1382 |
| C++ (g++) | 1261 | 35 | 2304 |
| Java 25 | 3229 | 130 | 4396 |
| C# (.NET 10) | 3097 | 267 | 4387 |
| JavaScript (Node 24) | – | 242 | 1275 |

Java ve C# derlemesi yerel testten ~1,5 sn daha uzun: canlıda gVisor kullanılıyor ve CPU daha zayıf.

## Sonuç 2: Eşzamanlı kullanıcılar — `MAX_CONCURRENT_RUNS` 3 ve 6

| Eşzamanlı kullanıcı | Sıraya giren (3 / 6) | Ort. kuyruk (3 / 6) | Ort. toplam (3 / 6) | En uzun toplam (3 / 6) |
|---:|---:|---:|---:|---:|
| 1 | 0 / 0 | 0,9 / 0,9 sn | 1,2 / 1,3 sn | 1,2 / 1,3 sn |
| 3 | 0 / 0 | 1,0 / 1,1 sn | 1,7 / 1,7 sn | 2,4 / 2,3 sn |
| 6 | 3 / 0 | 1,4 / 1,0 sn | 2,7 / 2,7 sn | 4,2 / 4,4 sn |
| 12 | 9 / 6 | 2,2 / 2,6 sn | **3,6** / 5,2 sn | 8,2 / 9,0 sn |
| 24 | 21 / 18 | 9,1 / 7,5 sn | **11,4** / 12,2 sn | 22,5 / 23,0 sn |

24 kullanıcıda ortalama **derleme** ve **çalışma** süresi (ms):

| Dil | Derleme (3 / 6) | Çalışma (3 / 6) |
|---|---:|---:|
| Python 3.12 | – | 385 / 1096 |
| C (gcc) | 340 / 903 | 108 / 157 |
| C++ (g++) | 2124 / 3402 | 111 / 191 |
| Java 25 | 3630 / 8434 | 421 / 625 |
| C# (.NET 10) | 5065 / 9394 | 519 / 983 |
| JavaScript (Node 24) | – | 383 / 638 |

**Yorum:** 6 eşzamanlı çalıştırmada sıraya giren azaldı ama her program yaklaşık 2 kat yavaşladı. Sonuçta sunucu birim
zamanda aynı işi çıkarıyor (24 kullanıcılık tur 22,5 sn'ye karşı 23,0 sn sürdü). 1 dakikalık load average en fazla 2,65
göründü, ancak bu ortalama kısa yük patlamalarını göstermiyor. Muhtemel sebepler gVisor'ın ek yükü, havuzun her
çalıştırmadan sonra yeni konteyner açması ve VPS'te paylaşılan CPU'dur (steal time); bunlar ayrıca ölçülmedi.
Yerel testteki "6-8'e güvenle çıkılabilir" önerisi bu sunucu için geçerli değil.

En uzun kuyruk beklemesi 24 kullanıcıda 20,45 sn oldu; `QUEUE_WAIT_SECONDS=20` sınırına çok yakın. Yani **yaklaşık 25
eşzamanlı kullanıcıdan sonra** bazı kullanıcılar "Sunucu şu anda çok meşgul" hatası almaya başlar.

## Sonuç 3: Bellek

- Boşta ~4,7–4,8 GB boş bellek vardı; test sırasında en düşük 4,45 GB (`MAX_CONCURRENT_RUNS=3`) ve 4,32 GB (6) ölçüldü.
  Aynı anda en fazla 8 (3 ile) ve 11 (6 ile) konteyner vardı (havuzda bekleyenler dahil).
- Sırada bekleyen kullanıcı yalnızca bir WebSocket bağlantısı tutar, neredeyse bellek harcamaz. Üst sınır konteyner
  sınırlarından gelir: derlemede 512 MB, çalışmada 256 MB.
- <a id="bellek"></a>**Not:** `free` 16 GB'ın ~11 GB'ını "kullanılıyor" gösterir ama tüm süreçler yalnızca ~0,8 GB kullanıyor.
  Farkı VMware'in balloon sürücüsü (`vmw_balloon`) tutuyor: ölçüm anında ~10,2 GB (2.661.376 sayfa × 4 KB) hipervizöre
  geri verilmişti. Pratikte kullanılabilir bellek ~4,7 GB; sağlayıcıyla garantili RAM/CPU konuşulmalı.

---

# Yerel test (06.11.2026, ASP.NET sürümü)

**Tarih:** 06.11.2026 · **Ortam:** Windows 11, 12 mantıksal CPU, 32 GB RAM; Docker Desktop (WSL2) 12 CPU / 16 GB;
IIS Express (`http://localhost:8090`) · **Script:** [`loadtest.mjs`](loadtest.mjs)

## Soru

Birden fazla giriş yapmamış kullanıcı aynı anda Python ve diğer dillerde kod çalıştırınca **derleme süresi uzuyor mu?**

## Kısa cevap

- **Derleme süresi pek uzamıyor:** 24 eşzamanlı kullanıcıda bir çalıştırmanın derlemesi tek kullanıcıya göre %15-30,
  çalışması %10-30 uzuyor. Çünkü aynı anda en fazla 3 konteyner çalışıyor ve makine hiç tam yüklenmiyor.
- **Asıl bekleme sırada geçiyor:** 3'ten fazla kullanıcıda istekler sıraya giriyor; 24 kullanıcıda ortalama toplam süre
  9 sn, en uzunu yaklaşık 19 sn.
- **Test sırasında bir hata bulundu ve düzeltildi:** yük altında bazı çalıştırmaların çıktısı kayboluyordu
  (96 çalıştırmadan 4'ü). Neden thread pool tükenmesiydi; düzeltmeden sonra 118 çalıştırmanın hepsi doğru çıktı verdi
  ve bekleme süreleri de kısaldı.

## Yöntem

- Her sanal kullanıcı, tarayıcının yaptığı gibi `Terminal.ashx`'e WebSocket ile bağlanır ve çerezsiz (giriş yapmadan)
  bir program çalıştırır. Diller kullanıcılara sırayla dağıtılır: Python, C, C++, Java, C#, JavaScript.
- Her dilde aynı iş yapılır: 0-30000 arasındaki asal sayıları saymak. Beklenen çıktı (`asal sayisi: 3245`) da kontrol edilir.
- Önce **taban çizgisi** (her dil tek başına, sırayla), sonra **1, 3, 6, 12, 24** kullanıcı aynı anda "Çalıştır"a basar.
  Düzeltmeden sonra 24 kullanıcılı tur 4 kez tekrarlandı (96 çalıştırma).
- Ölçülen süreler: **kuyruk** (konteyner yeri bulunana kadar), **derleme** ve **çalışma** (sunucunun ölçtüğü,
  konteynerin açılışı dahil), **toplam** (kullanıcının sonucu görmesine kadar).
- Tüm sanal kullanıcılar aynı IP'den geldiği için test süresince `RateLimitPerMinute` geçici olarak yükseltildi, sonra
  eski değerine (10) döndürüldü. Diğer ayarlar sitenin varsayılanlarıydı: **aynı anda en fazla 3 konteyner**
  (`MaxConcurrentRuns`), sırada en fazla 20 sn bekleme, konteyner başına 0,5 CPU.

## Sonuç 1: Derleme ve çalışma süresi çok az uzuyor

Düzeltmeden sonraki ölçüm. Ortalama **derleme** süresi (ms):

| Dil | Tek kullanıcı | 6 kullanıcı | 12 kullanıcı | 24 kullanıcı | 24'te değişim |
|---|---:|---:|---:|---:|---:|
| C (gcc) | 580 | 669 | 810 | 757 | +%30 |
| C++ (g++) | 1489 | 1406 | 2136 | 1749 | +%17 |
| Java 25 | 2414 | 2796 | 3004 | 3050 | +%26 |
| C# (.NET 10) | 1654 | 1917 | 2208 | 2164 | +%31 |

Ortalama **çalışma** süresi (ms, konteynerin açılışı dahil):

| Dil | Tek kullanıcı | 24 kullanıcı |
|---|---:|---:|
| Python 3.12 | 590 | 768 |
| C (gcc) | 546 | 659 |
| C++ (g++) | 704 | 700 |
| Java 25 | 732 | 773 |
| C# (.NET 10) | 548 | 777 |
| JavaScript (Node 24) | 508 | 668 |

**Yorum:** Aynı anda en fazla 3 konteyner çalıştığı için 12 CPU'lu makine hiçbir zaman tam yüklenmiyor (3 × 0,5 CPU).
Kalan küçük artış Docker'ın aynı anda daha çok konteyner açıp kapatmasından geliyor. Tek kullanıcıdaki ölçümler de turdan
tura ±%15 oynuyor (ör. C++ derlemesi farklı turlarda 1302, 1489 ve 1708 ms ölçüldü), bu yüzden küçük farklar gürültüdür.

## Sonuç 2: Asıl bekleme sırada geçiyor

| Eşzamanlı kullanıcı | Sıraya giren | Ort. kuyruk | En uzun kuyruk | Ort. toplam süre | En uzun toplam süre |
|---:|---:|---:|---:|---:|---:|
| 1 | 0 | 0,01 sn | 0,01 sn | 0,7 sn | 0,7 sn |
| 3 | 0 | 0,02 sn | 0,02 sn | 1,8 sn | 2,8 sn |
| 6 | 3 / 6 | 1,0 sn | 3,9 sn | 3,1 sn | 4,8 sn |
| 12 | 9 / 12 | 2,9 sn | 5,7 sn | 5,0 sn | 8,7 sn |
| 24 | 84 / 96 | 7,0 sn | 15,6 sn | 9,1 sn | 18,7 sn |

**Yorum:** 3 kullanıcıdan sonra istekler sıraya giriyor ve toplam süre kullanıcı sayısıyla neredeyse doğrusal artıyor.
Sırada bekleme sınırı 20 sn olduğu için yaklaşık **30 eşzamanlı kullanıcıdan sonra** bazı kullanıcılar "Sunucu şu anda
çok meşgul" hatası alır. Bu bilinçli bir tasarım: sunucuyu korumak için kapasite sınırlanmış, fazlası sıraya alınmış.
Kapasite `MaxConcurrentRuns` ayarıyla artırılabilir (bu makinede 12 CPU olduğu için 6-8'e kadar güvenle çıkılabilir).

## Sonuç 3: Bulunan ve düzeltilen hata — yük altında çıktı kaybı

**Belirti (düzeltmeden önce):** 12 ve 24 kullanıcılı 5 turun 3'ünde bir çalıştırmanın çıktısı kayboldu (96'dan 4'ü).
Program "Başarılı" bitiyor ve 0,7 sn sürüyordu, ama terminale hiçbir şey yazılmıyor ve sonuç tam 5 sn geç geliyordu.

**Neden — thread pool tükenmesi:** Her terminal oturumu, çalıştığı süre boyunca birkaç iş parçacığını bloklayarak tutuyordu
(çalıştırma görevi, gönderme döngüsü, girdi pompası, iki çıktı okuyucusu); sırada bekleyenler de birer iş parçacığı tutuyordu.
Bunların hepsi .NET'in thread pool'undan alınıyordu. Pool başlangıçta CPU sayısı kadar (12) iş parçacığı tutar ve yenilerini
saniyede yalnızca 1-2 tane ekler. 24 kullanıcıda çıktı okuyucusu zamanında başlayamıyor, `CodeRunner` okuyucuyu 5 sn bekleyip
(`Task.WaitAll(..., 5000)`) boş çıktıyla devam ediyordu.

**Düzeltme:**
- `CodeRunner`: çıktı okuyucuları, girdi pompası ve stdin yazıcısı thread pool yerine kendi iş parçacıklarında çalışıyor
  (`TaskCreationOptions.LongRunning`); okuma `ReadAsync` yerine düz `Read` ile yapılıyor (borular zaten senkron açılıyor).
- `TerminalSession`: programı çalıştıran görev ve gönderme döngüsü de kendi iş parçacıklarında.
- `Global.asax`: uzun süren istekler (ör. yapay zekâ cevabı) için thread pool'un alt sınırı 50'ye yükseltildi.

**Doğrulama:**

| | Düzeltmeden önce | Düzeltmeden sonra |
|---|---:|---:|
| Yüksek yükte çıktısı kaybolan çalıştırma (12-24 kullanıcı) | 4 / 96 | **0 / 108** |
| 12 kullanıcı: ort. / en uzun toplam süre | 11,7 / 17,8 sn | **5,0 / 8,7 sn** |
| 24 kullanıcı: ort. / en uzun toplam süre | 13,8 / 24,0 sn | **9,1 / 18,7 sn** |
| 24 kullanıcı: ort. kuyruk | 11,2 sn | **7,0 sn** |

Bekleme süreleri de kısaldı: tükenen pool, biten bir işin yerine sıradakinin başlamasını da geciktiriyordu.
Güvenlik ve terminal test paketi (43 test) düzeltmeden sonra da aynı sonucu verdi: 42 başarılı, 0 başarısız,
1 antivirüs tarafından engellendi (bilinen fork bombası durumu).

**Not:** Düzeltmeden önceki ilk turda bir kez C++ programının çalışması 30,5 sn sürdü; sonraki hiçbir turda tekrarlanmadı.
Tek seferlik bir Docker gecikmesi olarak değerlendirildi.

---

# Çalıştırma

Tüm istekler aynı IP'den geldiği için test süresince `RATE_LIMIT_PER_MINUTE` ve `MAX_SESSIONS_PER_CLIENT` geçici olarak
yükseltilmelidir: geliştirmede `apps/server/.env`, sunucuda `/etc/onlinecompiler/secrets.env` (ardından
`sudo systemctl restart oc-server`; yeniden başlatma açık terminal oturumlarını koparır). Test bitince eski değerlere dönün.

```powershell
# Yerel (Vite, /ws -> 8090)
node tests/load-test/loadtest.mjs http://localhost:5173 1,3,6,12,24 sonuc.json

# Canlı
node tests/load-test/loadtest.mjs https://compiler.al2.dev 1,3,6,12,24 canli-sonuc.json
```

Node.js 22 veya üstü gerekir (yerleşik WebSocket). Test, sunucunun istediği `Origin` başlığını kendisi ekler
(tarayıcılar bu başlığı her zaman gönderir; siteler arası WebSocket ele geçirmesine karşı kontrol edilir).
