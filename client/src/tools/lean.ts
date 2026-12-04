import { CaptureUpdateAction, convertToExcalidrawElements, FONT_FAMILY, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { buildConnector, linkEnds } from "./connectors";
import { boardFontsReady } from "./fonts";
import { randomId, viewportCenter } from "./scene";
import { buildTable, layoutTable } from "./table";

/**
 * Lean-Werkzeugkasten: Vorlagen aus einem Raster von Feldern in einem Rahmen.
 * Feld-Hintergründe, Überschriften, Hilfstexte und Gräten sind gesperrt – Post-its lassen sich darauf
 * kleben, ohne dass etwas verrutscht. Bewegt wird die Vorlage über den Rahmen (Name anklicken).
 * Einträge wie „Thema“ sind freie Texte: anklicken und lostippen.
 * Alle Teile tragen customData { tb: "lean", kind }.
 */

type El = ExcalidrawElement;
type Skeleton = Parameters<typeof convertToExcalidrawElements>[0] extends readonly (infer T)[] | null | undefined ? T : never;

export type LeanKind = "pls-n5w" | "pls-ishikawa" | "kata" | "dmaic" | "makigami" | "prozesslandkarte" | "n5w" | "ishikawa";

export const LEAN_ITEMS: { kind: LeanKind; label: string; hint: string }[] = [
  { kind: "pls-n5w", label: "Problemlösungsstory mit N5W-Baum", hint: "PLS mit 5×Warum" },
  { kind: "pls-ishikawa", label: "Problemlösungsstory mit Ishikawa", hint: "PLS mit 6M-Fischgräte" },
  { kind: "kata", label: "Kata-Storyboard", hint: "Ziel, Ist, Hindernisse, Coaching-Fragen" },
  { kind: "dmaic", label: "DMAIC", hint: "Hypothese, messen, analysieren, verbessern, kontrollieren – in Runden" },
  { kind: "makigami", label: "Makigami", hint: "Schwimmbahnen je Stelle, Zeiten, Probleme, Ideen" },
  { kind: "prozesslandkarte", label: "Prozesslandkarte", hint: "Führungs-, Kern- und Unterstützungsprozesse" },
  { kind: "n5w", label: "N5W-Baum", hint: "einzeln" },
  { kind: "ishikawa", label: "Ishikawa-Diagramm", hint: "einzeln" },
];

const INK = "#232427";
const MUTED = "#6b6f76";
const LINE = "#b9b6ab";
const FIELD = "#ffffff";
const HEAD = "#f3f0e6";
const PROBLEM = "#ffe3e3";
const CAUSE = "#fff3bf";
const CARD = "#fff9db";
const FONT = FONT_FAMILY.Nunito;
const BOLD = 101; // Nunito fett (eigene Schriftvariante, siehe textstyle.ts)
const ACCENT = "#d9480f";
const ACCENT_SOFT = "#fff4e6";

type LinkStyle = "branch" | "straight" | "curve";

/** Sammelt Baupläne; gesperrt = Hintergrund der Vorlage. */
class Builder {
  readonly skeletons: Skeleton[] = [];
  readonly locked = new Set<string>();
  readonly links: [string, string, LinkStyle][] = [];

  private add(s: Record<string, unknown>, locked: boolean): string {
    const id = randomId();
    this.skeletons.push({ id, roughness: 0, ...s } as Skeleton);
    if (locked) this.locked.add(id);
    return id;
  }

  /** Feld: Fläche mit Rand (gesperrt). */
  field(x: number, y: number, w: number, h: number, opts: { bg?: string; dashed?: boolean; stroke?: string; width?: number } = {}) {
    return this.add(
      {
        type: "rectangle",
        x,
        y,
        width: w,
        height: h,
        strokeColor: opts.stroke ?? LINE,
        backgroundColor: opts.bg ?? FIELD,
        fillStyle: "solid",
        strokeWidth: opts.width ?? 1,
        strokeStyle: opts.dashed ? "dashed" : "solid",
        roundness: null,
      },
      true,
    );
  }

  /** Gesperrtes Feld mit mittig gesetztem Text (z. B. Spaltenköpfe, Pfeilköpfe). */
  label(x: number, y: number, w: number, h: number, text: string, opts: { bg?: string; stroke?: string; color?: string; size?: number; bold?: boolean; round?: boolean } = {}) {
    return this.add(
      {
        type: "rectangle",
        x,
        y,
        width: w,
        height: h,
        strokeColor: opts.stroke ?? "transparent",
        backgroundColor: opts.bg ?? "transparent",
        fillStyle: "solid",
        strokeWidth: 1,
        roundness: opts.round ? { type: 3 } : null,
        label: { text, fontSize: opts.size ?? 16, fontFamily: opts.bold ? BOLD : FONT, strokeColor: opts.color ?? INK },
      },
      true,
    );
  }

  /** Geschlossene Fläche aus Punkten (gesperrt), z. B. Chevrons. */
  poly(x: number, y: number, pts: [number, number][], opts: { bg?: string; stroke?: string } = {}) {
    const all = [...pts, pts[0]!];
    const xs = all.map(([px]) => px);
    const ys = all.map(([, py]) => py);
    return this.add(
      {
        type: "line",
        x: x + pts[0]![0],
        y: y + pts[0]![1],
        // Maße aus den Punkten – sonst stimmen Auswahlrahmen, Export und Rahmen-Zugehörigkeit nicht
        width: Math.max(...xs) - Math.min(...xs),
        height: Math.max(...ys) - Math.min(...ys),
        points: all.map(([px, py]) => [px - pts[0]![0], py - pts[0]![1]]),
        strokeColor: opts.stroke ?? INK,
        backgroundColor: opts.bg ?? "transparent",
        fillStyle: "solid",
        strokeWidth: 1,
        roundness: null,
      },
      true,
    );
  }

  /** Waagerechte Linie (gesperrt), z. B. Schreiblinie oder Abschnittsstrich. */
  hline(x: number, y: number, w: number, opts: { color?: string; width?: number } = {}) {
    return this.add({ type: "line", x, y, width: w, height: 0, points: [[0, 0], [w, 0]], strokeColor: opts.color ?? "#d6d3c9", strokeWidth: opts.width ?? 1, roundness: null }, true);
  }

  /** Text; gesperrt = Überschrift/Hilfe, sonst zum Ausfüllen. */
  text(x: number, y: number, value: string, opts: { size?: number; color?: string; locked?: boolean; bold?: boolean; wrap?: number } = {}) {
    return this.add(
      {
        type: "text",
        x,
        y,
        text: value,
        fontSize: opts.size ?? 16,
        fontFamily: opts.bold ? BOLD : FONT,
        strokeColor: opts.color ?? INK,
        textAlign: "left",
        // feste Breite: längere Einträge brechen um, statt unter das Nachbarfeld zu laufen
        ...(opts.wrap ? { customData: { wrapW: opts.wrap } } : {}),
      },
      opts.locked ?? true,
    );
  }

  /** Feld mit Überschrift und Hilfstext; gibt die Oberkante des freien Bereichs zurück. */
  section(x: number, y: number, w: number, h: number, title: string, hint?: string, opts: { bg?: string; size?: number } = {}) {
    this.field(x, y, w, h, { bg: opts.bg });
    this.text(x + 20, y + 16, title, { size: opts.size ?? 22 });
    let top = y + 16 + (opts.size ?? 22) * 1.35 + 6;
    if (hint) {
      this.text(x + 20, top, hint, { size: 14, color: MUTED });
      top += hint.split("\n").length * 14 * 1.35 + 10;
    }
    return top;
  }

  /** Kästchen mit Text (frei: verschieben, verbinden, lostippen). */
  box(x: number, y: number, w: number, h: number, label: string, bg = FIELD, size = 16) {
    return this.add(
      {
        type: "rectangle",
        x,
        y,
        width: w,
        height: h,
        strokeColor: INK,
        backgroundColor: bg,
        fillStyle: "solid",
        strokeWidth: 2,
        roundness: { type: 3 },
        label: { text: label, fontSize: size, fontFamily: FONT, strokeColor: INK },
      },
      false,
    );
  }

  line(x: number, y: number, dx: number, dy: number, width = 2) {
    return this.add({ type: "line", x, y, width: Math.abs(dx), height: Math.abs(dy), points: [[0, 0], [dx, dy]], strokeColor: INK, strokeWidth: width, roundness: null }, true);
  }

  /** Gesperrter Pfeil entlang von Punkten (relativ zu x/y). */
  arrow(x: number, y: number, pts: [number, number][], opts: { color?: string; width?: number } = {}) {
    return this.add(
      { type: "arrow", x, y, points: pts, strokeColor: opts.color ?? INK, strokeWidth: opts.width ?? 3, roundness: null, startArrowhead: null, endArrowhead: "triangle" },
      true,
    );
  }

  link(from: string, to: string, style: LinkStyle = "branch") {
    this.links.push([from, to, style]);
  }
}

/* ---------- Ursachen-Werkzeuge ---------- */

/** N5W-Baum: Problem links, zwei Äste mit je fünf „Warum?“, das letzte Kästchen = Grundursache. */
function n5wTree(b: Builder, x: number, y: number, w: number, h: number) {
  const cols = 6;
  const gap = 22;
  const bw = Math.floor((w - gap * (cols - 1)) / cols);
  const bh = Math.min(70, Math.floor(h / 4));
  const root = b.box(x, y + h / 2 - bh / 2, bw, bh, "Problem", PROBLEM);
  for (const f of [0.22, 0.78]) {
    let prev = root;
    for (let c = 1; c < cols; c++) {
      const last = c === cols - 1;
      const id = b.box(x + c * (bw + gap), y + h * f - bh / 2, bw, bh, last ? "Grund-\nursache?" : `${c}. Warum?`, last ? CAUSE : FIELD);
      b.link(prev, id);
      prev = id;
    }
  }
}

/** Ishikawa (6M): Gräte nach rechts zum Problemkopf, je drei Gräten oben und unten mit Überschrift. */
function ishikawa(b: Builder, x: number, y: number, w: number, h: number) {
  const headW = Math.min(170, w * 0.2);
  const headH = Math.min(100, h * 0.3);
  const cy = Math.round(y + h / 2);
  b.box(x + w - headW, cy - headH / 2, headW, headH, "Problem /\nWirkung", PROBLEM);
  const spineEnd = x + w - headW - 6;
  b.line(x, cy, spineEnd - x, 0, 4);
  const top = ["Mensch", "Maschine", "Methode"];
  const bottom = ["Material", "Mitwelt", "Messung"];
  const step = (spineEnd - x) / 3;
  const rise = h / 2 - 40;
  const slant = Math.min(110, step * 0.55);
  for (let i = 0; i < 3; i++) {
    const bx = Math.round(x + step * (i + 1) - 10);
    b.line(bx, cy, -slant, -rise);
    b.text(bx - slant - 40, y + 4, top[i]!, { size: 20, locked: false });
    b.line(bx, cy, -slant, rise);
    b.text(bx - slant - 40, y + h - 30, bottom[i]!, { size: 20, locked: false });
  }
}

/* ---------- Vorlagen ---------- */

interface Layout {
  name: string;
  width: number;
  height: number;
  build: (b: Builder, x: number, y: number) => El[];
}

/** Kopfzeile mit Titel und Eintragsfeldern. */
function header(b: Builder, x: number, y: number, title: string, fields: [string, number, string][], h = 110) {
  const titleW = 560;
  b.field(x, y, titleW, h, { bg: HEAD });
  b.text(x + 24, y + 26, title, { size: 34 });
  let fx = x + titleW;
  for (const [label, fw, placeholder] of fields) {
    b.field(fx, y, fw, h, { bg: HEAD });
    b.text(fx + 16, y + 14, label, { size: 14, color: MUTED });
    b.text(fx + 16, y + 48, placeholder, { size: 20, locked: false, wrap: fw - 32 });
    fx += fw;
  }
}

/**
 * Problemlösungs-Story (PLS) wie die Papiervorlage (Hochformat, B1-Verhältnis):
 * Kopf mit Thema/Bereich, Ziel, Name/Team, Moderator, Datum, PLS-Nr.; Felder im Uhrzeigersinn:
 * 1 Problemdarstellung (oben links), 2 Problemursache (oben rechts, groß), 3 Maßnahmen (unten rechts), 4 Wirksamkeit (unten links).
 */
function pls(cause: "n5w" | "ishikawa"): Layout {
  const W = 1800;
  const H = 2580;
  const TITLE = 110;
  const HEADH = 130;
  const FOOT = 50;
  const LW = 600;
  const QH = (H - TITLE - HEADH - FOOT) / 2;
  const SH = 64;
  return {
    name: "Problemlösungsstory",
    width: W,
    height: H,
    build: (b, x, y) => {
      b.field(x, y, W, TITLE);
      b.text(x + 32, y + 28, "Problemlösungs-Story (PLS)", { size: 44, bold: true });
      const head: [string, string][][] = [
        [["Thema / Bereich:", "Thema eintragen"], ["Ziel:", "Ziel eintragen"]],
        [["Name / Team:", "Namen"], ["Moderator:", "Name"]],
        [["Datum:", "TT.MM.JJJJ"], ["PLS-Nr.:", "Nr."]],
      ];
      const hy = y + TITLE;
      head.forEach((rows, i) => {
        const cx = x + i * 600;
        b.field(cx, hy, 600, HEADH, { bg: HEAD });
        rows.forEach(([label, ph], r) => {
          const ry = hy + 16 + r * 56;
          b.text(cx + 18, ry + 10, label, { size: 15, bold: true });
          b.text(cx + 178, ry + 4, ph, { size: 20, locked: false, wrap: 600 - 178 - 20 });
          b.hline(cx + 178, ry + 40, 600 - 178 - 20);
        });
      });
      const y1 = hy + HEADH;
      const y2 = y1 + QH;
      const section = (sx: number, sy: number, sw: number, title: string, bg?: string) => {
        b.field(sx, sy, sw, QH, { stroke: "#8f8b80", bg });
        b.text(sx + 22, sy + 16, title, { size: 28, bold: true, color: ACCENT });
        b.hline(sx, sy + SH, sw, { color: ACCENT, width: 3 });
        return sy + SH;
      };

      // 1 Problemdarstellung
      let t = section(x, y1, LW, "1. Problemdarstellung");
      const prompts = ["Beschreibung des Ist-Zustandes", "Was ist das Problem?", "Wo liegen die Schwerpunkte?", "Warum ist es ein Problem?", "Welche Folgen hat das Problem?"];
      const ph = (QH - SH - 24) / prompts.length;
      prompts.forEach((p, i) => {
        const py = t + 16 + i * ph;
        b.text(x + 24, py, p, { size: 18, bold: true });
        for (let l = 0; l < 3; l++) b.hline(x + 24, py + 52 + l * 34, LW - 48);
      });

      // 2 Problemursache
      const rx = x + LW;
      const RW = W - LW;
      // durchsichtig: im Ursachenbereich soll das Punktraster der Tafel sichtbar bleiben
      t = section(rx, y1, RW, cause === "n5w" ? "2. Problemursache · 5×Warum" : "2. Problemursache · Ishikawa (6 M)", "transparent");
      const gx = rx + 24;
      const gw = RW - 48;
      if (cause === "n5w") {
        const rootW = 170;
        const gap = 14;
        const cw = (gw - rootW - gap) / 5;
        const colX = [gx, ...[0, 1, 2, 3, 4].map((i) => gx + rootW + gap + i * cw)];
        const colW = [rootW, cw, cw, cw, cw, cw];
        b.label(gx, t + 20, rootW, 56, "Grund-\nproblem", { stroke: INK, bg: FIELD, bold: true, round: true, size: 17 });
        for (let i = 1; i <= 5; i++) b.label(colX[i]!, t + 20, cw, 56, `Warum ${i}`, { stroke: LINE, bg: ACCENT_SOFT, color: "#a33a0a", bold: true, size: 17 });
        const areaY = t + 92;
        const areaH = y1 + QH - 24 - areaY;
        b.field(gx, areaY, gw, areaH, { bg: "transparent", dashed: true });
        n5wGrid(b, colX, colW, areaY + 20, areaH - 40);
      } else {
        const areaY = t + 24;
        b.field(gx, areaY, gw, y1 + QH - 24 - areaY, { bg: "transparent", dashed: true });
        ishikawa(b, gx + 30, areaY + 30, gw - 60, y1 + QH - 24 - areaY - 60);
      }

      // 4 Wirksamkeitsüberprüfung (unten links)
      t = section(x, y2, LW, "4. Wirksamkeitsüberprüfung");
      b.text(x + 24, t + 16, "Vergleich Soll- / Ist-Zustand", { size: 15, color: MUTED });
      const checks = ["Prüfdatum:", "Kriterium / KPI:", "Ergebnis:", "Haben die Maßnahmen zum Erfolg geführt?"];
      checks.forEach((c, i) => {
        const cy = t + 52 + i * 64;
        b.text(x + 24, cy, c, { size: 18, bold: true });
        b.hline(x + 24, cy + 48, LW - 48);
      });
      const wy = t + 52 + checks.length * 64 + 8;
      b.text(x + 24, wy, "Wirksam?", { size: 18, bold: true });
      b.field(x + 140, wy, 28, 28, { stroke: INK });
      b.text(x + 178, wy, "Ja", { size: 18 });
      b.field(x + 240, wy, 28, 28, { stroke: INK });
      b.text(x + 278, wy, "Nein", { size: 18 });
      const vy = wy + 60;
      b.field(x + 24, vy, LW - 48, y2 + QH - 24 - vy, { bg: "transparent", dashed: true });
      b.text(x + 40, vy + 14, "Vorher / nachher: Kennzahl, Diagramm oder Foto", { size: 15, color: MUTED });

      // 3 Maßnahmen (unten rechts)
      t = section(rx, y2, RW, "3. Maßnahmen");
      const rows: string[][] = [["Nr.", "Maßnahme", "Wer", "Bis wann", "Status"]];
      for (let i = 1; i <= 12; i++) rows.push([String(i), "", "", "", ""]);
      const table = buildTable(rows, gx, t + 20, [60, gw - 60 - 3 * 140, 140, 140, 140], { rowH: Math.floor((QH - SH - 20 - 24 - 40) / 12) });

      // Fußzeile
      b.label(x, y + H - FOOT, W, FOOT, "PLS – Problem messbar und sichtbar machen · Konzentriere dich auf ein Thema, das du selbst verbessern kannst", { color: MUTED, size: 15 });
      return table;
    },
  };
}

/** 5×Warum-Raster: Grundproblem in der ersten Spalte, zwei Äste mit je fünf Antworten in den Warum-Spalten. */
function n5wGrid(b: Builder, colX: number[], colW: number[], y: number, h: number) {
  const bh = 100;
  const pad = 12;
  const root = b.box(colX[0]! + pad / 2, y + h / 2 - bh / 2, colW[0]! - pad, bh, "Problem", PROBLEM, 18);
  for (const f of [0.22, 0.78]) {
    let prev = root;
    for (let c = 1; c <= 5; c++) {
      const id = b.box(colX[c]! + pad, y + h * f - bh / 2, colW[c]! - 2 * pad, bh, "weil …", c === 5 ? CAUSE : FIELD, 18);
      b.link(prev, id);
      prev = id;
    }
  }
}

// Die fünf Fragen der Coaching-Kata (nach Mike Rother, „Toyota Kata“), eigene Formulierung
const COACHING = [
  "Die fünf Coaching-Fragen",
  "",
  "1  Was ist dein Zielzustand für diesen Prozess?",
  "2  Wie ist der Ist-Zustand jetzt?",
  "    … und was hast du beim letzten Schritt",
  "    herausgefunden?",
  "3  Welche Hindernisse halten dich vom",
  "    Zielzustand ab? Welche noch?",
  "    … welches EINE gehst du als Nächstes an?",
  "    … und was genau ist dabei das Problem?",
  "4  Was ist deshalb dein nächster Schritt?",
  "    … und was erwartest du?",
  "5  Wann schauen wir uns an, was du bei",
  "    diesem Schritt herausgefunden hast?",
  "",
  "Danke für das Gespräch!",
].join("\n");

function kata(): Layout {
  const W = 1800;
  const HH = 110;
  const CH = 150; // Herausforderung
  const MH = 600; // Ziel, Ist, Hindernisse, Fragen
  const PH = 400; // Experimente
  return {
    name: "Kata-Storyboard",
    width: W,
    height: HH + CH + MH + PH,
    build: (b, x, y) => {
      header(b, x, y, "Kata-Storyboard", [["Prozess", 560, "Prozess eintragen"], ["Lernende/r", 240, "Name"], ["Coach", 240, "Name"], ["Datum", 200, "TT.MM.JJJJ"]]);
      let yy = y + HH;
      b.section(x, yy, W, CH, "Herausforderung", "Wo wollen wir langfristig hin (6 Monate bis 3 Jahre)? Ein Satz, möglichst mit Kennzahl.");
      yy += CH;
      const cw = 405;
      b.section(x, yy, cw, MH, "Zielzustand", "Nächster Zielzustand mit Datum (1–3 Monate):\nWie soll der Prozess dann ablaufen?\nWelches Ergebnis zeigt, dass er erreicht ist?");
      b.section(x + cw, yy, cw, MH, "Ist-Zustand", "Wie läuft der Prozess heute?\nFakten, Daten, Beobachtungen vor Ort –\nmit derselben Kennzahl wie beim Ziel.");
      b.section(x + 2 * cw, yy, cw, MH, "Hindernisse", "Was hindert uns am Zielzustand?\nEin Post-it je Hindernis.\nDas aktuell bearbeitete markieren.");
      const qx = x + 3 * cw;
      b.field(qx, yy, W - 3 * cw, MH, { bg: CARD });
      b.text(qx + 28, yy + 22, COACHING, { size: 18 });
      yy += MH;
      const t = b.section(x, yy, W, PH, "Experimente (PDCA)", "Ein Schritt, eine Erwartung, ein Ergebnis – dann der nächste Schritt. Tab springt weiter, am Ende entsteht eine neue Zeile.");
      return buildTable(
        [["Datum", "Schritt / Experiment", "Was erwarte ich?", "Was ist passiert?", "Was habe ich gelernt?"], ["", "", "", "", ""], ["", "", "", "", ""], ["", "", "", "", ""], ["", "", "", "", ""]],
        x + 20,
        t,
        [130, 450, 390, 390, 400],
        { rowH: 60 },
      );
    },
  };
}

/** Makigami: Schwimmbahnen je Stelle, darunter Zeiten, Probleme, Ideen und Kennzahlen. */
function makigami(): Layout {
  const W = 2400;
  const HH = 110;
  const NOTE = 70;
  const LANE = 170;
  const LANES = ["Kunde", "Stelle 2", "Stelle 3", "Stelle 4"];
  const ROWS: [string, string][] = [
    ["Bearbeitungszeit", "je Schritt, z. B. „5 min“"],
    ["Liege- / Wartezeit", "zwischen den Schritten"],
    ["Probleme", "rote Post-its unter den Schritt"],
    ["Ideen", "grüne Post-its"],
  ];
  const ROW = 110;
  const KPI = 150;
  const LW = 220;
  return {
    name: "Makigami",
    width: W,
    height: HH + NOTE + LANES.length * LANE + ROWS.length * ROW + KPI,
    build: (b, x, y) => {
      header(b, x, y, "Makigami", [["Prozess", 760, "Prozess eintragen"], ["Bereich", 400, "Bereich"], ["Team", 400, "Namen"], ["Datum", 280, "TT.MM.JJJJ"]]);
      let yy = y + HH;
      b.field(x, yy, W, NOTE, { bg: HEAD });
      b.text(
        x + 20,
        yy + 14,
        "Ablauf von links nach rechts: jeden Schritt als Kästchen in die Bahn der Stelle, die ihn ausführt, und mit Pfeilen verbinden (Punkt am Kästchen ziehen).\nDarunter je Schritt Zeiten, Probleme und Ideen. Bahnen umbenennen: Namen anklicken und lostippen.",
        { size: 15, color: MUTED },
      );
      yy += NOTE;
      const lanes: number[] = [];
      for (const name of LANES) {
        b.field(x, yy, LW, LANE, { bg: HEAD });
        b.text(x + 18, yy + LANE / 2 - 14, name, { size: 20, locked: false });
        b.field(x + LW, yy, W - LW, LANE);
        lanes.push(yy);
        yy += LANE;
      }
      for (const [label, hint] of ROWS) {
        b.field(x, yy, LW, ROW, { bg: HEAD });
        b.text(x + 18, yy + 16, label, { size: 17 });
        b.text(x + 18, yy + 44, hint, { size: 13, color: MUTED });
        b.field(x + LW, yy, W - LW, ROW, { dashed: true });
        yy += ROW;
      }
      b.field(x, yy, W, KPI, { bg: HEAD });
      b.text(x + 20, yy + 14, "Kennzahlen", { size: 20 });
      const kpis = ["Durchlaufzeit gesamt", "Bearbeitungszeit gesamt", "Anteil Wertschöpfung", "Übergaben zwischen Stellen", "Medienbrüche / Systeme"];
      const kw = (W - 40 - (kpis.length - 1) * 16) / kpis.length;
      kpis.forEach((k, i) => {
        const kx = x + 20 + i * (kw + 16);
        b.field(kx, yy + 52, kw, KPI - 70, { dashed: true });
        b.text(kx + 12, yy + 60, k, { size: 14, color: MUTED });
      });
      // Beispiel: zwei verbundene Schritte zeigen, wie es geht
      const bw = 190;
      const bh = 80;
      const s1 = b.box(x + LW + 60, lanes[0]! + LANE / 2 - bh / 2, bw, bh, "Auftrag\nerteilen", CARD);
      const s2 = b.box(x + LW + 340, lanes[1]! + LANE / 2 - bh / 2, bw, bh, "Prozessschritt", CARD);
      b.link(s1, s2, "curve");
      return [];
    },
  };
}

/** Prozesslandkarte: Führungs-, Kern- und Unterstützungsprozesse zwischen Kundenanforderung und Kundenzufriedenheit. */
function prozesslandkarte(): Layout {
  const W = 2400;
  const HH = 110;
  const BAND = 280;
  const CORE = 380;
  const CW = 240;
  return {
    name: "Prozesslandkarte",
    width: W,
    height: HH + 2 * BAND + CORE,
    build: (b, x, y) => {
      header(b, x, y, "Prozesslandkarte", [["Bereich / Unternehmen", 900, "Bereich eintragen"], ["Verantwortlich", 400, "Name"], ["Stand", 540, "TT.MM.JJJJ"]]);
      const top = y + HH;
      const total = 2 * BAND + CORE;
      // Kunde links und rechts über die ganze Höhe
      for (const [cx, title, sub] of [
        [x, "Kunde", "Anforderungen"],
        [x + W - CW, "Kunde", "Zufriedenheit"],
      ] as [number, string, string][]) {
        b.field(cx, top, CW, total, { bg: HEAD });
        b.text(cx + 24, top + total / 2 - 40, title, { size: 28 });
        b.text(cx + 24, top + total / 2 + 4, sub, { size: 18, color: MUTED });
      }
      const mx = x + CW;
      const mw = W - 2 * CW;
      const boxes = (yTop: number, h: number, names: string[], fill: string, linked: boolean) => {
        const gap = linked ? 56 : 28;
        const bw = Math.min(280, (mw - 48 - gap * (names.length - 1)) / names.length);
        const bh = linked ? 110 : 90;
        const start = mx + (mw - (bw * names.length + gap * (names.length - 1))) / 2;
        const by = yTop + (h - bh) / 2 + 20;
        let prev: string | null = null;
        names.forEach((n, i) => {
          const id = b.box(start + i * (bw + gap), by, bw, bh, n, fill);
          if (linked && prev) b.link(prev, id, "straight");
          prev = id;
        });
      };
      b.section(mx, top, mw, BAND, "Führungsprozesse", "Steuern und ausrichten: Ziele, Strategie, Bewertung");
      boxes(top, BAND, ["Strategie und Ziele", "Kennzahlen und Bewertung", "Verbesserung (KVP)"], "#e7f5ff", false);
      b.section(mx, top + BAND, mw, CORE, "Kernprozesse", "Wertschöpfung für den Kunden – von der Anforderung bis zur Lieferung. Kästchen anklicken und lostippen, neue über den Punkt am Kästchen.");
      boxes(top + BAND, CORE, ["Anfrage und Angebot", "Planung", "Beschaffung", "Herstellung", "Auslieferung"], CAUSE, true);
      b.section(mx, top + BAND + CORE, mw, BAND, "Unterstützungsprozesse", "Ermöglichen die Kernprozesse");
      boxes(top + BAND + CORE, BAND, ["Personal", "Einkauf", "Instandhaltung", "IT", "Qualität"], "#ebfbee", false);
      return [];
    },
  };
}

/** DMAIC in Runden: fünf Phasen als Pfeilkette, je Phase Leitfragen und Arbeitsfläche, Rückpfeil „nächste Runde“, Runden-Protokoll. */
function dmaic(): Layout {
  const W = 2400;
  const HH = 110;
  const CHEV = 110;
  const COL = 720;
  const LOOP = 130;
  const LOG = 380;
  const phases: { key: string; name: string; sub: string; bg: string; ink: string; hint: string }[] = [
    { key: "D", name: "Define", sub: "Problem definieren, Hypothese aufstellen", bg: "#e7f5ff", ink: "#1864ab", hint: "Was ist das Problem, für wen, wie groß?\nZiel und Grenzen festlegen.\nHypothese: Wenn wir …, dann …, weil …" },
    { key: "M", name: "Measure", sub: "Messen bzw. testen", bg: "#ebfbee", ink: "#2b8a3e", hint: "Woran messen wir es? Ausgangswert festhalten.\nDaten sammeln oder Versuch fahren,\num die Hypothese zu testen." },
    { key: "A", name: "Analyze", sub: "Analysieren", bg: "#fff9db", ink: "#e67700", hint: "Was zeigen die Daten?\nHypothese bestätigt oder widerlegt?\nGrundursache: 5×Warum, Ishikawa." },
    { key: "I", name: "Improve", sub: "Verbessern", bg: "#fff4e6", ink: "#d9480f", hint: "Lösung klein ausprobieren.\nWirkung gegen den Ausgangswert prüfen.\nWas hat geholfen, was nicht?" },
    { key: "C", name: "Control", sub: "Kontrollieren, absichern", bg: "#f3f0ff", ink: "#5f3dc4", hint: "Ergebnis absichern: Standard, Schulung,\nKennzahl im Blick behalten.\nWas ist die nächste Hypothese?" },
  ];
  return {
    name: "DMAIC",
    width: W,
    height: HH + CHEV + 40 + COL + LOOP + LOG,
    build: (b, x, y) => {
      header(b, x, y, "DMAIC", [["Thema", 760, "Thema eintragen"], ["Team", 400, "Namen"], ["Runde", 280, "1"], ["Datum", 400, "TT.MM.JJJJ"]]);
      const cy = y + HH + 20;
      const cw = (W - 40) / 5;
      const notch = 34;
      phases.forEach((p, i) => {
        const px = x + 20 + i * cw;
        const first = i === 0;
        // die Spitze greift in die Kerbe des nächsten Pfeils; beim letzten endet sie im Rahmen
        const end = i === phases.length - 1 ? cw - 8 - notch : cw - 4;
        const pts: [number, number][] = first
          ? [[0, 0], [end, 0], [end + notch, CHEV / 2], [end, CHEV], [0, CHEV]]
          : [[0, 0], [end, 0], [end + notch, CHEV / 2], [end, CHEV], [0, CHEV], [notch, CHEV / 2]];
        b.poly(px, cy, pts, { bg: p.bg, stroke: p.ink });
        b.label(px + (first ? 16 : notch + 8), cy + 14, cw - notch - 40, 44, `${p.key} · ${p.name}`, { size: 26, bold: true, color: p.ink });
        b.label(px + (first ? 16 : notch + 8), cy + 58, cw - notch - 40, 34, p.sub, { size: 16, color: INK });
        const colY = cy + CHEV + 20;
        const t = b.section(px, colY, cw - 8, COL, p.name === "Define" ? "Definieren" : p.name === "Measure" ? "Messen / Testen" : p.name === "Analyze" ? "Analysieren" : p.name === "Improve" ? "Verbessern" : "Kontrollieren", p.hint);
        b.field(px + 16, t, cw - 40, colY + COL - 16 - t, { bg: "transparent", dashed: true });
      });
      // Rückpfeil: von Control zurück zu Define – iterativ weiter
      const ly = cy + CHEV + 20 + COL;
      const startX = x + 20 + 4 * cw + (cw - 8) / 2;
      const endX = x + 20 + (cw - 8) / 2;
      b.arrow(startX, ly + 4, [[0, 0], [0, 70], [endX - startX, 70], [endX - startX, 0]], { color: "#5f3dc4", width: 3 });
      b.label(x + W / 2 - 360, ly + 52, 720, 40, "nächste Runde: neue Hypothese – iterativ weiter", { size: 20, bold: true, color: "#5f3dc4", bg: "#f8f9fa" });
      const t = b.section(x, ly + LOOP, W, LOG, "Runden-Protokoll", "Eine Zeile je Runde: Was haben wir angenommen, was kam heraus, wie geht es weiter?");
      return buildTable(
        [["Runde", "Hypothese", "Ergebnis (gemessen)", "Entscheidung / nächster Schritt"], ["1", "", "", ""], ["2", "", "", ""], ["3", "", "", ""], ["4", "", "", ""]],
        x + 20,
        t,
        [100, 760, 760, 740],
        { rowH: 52 },
      );
    },
  };
}

function single(kind: "n5w" | "ishikawa"): Layout {
  return {
    name: kind === "n5w" ? "N5W-Baum" : "Ishikawa-Diagramm",
    width: 900,
    height: 480,
    build: (b, x, y) => {
      if (kind === "n5w") n5wTree(b, x, y, 900, 480);
      else ishikawa(b, x, y, 900, 480);
      return [];
    },
  };
}

function layoutOf(kind: LeanKind): Layout {
  switch (kind) {
    case "pls-n5w":
      return pls("n5w");
    case "pls-ishikawa":
      return pls("ishikawa");
    case "kata":
      return kata();
    case "dmaic":
      return dmaic();
    case "makigami":
      return makigami();
    case "prozesslandkarte":
      return prozesslandkarte();
    default:
      return single(kind);
  }
}

/** Fertige Elemente einer Vorlage (ohne Einfügen). */
export function buildLean(kind: LeanKind, x: number, y: number, existing: readonly El[] = []): { elements: El[]; frameId: string | null } {
  const layout = layoutOf(kind);
  const b = new Builder();
  const extra = layout.build(b, x, y);
  const framed = kind !== "n5w" && kind !== "ishikawa";
  const frameId = framed ? randomId() : null;
  const tag = (el: El, locked: boolean): El =>
    ({
      ...el,
      locked,
      frameId,
      customData: {
        ...((el.customData as Record<string, unknown> | undefined) ?? {}),
        tb: (el.customData as { tb?: string } | undefined)?.tb ?? "lean",
        kind,
        ...(frameId ? { tpl: frameId } : {}),
        // gesperrte Teile folgen dem Rahmen (Excalidraw verschiebt gesperrte Elemente nicht mit)
        ...(locked && frameId ? { off: [Math.round((el.x - x) * 100) / 100, Math.round((el.y - y) * 100) / 100] } : {}),
      },
    }) as El;

  const converted = convertToExcalidrawElements(b.skeletons, { regenerateIds: false });
  // gebundene Texte erben die Sperre ihres Containers
  const lockedIds = new Set(b.locked);
  for (const el of converted) if (el.type === "text" && el.containerId && lockedIds.has(el.containerId)) lockedIds.add(el.id);
  const sized = converted.map((el) => {
    const wrapW = (el.customData as { wrapW?: number } | undefined)?.wrapW;
    return el.type === "text" && wrapW ? ({ ...el, width: wrapW, autoResize: false } as El) : el;
  });
  // Vorlagen-Tabellen füllen immer ihr Feld: Lage als Anteil der Rahmengröße merken (slot)
  const cells = extra.filter((el) => el.type === "rectangle");
  const slot =
    frameId && cells.length
      ? (() => {
          const x0 = Math.min(...cells.map((c) => c.x));
          const y0 = Math.min(...cells.map((c) => c.y));
          const x1 = Math.max(...cells.map((c) => c.x + c.width));
          const y1 = Math.max(...cells.map((c) => c.y + c.height));
          const f4 = (v: number) => Math.round(v * 10000) / 10000;
          return [f4((x0 - x) / layout.width), f4((y0 - y) / layout.height), f4((x1 - x0) / layout.width), f4((y1 - y0) / layout.height)];
        })()
      : null;
  let elements: El[] = [
    ...sized.map((el) => tag(el, lockedIds.has(el.id))),
    ...extra.map(
      (el) =>
        ({
          ...el,
          frameId,
          customData: { ...(el.customData as Record<string, unknown>), ...(frameId ? { tpl: frameId } : {}), ...(slot && el.type === "rectangle" ? { slot } : {}) },
        }) as El,
    ),
  ];

  // Verbinder im N5W-Baum
  const byId = new Map<string, El>([...existing, ...elements].map((el) => [el.id, el]));
  for (const [from, to, style] of b.links) {
    const arrow = buildConnector(byId, from, to, { s: [1, 0.5], e: [0, 0.5], style, head: style !== "branch" });
    if (!arrow) continue;
    const tagged = tag(arrow, false);
    elements = [...linkEnds(elements, tagged), tagged];
    for (const el of elements) byId.set(el.id, el);
  }

  if (frameId) {
    const [frame] = convertToExcalidrawElements([{ type: "frame", id: frameId, x, y, width: layout.width, height: layout.height, name: layout.name, children: [] } as never], {
      regenerateIds: false,
    });
    elements.push({ ...frame!, customData: { tb: "lean", kind, role: "frame", size: [layout.width, layout.height] } } as El);
  }
  return { elements, frameId };
}

/** Vorlage in der Bildmitte (oder an einem Punkt) einfügen, auswählen und ganz zeigen. */
export async function insertLean(api: ExcalidrawImperativeAPI, kind: LeanKind, at?: { x: number; y: number }) {
  await boardFontsReady();
  try {
    await document.fonts.load('20px "MbNunitoB"', "Problemlösung");
  } catch {
    // ohne fette Schrift wird mit der normalen gemessen
  }
  const layout = layoutOf(kind);
  const c = at ?? viewportCenter(api);
  const x = Math.round(c.x - layout.width / 2);
  const y = Math.round(c.y - layout.height / 2);
  const current = api.getSceneElementsIncludingDeleted();
  const { elements, frameId } = buildLean(kind, x, y, current);
  const select = frameId ? [frameId] : elements.filter((el) => !el.locked && el.type !== "text").map((el) => el.id);
  api.updateScene({
    elements: [...current, ...elements],
    appState: { selectedElementIds: Object.fromEntries(select.map((id) => [id, true])), selectedGroupIds: {}, editingGroupId: null } as never,
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  const frame = frameId ? elements.find((el) => el.id === frameId) : null;
  api.scrollToContent(frame ?? elements, { fitToViewport: true, viewportZoomFactor: 0.8, animate: true, duration: 300 });
}

/** Was der Abgleich vom letzten Aufruf weiß (pro Bearbeiter, nur zum Erkennen von Wechseln). */
export interface LeanMemory {
  frames: Map<string, boolean>;
  parts: Map<string, boolean>;
}

export const newLeanMemory = (): LeanMemory => ({ frames: new Map(), parts: new Map() });

type Box = [number, number, number, number];
type Data = { tb?: string; tpl?: string; off?: [number, number]; size?: [number, number]; removed?: string[]; slot?: [number, number, number, number] };
const dataOf = (el: El) => (el.customData ?? {}) as Data;
const isTableCellEl = (el: El) => (el.customData as { tb?: string } | undefined)?.tb === "table";
const round2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Inhalt eines Vorlagen-Rahmens an eine neue Rahmengröße anpassen (alter Rahmen `from` → aktueller Rahmen):
 * gesperrte Vorlagenteile (Felder, Linien) wachsen mit, alles andere (Kästchen, Post-its, Tabellen, Gruppen)
 * behält seine Größe und wandert anteilig mit, damit es im selben Feld bleibt.
 */
function scaleContent(frame: El, from: Box, all: readonly El[], patch: (el: El, p: Record<string, unknown>) => void) {
  const [bx, by, bw, bh] = from;
  const sx = frame.width / bw;
  const sy = frame.height / bh;
  const mapX = (v: number) => frame.x + (v - bx) * sx;
  const mapY = (v: number) => frame.y + (v - by) * sy;
  const byId = new Map(all.map((el) => [el.id, el]));
  const inFrame = all.filter((el) => !el.isDeleted && (el.frameId === frame.id || dataOf(el).tpl === frame.id) && el.id !== frame.id);
  const moved = new Map<string, [number, number]>(); // Container-Id → Verschiebung für gebundene Texte

  // Einheiten: äußerste Gruppe (Tabelle, Flussdiagramm-Form) oder einzelnes Element
  const units = new Map<string, El[]>();
  for (const el of inFrame) {
    if (el.type === "text" && el.containerId) continue; // folgt dem Container
    if (el.locked && dataOf(el).tpl === frame.id) {
      // Vorlagenfeld: mitwachsen
      const x = mapX(el.x);
      const y = mapY(el.y);
      if (el.type === "rectangle") {
        const w = el.width * sx;
        const h = el.height * sy;
        patch(el, { x, y, width: w, height: h });
        const label = el.boundElements?.find((b) => b.type === "text");
        const t = label ? byId.get(label.id) : undefined;
        if (t) patch(t, { x: x + (w - t.width) / 2, y: y + (h - t.height) / 2 });
      } else if (el.type === "line" || el.type === "arrow") {
        const pts = (el as unknown as { points: [number, number][] }).points.map(([px, py]) => [px * sx, py * sy]);
        patch(el, { x, y, points: pts, width: el.width * sx, height: el.height * sy });
      } else {
        patch(el, { x, y });
      }
      continue;
    }
    if (dataOf(el).tpl === frame.id && !el.groupIds.length && (el.type === "rectangle" || el.type === "ellipse" || el.type === "diamond") && !isTableCellEl(el)) {
      // Kästchen der Vorlage (z. B. „weil …“ im 5×Warum): wachsen mit wie die Felder, Text bleibt mittig
      const x = mapX(el.x);
      const y = mapY(el.y);
      const w = el.width * sx;
      const h = el.height * sy;
      patch(el, { x, y, width: w, height: h });
      const label = el.boundElements?.find((b) => b.type === "text");
      const t = label ? byId.get(label.id) : undefined;
      if (t) patch(t, { x: x + (w - t.width) / 2, y: y + (h - t.height) / 2 });
      continue;
    }
    if (dataOf(el).tpl === frame.id && el.type === "text" && !el.containerId && (el as { autoResize?: boolean }).autoResize === false) {
      // Eintragsfelder mit fester Breite (z. B. „Thema eintragen“): Breite folgt dem Feld, sonst ragen sie hinaus
      patch(el, { x: mapX(el.x), y: mapY(el.y), width: Math.max(40, el.width * sx) });
      continue;
    }
    const key = el.groupIds.length ? el.groupIds[el.groupIds.length - 1]! : el.id;
    units.set(key, [...(units.get(key) ?? []), el]);
  }
  for (const members of units.values()) {
    const minX = Math.min(...members.map((m) => m.x));
    const minY = Math.min(...members.map((m) => m.y));
    const maxX = Math.max(...members.map((m) => m.x + m.width));
    const maxY = Math.max(...members.map((m) => m.y + m.height));
    const isTable = members.some((m) => (m.customData as { tb?: string } | undefined)?.tb === "table");
    // Tabellen an der linken oberen Ecke, alles andere an der Mitte ausrichten
    const ax = isTable ? minX : (minX + maxX) / 2;
    const ay = isTable ? minY : (minY + maxY) / 2;
    const dx = mapX(ax) - ax;
    const dy = mapY(ay) - ay;
    if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) continue;
    for (const m of members) {
      patch(m, { x: m.x + dx, y: m.y + dy });
      moved.set(m.id, [dx, dy]);
    }
  }
  for (const el of inFrame) {
    if (el.type !== "text" || !el.containerId) continue;
    const d = moved.get(el.containerId);
    if (d) patch(el, { x: el.x + d[0], y: el.y + d[1] });
  }
}

/**
 * Vorlagenteile (customData.tpl = Rahmen-Id) an ihren Rahmen anpassen:
 * - Rahmen gelöscht → Teile gelöscht; Rahmen zurück (Rückgängig) → Teile zurück, außer denen,
 *   die jemand vorher einzeln gelöscht hat (Liste removed am Rahmen). Eigene Post-its bleiben beim
 *   Löschen des Rahmens erhalten (so macht es Excalidraw).
 * - Gesperrte Teile folgen dem Rahmen (Excalidraw verschiebt gesperrte Elemente nicht mit).
 * - Rahmen in der Größe geändert (nur bei dem, der gerade zieht: `resizing`) → Felder wachsen mit,
 *   übriger Inhalt wandert anteilig mit. Sonst wird nur die gespeicherte Rahmenlage nachgeführt.
 * Ergebnis `scaled`: true, wenn Inhalt skaliert wurde (gehört dann in denselben Rückgängig-Schritt).
 */
export function leanSync(
  all: readonly El[],
  mem: LeanMemory,
  resizing: ReadonlySet<string> = new Set(),
  opts: { busy?: boolean } = {},
): { elements: El[]; scaled: boolean } {
  const frames = new Map<string, El>();
  for (const el of all) if (el.type === "frame" && dataOf(el).tb === "lean") frames.set(el.id, el);
  if (!frames.size) return { elements: [], scaled: false };
  const patches = new Map<string, Record<string, unknown>>();
  const patch = (el: El, p: Record<string, unknown>) => patches.set(el.id, { ...(patches.get(el.id) ?? {}), ...p });
  let scaled = false;

  // Was ganz im Rahmen liegt, gehört dazu – auch wenn es per Knopf, Einfügen oder Tippen entstand
  // (Excalidraw ordnet nur beim Ziehen zu). Sonst bleibt es beim Verschieben/Vergrößern stehen.
  if (!opts.busy) adoptIntoFrames(all, frames, patch);

  const removed = new Map<string, Set<string>>();
  const rebase = new Set<string>(); // Rahmen, deren Versätze neu festgehalten werden
  for (const f of frames.values()) {
    removed.set(f.id, new Set(dataOf(f).removed ?? []));
    if (f.isDeleted) continue;
    const size = dataOf(f).size;
    if (size && Math.abs(size[0] - f.width) < 0.5 && Math.abs(size[1] - f.height) < 0.5) continue;
    if (size && resizing.has(f.id) && f.width > 80 && f.height > 80) {
      // alte Rahmenlage aus einem gesperrten Teil ablesen (die folgen dem Rahmen über ihren Versatz)
      const ref = all.find((el) => !el.isDeleted && el.locked && el.frameId === f.id && dataOf(el).tpl === f.id && Array.isArray(dataOf(el).off));
      if (ref) {
        const off = dataOf(ref).off!;
        scaleContent(f, [ref.x - off[0], ref.y - off[1], size[0], size[1]], all, patch);
        scaled = true;
      }
    }
    rebase.add(f.id);
    patch(f, { customData: { ...dataOf(f), size: [round2(f.width), round2(f.height)] } });
  }
  const current = (el: El) => (patches.has(el.id) ? ({ ...el, ...patches.get(el.id) } as El) : el);
  const removedChanged = new Set<string>();

  for (const original of all) {
    const el = current(original);
    const data = dataOf(el);
    const frame = data.tpl ? frames.get(data.tpl) : undefined;
    if (!frame) continue;
    const frameWas = mem.frames.get(frame.id);
    const partWas = mem.parts.get(el.id);
    let deleted = el.isDeleted;
    let frameId = el.frameId;
    if (frame.isDeleted && frameWas === false && !el.isDeleted) {
      deleted = true;
    } else if (!frame.isDeleted && frameWas === true && el.isDeleted && !removed.get(frame.id)!.has(el.id)) {
      deleted = false;
      frameId = frame.id;
    } else if (!frame.isDeleted && frameWas === false && partWas !== undefined && partWas !== el.isDeleted) {
      // einzeln gelöscht oder zurückgeholt, während der Rahmen da war
      const set = removed.get(frame.id)!;
      if (el.isDeleted) set.add(el.id);
      else set.delete(el.id);
      removedChanged.add(frame.id);
    }
    // gesperrte Teile gehören immer zu ihrem Rahmen (Excalidraw nimmt sie nach dem Aufziehen heraus)
    if (!deleted && !frame.isDeleted && el.locked && frameId !== frame.id) frameId = frame.id;
    if (deleted !== el.isDeleted) patch(el, { isDeleted: deleted });
    if (frameId !== el.frameId) patch(el, { frameId });
    mem.parts.set(el.id, deleted);

    const off = data.off;
    if (!deleted && !frame.isDeleted && el.locked && Array.isArray(off) && frameId === frame.id) {
      if (rebase.has(frame.id)) {
        const next: [number, number] = [round2(el.x - frame.x), round2(el.y - frame.y)];
        if (next[0] !== off[0] || next[1] !== off[1]) patch(el, { customData: { ...data, off: next } });
      } else {
        const x = frame.x + off[0];
        const y = frame.y + off[1];
        if (Math.abs(el.x - x) > 0.01 || Math.abs(el.y - y) > 0.01) patch(el, { x, y });
      }
    }
  }
  for (const id of removedChanged) {
    const f = frames.get(id)!;
    const base = (patches.get(id)?.customData as Data | undefined) ?? dataOf(f);
    patch(f, { customData: { ...base, removed: [...removed.get(id)!] } });
  }
  for (const f of frames.values()) mem.frames.set(f.id, f.isDeleted);

  // Vorlagen-Tabellen füllen ihr Feld (nach Größenänderung, neuen oder gelöschten Zeilen/Spalten)
  if (!opts.busy || resizing.size) {
    const view = all.map(current);
    for (const f of frames.values()) if (!current(f).isDeleted) fitTables(current(f), view, patch);
  }

  const byId = new Map(all.map((el) => [el.id, el]));
  return { elements: [...patches].map(([id, p]) => newElementWith(byId.get(id)!, p as never)), scaled };
}

/** Elemente ohne Rahmen, die vollständig in einem Lean-Rahmen liegen, diesem zuordnen (Gruppen nur ganz). */
function adoptIntoFrames(all: readonly El[], frames: Map<string, El>, patch: (el: El, p: Record<string, unknown>) => void) {
  const order = new Map(all.map((el, i) => [el.id, i]));
  const live = [...frames.values()].filter((f) => !f.isDeleted).sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  if (!live.length) return;
  const byId = new Map(all.map((el) => [el.id, el]));
  const units = new Map<string, El[]>();
  for (const el of all) {
    if (el.isDeleted || el.type === "frame" || el.type === "magicframe") continue;
    if (el.type === "text" && el.containerId) continue; // folgt dem Container
    const key = el.groupIds.length ? `g:${el.groupIds[el.groupIds.length - 1]}` : el.id;
    units.set(key, [...(units.get(key) ?? []), el]);
  }
  for (const members of units.values()) {
    if (!members.every((m) => m.frameId == null)) continue;
    const parts = [...members];
    for (const m of members) {
      const label = m.boundElements?.find((b) => b.type === "text");
      const t = label ? byId.get(label.id) : undefined;
      if (t && !t.isDeleted) parts.push(t);
    }
    const x0 = Math.min(...parts.map((m) => m.x));
    const y0 = Math.min(...parts.map((m) => m.y));
    const x1 = Math.max(...parts.map((m) => m.x + m.width));
    const y1 = Math.max(...parts.map((m) => m.y + m.height));
    // bei übereinanderliegenden Rahmen: der oberste (zuletzt gezeichnete), den man auch sieht
    const home = live.filter((f) => x0 >= f.x && y0 >= f.y && x1 <= f.x + f.width && y1 <= f.y + f.height).pop();
    if (!home) continue;
    for (const m of parts) patch(m, { frameId: home.id });
  }
}

/** Tabellen einer Vorlage auf ihr Feld (slot = Anteil an der Rahmengröße) einpassen. */
function fitTables(frame: El, view: readonly El[], patch: (el: El, p: Record<string, unknown>) => void) {
  const tables = new Map<string, El[]>();
  for (const el of view) {
    if (el.isDeleted || el.type !== "rectangle" || !isTableCellEl(el)) continue;
    const d = dataOf(el);
    if (d.tpl !== frame.id || !Array.isArray(d.slot) || !el.groupIds.length) continue;
    const id = el.groupIds[0]!;
    tables.set(id, [...(tables.get(id) ?? []), el]);
  }
  for (const [tableId, cells] of tables) {
    const slot = dataOf(cells[0]!).slot!;
    const tx = frame.x + slot[0] * frame.width;
    const ty = frame.y + slot[1] * frame.height;
    const tw = slot[2] * frame.width;
    const th = slot[3] * frame.height;
    const pos = (c: El) => c.customData as { r: number; c: number; minH?: number };
    const rows = Math.max(...cells.map((c) => pos(c).r)) + 1;
    const cols = Math.max(...cells.map((c) => pos(c).c)) + 1;
    const widthOf = (col: number) => {
      const inCol = cells.filter((c) => pos(c).c === col);
      return inCol.length ? Math.max(...inCol.map((c) => c.width)) : 0;
    };
    const cur = Array.from({ length: cols }, (_, c) => widthOf(c));
    const sum = cur.reduce((a, b) => a + b, 0) || 1;
    const widths = cur.map((w) => Math.max(48, Math.round((w / sum) * tw)));
    widths[cols - 1] = Math.max(48, Math.round(tw) - widths.slice(0, -1).reduce((a, b) => a + b, 0));
    const header = cells.filter((c) => pos(c).r === 0);
    const headH = header.length ? Math.max(...header.map((c) => c.height)) : 40;
    const minH = rows > 1 ? Math.max(40, Math.floor((th - headH) / (rows - 1))) : 40;
    const colX: number[] = [];
    let acc = tx;
    for (let c = 0; c < cols; c++) {
      colX[c] = acc;
      acc += widths[c]!;
    }
    const firstRowY = Math.min(...cells.map((c) => c.y));
    const off = (a: number, b: number) => Math.abs(a - b) > 0.5;
    const moved = new Map<string, El>();
    for (const cell of cells) {
      const p = pos(cell);
      const wantX = colX[p.c]!;
      const wantW = widths[p.c]!;
      const dy = ty - firstRowY;
      if (off(cell.x, wantX) || off(cell.width, wantW) || off(dy, 0) || p.minH !== minH) {
        moved.set(cell.id, { ...cell, x: wantX, width: wantW, y: cell.y + dy, customData: { ...cell.customData, minH } } as El);
      }
    }
    if (!moved.size) continue;
    const merged = view.map((el) => moved.get(el.id) ?? el);
    const laid = new Map(layoutTable(merged, tableId).map((el) => [el.id, el]));
    const known = new Map(view.map((v) => [v.id, v]));
    for (const id of new Set([...moved.keys(), ...laid.keys()])) {
      if (!known.has(id)) continue; // neu ergänzte Zellen legt die Tabelle beim nächsten Bearbeiten an
      const el = laid.get(id) ?? moved.get(id)!;
      const { x, y, width, height, customData } = el;
      const extra = el.type === "text" ? { text: (el as { text: string }).text, originalText: (el as { originalText: string }).originalText } : {};
      patch(known.get(id)!, { x, y, width, height, customData, ...extra });
    }
  }
}

/* ---------- Vorschaubilder für das Menü ---------- */

type Sk = { type: string; x?: number; y?: number; width?: number; height?: number; points?: [number, number][]; strokeColor?: string; backgroundColor?: string; strokeStyle?: string; text?: string; fontSize?: number; fontFamily?: number; label?: { text?: string; fontSize?: number; fontFamily?: number; strokeColor?: string } };

const previewCache = new Map<LeanKind, string>();
const col = (c: string | undefined, fallback: string) => (!c || c === "transparent" ? fallback : c);

/** Kleine SVG-Ansicht einer Vorlage aus denselben Bauplänen (Texte als feine Striche). */
export function leanPreview(kind: LeanKind): string {
  const hit = previewCache.get(kind);
  if (hit) return hit;
  const layout = layoutOf(kind);
  const b = new Builder();
  const table = layout.build(b, 0, 0);
  const out: string[] = [];
  const bar = (x: number, y: number, text: string, size: number, color: string, bold: boolean, center?: { w: number; h: number }) => {
    const lines = text.split("\n").filter((l) => l.trim());
    const lh = size * 1.3;
    lines.forEach((line, i) => {
      const w = Math.min(line.length * size * 0.5, center ? center.w - 8 : 1e9);
      const bx = center ? x + (center.w - w) / 2 : x;
      const by = center ? y + (center.h - lines.length * lh) / 2 + i * lh + size * 0.3 : y + i * lh + size * 0.3;
      out.push(`<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${w.toFixed(1)}" height="${(size * (bold ? 0.62 : 0.45)).toFixed(1)}" rx="${(size * 0.2).toFixed(1)}" fill="${color}" opacity="${bold ? 0.85 : 0.45}"/>`);
    });
  };
  for (const raw of b.skeletons as unknown as Sk[]) {
    const x = raw.x ?? 0;
    const y = raw.y ?? 0;
    if (raw.type === "rectangle" || raw.type === "ellipse") {
      const w = raw.width ?? 0;
      const h = raw.height ?? 0;
      const fill = col(raw.backgroundColor, "none");
      const stroke = col(raw.strokeColor, "none");
      out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" stroke="${stroke}" stroke-width="1" vector-effect="non-scaling-stroke"${raw.strokeStyle === "dashed" ? ' stroke-dasharray="3 2"' : ""}/>`);
      if (raw.label?.text) bar(x, y, raw.label.text, raw.label.fontSize ?? 16, col(raw.label.strokeColor, INK), raw.label.fontFamily === BOLD, { w, h });
    } else if (raw.type === "line" || raw.type === "arrow") {
      const pts = (raw.points ?? []).map(([px, py]) => `${(x + px).toFixed(1)},${(y + py).toFixed(1)}`).join(" ");
      const fill = col(raw.backgroundColor, "none");
      out.push(`<polyline points="${pts}" fill="${fill}" stroke="${col(raw.strokeColor, INK)}" stroke-width="1.2" vector-effect="non-scaling-stroke"/>`);
    } else if (raw.type === "text" && raw.text) {
      bar(x, y, raw.text, raw.fontSize ?? 16, col(raw.strokeColor, INK), raw.fontFamily === BOLD || (raw.fontSize ?? 16) >= 26);
    }
  }
  for (const el of table) {
    if (el.type !== "rectangle") continue;
    out.push(`<rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" fill="${col(el.backgroundColor, "none")}" stroke="${LINE}" stroke-width="1" vector-effect="non-scaling-stroke"/>`);
  }
  // Verbindungen im N5W-Baum andeuten
  const centers = new Map((b.skeletons as unknown as (Sk & { id: string })[]).map((sk) => [sk.id, [(sk.x ?? 0) + (sk.width ?? 0) / 2, (sk.y ?? 0) + (sk.height ?? 0) / 2, sk.width ?? 0] as const]));
  for (const [from, to] of b.links) {
    const a = centers.get(from);
    const c = centers.get(to);
    if (a && c) out.push(`<line x1="${a[0] + a[2] / 2}" y1="${a[1]}" x2="${c[0] - c[2] / 2}" y2="${c[1]}" stroke="${INK}" stroke-width="1" vector-effect="non-scaling-stroke"/>`);
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-8 -8 ${layout.width + 16} ${layout.height + 16}" preserveAspectRatio="xMidYMid meet"><rect x="-4" y="-4" width="${layout.width + 8}" height="${layout.height + 8}" rx="12" fill="#fff" stroke="#c9c6bc" stroke-width="1" vector-effect="non-scaling-stroke"/>${out.join("")}</svg>`;
  previewCache.set(kind, svg);
  return svg;
}
