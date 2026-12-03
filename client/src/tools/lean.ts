import { CaptureUpdateAction, convertToExcalidrawElements, FONT_FAMILY, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { buildConnector, linkEnds } from "./connectors";
import { boardFontsReady } from "./fonts";
import { randomId, viewportCenter } from "./scene";
import { buildTable } from "./table";

/**
 * Lean-Werkzeugkasten: Vorlagen aus einem Raster von Feldern in einem Rahmen.
 * Feld-Hintergründe, Überschriften, Hilfstexte und Gräten sind gesperrt – Post-its lassen sich darauf
 * kleben, ohne dass etwas verrutscht. Bewegt wird die Vorlage über den Rahmen (Name anklicken).
 * Einträge wie „Thema“ sind freie Texte: anklicken und lostippen.
 * Alle Teile tragen customData { tb: "lean", kind }.
 */

type El = ExcalidrawElement;
type Skeleton = Parameters<typeof convertToExcalidrawElements>[0] extends readonly (infer T)[] | null | undefined ? T : never;

export type LeanKind = "pls-n5w" | "pls-ishikawa" | "kata" | "makigami" | "prozesslandkarte" | "n5w" | "ishikawa";

export const LEAN_ITEMS: { kind: LeanKind; label: string; hint: string }[] = [
  { kind: "pls-n5w", label: "Problemlösungsstory mit N5W-Baum", hint: "4 Felder, Ursachen mit Warum-Fragen" },
  { kind: "pls-ishikawa", label: "Problemlösungsstory mit Ishikawa", hint: "4 Felder, Ursachen mit 6M-Fischgräte" },
  { kind: "kata", label: "Kata-Storyboard", hint: "Ziel, Ist, Hindernisse, Experimente, Coaching-Fragen" },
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
  field(x: number, y: number, w: number, h: number, opts: { bg?: string; dashed?: boolean } = {}) {
    return this.add(
      { type: "rectangle", x, y, width: w, height: h, strokeColor: LINE, backgroundColor: opts.bg ?? FIELD, fillStyle: "solid", strokeWidth: 1, strokeStyle: opts.dashed ? "dashed" : "solid", roundness: null },
      true,
    );
  }

  /** Text; gesperrt = Überschrift/Hilfe, sonst zum Ausfüllen. */
  text(x: number, y: number, value: string, opts: { size?: number; color?: string; locked?: boolean } = {}) {
    return this.add({ type: "text", x, y, text: value, fontSize: opts.size ?? 16, fontFamily: FONT, strokeColor: opts.color ?? INK, textAlign: "left" }, opts.locked ?? true);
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
  box(x: number, y: number, w: number, h: number, label: string, bg = FIELD) {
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
        label: { text: label, fontSize: 16, fontFamily: FONT, strokeColor: INK },
      },
      false,
    );
  }

  line(x: number, y: number, dx: number, dy: number, width = 2) {
    return this.add({ type: "line", x, y, points: [[0, 0], [dx, dy]], strokeColor: INK, strokeWidth: width, roundness: null }, true);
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
    b.text(fx + 16, y + 48, placeholder, { size: 20, locked: false });
    fx += fw;
  }
}

function pls(cause: "n5w" | "ishikawa"): Layout {
  const W = 1800;
  const QW = W / 2;
  const QH = 620;
  const HH = 110;
  return {
    name: "Problemlösungsstory",
    width: W,
    height: HH + 2 * QH,
    build: (b, x, y) => {
      header(b, x, y, "Problemlösungsstory", [["Thema", 600, "Thema eintragen"], ["Verantwortlich", 240, "Name"], ["Team", 220, "Namen"], ["Datum", 180, "TT.MM.JJJJ"]]);
      const y1 = y + HH;
      const y2 = y1 + QH;

      // 1 Problem
      let t = b.section(x, y1, QW, QH, "1  Problem beschreiben", "Was genau ist das Problem? Wo, wann, wie oft, wie viel? Mit Zahlen und Fakten vom Ort des Geschehens.\nAbweichung = Soll minus Ist. Erst den Kunden schützen, dann Ursachen suchen.");
      const half = (QW - 60) / 2;
      const boxH = (y1 + QH - 20 - t - 20) * 0.62;
      b.field(x + 20, t, half, boxH, { dashed: true });
      b.text(x + 34, t + 10, "Ist-Zustand", { size: 16, color: MUTED });
      b.field(x + 40 + half, t, half, boxH, { dashed: true });
      b.text(x + 54 + half, t + 10, "Soll-Zustand / Ziel", { size: 16, color: MUTED });
      t += boxH + 20;
      b.field(x + 20, t, QW - 40, y1 + QH - 20 - t, { dashed: true });
      b.text(x + 34, t + 10, "Sofortmaßnahme", { size: 16, color: MUTED });

      // 2 Ursachen
      const causeHint =
        cause === "n5w"
          ? "Je Ast „Warum?“ fragen, bis die Grundursache feststeht – jede Antwort vor Ort oder mit Daten prüfen.\nKästchen anklicken und lostippen; neuer Ast: Punkt am Kästchen ins Leere ziehen."
          : "Mögliche Ursachen als Post-its an die passende Gräte kleben, dann die wahrscheinlichsten prüfen.\nÜberschriften lassen sich ändern (anklicken und lostippen)."
      t = b.section(x + QW, y1, QW, QH, "2  Ursachen finden", causeHint);
      if (cause === "n5w") n5wTree(b, x + QW + 24, t + 10, QW - 48, y1 + QH - 24 - t - 10);
      else ishikawa(b, x + QW + 24, t + 6, QW - 48, y1 + QH - 24 - t - 6);

      // 3 Maßnahmen
      t = b.section(x, y2, QW, QH, "3  Maßnahmen festlegen", "Je Grundursache mindestens eine Abstellmaßnahme – mit Verantwortlichem und Termin.\nTab springt in der Tabelle weiter, am Ende entsteht eine neue Zeile.");
      const table = buildTable(
        [["Nr.", "Maßnahme", "Wer", "Bis wann", "Status"], ["1", "", "", "", ""], ["2", "", "", "", ""], ["3", "", "", "", ""], ["4", "", "", "", ""]],
        x + 20,
        t,
        [60, 420, 140, 120, 120],
      );

      // 4 Wirksamkeit
      t = b.section(x + QW, y2, QW, QH, "4  Wirksamkeit prüfen und absichern", "Ziel erreicht? Kennzahl vorher und nachher vergleichen. Wirkt es dauerhaft?\nStandard anpassen, schulen, auf ähnliche Stellen übertragen.");
      const cw = (QW - 60) / 2;
      const ch = (y2 + QH - 20 - t - 20) / 2;
      const cells: [string, number, number][] = [
        ["Ergebnis (vorher / nachher)", 0, 0],
        ["Standard angepasst, geschult", 1, 0],
        ["Übertragen auf …", 0, 1],
        ["Was haben wir gelernt?", 1, 1],
      ];
      for (const [label, cx, cy] of cells) {
        const fx = x + QW + 20 + cx * (cw + 20);
        const fy = t + cy * (ch + 20);
        b.field(fx, fy, cw, ch, { dashed: true });
        b.text(fx + 14, fy + 10, label, { size: 16, color: MUTED });
      }
      return table;
    },
  };
}

