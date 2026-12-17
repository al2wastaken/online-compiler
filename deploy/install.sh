#!/usr/bin/env bash
# Online Compiler — Ubuntu 24.04 LTS sunucu kurulumu ve güncellemesi.
#
# Kullanım:
#   sudo bash deploy/install.sh
#
# Tekrar çalıştırmak güvenlidir: kurulu paketler, "oc" kullanıcısı, veritabanı ve mevcut
# /etc/onlinecompiler/secrets.env dosyasına dokunmaz; yalnızca uygulamayı derler, migration'ları
# uygular, dil imajlarını günceller ve servisleri yeniden başlatır.

set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "Bu betik root olarak çalıştırılmalı: sudo bash deploy/install.sh" >&2
  exit 1
fi

SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_DIR="/opt/onlinecompiler"
SECRETS_DIR="/etc/onlinecompiler"
SECRETS_FILE="$SECRETS_DIR/secrets.env"
SERVICE_USER="oc"

log() {
  echo -e "\n\033[1;36m==> $*\033[0m"
}

# 1) Temel paketler
log "Temel paketler kontrol ediliyor"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq curl gnupg ca-certificates lsb-release apt-transport-https ufw jq rsync openssl

# 2) Docker Engine
if ! command -v docker >/dev/null 2>&1; then
  log "Docker Engine kuruluyor"
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg | gpg --dearmor -o /etc/apt/keyrings/docker.gpg
  chmod a+r /etc/apt/keyrings/docker.gpg
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -qq
  apt-get install -y -qq docker-ce docker-ce-cli containerd.io
  systemctl enable --now docker
else
  log "Docker Engine zaten kurulu"
fi

# 3) gVisor (runsc) — kullanıcı kodları için ekstra çekirdek yalıtımı
if ! command -v runsc >/dev/null 2>&1; then
  log "gVisor (runsc) kuruluyor"
  curl -fsSL https://gvisor.dev/archive.key | gpg --dearmor -o /usr/share/keyrings/gvisor-archive-keyring.gpg
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/usr/share/keyrings/gvisor-archive-keyring.gpg] https://storage.googleapis.com/gvisor/releases release main" \
    > /etc/apt/sources.list.d/gvisor.list
  apt-get update -qq
  apt-get install -y -qq runsc
fi

if ! grep -q '"runsc"' /etc/docker/daemon.json 2>/dev/null; then
  log "Docker için runsc runtime yapılandırılıyor"
  runsc install
  systemctl restart docker
fi

# 4) PostgreSQL 17
if ! dpkg -s postgresql-17 >/dev/null 2>&1; then
  log "PostgreSQL 17 kuruluyor"
  install -m 0755 -d /usr/share/postgresql-common/pgdg
  curl -fsSL https://www.postgresql.org/media/keys/ACCC4CF8.asc -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc
  echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt $(. /etc/os-release && echo "$VERSION_CODENAME")-pgdg main" \
    > /etc/apt/sources.list.d/pgdg.list
  apt-get update -qq
  apt-get install -y -qq postgresql-17
  systemctl enable --now postgresql
else
  log "PostgreSQL 17 zaten kurulu"
fi

# 5) Node.js 24 LTS + pnpm (corepack)
NODE_MAJOR="$(node -v 2>/dev/null | sed -E 's/^v([0-9]+).*/\1/' || echo 0)"
if [[ "$NODE_MAJOR" -lt 24 ]]; then
  log "Node.js 24 LTS kuruluyor"
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt-get install -y -qq nodejs
else
  log "Node.js $(node -v) zaten kurulu"
fi
corepack enable

# 6) Caddy
if ! command -v caddy >/dev/null 2>&1; then
  log "Caddy kuruluyor"
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -qq
  apt-get install -y -qq caddy
  systemctl enable --now caddy
else
  log "Caddy zaten kurulu"
fi

# 7) Sistem kullanıcısı (oc)
if ! id -u "$SERVICE_USER" >/dev/null 2>&1; then
  log "'$SERVICE_USER' sistem kullanıcısı oluşturuluyor"
  useradd --system --create-home --home-dir "/var/lib/$SERVICE_USER" --shell /usr/sbin/nologin "$SERVICE_USER"
fi
usermod -aG docker "$SERVICE_USER"

# 8) PostgreSQL rolü ve veritabanı
DB_PASS=""
if [[ -f "$SECRETS_FILE" ]]; then
  DB_PASS="$(grep -E '^DATABASE_URL=' "$SECRETS_FILE" | head -n1 | sed -E 's|^DATABASE_URL=postgres://[^:]+:([^@]+)@.*$|\1|' || true)"
fi
if ! su - postgres -c "psql -tAc \"SELECT 1 FROM pg_roles WHERE rolname='oc'\"" | grep -q 1; then
  log "PostgreSQL 'oc' kullanıcısı ve 'onlinecompiler' veritabanı oluşturuluyor"
  DB_PASS="${DB_PASS:-$(openssl rand -hex 24)}"
  su - postgres -c "psql -v ON_ERROR_STOP=1 -c \"CREATE ROLE oc WITH LOGIN PASSWORD '$DB_PASS';\""
  su - postgres -c "psql -v ON_ERROR_STOP=1 -c \"CREATE DATABASE onlinecompiler OWNER oc ENCODING 'UTF8';\""
