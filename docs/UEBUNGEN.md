# Übungen: MakaBoard mit GitHub Copilot weiterentwickeln

Für den Einstieg ohne Programmiererfahrung. Jede Übung ist klein, sichtbar und in 15–60 Minuten machbar.
Copilot schreibt den Code – du beschreibst, was du willst, prüfst das Ergebnis im Browser und entscheidest.

## Einmal einrichten (mit dem Entwickler, ca. 1 Stunde)

1. VS Code installieren, Erweiterungen **GitHub Copilot** und **GitHub Copilot Chat**, mit dem Firmen-GitHub-Konto anmelden.
2. Node.js 22 installieren, Repository klonen (`git clone …`), im Ordner `npm install`.
3. Lokale Datenbank: `docker run -d --name makaboard-db -e POSTGRES_PASSWORD=dev -p 5432:5432 postgres:16-alpine`
4. Datei `.env.dev.example` kopieren und `.env.dev` nennen (Inhalt passt so). Dann zwei Terminals in VS Code:
   - `npm run dev:server`
   - `npm run dev:client` → Browser: http://localhost:5173 (Anmeldung ohne Passwort, nur lokal!)
5. Copilot-Chat öffnen (Sprechblase rechts oben), Modus **Agent** wählen. Damit darf Copilot Dateien ändern;
   jede Änderung zeigt er an, du klickst **Keep** oder **Undo**.

Faustregeln: eine Übung = ein Git-Commit. Vorher committen, dann ist jedes Experiment rückgängig zu machen
(`git restore .`). Fehlermeldungen einfach in den Chat kopieren.

## Stufe 1 – Aussehen ändern (nur eine Datei)

