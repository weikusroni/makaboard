<p align="center"><img src="client/public/logo.svg" alt="MakaBoard" width="420"></p>

# MakaBoard

Selbst gehostetes Team-Whiteboard (Open-Source-Alternative zu Miro), gebaut auf [Excalidraw](https://github.com/excalidraw/excalidraw) (MIT-Lizenz). English: [README.md](README.md)
Anmeldung über **Keycloak** (OpenID Connect), Daten in **PostgreSQL**, Betrieb mit **Docker Compose**.

**MakaBoard in 70 Sekunden** – aufs Bild klicken zum Abspielen:

[![MakaBoard-Produktvideo](docs/media/makaboard-demo.jpg)](docs/media/makaboard-demo.mp4)

![Board](docs/screenshots/board.png)

| Lean-Vorlagen (Problemlösungsstory mit 5×Warum) | Drucken / PDF bis A0 |
|---|---|
| ![Lean-Vorlage](docs/screenshots/lean.png) | ![Druckdialog](docs/screenshots/print.png) |

| Tabellen | Reaktionen | Wer schreibt gerade |
|---|---|---|
| ![Tabelle](docs/screenshots/table.png) | ![Reaktionen](docs/screenshots/reactions.png) | ![Wer schreibt](docs/screenshots/presence.png) |

| Post-its | Dateien mit Vorschau |
|---|---|
| ![Post-its](docs/screenshots/sticky-notes.png) | ![Dateien](docs/screenshots/files.png) |

## Funktionen

| Bereich | Umsetzung |
|---|---|
| Optik | Punktpapier als Hintergrund (läuft mit Zoom und Verschieben mit), weiche Schatten unter Post-its, Karten und Videos. **Hintergrund** rechts oben: Punkte, Kästchen oder leer und eine Farbe (auch „Tafel“ und „Nacht“) – gilt für alle, wird mit dem Board gespeichert |
| Formen, Pfeile, Rahmen, Freihand, Text, Bilder | Excalidraw (Strg + Pfeiltaste legt verbundene Formen an). **Rahmen** lassen sich über die Leiste einfärben; ihre Fläche bleibt für Klicks durchlässig – ein Rahmen wird nur am **Rand oder Titel** gegriffen, auch wenn er später über Elemente gezogen wurde. **Bilder** bekommen in der Leiste einen Rahmen: ohne, Linie, Passepartout, Sofortbild, Schatten, schwebend |
| Moderation | Rechts oben für Bearbeiter: **Timer** für alle (1–25 min oder eigene Dauer, Anhalten, +1 min, Gong am Ende – sichtbar oben in der Mitte, auch für Leser), **Alle zu mir holen** (alle sehen danach deinen Ausschnitt), **Hintergrund**. Am Rahmen: **Sperren** (Rahmen und Inhalt lassen sich nicht mehr verschieben, Plakette „Gesperrt“ mit Entsperren) und **Verbergen** für Leser – zum Präsentieren Schritt für Schritt **Einblenden**. Verborgenes schickt der Server Lesern gar nicht erst (auch nicht im Vorschaubild) |
| Excalidraw-Dateien | `.excalidraw`-Datei aufs Board ziehen (oder mit Strg+V einfügen): Formen, Texte und Pfeile werden als bearbeitbare Elemente eingefügt, nicht als Datei-Karte. Kopierter Excalidraw-Code geht ebenso |
| Flussdiagramme | „Formen“ in der Werkzeugleiste: Rechteck, Ellipse, Raute zum Aufziehen und **17 Flussdiagramm-Formen** (Start/Ende, Prozess, Entscheidung, Daten, Dokument, Unterprozess, Datenbank, Manuelle Eingabe, Vorbereitung, Manuelle Tätigkeit, Verzögerung, Verbinder, Seitenverweis, Zusammenführung, Dreieck, Blockpfeil …) – anklicken oder aufs Board ziehen, dann lostippen |
| Lostippen | Post-it, Form, Pfeil oder Rahmen auswählen und einfach schreiben – der Text wird ersetzt (wie in Miro), statt dass Buchstaben Werkzeuge umschalten. Enter oder Doppelklick bearbeitet den vorhandenen Text |
| Text | In der Leiste über der Auswahl: **Schriftart** (Standard, Klar, Handschrift, Plakativ, Locker, Code), **Größe**, **fett / kursiv / unterstrichen** (bei Standard und Klar), Ausrichtung, Textfarbe, **Hervorheben** (farbiger Hintergrund hinter freiem Text). Gilt immer für den ganzen Text eines Elements |
| Stifte | Stift, **Bleistift** und **Textmarker** (halbtransparent), je drei Stärken und eigene Farben; gezeichnete Striche lassen sich nachträglich ändern |
| Bedienung wie Miro | **Eine Werkzeugleiste links** mit allem (Auswählen, Post-it, Text, Formen, Pfeil, Linie, Stift, Rahmen, Radierer, Tabelle, Mindmap, Wertstrom, Lean, Datei, Link). Knöpfe mit kleinem Dreieck öffnen per Klick ihre Auswahl (Post-it-Farbe, Formen, Stifte). Unten links neben dem Zoom: **„Alles“** zeigt das ganze Board. Keine Leisten oben/unten, keine Eigenschaften-Seitenleiste – Farben und Pfeil-Optionen erscheinen in der Leiste über der Auswahl |
| Verbinden | Ausgewähltes Post-it oder Form zeigt **vier Punkte**: auf ein anderes Element ziehen = Pfeil; über dem Ziel erscheinen **Fangpunkte** (Seitenmitten und Ecken), der Pfeil rastet am nächsten ein. Auch mit dem Pfeil-Werkzeug. Der Pfeil bleibt an seinem Punkt, wenn Formen wandern; ein verschobener Mittelpunkt (Biegung) bleibt erhalten. Ins Leere ziehen → **Auswahl**, was dort entstehen soll (gleiche Form, Post-it, Prozess, Entscheidung, Start/Ende, Daten, Dokument, Mensch …); nur klicken = gleiche Form daneben. Pfeile laufen **senkrecht in die Karte** (auch Bögen), nicht schräg oder über sie hinweg. Eine neue Verbindung **übernimmt das Aussehen** der vorhandenen Verbindung des Elements: Linie bleibt Linie, Pfeil bleibt Pfeil (z. B. im N5W-Baum). Pfeil anklicken → **gerade, Bogen oder rechtwinklig**, durchgezogen/gestrichelt/gepunktet, drei Stärken, Spitzen an Anfang und Ende (Pfeil, Dreieck, Punkt, Raute, Balken), Richtung umkehren, Farbe, Beschriftung (lostippen) |
| Post-its | Werkzeugleiste: „Post-it“ anklicken und lostippen oder aufs Board ziehen; 8 Farben, Handschrift, leicht angehobene Ecken. Ausgewählte Post-its lassen sich über die Leiste darüber umfärben |
| Stil | Knopf **Stil** (halber Kreis) in der Leiste über der Auswahl: **Deckkraft** 0–100 % – auch für mehrere Objekte, Beschriftung und Post-it-Vermerk werden mit durchsichtig, Rahmen bleiben ausgenommen; **Kanten rund/eckig** für Rechteck, Raute und Post-it (bei anderen Formen ausgeblendet). Ziehen zeigt live, Loslassen = ein Schritt für Strg+Z |
| Tabellen | „Tabelle“ in der Werkzeugleiste: Doppelklick oder Lostippen bearbeitet eine Zelle, **Tab** springt weiter (am Ende entsteht eine neue Zeile), Pfeiltasten wechseln die Zelle. Zeilen und Spalten **an jeder Stelle einfügen**: Tabelle auswählen, dann die **+**-Punkte links (Zeile) bzw. unter der Tabelle (Spalte) anklicken – eine blaue Linie zeigt vorher, wo sie entsteht; löschen über die Leiste. Aus Excel kopierte Zellen mit **Strg + V** einfügen → fertige Tabelle |
| Lean-Vorlagen | Orangefarbener Knopf **„Lean“** in der Werkzeugleiste, Menü mit Vorschaubildern: **Problemlösungs-Story (PLS)** wie die Papiervorlage – Kopf mit Thema/Bereich, Ziel, Name/Team, Moderator, Datum, PLS-Nr.; Felder im Uhrzeigersinn 1 Problemdarstellung → 2 Problemursache (großer 5×Warum-Bereich mit Spalten Grundproblem, Warum 1–5 und Baum, wahlweise **Ishikawa** mit 6 M) → 3 Maßnahmen (Tabelle, 12 Zeilen) → 4 Wirksamkeitsüberprüfung; **Kata-Storyboard** (Herausforderung, Ziel- und Ist-Zustand, Hindernisse, die fünf Coaching-Fragen, Experimente-Tabelle), **SIPOC** (Lieferant, Eingabe, Prozess, Ergebnis, Kunde – Spalten +/−, Reihenfolge P → O → C → I → S im Hinweis), **Zeitplan (Gantt)** (Dialog: Darstellung in **Tagen**, **Kalenderwochen**, **Monaten** oder **Quartalen** und Zeitraum von–bis; Zeitachse in Stufen – z. B. Monat/KW/Tag mit grauen Wochenenden, KW nach ISO 8601; je Aufgabe eine Zeile, Zeilen +/−; Balken und Meilensteine rasten nach dem Ziehen in die Spalten ein, ein Rechteck in einer Zeile wird zum Balken, Strg+D legt die Kopie in die nächste freie Zeile; rote Linie = heute; über „Zeitachse“ am Rahmen später umschalten – Termine bleiben), **DMAIC** in Runden (Hypothese aufstellen, messen/testen, analysieren, verbessern, kontrollieren, Rückpfeil „nächste Runde“, Runden-Protokoll), **Makigami** (Bahnen je Stelle, Zeiten, Probleme, Ideen, Kennzahlen), **Process Mapping** (Abteilungen × Schritte: je Aufgabe ein Post-it in die Bahn der ausführenden Abteilung, darunter Ausführungs- und Durchlaufzeit je Schritt, rechts die Summen, Legende und Kennzahlen), N5W-Baum und Ishikawa auch einzeln. **IT-Architektur:** **OSI-Referenzmodell** (7 Schichten mit Symbol, Bedeutung, Dateneinheit und Beispielen, Spalten für eure Systeme, TCP/IP-Zuordnung, Senden/Empfangen), **OSI-Beispiel** (Web-App mit Datenbank, ausgefüllt mit Flussdiagramm-Formen inkl. Mensch und Datenbank) und **Data Lakehouse** als großes Schichtenmodell (Quellen → Erfassung → Bronze → Silber → Gold → Bereitstellung → Nutzung, Domänen als Spalten, Katalog, Zugriff, Datenqualität und Betrieb quer über alle Schichten). **Spalten und Bahnen einfügen/entfernen** (Process Mapping, SIPOC, Makigami, OSI, Lakehouse): Rahmen anklicken → **+ / −** über den Spalten bzw. links an den Bahnen; alles dahinter rückt nach, der Rahmen wächst mit, Strg+Z holt es zurück. Felder, Überschriften und Gräten sind gesperrt – Post-its darauf kleben, ohne dass etwas verrutscht. Verschoben, vergrößert (Felder, Kästchen und Tabellen wachsen mit; Post-its und eigene Elemente im Rahmen wandern anteilig mit) und gelöscht wird die Vorlage über den Rahmen (Namen anklicken). Was ganz im Rahmen liegt, gehört automatisch dazu. Tabellen einer Vorlage füllen immer ihr Feld – auch mit zusätzlichen Zeilen; Kopffelder und Kästchen anklicken und lostippen. Ausgefüllt als **PDF** (A3) herunterladen: Rahmen anklicken → „PDF“ in der Leiste |
| Wertstromanalyse | „Wertstrom“ in der Werkzeugleiste: alle üblichen Symbole (Prozess, Datenkasten, Lieferant/Kunde, Bestand, Push-Pfeil, Supermarkt, Pull, FIFO, Puffer, LKW, Produktionssteuerung, Info manuell/elektronisch, Produktions-/Entnahme-/Signalkanban, Kanban-Posten, Kanban im Los, Nivellierung, Go & See, Kaizen-Blitz, Mitarbeiter, Zeitlinie) oder ein fertiges Gerüst für den Ist-Wertstrom in drei Größen (**klein** 2, **mittel** 4, **groß** 6 Prozesse – mit Datenkästen, Beständen und passender Zeitlinie). Das Menü zeigt jedes Symbol als Vorschau; anklicken oder aufs Board ziehen. Jedes Symbol ist eine Gruppe – Doppelklick ändert die Beschriftung |
| Reaktionen | 👍 ❤️ 😂 😮 🎉 👀 ✅ ❓ 👎 🔥 an Post-its und Karten, z. B. als Lesebestätigung. Auch mit Leserechten möglich; Klick auf eine Reaktion = mitreagieren, Namen im Tooltip |
| Wer arbeitet woran | Mauszeiger mit Namen, farbiger Rahmen um das, was andere gerade ausgewählt haben, mit Namensschild (Vorname, beim Schreiben mit Stift). Text erscheint schon während des Tippens |
| Dateien | PDF, Word, Excel, PowerPoint, Text, CSV, ZIP, Videos … über „Datei“, Drag & Drop aus dem Explorer oder Strg + V. Karte mit echter Vorschau (PDF: erste Seite, Word: Text, Excel: Tabelle, PowerPoint: erste Folie). Doppelklick öffnet PDFs, Bilder und Videos im Board, alles andere wird heruntergeladen. **HTML-Seiten** (z. B. eine Präsentation als Webseite) werden als lebende Seite eingebettet – abgeschottet vom Board (siehe Sicherheit) |
| Links, Videos, Power BI | „Link“ oder einfach einfügen/ablegen: YouTube- und Vimeo-Links werden als Video eingebettet, **Power-BI-Berichte** als lebender Bericht (siehe unten), SharePoint-/Office-Links und Webseiten als Karte |
| Mindmaps | „Mindmap“: Start aus einer Auswahl mit Vorschau (Leer, Ideen sammeln, Projekt planen, Ursachen 6 M, Besprechung, SWOT) → Punkte im Editor vorausfüllen (**Enter** neue Zeile, **Tab** einrücken, **Strg + Enter** einfügen) oder eine vorhandene Gliederung einfügen. Die Mindmap wird beidseitig mit geschwungenen Ästen angeordnet. Knoten auswählen: **+-Punkte** (außen Unterpunkt, oben/unten Nachbar), **Alt + →** Unterpunkt, **Alt + ↓** Nachbarpunkt, „Ordnen“ ordnet neu an |
| Übersicht | **Meine Boards** (persönlicher Bereich), **Mit mir geteilt**, Team-Räume; Boards mit echtem Vorschaubild |
| Rechte | Jedes Board einzeln teilen: Personen mit **Lesen** oder **Bearbeiten** einladen. Zusätzlich Team-Räume mit Rollen **Besitzer / Bearbeiten / Lesen** und optional „alle Angemeldeten dürfen lesen/bearbeiten“. Es gilt das höhere Recht; Änderungen wirken sofort, auch bei offenen Boards |
| Drucken / PDF | **Strg+P** oder Menü links oben: ganzes Board, Auswahl, sichtbarer Ausschnitt, Rahmen oder aufgezogener Bereich auf A4–A0, B2 oder B1 – auf eine Seite eingepasst oder als Poster über mehrere Seiten mit Klebekante. Ausgabe über den Druckdialog: „Als PDF speichern“ ergibt eine **Vektor-PDF** (Text bleibt Text, scharf in jeder Vergrößerung, durchsuchbar), oder direkt auf Drucker/Plotter. Der Dialog zeigt, wie groß die Schrift auf dem Papier wird |
| Export | PNG, SVG, Excalidraw-Datei (Menü links oben). Grenzen: Rahmenfarben und Schatten liegen auf dem Papier und fehlen im Bild; im SVG-Export erscheinen fette/kursive/unterstrichene Texte in einer Ersatzschrift |
| Admins | Keycloak-Rolle `OIDC_ADMIN_ROLE` oder `ADMIN_USERS` → sehen und verwalten alle Räume. Persönliche Bereiche anderer erscheinen als „Boards von …“ (nie als „Meine Boards“) |

**Power BI:** Bericht in Power BI öffnen und die Adresse aus dem Browser einfügen – oder *Datei → Bericht einbetten → Website oder Portal* und den Link bzw. den iframe-Code einfügen. Jeder sieht den Bericht mit dem **eigenen** Microsoft-Konto und den eigenen Power-BI-Rechten; MakaBoard speichert keine Daten daraus. Voraussetzung: MakaBoard läuft über **HTTPS**, und der Browser darf sich in eingebetteten Seiten bei Microsoft anmelden (bei Edge/Chrome mit Firmenkonto üblich). „Im Web veröffentlichen“-Links (`/view?r=…`) funktionieren ohne Anmeldung – nur für öffentliche Daten verwenden.

**Noch nicht enthalten** (Miro hat das): Abstimmungen, Folien-Präsentationsmodus (Rahmen als Folien), Gast-Links für Personen
ohne Konto, Kommentare, Versionsverlauf pro Board, Office-Dateien direkt im Browser bearbeiten (dafür bräuchte es zusätzlich
Collabora oder OnlyOffice).

### Neu in 0.6.0 – Moderation

- **Timer für alle** (rechts oben): Voreinstellungen 1–25 min oder eigene Dauer; läuft oben in der Mitte bei allen
  (auch bei Lesern), Bearbeiter können anhalten, +1 min geben oder beenden; am Ende „Zeit ist um“ mit Gong
  (synthetisch erzeugt, keine Tondatei). Wer die Seite noch nie angeklickt hat, hört den Gong je nach Browser nicht.
- **Alle zu mir holen**: alle anderen springen auf deinen Ausschnitt (eingepasst auf ihre Bildschirmgröße).
- **Hintergrund**: Punkte, Kästchen oder leer, zehn Farben oder eine eigene – für alle, gespeichert mit dem Board.
- **Rahmen sperren**: Rahmen samt Inhalt lassen sich nicht mehr greifen oder verschieben; Plakette „Gesperrt“,
  Entsperren dort. Neue Post-its im Bereich gehen weiter.
- **Rahmen verbergen / einblenden** (Präsentation): Leser sehen verborgene Rahmen samt Inhalt nicht – der Server schickt sie
  ihnen gar nicht erst, auch nicht im Vorschaubild der Übersicht. Bearbeiter sehen sie schraffiert mit Plakette „Verborgen“.
- **Rahmen stören nicht mehr**: Ihre Füllfarbe macht die Fläche nicht mehr „greifbar“ – Klicks gehen an die Elemente darin,
  auch wenn der Rahmen später darübergezogen wurde. Rahmen werden am Rand oder Titel gegriffen. Ältere Boards werden beim Öffnen umgestellt.
- **Bildrahmen**: ohne, Linie, Passepartout, Sofortbild, Schatten, schwebend – damit sich Bilder vom Hintergrund abheben.
- **.excalidraw-Dateien ablegen** fügt Formen, Texte und Pfeile ein (vorher wurde daraus eine Datei-Karte).
- **HTML-Seiten einbetten**: hochgeladene `.html` wird als Seite auf dem Board gezeigt, in einer Sandbox ohne Zugriff auf Board,
  Anmeldung und Speicher.

### Neu in 0.5.5

- **Zeitplan (Gantt)** im Lean-Menü: im Dialog Darstellung (Tage, Kalenderwochen, Monate, Quartale) und Zeitraum von–bis wählen,
  dazu die Anzahl Zeilen; die Spaltenzahl steht sofort da (Warnung bei sehr breiten Plänen, höchstens 370 Spalten).
  Kopf mit Projekt, Verantwortlich und Stand; Zeitachse in zwei bis drei Stufen (Tage: Monat/KW/Tag mit grauen Wochenenden,
  Kalenderwochen: Jahr/Monat/KW nach ISO 8601, Monate: Jahr/Quartal/Monat, Quartale: Jahr/Quartal); Zeilen per + / −
- **Balken rasten ein:** nach dem Ziehen um ganze Tage/Wochen/Monate/Quartale (Dauer bleibt), beim Längeändern auf die
  Spaltengrenze, senkrecht mittig in die Zeile. Ein gezeichnetes Rechteck wird zum Balken, eine Raute zum Meilenstein,
  Strg+D legt die Kopie in die nächste freie Zeile. Termine stehen am Balken – rote Linie = heute (wandert täglich mit)
- **Zeitachse ändern** über den Knopf „Zeitachse“ am Rahmen: z. B. von Kalenderwochen auf Monate umschalten oder den Zeitraum
  verschieben – Balken und Meilensteine behalten ihre genauen Termine, Strg+Z macht es rückgängig
- Korrektur: Lean-Vorlagen lassen sich per **Strg+D** (oder Kopieren/Einfügen) duplizieren – vorher rutschten die gesperrten
  Felder der Kopie zurück ins Original

### Neu in 0.5.4

- **Stil in der Kontextleiste**: Deckkraft 0–100 % (auch bei Mehrfachauswahl, ohne Rahmen) und Kanten rund/eckig für Rechteck,
  Raute und Post-it. Beschriftungen und Post-it-Vermerke werden mit durchsichtig; Pfeiltasten im Regler verschieben nicht die Auswahl
- **SIPOC-Vorlage** im Lean-Menü: fünf Spalten Lieferant, Eingabe, Prozess, Ergebnis, Kunde mit Hinweisen und Start/Ende im Prozess;
  Spalten per + / − einfügen und entfernen

### Neu in 0.5.3

- **Drucken / PDF in Vektorqualität** (Strg+P oder Menü): Bereich wählen oder aufziehen, Papier A4–A0, B2, B1, eine Seite oder
  **Poster** über mehrere Seiten (10 mm Klebekante, gestrichelt markiert, Seiten mit Zeile/Spalte beschriftet). Rahmenfarben und
  Post-it-Vermerke kommen mit. Auch für Leser. Der Rahmen-Knopf „PDF / Drucken“ öffnet den Dialog; das bisherige Bild-PDF bleibt als
  Sofort-Download

### Neu in 0.5.2

- **Post-its mit Datum und Kürzel** – nur wenn man es beim Anlegen einschaltet (Post-it-Knopf → „Auf neuen Post-its vermerken“).
  Der Vermerk („05.12.26 · MW“) steht klein rechts unten, wandert mit und erscheint auch in Bild und PDF. Er lässt sich weder
  bearbeiten noch nachträglich einschalten: ist er aus, speichert MakaBoard nichts darüber, wer das Post-it angelegt hat
- **Mehr-Menü (⋯)** in der Kontextleiste: ganz nach vorne/hinten, eine Ebene vor/zurück, duplizieren, Link anhängen, löschen
- Laserpointer sitzt jetzt oben zwischen Auswählen und Verschieben; das Hauptmenü liegt vor der Werkzeugleiste

### Neu in 0.5.1

- **Ausrichten und Verteilen**: mehrere Objekte auswählen → „Ausrichten“ in der Kontextleiste: links/mittig/rechts, oben/mittig/unten,
  ab drei Objekten waagrecht oder senkrecht mit gleichen Abständen verteilen. Gruppen (Tabellen, Flussdiagramm-Formen) bleiben ganz,
  Rahmen nehmen ihren Inhalt mit, angedockte Pfeile laufen nach. Ein Klick = ein Schritt für Strg+Z

### Neu in 0.5.0 – aus Excalidraw übernommen

- **Laserpointer** (Taste K) in der Werkzeugleiste – auch für Leser, die beim Besprechen etwas zeigen wollen
- **Suche** (Strg+F oder Menü): deutsche Trefferliste über Texte, Post-its, Tabellen, Rahmen-Namen, Dateien und Links; Enter springt weiter, Umschalt+Enter zurück
- **Persönliche Bibliothek** (oben rechts): Auswahl als Baustein ablegen und in jedes Board ziehen – gespeichert pro Person auf dem Server.
  Bilder in Bausteinen werden nicht mitgespeichert. Links zu excalidraw.com (Durchsuchen, Veröffentlichen) sind ausgeblendet, damit Inhalte im eigenen System bleiben

### Neu in 0.4.9

- **Process Mapping** statt Prozesslandkarte (Abteilungen × Schritte, Ausführungs- und Durchlaufzeit, Summen)
- Neue Gruppe **IT-Architektur**: OSI-Referenzmodell, OSI-Beispiel mit Flussdiagramm-Formen, Data Lakehouse
- **Spalten und Bahnen** in Raster-Vorlagen per + / − einfügen und entfernen – der Rest rückt automatisch nach
- Pfeile treffen Karten **senkrecht**; neue Verbindungen **übernehmen Linienart und Spitzen** der vorhandenen
- Neue Flussdiagramm-Form **Mensch / Rolle**; Strg+Z wirkt auch direkt nach einem Klick in Werkzeugleiste oder Griffe

### Neu in 0.4.1

- **Problemlösungs-Story** wie die Papiervorlage (Uhrzeigersinn 1→4, großer 5×Warum-Bereich), Kata-Karte mit den fünf Coaching-Fragen, neue Vorlage **DMAIC**
- Vorlagen-Rahmen lassen sich **vergrößern/verkleinern** – Felder wachsen mit
- **Formauswahl** am Pfeilende, **Linien-Optionen** (rechtwinklig, gepunktet, Stärke, Spitzen, umkehren)
- Werkzeugleiste: ganze Knöpfe öffnen ihre Auswahl, größere Symbole, betonter Lean-Knopf mit Vorschaubildern, **„Alles anzeigen“**
- Wertstrom-Gerüst in drei Größen

### Neu in 0.4.0 – Lean-Werkzeugkasten, Teil 1

- **Problemlösungsstory** mit N5W-Baum oder Ishikawa, **Kata-Storyboard**, **Makigami**, **Prozesslandkarte**, N5W-Baum und Ishikawa einzeln
- Vorlagen als Raster aus gesperrten Feldern in einem Rahmen: Inhalt bleibt beim Verschieben zusammen, Löschen und Rückgängig betreffen die ganze Vorlage

### Neu in 0.3.1

- **Flussdiagramm-Formen** (17 Stück) zum Anklicken oder Aufs-Board-Ziehen
- **Fangpunkte**: Pfeile rasten an Seitenmitten und Ecken ein und bleiben dort, auch wenn Formen wandern
- Pfeil-Mittelpunkt verschieben ließ den Pfeil verschwinden – behoben (ältere Pfeile werden beim Öffnen automatisch repariert)
- **Lostippen** auf Post-its, Formen, Pfeilen und Rahmen statt Werkzeug-Kürzeln
- **Textformat**: Schriftart, Größe, fett, kursiv, unterstrichen, Ausrichtung, Farbe, Hervorheben
- **Stifte**: Stift, Bleistift, Textmarker mit Stärken und Farben
- **Rahmen** einfärben
- **Mindmaps** durchgehend mit geschwungenen Ästen (ältere Mindmaps werden beim Öffnen umgestellt), +-Punkte für neue Zweige
- **Wertstrom-Menü** mit Vorschau jedes Symbols, Symbole aufs Board ziehen
- **Geteilte Boards**: „Zurück“ führt zu „Mit mir geteilt“, Freigabe per Benutzername oder E-Mail erreicht die richtige Person (auch vor der ersten Anmeldung)

### Neu in 0.3.0

- **MakaBoard** mit neuem Logo (vorher „Macaroni“)
- Jedes Board einzeln teilen (Lesen/Bearbeiten), „Meine Boards“ und „Mit mir geteilt“
- Sehen, wer was ausgewählt hat und gerade schreibt
- Tabellen wie in Miro, Einfügen aus Excel
- Wertstromanalyse mit allen Symbolen und Ist-Gerüst
- Bedienung wie Miro: eine Werkzeugleiste links, Verbindungspunkte mit geschwungenen Pfeilen
- Emoji-Reaktionen, auch mit Leserechten
- Power-BI-Berichte auf dem Board
- Rückmeldung beim Drücken und Popups, die aus ihrem Auslöser wachsen (nach dem Skill `apple-design`)

### Neu in 0.2.0

- Neues Erscheinungsbild: Punktpapier, Post-its mit Schatten und Handschrift, Einfüge-Leiste unten, Kontextleiste über der Auswahl
- Dateien (PDF, Word, Excel, PowerPoint …) mit Vorschau, Öffnen im Board, Download; Drag & Drop und Strg + V
- Links und YouTube-/Vimeo-Videos auf dem Board
- Echte Vorschaubilder in der Übersicht, neue Anmeldeseite, Teilen-Dialog

## Ausprobieren ohne Installation (GitHub Codespaces)

Auf GitHub: **Code → Codespaces → Create codespace on main**, im Terminal unten `bash scripts/demo-codespace.sh`, dann den ausgegebenen Link öffnen.
Testanmeldung mit beliebigem Namen – nur für Demos, nicht für echte Daten.

## Voraussetzungen

- Linux-Server mit Docker und Docker Compose (2 CPU, 2 GB RAM reichen für ein Werk)
- DNS-Name, z. B. `board.example.com`, und ein Reverse Proxy mit HTTPS (Beispiele in `deploy/`)
- Zugang zur Keycloak-Admin-Konsole
- Der Server muss Keycloak direkt erreichen (Abfrage der Konfiguration und Token-Austausch)

## 1. Keycloak einrichten (einmalig)

In der Keycloak-Admin-Konsole im gewünschten Realm:

1. **Clients → Create client**
   - Client type: *OpenID Connect*, Client ID: `makaboard`
   - *Client authentication*: **On**; *Standard flow*: **an**; *Direct access grants*: aus
   - *Root URL*: `https://board.example.com`
   - *Valid redirect URIs*: `https://board.example.com/auth/callback`
   - *Valid post logout redirect URIs*: `https://board.example.com/*`
   - *Web origins*: `https://board.example.com`
2. Reiter **Credentials** → *Client secret* kopieren → später `OIDC_CLIENT_SECRET`.
3. Reiter **Advanced** → *Proof Key for Code Exchange Code Challenge Method*: `S256` (empfohlen).
4. Optional: **Realm roles → Create role** `makaboard-admin` und den Admins zuweisen.
5. Prüfen, dass die Benutzer eine **E-Mail-Adresse** haben (bei LDAP/AD-Anbindung: Mapper für `mail`).
   Raum-Mitglieder werden über die E-Mail zugeordnet; ohne E-Mail über den Benutzernamen.

Issuer-Adresse für `.env`: `https://<keycloak-host>/realms/<realm>` (bei Keycloak vor Version 17: `https://<keycloak-host>/auth/realms/<realm>`).

## 2. Installation

```bash
# Projektordner auf den Server kopieren, z. B. nach /opt/makaboard
cd /opt/makaboard
cp .env.example .env
nano .env            # APP_BASE_URL, SESSION_SECRET, POSTGRES_PASSWORD, OIDC_* ausfüllen
docker compose up -d --build
docker compose logs -f app   # „MakaBoard läuft auf Port 3000“ abwarten
```

Dann den Reverse Proxy einrichten (`deploy/Caddyfile.example` oder `deploy/nginx.conf.example`) und
`https://board.example.com` aufrufen. Die App lauscht nur auf `127.0.0.1:3000`.

Wichtig beim Reverse Proxy: **WebSocket-Weiterleitung** (Upgrade-Header) muss aktiv sein, sonst funktioniert
die Live-Zusammenarbeit nicht. Bei nginx außerdem `client_max_body_size` mindestens so groß wie `MAX_ATTACHMENT_MB`
setzen (Standard bei nginx: 1 MB – größere Dateien würden sonst abgelehnt).

**Keycloak mit firmeninterner Zertifizierungsstelle:** CA-Datei nach `certs/` legen, in `docker-compose.yml` das
Volume `./certs:/certs:ro` einkommentieren und in `.env` `NODE_EXTRA_CA_CERTS=/certs/<datei>.pem` setzen.

## 3. Betrieb

| Aufgabe | Befehl |
|---|---|
| Status / Logs | `docker compose ps` / `docker compose logs -f app` |
| Update einspielen | neuen Code einspielen, dann `docker compose up -d --build` (Datenbank-Migrationen laufen automatisch) |
| Sicherung | `scripts/backup.sh` (legt `backups/makaboard-*.sql.gz` an, löscht Sicherungen älter als 14 Tage) |
| Tägliche Sicherung | cron: `30 2 * * * cd /opt/makaboard && scripts/backup.sh >> backups/backup.log 2>&1` |
| Wiederherstellen | `scripts/restore.sh backups/makaboard-JJJJMMTT-HHMMSS.sql.gz` |
| Gesundheitscheck | `curl http://127.0.0.1:3000/healthz` |

Sicherungen zusätzlich auf ein anderes System kopieren (z. B. Fileserver-Backup).

## Fehlersuche

| Problem | Ursache / Lösung |
|---|---|
| Nach der Keycloak-Anmeldung landet man wieder auf der Anmeldeseite | Reverse Proxy setzt `X-Forwarded-Proto` nicht, oder `APP_BASE_URL` weicht von der Adresse im Browser ab |
| Keycloak meldet „Invalid redirect uri“ | *Valid redirect URIs* im Client muss exakt `https://board.example.com/auth/callback` sein |
| Board zeigt dauerhaft „Offline“ | Reverse Proxy leitet keine WebSockets weiter (Upgrade-Header, siehe `deploy/nginx.conf.example`) |
| Log: „Keycloak/OIDC nicht erreichbar“ | Server erreicht Keycloak nicht (DNS, Firewall) oder Zertifikat unbekannt → `NODE_EXTRA_CA_CERTS` |
| Person sieht ihren Raum nicht mehr | Mitglieder sind über die E-Mail eingetragen – hat sich die E-Mail in Keycloak/AD geändert, neu eintragen |
| Hochladen bricht mit „413“ ab | nginx-Grenze `client_max_body_size` zu klein (siehe `deploy/nginx.conf.example`) |
| YouTube-Video zeigt „Fehler 153“ | Proxy oder Firewall entfernt den Referer – die App sendet bewusst nur die eigene Adresse als Herkunft |
| Video bleibt schwarz | Rechner der Nutzer dürfen youtube.com bzw. vimeo.com nicht erreichen (Proxy/Firewall) |

## Konfiguration (`.env`)

| Variable | Pflicht | Bedeutung |
|---|---|---|
| `APP_BASE_URL` | ja | Öffentliche Adresse, z. B. `https://board.example.com` |
| `SESSION_SECRET` | ja | Mind. 32 Zeichen Zufall (`openssl rand -hex 32`) |
| `POSTGRES_PASSWORD` | ja | Datenbank-Passwort (nur Buchstaben/Ziffern) |
| `OIDC_ISSUER_URL` | ja | Keycloak-Realm-Adresse |
| `OIDC_CLIENT_ID` / `OIDC_CLIENT_SECRET` | ja | Aus dem Keycloak-Client |
| `OIDC_ADMIN_ROLE` | nein | Keycloak-Rolle oder Gruppe für Admins |
| `ADMIN_USERS` | nein | E-Mails/Benutzernamen der Admins, kommagetrennt |
| `APP_NAME` | nein | Angezeigter Name (Standard „MakaBoard“) |
| `SESSION_MAX_AGE_HOURS` | nein | Sitzungsdauer, Standard 12 |
| `MAX_FILE_MB` | nein | Max. Größe von Bildern auf dem Board, Standard 10 |
| `MAX_ATTACHMENT_MB` | nein | Max. Größe hochgeladener Dateien (PDF, Office …), Standard 25 |
| `UPLOAD_MB_PER_HOUR` | nein | Upload-Menge (Dateien + Bilder) pro Benutzer und Stunde, Standard 500 |
| `LOGIN_RATE_LIMIT_PER_MIN` | nein | Anmeldeversuche pro IP und Minute, Standard 30 |
| `API_RATE_LIMIT_PER_MIN` | nein | API-Anfragen pro Benutzer und Minute, Standard 600 |
| `TRUST_PROXY` | nein | Anzahl Proxies vor der App, Standard 1 bei https |

## Sicherheit

- Anmeldung nur über Keycloak (Authorization Code Flow mit PKCE, Abmeldung auch bei Keycloak).
- Sitzungen serverseitig in PostgreSQL, Cookie `HttpOnly`, `SameSite=Lax`, bei https `Secure`.
- Rechte werden bei jeder Anfrage und jeder Live-Änderung auf dem Server geprüft (Leser können nicht schreiben).
- E-Mail-Adressen zählen nur, wenn Keycloak sie nicht als unbestätigt meldet (`email_verified`). Eine selbst eingetragene,
  unbestätigte Adresse bringt weder Freigaben noch Admin-Rechte (`ADMIN_USERS`); die Person wird dann über ihren Benutzernamen geführt.
  Empfehlung: in Keycloak E-Mails bestätigen lassen bzw. per LDAP/AD als bestätigt übernehmen.
- Content Security Policy: keine externen Skripte; Schriften kommen vom eigenen Server.
  Excalidraws eingebauter CDN-Ersatz (esm.sh) wird absichtlich blockiert – Meldungen dazu in der Browser-Konsole sind normal.
- Schreibende API-Aufrufe von fremden Adressen werden abgelehnt.
- Dateien: Ausführbare und im Browser aktive Formate (z. B. `.exe`, `.js`, `.svg`) werden abgelehnt.
  Nur PDFs, Bilder, Videos und Textdateien werden im Browser angezeigt, alles andere als Download ausgeliefert
  (`X-Content-Type-Options: nosniff`, Sandbox-CSP). Abruf nur mit Zugriff auf das Board.
- HTML-Seiten (`.html`) werden nur mit `?view=1` angezeigt und dann mit `Content-Security-Policy: sandbox …` **ohne**
  `allow-same-origin` ausgeliefert: Sie laufen als fremde Herkunft – kein Zugriff auf Cookies, Speicher, Board oder API,
  keine Formulare, kein Nachladen per `fetch` (`connect-src 'none'`), keine Umleitung des Board-Tabs; Skripte, Stile, Bilder
  und Schriften dürfen von https-Quellen kommen (für Präsentationen mit Bibliotheken aus einem CDN). Restrisiko: Eine Seite
  kann Inhalte zeigen, die täuschen (z. B. ein nachgemachtes Formular) – Formulare lassen sich aber nicht abschicken.
- Verborgene Rahmen: Der Server filtert sie für Leser bei jedem Beitreten und jeder Live-Änderung heraus (auch Bilder darin);
  Leser können sie weder ändern noch Reaktionen daran setzen. Timer, „Alle zu mir holen“, Hintergrund, Sperren und Verbergen
  sind Bearbeitern vorbehalten – ebenfalls im Server geprüft.
- Vorschauen von PDF/Office entstehen im Browser der hochladenden Person; der Server öffnet keine Dokumente.
- Eingebettete Videos laden direkt von YouTube/Vimeo (Referer: nur die Adresse des Boards, kein Pfad).

## Technik

- `server/` – Node.js 22, Express 5, Socket.IO, openid-client, PostgreSQL (`pg`)
- `client/` – React 19, Vite, Excalidraw 0.18 (Schriften werden beim Build nach `client/public/fonts` kopiert)
- Datenmodell: `users`, `rooms`, `room_members`, `boards` (Excalidraw-Elemente als JSONB, Vorschaubild), `board_files` (Bilder und Karten),
  `board_attachments` (hochgeladene Dateien als `bytea` – stecken damit automatisch in jeder Datenbank-Sicherung), `session`
- Dateien, die seit 14 Tagen auf keinem Board mehr liegen, werden automatisch gelöscht.
- Punktpapier und Schatten zeichnet eine eigene Ebene unter der (transparenten) Excalidraw-Fläche – rein optisch, nichts davon wird gespeichert.
  Bild-Export (PNG/SVG) daher mit transparentem Hintergrund. Rahmenfarben zeichnet dieselbe Ebene.
- Verbinder: Pfeile tragen in `customData.conn` ihre Andockpunkte (Anteil an Breite/Höhe der Form) und eine Biegung;
  `client/src/tools/connectors.ts` zieht sie nach jeder Änderung nach (Ergebnis auf allen Rechnern gleich).
- Flussdiagramm-Formen (`client/src/tools/flow.ts`): Gruppe aus Umriss (geschlossene Linie) und unsichtbarem Rechteck
  für Text und Andocken – echte Excalidraw-Elemente, daher Export, Rückgängig und Zusammenarbeit wie gewohnt.
- Fett/kursiv/unterstrichen: eigene Schriftschnitte (`client/src/fonts/`, erzeugt mit `scripts/make-font-variants.py`),
  bei Excalidraw als zusätzliche Schriften angemeldet (`client/src/tools/textstyle.ts`).
- Live-Abgleich: Elemente mit Versionsnummer, Konfliktauflösung wie in Excalidraw (höhere Version gewinnt);
  der Server speichert alle 2 Sekunden. Gelöschte Elemente werden nach 24 h endgültig entfernt.
- Ausgelegt für **eine** App-Instanz (kein Cluster). Für ein Werk mit einigen hundert Nutzern ausreichend.

## Entwicklung und Tests

```bash
npm install
# Datenbank lokal bereitstellen, .env.dev.example nach .env.dev kopieren, dann:
npm run dev:server
npm run dev:client   # http://localhost:5173
```

`AUTH_MODE=dev` erlaubt eine Anmeldung ohne Passwort – **nur zum Testen**, nie im Echtbetrieb.

Ende-zu-Ende-Test mit echtem Browser gegen einen Test-Anmeldedienst:

```bash
npm run build
npm run mock-oidc &                       # Test-OIDC auf Port 4000
APP_BASE_URL=http://localhost:3000 OIDC_ISSUER_URL=http://localhost:4000 OIDC_CLIENT_ID=makaboard \
OIDC_CLIENT_SECRET=makaboard-test-secret OIDC_ALLOW_INSECURE=true DATABASE_URL=postgres://... \
ADMIN_USERS=chef@example.com SESSION_SECRET=$(openssl rand -hex 32) npm start &
NODE_PATH=$(npm root -g) npm run test:e2e   # braucht: npm i -g playwright, Chrome unter /usr/bin/google-chrome
```

Der Test prüft u. a. Anmeldung, Räume, Rollen, Punktpapier und Schatten, Post-its, Mindmaps, Live-Abgleich zwischen vier Nutzern,
Dateien (PDF/Excel/Word mit Vorschau, Öffnen, Download, Rechte), Links und Videos, Drag & Drop, Bilder, Leserechte,
Zugriffsschutz, „wer schreibt gerade“, Tabellen (Tab, Zeilen, Einfügen aus Excel), Wertstrom, Power BI, Teilen einzelner Boards,
Reaktionen, Rechteänderungen ohne Neuladen, Flussdiagramm-Formen, Fangpunkte und angedockte Pfeile, Lostippen, Textformat,
Hervorheben, Rahmenfarbe, Stifte, Mindmap-Äste, Lean-Vorlagen (Problemlösungsstory, Ishikawa, Kata, DMAIC, Process Mapping mit Spalten/Bahnen, SIPOC, Zeitplan mit Einrasten und Zeitachsen-Wechsel, OSI, Lakehouse, Größe ändern), Formauswahl am Pfeilende, Linien-Optionen, übernommener Linienstil, „Alles anzeigen“, Wertstrom-Größen, geteilte Boards (auch für Admins), Vorschaubilder, Speicherung und Abmeldung
Stil (Deckkraft, Kanten) (173 Prüfungen). Dazu kommen schnelle Einzeltests ohne Browser und Datenbank (`npm test`, rund 4 Sekunden, 122 Tests) für Rechte, Zeitplan (Kalenderwochen, Zeitachse, Einrasten, Zeitachsen-Wechsel), Produktvideo-Zeitachse und -Tonmischung, Board-Suche, Seitenplan beim Drucken, Ausrichten/Verteilen, Deckkraft und Kanten, Post-it-Vermerk, Bibliotheks-Daten,
Upload-Kontingent, Verbinder-Geometrie, Tabellen-Layout, Lean-Vorlagen und das Einfügen/Entfernen von Spalten und Bahnen. Bei jedem Push prüft GitHub Actions
(`.github/workflows/ci.yml`) Typen, Einzeltests, Abhängigkeiten (`npm audit`), Build und den Endetest. Welche Prüfung wohin gehört: `docs/TESTS.md`. Testdateien liegen in `tests/fixtures/`. Ohne `ADMIN_USERS=chef@example.com` wird die Admin-Prüfung übersprungen.

### Produktvideo

`NODE_PATH=$(npm root -g) npm run demo:video` spielt ein Drehbuch im echten Chrome ab und schneidet daraus ein
MP4-Video (1920×1080) mit Sprecherstimme (eigene Aufnahme oder Piper, lokal), Hintergrundmusik und Untertiteln. Details: `docs/DEMOVIDEO.md`.

## Lizenzen

Übergabe an die IT: `docs/UEBERGABE.md`. Übungen zum Weiterentwickeln mit GitHub Copilot: `docs/UEBUNGEN.md`.

Eigener Code: MIT-Lizenz (siehe `LICENSE`). Verwendete Bibliotheken u. a. Excalidraw (MIT), React (MIT), Express (MIT),
Socket.IO (MIT), openid-client (MIT), node-postgres (MIT), pdf.js (Apache 2.0), Schrift Archivo (SIL Open Font License).

`npm audit` meldet Funde nur in Abhängigkeiten, die Excalidraw für den Mermaid-Import mitbringt (laufen im Browser);
die Server-Abhängigkeiten (`npm audit --omit=dev`) sind ohne Befund.