else
  log "PostgreSQL 'oc' kullanıcısı zaten var"
fi

# 9) Gizli ayarlar (/etc/onlinecompiler/secrets.env) — varsa ASLA üzerine yazılmaz
mkdir -p "$SECRETS_DIR"
chown root:"$SERVICE_USER" "$SECRETS_DIR"
chmod 750 "$SECRETS_DIR"

if [[ ! -f "$SECRETS_FILE" ]]; then
  log "İlk kurulum: $SECRETS_FILE oluşturuluyor"
  read -r -p "Alan adı (örn. compiler.al2.dev): " DOMAIN
  DOMAIN="${DOMAIN:-localhost}"
  read -r -p "KVKK Veri Sorumlusu (PRIVACY_OWNER): " PRIVACY_OWNER
  PRIVACY_OWNER="${PRIVACY_OWNER:-Online Compiler site yöneticisi}"
  read -r -p "KVKK İletişim (PRIVACY_CONTACT): " PRIVACY_CONTACT
  PRIVACY_CONTACT="${PRIVACY_CONTACT:-site yöneticisi}"
  read -r -p "Gemini API anahtarı (boş bırakılabilir): " GEMINI_API_KEY
  read -r -p "Groq API anahtarı (boş bırakılabilir): " GROQ_API_KEY
  read -r -p "Cloudflare hesap kimliği (Workers AI; boş bırakılabilir): " CLOUDFLARE_ACCOUNT_ID
  read -r -p "Cloudflare Workers AI API jetonu (boş bırakılabilir; hepsi boşsa AI Chat kapalı kalır): " CLOUDFLARE_API_TOKEN
  read -r -p "Cloudflare Turnstile Site Key (boş bırakılabilir): " TURNSTILE_SITE_KEY
  read -r -p "Cloudflare Turnstile Secret (boş bırakılabilir): " TURNSTILE_SECRET
  read -r -p "Google OAuth Client ID (boş bırakılabilir): " GOOGLE_CLIENT_ID
  read -r -p "Google OAuth Client Secret (boş bırakılabilir): " GOOGLE_CLIENT_SECRET
  read -r -p "SMTP sunucusu (boş bırakılabilir): " SMTP_HOST
  SMTP_USER=""
  SMTP_PASSWORD=""
  SMTP_FROM=""
  if [[ -n "$SMTP_HOST" ]]; then
    read -r -p "SMTP kullanıcı adı: " SMTP_USER
    read -r -s -p "SMTP şifresi: " SMTP_PASSWORD
    echo
    read -r -p "Gönderen (SMTP_FROM, örn. Online Compiler <noreply@$DOMAIN>): " SMTP_FROM
  fi

  COOKIE_SECRET="$(openssl rand -hex 32)"
  if [[ -z "$DB_PASS" ]]; then
    read -r -s -p "Mevcut PostgreSQL 'oc' kullanıcısının şifresi: " DB_PASS
    echo
  fi

  cat > "$SECRETS_FILE" <<EOF
NODE_ENV=production
HOST=127.0.0.1
PORT=8090
LOG_LEVEL=info
PUBLIC_URL=https://${DOMAIN}
TRUST_PROXY=loopback
COOKIE_SECRET=${COOKIE_SECRET}
DATABASE_URL=postgres://oc:${DB_PASS}@127.0.0.1:5432/onlinecompiler

RUNNER_RUNTIME=runsc
RUNNER_POOL_SIZE=1

PRIVACY_OWNER=${PRIVACY_OWNER}
PRIVACY_CONTACT=${PRIVACY_CONTACT}

GEMINI_API_KEY=${GEMINI_API_KEY}
GROQ_API_KEY=${GROQ_API_KEY}
CLOUDFLARE_ACCOUNT_ID=${CLOUDFLARE_ACCOUNT_ID}
CLOUDFLARE_API_TOKEN=${CLOUDFLARE_API_TOKEN}
TURNSTILE_SITE_KEY=${TURNSTILE_SITE_KEY}
TURNSTILE_SECRET=${TURNSTILE_SECRET}
GOOGLE_CLIENT_ID=${GOOGLE_CLIENT_ID}
GOOGLE_CLIENT_SECRET=${GOOGLE_CLIENT_SECRET}
SMTP_HOST=${SMTP_HOST}
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=${SMTP_USER}
SMTP_PASSWORD=${SMTP_PASSWORD}
SMTP_FROM=${SMTP_FROM}
EOF

  chown root:"$SERVICE_USER" "$SECRETS_FILE"
  chmod 640 "$SECRETS_FILE"
  echo "Ayarlar yazıldı: $SECRETS_FILE (izinler: 640, root:$SERVICE_USER)"
