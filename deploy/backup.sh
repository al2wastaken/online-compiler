#!/usr/bin/env bash
# PostgreSQL günlük yedeği. /var/backups/onlinecompiler altına sıkıştırılmış SQL yazar ve 14 günden eskileri siler.

set -euo pipefail

BACKUP_DIR="/var/backups/onlinecompiler"
RETENTION_DAYS=14
STAMP="$(date -u +%Y%m%d-%H%M%S)"
OUT="$BACKUP_DIR/onlinecompiler-$STAMP.sql.gz"

mkdir -p "$BACKUP_DIR"
chown postgres:postgres "$BACKUP_DIR"
chmod 750 "$BACKUP_DIR"

su - postgres -c "pg_dump --no-owner --no-privileges onlinecompiler" | gzip -9 > "$OUT"
chmod 600 "$OUT"

find "$BACKUP_DIR" -name 'onlinecompiler-*.sql.gz' -type f -mtime +"$RETENTION_DAYS" -delete
echo "Yedek alındı: $OUT"
