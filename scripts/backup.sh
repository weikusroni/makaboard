#!/usr/bin/env bash
# Sichert die MakaBoard-Datenbank (alle Räume, Boards, Bilder) als komprimierte SQL-Datei.
# Aufruf im Projektordner:  scripts/backup.sh
# Täglich per cron, z. B.:  30 2 * * * cd /opt/makaboard && scripts/backup.sh >> backups/backup.log 2>&1
set -euo pipefail
cd "$(dirname "$0")/.."

BACKUP_DIR="${BACKUP_DIR:-./backups}"
KEEP_DAYS="${KEEP_DAYS:-14}"
mkdir -p "$BACKUP_DIR"

FILE="$BACKUP_DIR/makaboard-$(date +%Y%m%d-%H%M%S).sql.gz"
docker compose exec -T db pg_dump -U makaboard -d makaboard --no-owner --clean --if-exists | gzip > "$FILE"

# Alte Sicherungen aufräumen
find "$BACKUP_DIR" -name 'makaboard-*.sql.gz' -mtime +"$KEEP_DAYS" -delete

echo "$(date '+%F %T') Sicherung erstellt: $FILE ($(du -h "$FILE" | cut -f1))"
