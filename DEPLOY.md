# Sunucu Kurulumu ve Dağıtım (Ubuntu 24.04 LTS)

Bu belge, Online Compiler'ın Ubuntu 24.04 LTS bir VPS üzerine sıfırdan kurulumunu, güncellenmesini, yedeklenmesini ve
eski Windows / SQL Server sürümünden veri taşınmasını anlatır.

## Mimari Özeti

```
Tarayıcı ──HTTPS──▶ Cloudflare (opsiyonel) ──▶ Caddy (80/443)
                                                 ├── /*       → Statik SPA (/opt/onlinecompiler/apps/web/build)
                                                 ├── /api/*   → Fastify (127.0.0.1:8090)
                                                 └── /ws/*    → Fastify WebSocket (127.0.0.1:8090)
                                                                   ├── PostgreSQL 17 (127.0.0.1:5432)
                                                                   └── Docker Engine + gVisor (runsc)
```

## Gereksinimler

- Ubuntu 24.04 LTS (64-bit, en az 2 vCPU, 4 GB RAM, 30 GB disk — Python bilimsel imajı ~1.5 GB yer kaplar)
- `root` (veya `sudo`) erişimi
- Alan adının DNS kaydının sunucu IP'sine yönlendirilmiş olması

## 1. İlk Kurulum

Depoyu sunucuya alın ve kurulum betiğini çalıştırın:

```bash
git clone <repo-adresi> /tmp/onlinecompiler-src
cd /tmp/onlinecompiler-src
sudo bash deploy/install.sh
```

`deploy/install.sh` şunları sırayla ve **tekrar çalıştırılabilir** (idempotent) biçimde yapar:

1. Docker Engine ve **gVisor (`runsc`)** kurar, `/etc/docker/daemon.json` içine `runsc` çalışma zamanını ekler.
2. **PostgreSQL 17**, **Node.js 24 LTS** (+ `pnpm`), **Caddy** kurar.
3. `oc` sistem kullanıcısını oluşturur ve `docker` grubuna ekler.
4. PostgreSQL `oc` rolünü ve `onlinecompiler` veritabanını oluşturur.
5. `/etc/onlinecompiler/secrets.env` yoksa sorularla oluşturur (`chmod 640`, `root:oc`); **varsa içeriğine hiç dokunmaz**.
6. Uygulamayı `/opt/onlinecompiler` altına kopyalar, `pnpm install --frozen-lockfile && pnpm build` ile derler.
7. Veritabanı migration'larını ve başlangıç verilerini (diller + örnekler) uygular.
8. `docker/build-images.sh` ile dil imajlarını derler (Python, gcc, Java, C#, Node, Rust ve SQL çalışma ortamları için
   `onlinecompiler-sql`).
9. `oc-server.service` systemd servisini, günlük yedek (`oc-backup.timer`) ve haftalık imaj güncelleme (`oc-update-images.timer`)
   zamanlayıcılarını kurar ve başlatır.
10. `/etc/caddy/Caddyfile` dosyasını yazar, UFW güvenlik duvarını (SSH + 80/443) etkinleştirir ve `/api/health` uç noktasını
    doğrular.
11. `deploy/harden.sh` ile sunucuyu sertleştirir (tek başına da çalışır: `sudo bash deploy/harden.sh`): paket güncellemeleri
    (yeniden başlatma gerekiyorsa yalnızca bildirir), saat senkronu (`systemd-timesyncd`), SSH'de yalnızca anahtarla giriş
    (root'un `authorized_keys`'i boşsa atlanır), fail2ban ve UFW'de 80/443'ün yalnızca Cloudflare IP aralıklarına açılması.
    Site Cloudflare proxy'si arkasında değilse `OC_OPEN_WEB=1` ile çalıştırın; yoksa siteye doğrudan erişilemez.

### Cloudflare ve TLS

- **Let's Encrypt (varsayılan):** Alan adınız doğrudan sunucuya veya Cloudflare "Full (Strict)" moduna bağlıysa Caddy
  sertifikayı otomatik alır ve yeniler.
- **Cloudflare Origin Sertifikası:** Cloudflare panelinden aldığınız sertifikayı `/etc/caddy/certs/origin.pem` ve
  `/etc/caddy/certs/origin.key` olarak kaydedip `/etc/caddy/Caddyfile` içindeki `tls ...` satırını açın, ardından
  `sudo systemctl reload caddy` çalıştırın.
- `Caddyfile` Cloudflare IP aralıklarını `trusted_proxies` olarak tanır ve gerçek istemci IP'sini `CF-Connecting-IP`
  başlığından alıp Node'a (`TRUST_PROXY=loopback`) iletir.
