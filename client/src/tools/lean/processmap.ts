import { HEAD, header, INK, MUTED, type Layout } from "./builder";

/**
 * Process Mapping (Prozessabbildung, z. B. für Supportprozesse im Büro):
 * Zeilen = Abteilungen/Funktionen, Spalten = Schritte von links nach rechts. Je Aufgabe ein gelbes Post-it
 * in die Bahn der Abteilung, die sie ausführt, und mit Pfeilen verbinden. Darunter je Spalte
 * Ausführungszeit und Durchlaufzeit, rechts die Summen. Probleme/Verschwendung rot markieren.
 * Spalten und Bahnen lassen sich einfügen/entfernen – alles dahinter rückt nach (grid.ts).
 */

const COLS = 8;
const LANES = ["Kunde / Anforderer", "Abteilung A", "Abteilung B", "Abteilung C", "Lieferant"];
const TASK = "#fff27a"; // Post-it gelb
const PROBLEM = "#ffc4da"; // Post-it rosa
const EXEC = "#ffd6e7";
const EXEC_SOFT = "#fff0f6";
const LEAD = "#ffd8a8";
const LEAD_SOFT = "#fff4e6";
const INFO = "#bcdcff";
const SYSTEM = "#dccbff";
const CELL_LINE = "#dedad0";

