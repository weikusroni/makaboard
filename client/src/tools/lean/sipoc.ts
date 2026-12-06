import { HEAD, header, MUTED, type Layout } from "./builder";

/**
 * SIPOC: Prozess auf einer Seite – Lieferant, Eingabe, Prozess, Ergebnis, Kunde.
 * Spaltenköpfe tragen g:"col" (grid.ts), damit sich Spalten einfügen/entfernen lassen; die Namen sind
 * Eintragsfelder (ph), Hinweise und Start/Ende sind eure Texte (werden beim Einfügen nicht kopiert).
 */

export const SIPOC_COLUMNS: [string, string][] = [
  ["S · Lieferant", "Supplier – wer liefert die Eingaben?"],
  ["I · Eingabe", "Input – was wird gebraucht (Material, Information)?"],
  ["P · Prozess", "Process – 4 bis 7 Hauptschritte von Start bis Ende"],
  ["O · Ergebnis", "Output – was kommt heraus?"],
  ["C · Kunde", "Customer – wer erhält das Ergebnis, was braucht er?"],
];
const CELL_LINE = "#dedad0";

export function sipoc(): Layout {
  const CW = 420;
  const W = SIPOC_COLUMNS.length * CW;
  const HH = 110;
  const NOTE = 80;
  const COLH = 110;
  const BODY = 900;
  const H = HH + NOTE + COLH + BODY;
  return {
    name: "SIPOC",
    width: W,
    height: H,
    grid: { cols: true },
    build: (b, x, y) => {
      header(
        b,
        x,
        y,
        "SIPOC",
        [
          ["Prozess", 640, "Prozess eintragen"],
          ["Prozessverantwortlich", 380, "Name"],
          ["Team", 300, "Namen"],
          ["Datum", 220, "TT.MM.JJJJ"],
        ],
        HH,
        W,
      );
      let yy = y + HH;
      b.field(x, yy, W, NOTE, { bg: HEAD });
      b.text(
        x + 20,
        yy + 12,
        "Erst den Prozess grob festlegen (Start und Ende, 4–7 Schritte), dann Ergebnisse und Kunden, zuletzt Eingaben und Lieferanten – Reihenfolge P → O → C → I → S. Je Eintrag ein Post-it. Spalten einfügen/entfernen: Rahmen anklicken (Name oben), dann + / −.",
        { size: 15, color: MUTED, wrap: W - 40 },
      );
      yy += NOTE;
      SIPOC_COLUMNS.forEach(([name, hint], i) => {
        const cx = x + i * CW;
        b.field(cx, yy, CW, COLH, { bg: HEAD, stroke: CELL_LINE, data: { g: "col" } });
        b.text(cx + 18, yy + 16, name, { size: 24, bold: true, locked: false, wrap: CW - 36, data: { ph: "Spalte" } });
        b.text(cx + 18, yy + 56, hint, { size: 14, color: MUTED, locked: false, wrap: CW - 36 });
        b.field(cx, yy + COLH, CW, BODY, { bg: "#ffffff", stroke: CELL_LINE });
      });
      const px = x + 2 * CW;
      b.text(px + 18, yy + COLH + 16, "Start: …", { size: 18, locked: false, wrap: CW - 36 });
      b.text(px + 18, yy + COLH + BODY - 44, "Ende: …", { size: 18, locked: false, wrap: CW - 36 });
      return [];
    },
  };
}
