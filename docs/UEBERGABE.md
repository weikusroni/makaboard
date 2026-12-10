# Übergabe an die IT / den Entwickler

Ziel: MakaBoard intern bereitstellen, an Keycloak anbinden und einer Testgruppe geben.

## Was gebraucht wird

- Linux-VM mit Docker + Docker Compose (2 CPU, 2–4 GB RAM, 20 GB Platte – Dateien liegen in der Datenbank)
- DNS-Name, z. B. `board.firma.local`, TLS-Zertifikat, Reverse Proxy (nginx/Caddy, Beispiele in `deploy/`)
- Keycloak-Client (Anleitung: `README.de.md`, Abschnitt 1)
- Optional: Keycloak-Rolle `makaboard-admin` für Admins
- E-Mail-Adressen in Keycloak als bestätigt führen (LDAP/AD-Abgleich oder „E-Mail bestätigen“). Unbestätigte Adressen
  ignoriert MakaBoard bei Freigaben und `ADMIN_USERS` – sonst könnte jemand eine fremde Adresse eintragen.

## Schritte

1. Code auf den Server (Git-Repo oder Zip) → `cp .env.example .env` → Werte setzen
   (`SESSION_SECRET`: `openssl rand -hex 32`).
2. `docker compose up -d --build`, Log prüfen: `docker compose logs -f app`
3. Reverse Proxy: WebSocket-Header weiterleiten, `client_max_body_size 30m` (nginx).
4. Firmen-CA für Keycloak? → `NODE_EXTRA_CA_CERTS` (README.de.md, Abschnitt 2).
5. Backup per cron einrichten (`scripts/backup.sh`), Sicherungen zusätzlich wegkopieren.
6. Test: zwei Personen – Board anlegen und über „Teilen“ freigeben (auch per Benutzername), Post-it, Tabelle, Reaktion, Datei hochladen,
   PDF öffnen, YouTube-Link, Power-BI-Bericht, Flussdiagramm mit verbundenen Formen, Textformat (fett/kursiv/unterstrichen),
   Problemlösungsstory, Kata-Storyboard, DMAIC, Makigami, Process Mapping, SIPOC, OSI-Referenzmodell und Data Lakehouse
   (Lean-Werkzeuge) einfügen, bekleben, am Rahmen verschieben und größer ziehen, Spalte/Bahn per + / − einfügen und entfernen;
   Zeitplan (Gantt) in Kalenderwochen einfügen, einen Balken ziehen (rastet ein) und über „Zeitachse“ auf Monate umschalten; Pfeil ins Leere ziehen (Formauswahl), Linie rechtwinklig/gepunktet stellen,
   „Alles“ neben dem Zoom, Wertstrom-Gerüst klein/mittel/groß, Laserpointer (K), Suche (Strg+F), drei Post-its ausrichten und verteilen, über „Stil“ halb durchsichtig und mit runden Ecken stellen (Strg+Z), Post-it mit Datum/Kürzel anlegen (Schalter im Post-it-Menü) und über ⋯ nach hinten legen, Strg+P: Rahmen als PDF speichern und das ganze Board als Poster aus mehreren A4-Seiten drucken, Baustein in die Bibliothek legen und
   nach Neuladen in einem anderen Board wiederfinden.
   Moderation (0.6): Timer 1 min stellen (zweite Person sieht ihn, hält an, +1 min, Gong am Ende), „Alle zu mir holen“,
   Hintergrund auf Kästchen/Himmel, Rahmen über ein Post-it ziehen und einfärben (Post-it bleibt anklickbar), Rahmen sperren und
   entsperren, Rahmen verbergen (Leser sehen ihn nicht, auch nicht nach Neuladen) und wieder einblenden, Bild mit Passepartout,
   `.excalidraw`-Datei ablegen, eine HTML-Seite hochladen (wird eingebettet; im neuen Tab bleibt sie abgeschottet).

## Bitte prüfen

- Dürfen die Clients youtube.com / vimeo.com erreichen? (sonst bleiben Videos schwarz)
- Proxy entfernt keinen `Referer`-Header (YouTube-Fehler 153)
- Speicher: Uploads bis 25 MB pro Datei (`MAX_ATTACHMENT_MB`) und 500 MB pro Benutzer und Stunde (`UPLOAD_MB_PER_HOUR`), DB-Wachstum beobachten
- Missbrauchsschutz: Anmeldung 30 Versuche/Minute je IP, API 600 Anfragen/Minute je Benutzer. Hinter einem Proxy `TRUST_PROXY` richtig setzen, sonst teilen sich alle die IP des Proxys.
- Admins (`ADMIN_USERS` / Keycloak-Rolle) können jedes Board öffnen. Ein Board aus dem persönlichen Bereich einer anderen Person
  erscheint bei ihnen als „Boards von …“ mit dem Hinweis „Admin-Zugriff“ – nicht in „Mit mir geteilt“, solange es nicht geteilt ist
- Fett/kursiv/unterstrichen sind eigene Schriftdateien (`client/src/fonts/`, SIL OFL) – sie werden vom eigenen Server geladen
- Power BI: MakaBoard muss über **HTTPS** laufen; die Clients müssen `app.powerbi.com` und `login.microsoftonline.com` erreichen
  und die Anmeldung in eingebetteten Seiten zulassen (Edge/Chrome mit Firmenkonto: Standard). Rechte bleiben in Power BI.

- Bibliothek: pro Person höchstens 500 Bausteine / 0,9 MB in der Datenbank (Tabelle `user_library`), Teil des normalen Backups.
- HTML-Uploads sind ab 0.6 erlaubt und laufen abgeschottet (Sandbox-CSP ohne eigene Herkunft, kein Nachladen). Wer das nicht will:
  `html`/`htm` in `server/src/files.ts` wieder in `BLOCKED_EXT` eintragen.
- Timer laufen nur im Speicher des Servers – nach einem Neustart sind laufende Timer weg (Boards und Hintergrund bleiben).

## Zum Mitentwickeln für Fachanwender

Fachanwender können kleine Änderungen selbst mit GitHub Copilot umsetzen (Übungen: `docs/UEBUNGEN.md`).
Ein Überblicksvideo für neue Nutzer entsteht per Skript (`npm run demo:video`, `docs/DEMOVIDEO.md`) –
nur gegen eine Test-Instanz laufen lassen.
Hilfreich ist: ein internes Git-Repository (Fork) mit Schreibrecht, eine Test-Instanz (gleiche Compose-Datei,
eigene Datenbank) und eine kurze Abnahme, bevor etwas auf die produktive Instanz geht.
