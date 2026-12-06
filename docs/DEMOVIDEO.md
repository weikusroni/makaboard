# Produktvideo

Ein kurzes Überblicksvideo (rund 70 Sekunden, 1920×1080, Sprecherstimme, Musik, Untertitel) für alle, die MakaBoard zum ersten Mal sehen.
Es wird **nicht von Hand aufgenommen**, sondern per Skript im echten Browser abgespielt und geschnitten.
Nach jeder Änderung an der Oberfläche lässt es sich mit einem Befehl neu erzeugen.

## Ablauf

1. **Stimme** je Szene (siehe unten) – oder keine, dann nur Untertitel.
2. **Aufnahme**: Playwright spielt das Drehbuch in Chrome ab (Anna legt ein Board an, Post-its, Lean-Vorlage,
   Ben arbeitet live mit, Laserpointer, Drucken in A0). Bilder kommen direkt aus Chrome (DevTools-Screencast),
   dadurch schärfer als Playwrights eingebautes Video. Ein eingeblendeter Mauszeiger mit Klick-Ring,
   Untertitel und Titelkarten stammen aus `scripts/demo-video/overlay.js` – nur bei der Aufnahme, nie in der App.
3. **Schnitt** mit ffmpeg: Bildfolge auf 30 fps, Stimmen an ihren Startpunkten (mit etwas Klangbearbeitung),
   Musik darunter, die beim Sprechen leiser wird, Lautheit −16 LUFS, Ein-/Ausblenden, H.264.

Ergebnis in `demo-video-out/` (nicht im Repository):

| Datei | Wofür |
|---|---|
| `makaboard-demo.mp4` | das Video |
| `makaboard-demo.srt` | Untertitel, z. B. zum Hochladen auf YouTube |
| `makaboard-demo.jpg` | Vorschaubild |
| `timeline.json` | Zeitpunkte der Szenen (zur Kontrolle) |

## Veröffentlichte Fassung

`docs/media/makaboard-demo.mp4` (+ `.jpg`, `.srt`) ist in beiden READMEs verlinkt. Nach einer neuen Aufnahme ersetzen:

```bash
ffmpeg -i demo-video-out/makaboard-demo.mp4 -c:v libx264 -preset veryfast -crf 24 -c:a aac -b:a 96k -movflags +faststart docs/media/makaboard-demo.mp4
cp demo-video-out/makaboard-demo.srt docs/media/
```

Jede neue Fassung macht das Repository um rund 3 MB größer. Darum nur bei größeren Änderungen der Oberfläche neu einchecken,
besser noch als Anhang eines GitHub-Release ablegen und dort verlinken.

## Starten

Gleiche Umgebung wie der Endetest (`README.de.md`, „Entwicklung und Tests“): App gebaut und gestartet,
Mock-OIDC (`npm run mock-oidc`) **oder** `AUTH_MODE=dev`, Playwright global, Chrome, ffmpeg, Node ab 22.18.

```bash
NODE_PATH=$(npm root -g) npm run demo:video                 # mit Stimme, falls vorhanden
NODE_PATH=$(npm root -g) npm run demo:video -- --no-voice   # nur Untertitel
```

| Option / Variable | Wirkung |
|---|---|
| `--no-voice` | ohne Stimme, Szenenlänge aus der Textlänge geschätzt |
| `--no-music` | ohne Hintergrundmusik |
| `DEMO_MUSIC_VOLUME` | Musiklautstärke vor dem Mischen, Standard `0.35` (eigene Datei `0.3`) |
| `--no-captions` | Untertitel nicht ins Bild (dann `.srt` mitliefern) |
| `--keep-frames` | Einzelbilder behalten (Fehlersuche) |
| `APP_URL` | Adresse der App (Standard `http://localhost:3000`) |
| `CHROME_PATH` | eigener Chrome |
| `DEMO_OUT` | Ausgabeordner |
| `DEMO_CRF` | Qualität/Größe, Standard `18`; `24` für die Kopie in `docs/media/` |
| `DEMO_PRESET` | x264-Preset, Standard `veryfast`; `slow` = beste Qualität, dauert länger |

Die Aufnahme legt die Nutzer *Anna Berger* und *Ben Weber* (`anna.berger@example.com`, `ben.weber@example.com`)
und den Raum „Team Linie 3“ an; Räume früherer Aufnahmen mit diesem Namen löscht sie vorher.
**Nur gegen eine Test-Instanz laufen lassen, nie gegen den Echtbetrieb.** Nach einem Endetest eine Minute warten
(Anmeldebremse).

## Stimme

Für jede Szene wird in dieser Reihenfolge gesucht:

1. **Eigene Aufnahme**: `demo-video-out/stimme/<szene>.wav` (oder `.mp3`, `.m4a`), z. B. `stimme/intro.wav`.
   Klingt am natürlichsten. Die Szene läuft so lange wie die Aufnahme.
2. **Piper** (Open-Source-Sprachsynthese, läuft lokal, keine Daten an Dritte). Modell als `.onnx` (+ `.onnx.json`)
   nach `demo-video-out/stimme-modell/` legen oder mit `DEMO_VOICE_MODEL=/pfad/modell.onnx` angeben:
   ```bash
   pip install piper-tts
   # gute Qualität (Hugging Face):
   python3 -m piper.download_voices de_DE-thorsten-high
   # oder ältere, kleinere Fassung (GitHub, 16 kHz):
   curl -LO https://github.com/rhasspy/piper/releases/download/v0.0.2/voice-de-thorsten-low.tar.gz
   ```
   Das veröffentlichte Video nutzt **Thorsten** (Datensatz CC0, frei nutzbar), Fassung *low*. *high* klingt deutlich natürlicher.
   Ebenfalls CC0: *Kerstin* (weiblich). Andere deutsche Stimmen haben eingeschränkte Lizenzen (z. B. *pavoque*: nicht kommerziell).
   `DEMO_VOICE_SPEED` steuert das Tempo (Standard `1.08`, größer = langsamer). Erzeugte Dateien liegen in `demo-video-out/tts/`.
   Englische Begriffe spricht die deutsche Stimme falsch aus – dafür hat jede Szene neben `say` (Untertitel) ein `speak`
   in Lautschrift („Lien-Tiems“, „Sipock“, „Gitt-Häbb“). Klingt ein Wort falsch: `speak` anpassen, neu erzeugen.
3. **Keine Stimme**: nur Untertitel.

## Musik

Standard: eine selbst erzeugte, ruhige Begleitmusik (`music.mts`: C-Dur, 84 BPM, Flächen, gezupfte Arpeggios, weicher Beat) –
keine Lizenzfragen, jedes Mal gleich. Eigene Musik hat Vorrang: `demo-video-out/musik.mp3` (oder `.wav`, `.m4a`, `.ogg`)
ablegen, sie wird geschleift und ausgeblendet. Lizenzfreie Quellen z. B. YouTube Audio Library oder Pixabay Music –
Lizenzbedingungen selbst prüfen.

Die Szenen-Ids stehen in `scripts/demo-video/scenes.mts`: `intro`, `board`, `postits`, `lean`, `live`, `laser`, `print`, `outro`.

## Drehbuch ändern

Nur `scripts/demo-video/scenes.mts` anfassen: je Szene `id`, `say` (Untertitel, höchstens 160 Zeichen), `speak` (Aussprache für die Stimme, optional)
und `run` (Handlung). Hilfen in `stage.mts`: `click`, `moveTo`, `type`, `drag`, `press`, `pause`, `card`, `untilSpoken`.
Kamerafahrten über die Board-API (`camera`, `focus` in `scenes.mts`). Eine Szene dauert, bis Handlung **und**
Sprechertext fertig sind. Neue Lean-Vorlagen zeigen: in der Szene `lean` den Menüeintrag austauschen.

Reine Logik (Zeitachse, Untertitel, Tonmischung, Bildfolge) liegt in `plan.ts` und ist in `tests/unit/demovideo.test.ts` geprüft.
Typprüfung: `npm i --no-save playwright && npx tsc -p scripts/demo-video` (läuft auch in der CI).

## Bildschirmfotos

`NODE_PATH=$(npm root -g) npm run demo:screenshots` baut im echten Browser ein Beispiel-Board auf (Post-its, Mindmap,
Dateien, Tabelle, Problemlösungsstory mit ausgefüllten „weil …“-Feldern; Ben arbeitet live mit, Reaktionen, Druckdialog)
und schreibt `docs/screenshots/*.png` neu (1440×900 bei Faktor 1,5). Skript: `scripts/demo-video/screenshots.mts`,
Raum „KVP Linie 3“ (wird vorher gelöscht). Nach einer Änderung der Oberfläche einfach neu laufen lassen.

## Grenzen

- Native Auswahllisten (z. B. Papierformat) erscheinen nicht im Bild; das Skript setzt den Wert direkt.
- Piper-Stimmen sind ordentlich, aber hörbar synthetisch (*low* mehr als *high*). Die eigene Stimme klingt am besten.
- Die erzeugte Musik ist bewusst schlicht. Wer mehr will, legt ein eigenes Stück ab.
- Das Video zeigt nur, was das Drehbuch vorgibt. Bricht eine Szene ab (z. B. Knopf umbenannt), muss das Drehbuch nachgezogen werden.
- Zoom-Effekte im Schnitt und ein Hochformat für Shorts gibt es noch nicht.