- Cloudflare IP aralıkları değişirse `deploy/Caddyfile` ve `deploy/harden.sh`'teki listeler birlikte güncellenmeli.

## 2. Güncelleme

Yeni sürümü sunucuya çekip kurulum betiğini yeniden çalıştırmanız yeterlidir:

```bash
cd /tmp/onlinecompiler-src
git pull
sudo bash deploy/install.sh
```

Mevcut `/etc/onlinecompiler/secrets.env`, veritabanı verileri ve `/etc/caddy/Caddyfile` korunur.

> **Dil sayfaları (/python, /c ...) için bir kerelik Caddy değişikliği:** Bu sayfalar `build/python.html` gibi önceden
> çizilmiş dosyalardır. Kurulum mevcut Caddyfile'a dokunmadığı için `/etc/caddy/Caddyfile` içindeki satırı elle
> `try_files {path} {path}.html /200.html` yapın, ardından `sudo caddy validate --config /etc/caddy/Caddyfile &&
> sudo systemctl reload caddy`. Bu yapılmazsa dil sayfaları yine açılır ama tarayıcıda çizilen boş SPA olarak gelir
> (arama motorları içeriği göremez).

## 3. Eski Windows / SQL Server Veritabanından Veri Taşıma

Eski sunucudaki kullanıcılar (PBKDF2 şifre özetleri dahil), workspace'ler, dosyalar, AI sohbetleri ve son 90 günlük
AI kullanım kayıtları kayıpsız taşınabilir. Taşınan kullanıcılar ilk giriş yaptıklarında şifreleri otomatik olarak
`argon2id` biçimine yükseltilir.

1. **Eski Windows sunucusunda** dışa aktarın (ek kurulum gerektirmez, PowerShell 5.1 ile çalışır):
   ```powershell
   powershell -ExecutionPolicy Bypass -File deploy\export-sqlserver.ps1 -OutputPath C:\Temp\oc-export.json
   ```
   (Farklı bağlantı dizesi gerekiyorsa `-ConnectionString "..."` ekleyin.)

2. `oc-export.json` dosyasını yeni Linux sunucusuna aktarın (`scp`) ve içeri alın:
   ```bash
   sudo -u oc bash -c 'set -a; source /etc/onlinecompiler/secrets.env; set +a; cd /opt/onlinecompiler && pnpm --filter @oc/server db:import-legacy /tmp/oc-export.json'
   ```
   Betik tek bir işlem (transaction) içinde tüm tabloları yükler, `IDENTITY` sayaçlarını günceller ve kaynak/hedef satır
   sayılarını yazdırır. İşlem bitince `/tmp/oc-export.json` dosyasını silin (`shred -u` veya `rm`).

## 4. Gizli Ayarlar ve Servis Yönetimi

Tüm gizli anahtarlar `/etc/onlinecompiler/secrets.env` içindedir. Değişiklik sonrası servisi yeniden başlatın:

```bash
sudo nano /etc/onlinecompiler/secrets.env
sudo systemctl restart oc-server
```

Yararlı komutlar:

```bash
# Servis durumu ve canlı günlükler
sudo systemctl status oc-server
sudo journalctl -u oc-server -f

# Sağlık kontrolü (DB + Docker + disk)
curl -s http://127.0.0.1:8090/api/health | jq .

# gVisor (runsc) doğrulaması
docker run --rm --runtime=runsc --network=none onlinecompiler-python python -c "print('runsc ok')"

# Zamanlayıcılar (günlük DB yedeği + haftalık imaj güncellemesi)
systemctl list-timers 'oc-*'

# Kullanım raporu: son 30 günde editörü açan / kod çalıştıran / AI kullanan misafir ve üye sayıları, yeni hesaplar
sudo -u oc bash -c 'set -a; source /etc/onlinecompiler/secrets.env; set +a; cd /opt/onlinecompiler && pnpm --filter @oc/server stats 30'
```

## 5. Yedekleme ve Geri Yükleme

- Otomatik günlük yedekler `oc-backup.timer` ile her gece 03:30'da `/var/backups/onlinecompiler/` altına sıkıştırılmış
  `.sql.gz` olarak alınır ve 14 gün saklanır.
- Elle yedek almak için: `sudo /opt/onlinecompiler/deploy/backup.sh`
- Geri yüklemek için:
  ```bash
  sudo systemctl stop oc-server
  gunzip -c /var/backups/onlinecompiler/onlinecompiler-YYYYMMDD-HHMMSS.sql.gz | sudo -u postgres psql onlinecompiler
  sudo systemctl start oc-server
  ```