export function processMap(): Layout {
  const LW = 260; // Abteilung / Funktion
  const CW = 240; // je Schritt
  const TW = 220; // Summen
  const W = LW + COLS * CW + TW;
  const HH = 110;
  const NOTE = 78;
  const COLH = 58;
  const LANE = 200;
  const ROW = 100;
  const LEGEND = 190;
  const H = HH + NOTE + COLH + LANES.length * LANE + 2 * ROW + LEGEND;
  return {
    name: "Process Mapping",
    width: W,
    height: H,
    grid: { cols: true, lanes: true },
    build: (b, x, y) => {
      header(
        b,
        x,
        y,
        "Process Mapping",
        [
          ["Prozess", 760, "Prozess eintragen"],
          ["Bereich / Supportfunktion", 440, "Bereich"],
          ["Team", 380, "Namen"],
          ["Zustand", 260, "Ist / Soll"],
        ],
        HH,
        W,
      );
      let yy = y + HH;
      b.field(x, yy, W, NOTE, { bg: HEAD });
      b.text(
        x + 20,
        yy + 12,
        "Je Aufgabe ein gelbes Post-it in die Bahn der Abteilung, die sie ausführt – von links nach rechts, mit Pfeilen verbinden (Punkt am Post-it ziehen). Probleme und Verschwendung rosa daneben, darunter je Schritt die Zeiten. Spalten oder Bahnen einfügen/entfernen: Rahmen anklicken (Name oben links), dann + / − – der Rest rückt nach.",
        { size: 15, color: MUTED, wrap: W - 40 },
      );
      yy += NOTE;

      // Spaltenköpfe: Schritte 1…n (Nummern zählen sich nach dem Einfügen neu durch)
      const gx = x + LW;
      b.field(x, yy, LW, COLH, { bg: HEAD });
      b.text(x + 18, yy + 18, "Abteilung / Funktion   ·   Schritt →", { size: 15, bold: true, color: INK });
      for (let i = 0; i < COLS; i++) {
        const cx = gx + i * CW;
        b.field(cx, yy, CW, COLH, { bg: HEAD, data: { g: "col" } });
        b.text(cx, yy + 14, String(i + 1), { size: 22, bold: true, wrap: CW, align: "center", data: { g: "num" } });
      }
      const tx = gx + COLS * CW;
      b.field(tx, yy, TW, COLH, { bg: HEAD });
      b.text(tx + 18, yy + 18, "Summe", { size: 15, bold: true });
      yy += COLH;

      // Bahnen je Abteilung / Funktion
      const laneY: number[] = [];
      // je Zelle ein Feld: so wandern Spalten und Bahnen beim Einfügen sauber mit
      LANES.forEach((name) => {
        b.field(x, yy, LW, LANE, { bg: "#f8f4e8", stroke: CELL_LINE, data: { g: "lane" } });
        b.text(x + 18, yy + LANE / 2 - 14, name, { size: 20, bold: true, locked: false, wrap: LW - 36, data: { ph: "Abteilung / Funktion" } });
        for (let i = 0; i < COLS; i++) b.field(gx + i * CW, yy, CW, LANE, { bg: "#ffffff", stroke: CELL_LINE });
        b.field(tx, yy, TW, LANE, { bg: "#f6f5f0", stroke: CELL_LINE });
        laneY.push(yy);
        yy += LANE;
      });

      // Zeiten je Schritt, rechts die Summe
      const rows: [string, string, string, string, string][] = [
        ["Ausführungszeit", "reine Arbeitszeit je Aufgabe", EXEC, EXEC_SOFT, "Gesamte\nAusführungszeit"],
        ["Durchlaufzeit", "inkl. Warte- und Liegezeit", LEAD, LEAD_SOFT, "Gesamte\nDurchlaufzeit"],
      ];
      for (const [label, hint, strong, soft, total] of rows) {
        b.field(x, yy, LW, ROW, { bg: strong });
        b.text(x + 18, yy + 18, label, { size: 18, bold: true });
        b.text(x + 18, yy + 50, hint, { size: 13, color: INK, wrap: LW - 36 });
        for (let i = 0; i < COLS; i++) {
          b.field(gx + i * CW, yy, CW, ROW, { bg: "#ffffff", stroke: CELL_LINE });
          b.field(gx + i * CW + 10, yy + 12, CW - 20, ROW - 24, { bg: soft, dashed: true, stroke: strong });
        }
        b.field(tx, yy, TW, ROW, { bg: strong });
        b.text(tx + 18, yy + 20, total, { size: 15, bold: true });
        yy += ROW;
      }

      // Unten: links die Legende (in der Breite der Bahnbeschriftung), Mitte Erkenntnisse, rechts Kennzahlen
      // (in der Breite der Summen) – so bleibt alles an seinem Platz, wenn Spalten dazukommen oder wegfallen.
      b.field(x, yy, W, LEGEND, { bg: HEAD });
      b.text(x + 18, yy + 14, "Legende", { size: 17, bold: true });
      const legend: [string, string][] = [
        [TASK, "Aufgabe"],
        [PROBLEM, "Problem / Verschwendung"],
        [INFO, "Information / Dokument"],
        [SYSTEM, "IT-System / Medienbruch"],
      ];
      legend.forEach(([color, text], i) => {
        const ly = yy + 48 + i * 34;
        b.field(x + 18, ly, 24, 24, { bg: color, stroke: "transparent" });
        b.text(x + 52, ly + 3, text, { size: 14 });
      });
      b.text(gx + 20, yy + 14, "Erkenntnisse und Maßnahmen", { size: 17, bold: true });
      b.text(
        gx + 20,
        yy + 40,
        "Typische Verschwendung im Büro: Warten, Suchen, Doppelarbeit, Rückfragen, Medienbrüche, unnötige Freigaben, Fehler und Nacharbeit.",
        { size: 14, color: MUTED, wrap: tx - gx - 40 },
      );
      b.field(gx + 20, yy + 70, tx - gx - 40, LEGEND - 86, { dashed: true });
      b.text(tx + 14, yy + 14, "Kennzahlen", { size: 17, bold: true });
      const kpis = ["Anteil Wertschöpfung\n(Ausführung ÷ Durchlauf)", "Übergaben zwischen\nAbteilungen"];
      kpis.forEach((k, i) => {
        const fy = yy + 44 + i * 70;
        b.field(tx + 12, fy, TW - 24, 62, { dashed: true });
        b.text(tx + 22, fy + 6, k, { size: 13, color: MUTED });
      });

      // Beispiel: so sieht es aus (Post-its und Pfeile lassen sich löschen)
      const pw = 170;
      const ph = 110;
      const at = (col: number, lane: number, dy = 0) => [gx + col * CW + (CW - pw) / 2, laneY[lane]! + (LANE - ph) / 2 + dy] as const;
      const t1 = b.postit(...at(0, 0), pw, ph, TASK, "Bedarf melden", 20);
      const t2 = b.postit(...at(1, 1), pw, ph, TASK, "Anfrage prüfen", 20);
      const t3 = b.postit(...at(2, 1), pw, ph, TASK, "Angebote einholen", 20);
      const t4 = b.postit(...at(3, 2), pw, ph, TASK, "Bestellung freigeben", 20);
      b.postit(gx + 2 * CW + CW - 136, laneY[1]! + 8, 130, 58, PROBLEM, "Warten auf Rückmeldung", 15);
      b.link(t1, t2, "curve", true);
      b.link(t2, t3, "curve", true);
      b.link(t3, t4, "curve", true);
      return [];
    },
  };
}
