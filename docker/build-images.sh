#!/usr/bin/env bash
# Tüm dil imajlarını build eder.
# Kullanım:  bash docker/build-images.sh
# Tek imaj:  bash docker/build-images.sh --only python
# Birkaçı:   bash docker/build-images.sh --only python,gcc
# Güncelleme: bash docker/build-images.sh --pull

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ONLY=""
PULL=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --only)
      ONLY="${2:-}"
      shift 2
      ;;
    --pull)
      PULL=1
      shift
      ;;
    *)
      echo "Bilinmeyen parametre: $1" >&2
      exit 1
      ;;
  esac
done

IMAGES=(
  "python:onlinecompiler-python"
  "gcc:onlinecompiler-gcc"
  "java:onlinecompiler-java"
  "csharp:onlinecompiler-csharp"
  "node:onlinecompiler-node"
  "rust:onlinecompiler-rust"
  "sql:onlinecompiler-sql"
)

for entry in "${IMAGES[@]}"; do
  folder="${entry%%:*}"
  name="${entry##*:}"
  if [[ -n "$ONLY" && ",$ONLY," != *",$folder,"* ]]; then
    continue
  fi
  echo "==> $name build ediliyor ($folder)"
  if [[ "$PULL" -eq 1 ]]; then
    docker build --pull -t "$name" "$SCRIPT_DIR/$folder"
  else
    docker build -t "$name" "$SCRIPT_DIR/$folder"
  fi
done

echo "Tamamlandı."
docker images --filter 'reference=onlinecompiler-*'
