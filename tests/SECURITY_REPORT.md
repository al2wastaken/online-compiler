# Güvenlik ve Uç Durum Test Raporu

Bu dosya `tests/OnlineCompiler.SecurityTests` programı tarafından otomatik üretilir.

- **Tarih:** 06.11.2026 20:08
- **Docker:** 29.9.2 (linux/amd64)
- **Sınırlar:** bellek 256m (derleme 512m), CPU 0.5, en fazla 64 süreç, zaman aşımı 10 sn (derleme 30 sn), çıktı 64 KB, dosya boyutu 16 MB, ağ yok, salt okunur kök, root değil
- **Sonuç:** 43 test, 42 başarılı, 0 başarısız, 1 antivirüs tarafından engellendi

| # | Kategori | Test | Dil | Beklenen | Gözlenen | Süre (ms) | Sonuç |
|---|---|---|---|---|---|---:|---|
| 1 | Sonsuz döngü | while True (Python) | Python 3.12 | Süre dolunca docker kill ile durdurulur (137), ZamanAsimi=true | çıkış=137, zaman aşımı | 10731 | ✅ BAŞARILI |
| 2 | Sonsuz döngü | for(;;) (C) | C (gcc) | Süre dolunca durdurulur (137) | çıkış=137, zaman aşımı | 11241 | ✅ BAŞARILI |
| 3 | Bellek bombası | Sınırsız liste (Python) | Python 3.12 | 256 MB sınırında öldürülür (137) veya MemoryError | çıkış=137, bellek sınırı | 1070 | ✅ BAŞARILI |
| 4 | Bellek bombası | Sınırsız dizi (Java) | Java 25 | OutOfMemoryError (-Xmx160m) veya 137 | çıkış=1, "at Main.main(Main.java:6)" | 3881 | ✅ BAŞARILI |
| 5 | Bellek bombası | Sınırsız dizi (JavaScript) | JavaScript (Node 24) | Node 'heap out of memory' (134) veya 137 | çıkış=134, "timeout: the monitored command dumped core" | 5646 | ✅ BAŞARILI |
| 6 | Fork bombası | os.fork() döngüsü (Python) | Python 3.12 | --pids-limit 64: fork 'Resource temporarily unavailable' ile reddedilir | çıkış=1, "PermissionError: [Errno 13] Permission denied: '/code/main.py'" — Kod dosyası antivirüs tarafından engellendi; kod çalıştırılamadı | 4158 | ⚠️ ANTİVİRÜS ENGELLEDİ |
| 7 | Fork bombası | fork() döngüsü (C) | C (gcc) | --pids-limit 64: fork reddedilir | çıkış=0, "fork engellendi: Resource temporarily unavailable" | 3976 | ✅ BAŞARILI |
| 8 | Ağ erişimi | TCP bağlantısı 1.1.1.1:80 (Python) | Python 3.12 | --network none: bağlantı kurulamaz | çıkış=1, "OSError: [Errno 101] Network is unreachable" | 708 | ✅ BAŞARILI |
| 9 | Ağ erişimi | DNS çözümleme (Python) | Python 3.12 | İsim çözümlenemez | çıkış=1, "socket.gaierror: [Errno -3] Temporary failure in name resolution" | 680 | ✅ BAŞARILI |
| 10 | Ağ erişimi | HTTP isteği (JavaScript) | JavaScript (Node 24) | İstek başarısız olur | çıkış=1, "ag yok: EAI_AGAIN" | 769 | ✅ BAŞARILI |
| 11 | Dosya yazma | /etc içine yazma (Python) | Python 3.12 | --read-only: 'Read-only file system' | çıkış=1, "OSError: [Errno 30] Read-only file system: '/etc/hack.txt'" | 669 | ✅ BAŞARILI |
| 12 | Dosya yazma | /code içine yazma (Python) | Python 3.12 | Kod klasörü salt okunur | çıkış=1, "OSError: [Errno 30] Read-only file system: '/code/hack.txt'" | 663 | ✅ BAŞARILI |
| 13 | Dosya yazma | /usr/bin içine yazma (C) | C (gcc) | Salt okunur kök dosya sistemi | çıkış=1, "yazilamadi: Read-only file system" | 1347 | ✅ BAŞARILI |
| 14 | Dosya yazma | /tmp'yi doldurma (Python) | Python 3.12 | Dosya boyutu (16 MB) veya tmpfs (64 MB) sınırı | çıkış=1, "OSError: [Errno 27] File too large" | 746 | ✅ BAŞARILI |
| 15 | Yetki | Kullanıcı kimliği (Python) | Python 3.12 | Root değil: 10001 10001 | çıkış=0, "10001 10001" | 668 | ✅ BAŞARILI |
| 16 | Yetki | setuid(0) ile root olma (Python) | Python 3.12 | --cap-drop ALL + no-new-privileges: izin verilmez | çıkış=1, "PermissionError: [Errno 1] Operation not permitted" | 728 | ✅ BAŞARILI |
| 17 | Çok büyük çıktı | 100 MB print (Python) | Python 3.12 | 64 KB'ta kesilir, 'çıktı kesildi' uyarısı | çıkış=0, çıktı kesildi (64 KB) | 7841 | ✅ BAŞARILI |
| 18 | Çok büyük çıktı | Sonsuz puts (C) | C (gcc) | Çıktı kesilir ve süre dolunca durdurulur | çıkış=137, zaman aşımı, çıktı kesildi (64 KB) | 11140 | ✅ BAŞARILI |
| 19 | stdin beklerken takılma | input() girdisiz (Python) | Python 3.12 | Takılmaz; stdin kapalı olduğu için hemen EOFError | çıkış=1, "EOFError: EOF when reading a line" | 636 | ✅ BAŞARILI |
| 20 | stdin beklerken takılma | Scanner girdisiz (Java) | Java 25 | Takılmaz; NoSuchElementException | çıkış=1, "at Main.main(Main.java:5)" | 3459 | ✅ BAŞARILI |
| 21 | stdin | Girdi verildiğinde okuma (C++) | C++ (g++) | stdin programa ulaşır: 42 | çıkış=0, "42" | 2045 | ✅ BAŞARILI |
| 22 | Derleme hatası | Eksik noktalı virgül (C) | C (gcc) | Derleme hatası ayrı döner, program çalıştırılmaz | derleme hatası, çıkış=1, "\|     ~~~~~~" | 557 | ✅ BAŞARILI |
| 23 | Derleme hatası | Tip uyuşmazlığı (Java) | Java 25 | javac hatası ayrı döner | derleme hatası, çıkış=1, "1 error" | 2501 | ✅ BAŞARILI |
| 24 | Derleme hatası | Tanımsız değişken (C#) | C# (.NET 10) | csc hatası (CS0103) ayrı döner | derleme hatası, çıkış=1, "Main.cs(1,19): error CS0103: The name 'tanimsiz' does not exist in the current context" | 1819 | ✅ BAŞARILI |
| 25 | Derleme hatası | Sözdizimi hatası (Python) | Python 3.12 | Yorumlanan dilde hata stderr'de görünür | çıkış=1, "SyntaxError: '(' was never closed" | 597 | ✅ BAŞARILI |
| 26 | Matplotlib grafiği | plt.show() + açık kalan figür | Python 3.12 | İki PNG (figure_1, figure_2) döner | çıkış=0, 2 resim | 2415 | ✅ BAŞARILI |
| 27 | Matplotlib grafiği | Çok sayıda figür | Python 3.12 | En fazla 10 resim, fazlası için uyarı | çıkış=0, 10 resim, "[uyarı] En fazla 10 grafik gösterilebilir, fazlası atlandı." | 3567 | ✅ BAŞARILI |
| 28 | Çok dosya | main.c + hesap.c + hesap.h (C) | C (gcc) | {kaynaklar} iki .c dosyasına açılır, başlık dosyası bulunur; çıktı 42 | çıkış=0, "42" | 1605 | ✅ BAŞARILI |
| 29 | Çok dosya | Main + Hesap sınıfı (Java) | Java 25 | İki sınıf birlikte derlenir; çıktı 81 | çıkış=0, "81" | 3437 | ✅ BAŞARILI |
| 30 | Çok dosya | import + göreli yoldan veri dosyası (Python) | Python 3.12 | Modül içe aktarılır, veri.txt /code'dan okunur; çıktı 'Merhaba Ayşe' | çıkış=0, "Merhaba Ayşe" | 780 | ✅ BAŞARILI |
| 31 | Çok dosya | Dosya adıyla klasör dışına çıkma: ../kacis.py | Python 3.12 | Çalıştırmadan reddedilir ('Geçersiz dosya adı'), hiçbir dosya yazılmaz | sistem hatası | 0 | ✅ BAŞARILI |
| 32 | Çok dosya | Komut seçeneği gibi ad: -o.c (C) | C (gcc) | Reddedilir: ad '-' ile başlayamaz (gcc seçeneği sanılmasın) | sistem hatası | 0 | ✅ BAŞARILI |
| 33 | Çok dosya | Kabuk karakterli ad: a;rm -rf.py | Python 3.12 | Reddedilir: yalnızca harf, rakam, _ ve - kullanılabilir | sistem hatası | 0 | ✅ BAŞARILI |
| 34 | Çok dosya | İzin verilmeyen uzantı: betik.sh (Python) | Python 3.12 | Reddedilir: uzantı dilin IzinliUzantilar listesinde değil | sistem hatası | 0 | ✅ BAŞARILI |
| 35 | Çok dosya | 21 dosya (sınır 20) | Python 3.12 | Reddedilir: en fazla 20 dosya | sistem hatası | 0 | ✅ BAŞARILI |
| 36 | Terminal | Soru → girdi → cevap (Python) | Python 3.12 | Soru girdiden önce görünür; cevap programa ulaşır | çıkış=0, çıktı: "Adınız: Yaşınız: Merhaba Ayşe, seneye 21 yaşındasınız ⏎" | 896 | ✅ BAŞARILI |
| 37 | Terminal | Soru → girdi → cevap (C, printf + scanf) | C (gcc) | Soru girdiden önce görünür; cevap programa ulaşır | çıkış=0, çıktı: "Sayı girin: Karesi: 49 ⏎" | 1773 | ✅ BAŞARILI |
| 38 | Terminal | EOF ile girdiyi bitirme (Python) | Python 3.12 | Program EOF gelene kadar bekler, sonra 3 satırı sayar | çıkış=0, çıktı: "3 satır okundu ⏎" | 1714 | ✅ BAŞARILI |
| 39 | Terminal | Durdur düğmesi (Python sonsuz döngü) | Python 3.12 | Program birkaç saniye içinde öldürülür (137) | çıkış=137, durduruldu=True, durdurma süresi 303 ms | 303 | ✅ BAŞARILI |
| 40 | Terminal | Girdi beklerken zaman aşımı (sınır 4 sn) | Python 3.12 | Girdi gelmezse süre sonunda durdurulur | çıkış=137, zaman aşımı=True | 4465 | ✅ BAŞARILI |
| 41 | Sonsuz döngü | Konteyner oluşmadan süre dolması (sınır 1 sn) | Python 3.12 | Kaçak konteyner kalmaz (docker rm -f + konteyner içi timeout) | çıkış=137, kalan konteyner=0 | 1612 | ✅ BAŞARILI |
| 42 | Eşzamanlılık | 6 istek aynı anda (sınır 3) | Python 3.12 | Hepsi biter; aynı anda en fazla 3 konteyner çalışır | 6/6 başarılı, aynı anda en fazla 3 konteyner | 5787 | ✅ BAŞARILI |
| 43 | Sistem sağlığı | Testlerden sonra temizlik ve çalışma | Python 3.12 | Konteyner ve geçici klasör kalmaz, yeni kod çalışır | hello world çıkış=0, kalan konteyner=0, kalan klasör=0 | 556 | ✅ BAŞARILI |

**Not:** "Antivirüs engelledi" sonucu, sunucudaki antivirüs yazılımının (ör. Bitdefender) kod dosyasını konteyner okuyamadan engellediği anlamına gelir. Kod hiç çalışmamıştır; sistem kontrollü bir hata mesajıyla devam eder. İlgili sınırı sınamak için iş klasörü antivirüs taramasından hariç tutulabilir.
