#!/usr/bin/env bash
# Dil imajlarını taban imaj güncellemeleriyle (--pull) yeniden derler ve artık imajları temizler.

set -euo pipefail

APP_DIR="${OC_APP_DIR:-/opt/onlinecompiler}"
bash "$APP_DIR/docker/build-images.sh" --pull
docker image prune -f
echo "Dil imajları güncellendi."
