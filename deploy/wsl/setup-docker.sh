#!/bin/bash
# Online Compiler - WSL2 içindeki Ubuntu'ya Docker Engine kurar (Install-Server.ps1 root olarak çalıştırır).
# Tekrar çalıştırılabilir: kurulu olanları yeniden kurmaz, ayarları yeniden yazar.
#
# Sonuç:
#   - systemd açık; Docker WSL dağıtımı her açıldığında kendiliğinden başlar
#   - Docker motoru hem Linux soketinde hem tcp://127.0.0.1:2375'te dinler. Windows'taki docker.exe (ve web uygulaması)
#     WSL'in localhost yönlendirmesiyle bu adrese bağlanır. 2375 yalnızca 127.0.0.1'de açıktır; dışarıdan erişilemez.
#   - Windows sürücüleri /mnt/c altında, Windows'tan gelen dosyalar herkes tarafından okunup yazılabilir (umask=000):
#     konteynerdeki root olmayan kullanıcı (10001) /out klasörüne grafik yazabilsin diye.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive

echo "[wsl] /etc/wsl.conf yazılıyor"
cat > /etc/wsl.conf <<'EOF'
[boot]
systemd=true

[automount]
enabled=true
options="metadata,umask=000,fmask=000"

[interop]
appendWindowsPath=false

[user]
default=root
EOF

if ! command -v dockerd >/dev/null 2>&1; then
    echo "[wsl] Docker Engine kuruluyor (resmî Docker deposu)"
    apt-get update -q
    apt-get install -y -q ca-certificates curl
    install -m 0755 -d /etc/apt/keyrings
    curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
    chmod a+r /etc/apt/keyrings/docker.asc
    echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
        > /etc/apt/sources.list.d/docker.list
    apt-get update -q
    # systemd henüz çalışmıyorsa paket betikleri servisi başlatamaz; bu bir hata değildir
    apt-get install -y -q docker-ce docker-ce-cli containerd.io docker-buildx-plugin || true
    command -v dockerd >/dev/null 2>&1 || { echo "[wsl] HATA: Docker Engine kurulamadı"; exit 1; }
else
    echo "[wsl] Docker Engine zaten kurulu: $(dockerd --version)"
fi

echo "[wsl] Docker ayarları yazılıyor"
mkdir -p /etc/docker /etc/systemd/system/docker.service.d
cat > /etc/docker/daemon.json <<'EOF'
{
  "hosts": ["unix:///var/run/docker.sock", "tcp://127.0.0.1:2375"],
  "log-driver": "json-file",
  "log-opts": { "max-size": "10m", "max-file": "3" }
}
EOF
# Varsayılan servis tanımındaki "-H fd://" daemon.json'daki "hosts" ile çakışır; kaldırılır
cat > /etc/systemd/system/docker.service.d/override.conf <<'EOF'
[Service]
ExecStart=
ExecStart=/usr/bin/dockerd --containerd=/run/containerd/containerd.sock
EOF

# Açılışta başlasın (systemd o an çalışmıyor olabilir; bağlantıyı elle oluştur)
mkdir -p /etc/systemd/system/multi-user.target.wants
ln -sf /lib/systemd/system/containerd.service /etc/systemd/system/multi-user.target.wants/containerd.service
ln -sf /lib/systemd/system/docker.service /etc/systemd/system/multi-user.target.wants/docker.service

echo "[wsl] Tamam. Ayarların uygulanması için dağıtım yeniden başlatılmalı (wsl --terminate)."
