# Teststrategie

Zwei Ebenen, beide laufen bei jedem Push automatisch (GitHub Actions, `.github/workflows/ci.yml`).

| Ebene | Befehl | Dauer | Wofür |
|---|---|---|---|
| Einzeltests (`tests/unit/`, Vitest) | `npm test` | ~2 s | Reine Logik ohne Browser und Datenbank |
| Endetest (`tests/e2e.cjs`, Playwright + Chrome) | `npm run test:e2e` | 2–10 min | Abläufe mit mehreren Nutzern, Live-Abgleich, Rechte, Speichern |

## Was wohin gehört

- **Einzeltest**, wenn sich etwas als Funktion mit Eingabe und Ergebnis prüfen lässt:
  Rechte (`server/src/access.ts`), Kontingente (`limits.ts`), Geometrie der Verbinder,
  Tabellen-Layout, Abgleich der Lean-Rahmen (verschieben, löschen, wiederherstellen, Größe), Spalten und Bahnen
  in Raster-Vorlagen (`tests/unit/grid.test.ts`: einfügen, entfernen, bis auf eine Spalte verkleinern – alles bleibt im Rahmen,
  Kopfzeile und Legende werden nie kopiert), Aussehen neuer Verbindungen (`connectors.test.ts`), Board-Suche und Prüfung der Bibliotheksdaten (`search.test.ts`), Ausrichten/Verteilen (`arrange.test.ts`), Post-it-Vermerk und Kürzel der Excalidraw-Aktionen (`stamp.test.ts`), Seitenplan beim Drucken (`print.test.ts`), Deckkraft und Kanten (`style.test.ts`), Zeitachse/Untertitel/Tonmischung des Produktvideos (`demovideo.test.ts`), SIPOC-Spalten (`grid.test.ts`), Zeitplan/Gantt (`gantt.test.ts`: Kalenderwochen nach ISO 8601 am Jahreswechsel, Zeitachsen je Darstellung, Einrasten beim Ziehen und Längeändern, Rechteck → Balken, Strg+D → nächste freie Zeile, rote Linie nur vorwärts, Zeitachsen-Wechsel ohne Terminverlust, Zeile anhängen), Vorlagen-Rahmen kopieren (Strg+D: Teile bleiben in der Kopie, `lean.test.ts`), Excalidraw-Dateien einlesen und Ids/Bindungen umschreiben (`importscene.test.ts`), Rahmenfarbe in `customData` (`frames.test.ts`), Timer/Hintergrund/„Alle holen“ im Server (`session.test.ts`), verborgene Rahmen für Leser (`visibility.test.ts`).
  Excalidraw läuft dafür in jsdom; `tests/unit/setup-dom.ts` ersetzt Schriften und Textmessung grob.
- **Endetest**, wenn mehrere Nutzer, der Server, die Datenbank oder echte Bedienung beteiligt sind:
  Anmeldung, Teilen, Live-Änderungen, Upload, Kontextleiste, Menüs, Missbrauchsschutz, Griffe + / − an Raster-Vorlagen
  mit Strg+Z (Fokus bleibt auf dem Board), senkrechte Pfeilenden, übernommener Linienstil, Laserpointer, Suche (Strg+F), Bibliothek pro Person, Ausrichten/Verteilen mit Strg+Z, Post-it-Vermerk (aus = keine Spur, live bei anderen), Mehr-Menü, Hauptmenü vor der Werkzeugleiste, Drucken / PDF (echte PDF mit `page.pdf()`: eingebettete Schriften, Seitengröße; Poster mit Klebekante; Bereich aufziehen), Stil (Deckkraft per Regler samt Text und Vermerk, Pfeiltasten im Regler, Strg+Z, Kanten rund/eckig, Umschalter nur wo unterstützt), SIPOC mit Spalte +, Zeitplan (Dialog, Balken mit der Maus ziehen + Strg+Z, Strg+D, Rechteck zeichnen, Zeile +, Zeitachse ändern + Strg+Z, rote Linie heute), Vorlagen-Rahmen per Strg+D kopieren.
  Ab 0.6 steht ein Teil in `tests/e2e-tools.cjs` (eigenes Board, aufgerufen aus `e2e.cjs`): `.excalidraw` ablegen, Rahmen-Klicks,
  Bildrahmen, HTML-Sandbox (Kopfzeilen und echter Zugriffsversuch aus der Seite), Hintergrund, Timer mit Gong, „Alle zu mir holen“,
  Verbergen (auch Rohdaten der Verbindung einer Leserin) und Sperren – jeweils mit einer Leserin (Vera), deren Versuche der Server abweist.
- Neue Funktion: mindestens eine Prüfung auf der passenden Ebene. Fehler gefunden: zuerst eine Prüfung,
  die ihn zeigt, dann die Korrektur.

## Regeln gegen wacklige Tests

- Auf einen **Zustand** warten (`waitForSelector`, `waitForFunction`, Datenbank abfragen bis Ergebnis),
  nicht auf eine feste Zeit. Kurze `sleep()` nur für das Nachrendern von Excalidraw.
- Ein Test, der ohne Codeänderung mal rot, mal grün ist, wird sofort auf Zustandswarten umgestellt.
- Der Endetest prüft am Ende die Anmeldebremse und sperrt dabei die eigene IP eine Minute lang –
  zwei Läufe direkt hintereinander brauchen also eine Minute Pause.

## Noch nicht abgedeckt (bewusst)

- Lasttests mit vielen gleichzeitigen Nutzern
- Pixelgenaue Vergleiche von Bildschirmfotos (zu wartungsintensiv; Fotos liegen bei Fehlern im CI-Lauf)
- Verschiedene Browser (nur Chrome)