**1. Neue Post-it-Farbe „Mint“**
> Prompt: „Füge in client/src/tools/postit.ts eine neunte Post-it-Farbe ‚Mint‘ (#c8f5e0) hinzu.“
> Prüfen: Board öffnen → Pfeil neben „Post-it“ → neue Farbe da?

**2. Begrüßung auf der Anmeldeseite ändern**
> Prompt: „Ändere in client/src/pages/LoginPage.tsx die Überschrift in ‚…‘.“
> Lernziel: wo Texte stehen, wie die Seite neu lädt.

**2b. Neue Textmarker-Farbe „Lila“**
> Prompt: „Füge in client/src/tools/pen.ts beim Textmarker die Farbe Lila (#cc5de8) hinzu.“
> Prüfen: Pfeil neben dem Stift → Textmarker → neue Farbe da? Damit über einen Text malen.

**3. Hauptfarbe (Königsblau) ändern**
> Prompt: „Ändere die Akzentfarbe in client/src/styles.css von #2f49d1 auf das Grün #1e7a4f, auch in der Excalidraw-Anpassung.“

## Stufe 2 – kleine Funktion

**4. Tastenkürzel: N legt ein Post-it an**
> Prompt: „Wenn auf dem Board die Taste N gedrückt wird und gerade kein Text bearbeitet wird, soll ein gelbes Post-it in der Bildschirmmitte entstehen. Nutze insertPostit aus client/src/tools/postit.ts und baue das in client/src/pages/BoardPage.tsx ein, ähnlich wie die Alt+Pfeil-Kürzel.“

**5. Post-it-Zähler**
> Prompt: „Zeige in der Kopfzeile des Boards (board-title) die Anzahl der Post-its an, z. B. ‚12 Notizen‘.“
> Lernziel: Daten aus der Zeichenfläche lesen (`api.getSceneElements()`).

**5b. Neue Flussdiagramm-Form „Stern“**
> Prompt: „Füge in client/src/tools/flow.ts eine Form ‚Stern‘ (fünf Zacken) hinzu: outline als Punkteliste wie beim Sechseck (‚Vorbereitung‘), box so, dass die Seitenmitten auf dem Umriss liegen, und in FLOW_ORDER eintragen.“
> Prüfen: Formen-Menü zeigt den Stern mit Vorschau; einfügen, lostippen, mit einem Pfeil verbinden.

**6. Vorlage „Retrospektive“**
> Prompt: „Ergänze in der Werkzeugleiste (client/src/board/Toolbar.tsx) einen Button ‚Vorlage‘, der drei Rahmen ‚Gut gelaufen‘, ‚Verbessern‘, ‚Maßnahmen‘ nebeneinander einfügt (convertToExcalidrawElements, type frame).“

**6b. Suche: nur Post-its**
> Prompt: „Ergänze in client/src/board/SearchPanel.tsx einen Schalter ‚nur Post-its‘, der die Treffer von searchScene (client/src/tools/search.ts) auf kind ‚Post-it‘ filtert. Ergänze eine Prüfung in tests/unit/search.test.ts.“
> Lernziel: reine Logik (search.ts) von der Oberfläche trennen und einzeln testen.

**6c. Papierformat A5 zum Drucken**
> Prompt: „Ergänze in client/src/tools/print.ts das Papierformat A5 (148 × 210 mm) in PAPERS und prüfe in tests/unit/print.test.ts, dass eine Seite A5 hoch den richtigen Inhaltsbereich hat.“
> Lernziel: reine Rechenlogik (Seitenplan) ändern und mit einem Einzeltest absichern.

**6d. Deckkraft-Schnellwahl**
> Prompt: „Ergänze im Stil-Menü (StyleMenu in client/src/board/SelectionBar.tsx) drei Knöpfe 25 %, 50 %, 100 % unter dem Regler. Nutze setOpacity aus client/src/tools/style.ts mit commit = true und ergänze eine Prüfung in tests/unit/style.test.ts.“
> Lernziel: vorhandene Logik wiederverwenden statt neu schreiben; warum ergibt ein Klick genau einen Schritt für Strg+Z?

## Stufe 3 – mit Server (gemeinsam mit dem Entwickler)

**7. Board duplizieren** – Button auf der Board-Karte in der Übersicht, neuer API-Endpunkt in `server/src/api.ts`.

**8. Kopfzeile ein-/ausschalten** – in der Tabellen-Leiste ein Knopf „Kopfzeile“, der die erste Zeile ohne Tönung zeigt.
> Prompt: „Füge in client/src/board/SelectionBar.tsx im Tabellen-Modus einen Knopf ‚Kopfzeile‘ hinzu. Die Logik gehört nach client/src/tools/table.ts (Farben HEADER/BODY). Erst erklären, dann bauen.“

## Stufe 4 – Richtung Lean-Board (Planung zuerst)

**9. Zusätzliche Frage in der Problemlösungsstory**
> Prompt: „In client/src/tools/lean.ts baut die Funktion pls() die Problemlösungs-Story. Ergänze im Feld ‚4. Wirksamkeitsüberprüfung‘ die Frage ‚Nach 3 Monaten noch wirksam?‘ mit Schreiblinie (wie ‚Ergebnis:‘). Erst erklären, welche Zahlen du änderst.“
> Prüfen: Vorlage einfügen, am Rahmen verschieben und größer ziehen – die neue Zeile wandert und wächst mit.

**10. Vorlage „Turtle-Diagramm“** – Prozess in der Mitte, sechs Felder drumherum (Eingaben, Ergebnisse, Mittel, Personal, Methoden, Kennzahlen).
> Prompt: „Plane eine Turtle-Vorlage mit dem Builder aus client/src/tools/lean/builder.ts (field, text, header) und einem neuen Eintrag in LEAN_ITEMS. Vorbild ist client/src/tools/lean/sipoc.ts. Noch nichts ändern – zeig mir die Schritte und welche Prüfung in tests/e2e.cjs dazukommt.“

**11. Neue Schicht im OSI-Beispiel** – eine weitere Karte „Load Balancer“ in der Spalte Netzwerk.
> Prompt: „In client/src/tools/lean/architecture.ts stehen die Karten des OSI-Beispiels (cards, flow). Ergänze in Schicht 4 der Spalte ‚Netzwerk‘ eine Prozess-Karte ‚Load Balancer‘ und verbinde sie in flow. Erst erklären, dann bauen; danach npm test.“
> Prüfen: OSI-Beispiel einfügen – die Karte sitzt in ihrer Zelle, der Pfeil trifft sie senkrecht; eine Spalte davor einfügen (+) schiebt sie mit.

**12. Spalten zum Einfügen in einer eigenen Vorlage** – wie Process Mapping und SIPOC.
> Prompt: „Erkläre mir anhand von client/src/tools/grid.ts und client/src/tools/lean/sipoc.ts, welche Kennzeichen (g: 'col', g: 'num', ph) eine Vorlage braucht, damit + / − für Spalten funktionieren, und warum die Hinweistexte in SIPOC beim Einfügen nicht kopiert werden. Dann die Turtle-Vorlage aus Übung 10 so kennzeichnen und eine Prüfung in tests/unit/grid.test.ts ergänzen.“

**13. Feiertage im Zeitplan grau** – in der Darstellung „Tage“ sollen feste Feiertage (1.1., 1.5., 3.10., 25.12., 26.12.) wie Wochenenden getönt sein.
> Prompt: „In client/src/tools/lean/gantt.ts markiert buildAxis die Wochenenden (weekend). Ergänze die festen bundesweiten Feiertage so, dass sie genauso grau erscheinen, und eine Prüfung in tests/unit/gantt.test.ts (z. B. 3.10.2027). Erst erklären, dann bauen.“
> Lernziel: Datumslogik als reine Funktion ändern und mit einem Einzeltest absichern; warum rechnet der Zeitplan mit Tageszahlen statt mit `Date`-Objekten (Zeitzonen, Sommerzeit)?

**14. Timer-Voreinstellung „2 min“** – für kurze Blitzlicht-Runden.
> Prompt: „In client/src/board/SessionTools.tsx stehen die Voreinstellungen des Timers in PRESETS. Ergänze 2 Minuten und sortiere aufsteigend. Was prüft der Server noch einmal (server/src/session.ts, parseTimerAction)?“
> Prüfen: Timer-Knopf rechts oben → „2 min“ → läuft bei einer zweiten Person mit.

**15. Neuer Bildrahmen „Klebestreifen“** – oben ein halbtransparenter Streifen schräg über der Ecke.
> Prompt: „In client/src/tools/imageframe.ts stehen die Bildrahmen-Stile, gezeichnet werden sie in client/src/board/PaperLayer.tsx (Abschnitt ‚Bilder‘). Ergänze einen Stil ‚Klebestreifen‘ und ein Vorschau-Symbol in ImageFrameIcon (SelectionBar.tsx). Erst erklären, dann bauen.“
> Lernziel: Papier-Ebene unter dem Board – warum liegt ein Bildrahmen dort und nicht im Bild selbst?

Das Repository enthält den Skill **apple-design** (`.claude/skills/`). Copilot nutzt ihn automatisch, wenn es um Animationen, Gesten oder Bedienung geht – du kannst ihn auch direkt ansprechen: „Nutze den Skill apple-design und prüfe die Reaktions-Popups.“

## Tipps

- Copilot fragen, bevor er baut: „Erkläre mir, welche Dateien du dafür ändern würdest.“
- Nach jeder Änderung: `npx tsc -p client/tsconfig.json --noEmit` (findet Tippfehler im Code).
- Erst lokal, dann Test-Instanz, dann produktiv – nie direkt auf dem Server ändern.