else
  log "$SECRETS_FILE zaten var, içeriğine dokunulmadı"
  chown root:"$SERVICE_USER" "$SECRETS_FILE"
  chmod 640 "$SECRETS_FILE"
  DOMAIN="$(grep -E '^PUBLIC_URL=' "$SECRETS_FILE" | head -n1 | sed -E 's|^PUBLIC_URL=https?://||; s|/.*$||')"
  DOMAIN="${DOMAIN:-localhost}"
fi

# 10) Uygulama dosyalarını /opt/onlinecompiler içine kopyala ve derle
log "Uygulama $APP_DIR içine kopyalanıyor ve derleniyor"
mkdir -p "$APP_DIR"
if [[ "$SRC_DIR" != "$APP_DIR" ]]; then
  rsync -a --delete \
    --exclude '.git' \
    --exclude 'node_modules' \
    --exclude 'apps/server/.env' \
    --exclude '*.zip' \
    --exclude '.claude' \
    "$SRC_DIR/" "$APP_DIR/"
fi
chown -R "$SERVICE_USER:$SERVICE_USER" "$APP_DIR"

su -s /bin/bash "$SERVICE_USER" -c "cd '$APP_DIR' && pnpm install --frozen-lockfile && pnpm build"

# 11) Veritabanı migration + seed
log "Veritabanı şeması (migration + seed) uygulanıyor"
su -s /bin/bash "$SERVICE_USER" -c "set -a; source '$SECRETS_FILE'; set +a; cd '$APP_DIR' && pnpm --filter @oc/server db:migrate"

# 12) Docker dil imajları
log "Docker dil imajları derleniyor"
bash "$APP_DIR/docker/build-images.sh"

# 13) Systemd servisi ve bakım zamanlayıcıları
log "Systemd servisi ve zamanlayıcılar kuruluyor"
install -m 0644 "$APP_DIR/deploy/oc-server.service" /etc/systemd/system/oc-server.service
chmod 0755 "$APP_DIR/deploy/backup.sh" "$APP_DIR/deploy/harden.sh" "$APP_DIR/deploy/update-images.sh" "$APP_DIR/docker/build-images.sh"

cat > /etc/systemd/system/oc-backup.service <<EOF
[Unit]
Description=Online Compiler PostgreSQL yedegi
After=postgresql.service

[Service]
Type=oneshot
ExecStart=$APP_DIR/deploy/backup.sh
EOF

cat > /etc/systemd/system/oc-backup.timer <<EOF
[Unit]
Description=Online Compiler gunluk veritabani yedegi

[Timer]
OnCalendar=*-*-* 03:30:00
Persistent=true

[Install]
WantedBy=timers.target
EOF

cat > /etc/systemd/system/oc-update-images.service <<EOF
[Unit]
Description=Online Compiler Docker dil imajlarini guncelle
After=docker.service

[Service]
Type=oneshot
ExecStart=$APP_DIR/deploy/update-images.sh
EOF

cat > /etc/systemd/system/oc-update-images.timer <<EOF
[Unit]
Description=Online Compiler haftalik dil imaji guncellemesi

[Timer]
OnCalendar=Sun *-*-* 04:00:00
Persistent=true

[Install]
WantedBy=timers.target
EOF

systemctl daemon-reload
systemctl enable --now oc-server.service oc-backup.timer oc-update-images.timer
systemctl restart oc-server.service

# 14) Caddy yapılandırması (yalnızca mevcut değilse veya alan adı güncelleniyorsa)
if [[ ! -f /etc/caddy/Caddyfile ]] || ! grep -q "$DOMAIN" /etc/caddy/Caddyfile; then
  log "Caddy yapılandırması yazılıyor ($DOMAIN)"
  sed "s/__OC_DOMAIN__/${DOMAIN}/g" "$APP_DIR/deploy/Caddyfile" > /etc/caddy/Caddyfile
  caddy validate --config /etc/caddy/Caddyfile
  systemctl reload caddy
else
  log "Mevcut /etc/caddy/Caddyfile korundu"
  systemctl reload caddy
fi

# 15) UFW güvenlik duvarı (henüz etkin değilse temel kuralları ekle)
if ! ufw status | grep -q "Status: active"; then
  log "UFW güvenlik duvarı yapılandırılıyor (SSH + 80/443)"
  ufw default deny incoming
  ufw default allow outgoing
  ufw allow OpenSSH
  ufw allow 80/tcp
  ufw allow 443/tcp
  ufw --force enable
else
  log "UFW zaten etkin, kurallara dokunulmadı"
fi

# 16) Sunucu sertleştirmesi (güncellemeler, saat, SSH, fail2ban, UFW yalnızca Cloudflare)
bash "$APP_DIR/deploy/harden.sh"

# 17) Sağlık kontrolü
log "Sağlık kontrolü bekleniyor"
for _ in $(seq 1 15); do
  if curl -fsS http://127.0.0.1:8090/api/health >/dev/null 2>&1; then
    curl -fsS http://127.0.0.1:8090/api/health | jq .
    echo -e "\n\033[1;32mKurulum tamamlandı!\033[0m"
    exit 0
  fi
  sleep 1
done

echo "UYARI: http://127.0.0.1:8090/api/health henüz yanıt vermedi. Günlük: journalctl -u oc-server -n 50" >&2
exit 1
