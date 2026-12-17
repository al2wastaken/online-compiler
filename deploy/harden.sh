#!/usr/bin/env bash
# Online Compiler — sunucu sertleştirmesi (Ubuntu 24.04). install.sh sonunda çağrılır; tek başına da çalışır:
#   sudo bash deploy/harden.sh
#
# Tekrar çalıştırmak güvenlidir. Yaptıkları:
#   - Paket güncellemeleri (yeniden başlatma gerekiyorsa yalnızca bildirir, kendisi yeniden başlatmaz)
#   - Saat senkronu (systemd-timesyncd)
#   - Sunucu adının /etc/hosts'a yazılması (sudo "unable to resolve host" uyarısı)
#   - SSH: yalnızca anahtarla giriş (root dahil); anahtarı olmayan sunucuda bu adım atlanır
#   - fail2ban (SSH kaba kuvvet denemelerine karşı)
#   - UFW: 80/443 yalnızca Cloudflare IP aralıklarına açık (site Cloudflare proxy'si arkasında olmalı)

set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "Bu betik root olarak çalıştırılmalı: sudo bash deploy/harden.sh" >&2
  exit 1
fi

log() {
  echo -e "\n\033[1;36m==> $*\033[0m"
}

export DEBIAN_FRONTEND=noninteractive

# 1) Paket güncellemeleri
log "Paket güncellemeleri kuruluyor"
apt-get update -qq
apt-get -y -qq -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold full-upgrade
apt-get -y -qq autoremove
apt-get install -y -qq fail2ban python3-systemd systemd-timesyncd

# 2) Saat senkronu
log "Saat senkronu açılıyor"
systemctl enable --now systemd-timesyncd
timedatectl set-ntp true

# 3) Sunucu adı çözülebilsin
HOST_NAME="$(hostname)"
if ! getent hosts "$HOST_NAME" >/dev/null 2>&1; then
  log "Sunucu adı /etc/hosts'a ekleniyor ($HOST_NAME)"
  echo "127.0.1.1 $HOST_NAME" >> /etc/hosts
fi

# 4) SSH: yalnızca anahtarla giriş
AUTH_KEYS=/root/.ssh/authorized_keys
if [[ -s "$AUTH_KEYS" ]] && grep -qE '^(ssh-|ecdsa-)' "$AUTH_KEYS"; then
  log "SSH yalnızca anahtarla girişe ayarlanıyor"
  # Aynı anahtarın tekrarlarını temizle (sıra korunur)
  awk 'NF && !seen[$0]++' "$AUTH_KEYS" > "$AUTH_KEYS.tmp" && mv "$AUTH_KEYS.tmp" "$AUTH_KEYS"
  chmod 600 "$AUTH_KEYS"
  # sshd ilk bulduğu değeri kullanır: 00- öneki 50-cloud-init.conf'tan önce okunur
  cat > /etc/ssh/sshd_config.d/00-onlinecompiler.conf <<'EOF'
# deploy/harden.sh tarafından yazıldı
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
PubkeyAuthentication yes
MaxAuthTries 3
X11Forwarding no
EOF
  sshd -t
  systemctl reload ssh
else
  echo "UYARI: $AUTH_KEYS boş; kilitlenmemek için SSH şifre girişi kapatılmadı." >&2
fi

# 5) fail2ban
log "fail2ban yapılandırılıyor"
cat > /etc/fail2ban/jail.d/onlinecompiler.conf <<'EOF'
# deploy/harden.sh tarafından yazıldı
[sshd]
enabled  = true
backend  = systemd
maxretry = 5
findtime = 10m
bantime  = 1h
EOF
systemctl enable fail2ban
systemctl restart fail2ban

# 6) UFW: web portları yalnızca Cloudflare'e açık (deploy/Caddyfile'daki trusted_proxies ile aynı liste)
CLOUDFLARE_RANGES="173.245.48.0/20 103.21.244.0/22 103.22.200.0/22 103.31.4.0/22 141.101.64.0/18 108.162.192.0/18
190.93.240.0/20 188.114.96.0/20 197.234.240.0/22 198.41.128.0/17 162.158.0.0/15 104.16.0.0/13 104.24.0.0/14
172.64.0.0/13 131.0.72.0/22 2400:cb00::/32 2606:4700::/32 2803:f800::/32 2405:b500::/32 2405:8100::/32
2a06:98c0::/29 2c0f:f248::/32"
if [[ "${OC_OPEN_WEB:-0}" == "1" ]]; then
  echo "OC_OPEN_WEB=1: 80/443 herkese açık bırakıldı." >&2
else
  log "UFW: 80/443 yalnızca Cloudflare'e açılıyor"
  ufw allow OpenSSH >/dev/null
  for range in $CLOUDFLARE_RANGES; do
    ufw allow proto tcp from "$range" to any port 80,443 comment 'Cloudflare' >/dev/null
  done
  # Herkese açık eski kuralları kaldır (yoksa hata vermez)
  ufw delete allow 80/tcp >/dev/null 2>&1 || true
  ufw delete allow 443/tcp >/dev/null 2>&1 || true
  ufw --force enable >/dev/null
fi

log "Sertleştirme tamamlandı"
if [[ -f /var/run/reboot-required ]]; then
  echo "NOT: Güncellemeler için sunucunun yeniden başlatılması gerekiyor (sudo reboot)."
fi
