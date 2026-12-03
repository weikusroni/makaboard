#!/usr/bin/env bash
# MakaBoard zum Ausprobieren in GitHub Codespaces starten (Testanmeldung ohne Keycloak – nur für Demos!)
# Aufruf im Codespace-Terminal:  bash scripts/demo-codespace.sh
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -z "${CODESPACE_NAME:-}" ]; then echo "Nur für GitHub Codespaces gedacht." >&2; exit 1; fi
URL="https://${CODESPACE_NAME}-3000.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}"
grep -q "^ALLOWED_ORIGINS=" .env 2>/dev/null || { [ -f .env ] && echo "ALLOWED_ORIGINS=https://localhost:3000,http://localhost:3000" >> .env; }
if [ ! -f .env ]; then
  cat > .env <<ENV
AUTH_MODE=dev
APP_BASE_URL=${URL}
APP_NAME=MakaBoard
SESSION_SECRET=$(openssl rand -hex 32)
POSTGRES_PASSWORD=$(openssl rand -hex 12)
ALLOWED_ORIGINS=https://localhost:3000,http://localhost:3000
ENV
fi
docker compose up -d --build
echo "Warte auf den Start …"
for _ in $(seq 1 90); do
  if curl -fs http://127.0.0.1:3000/healthz >/dev/null 2>&1; then break; fi
  sleep 2
done
echo
echo "MakaBoard läuft: ${URL}"
echo "Anmelden mit beliebigem Namen (Testmodus). Zweiter Nutzer: InPrivate-Fenster."
