#!/usr/bin/env bash
# Stellt eine Sicherung wieder her. ACHTUNG: überschreibt den aktuellen Stand komplett.
# Aufruf:  scripts/restore.sh backups/makaboard-JJJJMMTT-HHMMSS.sql.gz
set -euo pipefail
cd "$(dirname "$0")/.."

FILE="${1:?Aufruf: scripts/restore.sh backups/makaboard-JJJJMMTT-HHMMSS.sql.gz}"
[ -f "$FILE" ] || { echo "Datei nicht gefunden: $FILE"; exit 1; }

read -r -p "Aktuelle Daten werden durch '$FILE' ersetzt. Fortfahren? (ja/nein) " answer
[ "$answer" = "ja" ] || { echo "Abgebrochen."; exit 1; }

docker compose stop app
gunzip -c "$FILE" | docker compose exec -T db psql -U makaboard -d makaboard -q -v ON_ERROR_STOP=1
docker compose start app
echo "Wiederhergestellt aus $FILE"