const COACHING = [
  "Coaching-Fragen",
  "",
  "1  Was ist der Zielzustand?",
  "2  Wie ist der Ist-Zustand jetzt?",
  "",
  "    Rückblick auf den letzten Schritt:",
  "    Was hast du zuletzt ausprobiert?",
  "    Was hast du erwartet?",
  "    Was ist tatsächlich passiert?",
  "    Was hast du daraus gelernt?",
  "",
  "3  Welche Hindernisse stehen im Weg?",
  "    An welchem arbeitest du gerade?",
  "4  Was ist dein nächster Schritt?",
  "    Was erwartest du davon?",
  "5  Wann schauen wir uns an,",
  "    was du dabei gelernt hast?",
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
  let elements: El[] = [...converted.map((el) => tag(el, lockedIds.has(el.id))), ...extra.map((el) => ({ ...el, frameId, customData: { ...(el.customData as Record<string, unknown>), ...(frameId ? { tpl: frameId } : {}) } }) as El)];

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

type Data = { tb?: string; tpl?: string; off?: [number, number]; size?: [number, number]; removed?: string[] };
const dataOf = (el: El) => (el.customData ?? {}) as Data;

/**
 * Vorlagenteile (customData.tpl = Rahmen-Id) an ihren Rahmen anpassen:
 * - Rahmen gelöscht → Teile gelöscht; Rahmen zurück (Rückgängig) → Teile zurück, außer denen,
 *   die jemand vorher einzeln gelöscht hat (Liste removed am Rahmen). Eigene Post-its bleiben beim
 *   Löschen des Rahmens erhalten (so macht es Excalidraw).
 * - Gesperrte Teile folgen dem Rahmen (Excalidraw verschiebt gesperrte Elemente nicht mit).
 * - Rahmen in der Größe geändert → Inhalt bleibt stehen, nur die Versätze werden neu festgehalten.
 */
export function leanSync(all: readonly El[], mem: LeanMemory): El[] {
  const frames = new Map<string, El>();
  for (const el of all) if (el.type === "frame" && dataOf(el).tb === "lean") frames.set(el.id, el);
  if (!frames.size) return [];
  const patches = new Map<string, Record<string, unknown>>();
  const patch = (el: El, p: Record<string, unknown>) => patches.set(el.id, { ...(patches.get(el.id) ?? {}), ...p });

  const removed = new Map<string, Set<string>>();
  for (const f of frames.values()) {
    removed.set(f.id, new Set(dataOf(f).removed ?? []));
    const size = dataOf(f).size;
    if (!f.isDeleted && (!size || Math.abs(size[0] - f.width) > 0.5 || Math.abs(size[1] - f.height) > 0.5)) {
      patch(f, { customData: { ...dataOf(f), size: [Math.round(f.width), Math.round(f.height)] } });
    }
  }
  const removedChanged = new Set<string>();

  for (const el of all) {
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
    if (deleted !== el.isDeleted) patch(el, { isDeleted: deleted });
    if (frameId !== el.frameId) patch(el, { frameId });
    mem.parts.set(el.id, deleted);

    const off = data.off;
    if (!deleted && !frame.isDeleted && el.locked && Array.isArray(off) && frameId === frame.id) {
      if (patches.get(frame.id)?.customData) {
        const next: [number, number] = [Math.round((el.x - frame.x) * 100) / 100, Math.round((el.y - frame.y) * 100) / 100];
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

  const byId = new Map(all.map((el) => [el.id, el]));
  return [...patches].map(([id, p]) => newElementWith(byId.get(id)!, p as never));
}
