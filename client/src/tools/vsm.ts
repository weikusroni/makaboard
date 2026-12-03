import { CaptureUpdateAction, convertToExcalidrawElements, FONT_FAMILY } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { boardFontsReady } from "./fonts";
import { randomId, viewportCenter } from "./scene";

/**
 * Wertstromanalyse (Value Stream Mapping): die üblichen Symbole nach Rother/Shook als Excalidraw-Gruppen.
 * Jedes Symbol ist eine Gruppe mit customData { tb: "vsm", kind } – frei verschieb-, skalier- und beschriftbar.
 */

const INK = "#21262d";
const WHITE = "#ffffff";
const RED = "#e03131";
const KAIZEN = "#ffe066";
const FONT = FONT_FAMILY.Nunito;

type Skeleton = Parameters<typeof convertToExcalidrawElements>[0] extends readonly (infer T)[] | null | undefined ? T : never;
type Pt = [number, number];

const base = { strokeColor: INK, strokeWidth: 2, roughness: 0, fillStyle: "solid" as const, roundness: null };

function rect(x: number, y: number, w: number, h: number, opts: { bg?: string; label?: string; size?: number; align?: "left" | "center"; valign?: "top" | "middle"; dashed?: boolean } = {}): Skeleton {
  return {
    ...base,
    type: "rectangle",
    x,
    y,
    width: w,
    height: h,
    backgroundColor: opts.bg ?? WHITE,
    strokeStyle: opts.dashed ? "dashed" : "solid",
    ...(opts.label
      ? { label: { text: opts.label, fontSize: opts.size ?? 16, fontFamily: FONT, textAlign: opts.align ?? "center", verticalAlign: opts.valign ?? "middle", strokeColor: INK } }
      : {}),
  } as Skeleton;
}

function ellipse(x: number, y: number, w: number, h: number, bg = WHITE): Skeleton {
  return { ...base, type: "ellipse", x, y, width: w, height: h, backgroundColor: bg } as Skeleton;
}

/** Linienzug; geschlossen = Fläche (erster Punkt wird am Ende wiederholt). */
function poly(x: number, y: number, pts: Pt[], opts: { bg?: string; closed?: boolean; width?: number; color?: string } = {}): Skeleton {
  const points = opts.closed ? [...pts, pts[0]!] : pts;
  return {
    ...base,
    type: "line",
    x: x + pts[0]![0],
    y: y + pts[0]![1],
    points: points.map(([px, py]) => [px - pts[0]![0], py - pts[0]![1]]),
    backgroundColor: opts.closed ? (opts.bg ?? WHITE) : "transparent",
    strokeWidth: opts.width ?? 2,
    strokeColor: opts.color ?? INK,
  } as Skeleton;
}

function arrow(x: number, y: number, pts: Pt[], opts: { width?: number; dashed?: boolean; curved?: boolean } = {}): Skeleton {
  return {
    ...base,
    type: "arrow",
    x: x + pts[0]![0],
    y: y + pts[0]![1],
    points: pts.map(([px, py]) => [px - pts[0]![0], py - pts[0]![1]]),
    strokeWidth: opts.width ?? 2,
    strokeStyle: opts.dashed ? "dashed" : "solid",
    roundness: opts.curved ? { type: 2 } : null,
    endArrowhead: "arrow",
    startArrowhead: null,
  } as Skeleton;
}

function text(x: number, y: number, value: string, opts: { size?: number; align?: "left" | "center"; width?: number; color?: string } = {}): Skeleton {
  const size = opts.size ?? 15;
  const lines = value.split("\n");
  const w = opts.width ?? Math.max(...lines.map((l) => l.length)) * size * 0.56;
  return {
    type: "text",
    customData: opts.align === "center" ? { cx: x } : undefined,
    x: opts.align === "center" ? x - w / 2 : x,
    y,
    text: value,
    fontSize: size,
    fontFamily: FONT,
    textAlign: opts.align ?? "left",
    strokeColor: opts.color ?? INK,
  } as Skeleton;
}

interface Symbol {
  w: number;
  h: number;
  build: (x: number, y: number) => Skeleton[];
}

/** Alle Symbole; Maße = Platzbedarf, build zeichnet ab der linken oberen Ecke. */
export const VSM_SYMBOLS = {
  process: {
    w: 160,
    h: 70,
    build: (x, y) => [rect(x, y, 160, 70, { label: "Prozess", size: 18 })],
  },
  dataBox: {
    w: 160,
    h: 118,
    build: (x, y) => [rect(x, y, 160, 118, { label: "Z/T = 45 s\nR/Z = 20 min\nVerfügbarkeit = 90 %\nSchichten = 2\nLosgröße = 100", size: 14, align: "left", valign: "top" })],
  },
  factory: {
    w: 170,
    h: 100,
    build: (x, y) => [
      poly(x, y, [[0, 100], [0, 34], [42, 0], [42, 34], [84, 0], [84, 34], [126, 0], [126, 34], [170, 34], [170, 100]], { closed: true }),
      text(x + 85, y + 54, "Lieferant", { size: 17, align: "center", width: 150 }),
    ],
  },
  control: {
    w: 190,
    h: 72,
    build: (x, y) => [rect(x, y, 190, 72, { label: "Produktions-\nsteuerung", size: 17 })],
  },
  inventory: {
    w: 90,
    h: 122,
    build: (x, y) => [
      poly(x, y, [[0, 78], [45, 0], [90, 78]], { closed: true, bg: "#fff3bf" }),
      text(x + 45, y + 36, "I", { size: 26, align: "center", width: 20 }),
      text(x + 45, y + 84, "300 Stk\n2 Tage", { size: 14, align: "center", width: 80 }),
    ],
  },
  push: {
    w: 160,
    h: 36,
    build: (x, y) => [
      poly(x, y, [[0, 8], [126, 8], [126, 0], [160, 18], [126, 36], [126, 28], [0, 28]], { closed: true }),
      ...[14, 38, 62, 86, 110].map((sx) => poly(x, y, [[sx, 27], [sx + 12, 9]], { width: 5 })),
    ],
  },
  supermarket: {
    w: 70,
    h: 112,
    build: (x, y) => [
      poly(x, y, [[70, 0], [0, 0], [0, 84], [70, 84]], { width: 3 }),
      poly(x, y, [[0, 28], [70, 28]], { width: 3 }),
      poly(x, y, [[0, 56], [70, 56]], { width: 3 }),
      text(x + 35, y + 90, "Supermarkt", { size: 13, align: "center", width: 80 }),
    ],
  },
  pull: {
    w: 110,
    h: 60,
    build: (x, y) => [arrow(x, y, [[0, 55], [55, 0], [110, 55]], { width: 3, curved: true })],
  },
  fifo: {
    w: 190,
    h: 64,
    build: (x, y) => [
      poly(x, y, [[0, 0], [190, 0]], { width: 3 }),
      poly(x, y, [[0, 44], [190, 44]], { width: 3 }),
      text(x + 95, y + 11, "FIFO →", { size: 18, align: "center", width: 80 }),
      text(x + 95, y + 48, "max. 20 Stk", { size: 13, align: "center", width: 100 }),
    ],
  },
  buffer: {
    w: 60,
    h: 112,
    build: (x, y) => [
      rect(x + 10, y, 40, 84),
      poly(x, y, [[10, 28], [50, 28]]),
      poly(x, y, [[10, 56], [50, 56]]),
      text(x + 30, y + 90, "Puffer", { size: 13, align: "center", width: 60 }),
    ],
  },
  truck: {
    w: 160,
    h: 82,
    build: (x, y) => [
      rect(x, y, 110, 58, { label: "Mo + Do", size: 14 }),
      poly(x, y, [[110, 18], [140, 18], [160, 38], [160, 58], [110, 58]], { closed: true }),
      ellipse(x + 14, y + 52, 26, 26),
      ellipse(x + 120, y + 52, 26, 26),
    ],
  },
  manualInfo: {
    w: 170,
    h: 10,
    build: (x, y) => [arrow(x, y, [[0, 5], [170, 5]], { width: 2 })],
  },
  electronicInfo: {
    w: 170,
    h: 40,
    build: (x, y) => [arrow(x, y, [[0, 20], [70, 20], [84, 2], [98, 38], [112, 20], [170, 20]], { width: 2 })],
  },
  productionKanban: {
    w: 92,
    h: 84,
    build: (x, y) => [
      poly(x, y, [[0, 0], [72, 0], [92, 20], [92, 58], [0, 58]], { closed: true }),
      text(x + 46, y + 18, "P", { size: 20, align: "center", width: 20 }),
      text(x + 46, y + 64, "Produktion", { size: 13, align: "center", width: 90 }),
    ],
  },
  withdrawalKanban: {
    w: 92,
    h: 84,
    build: (x, y) => [
      poly(x, y, [[0, 0], [72, 0], [92, 20], [92, 58], [0, 58]], { closed: true }),
      ellipse(x + 8, y + 22, 14, 14, INK),
      text(x + 52, y + 18, "E", { size: 20, align: "center", width: 20 }),
      text(x + 46, y + 64, "Entnahme", { size: 13, align: "center", width: 90 }),
    ],
  },
  signalKanban: {
    w: 90,
    h: 92,
    build: (x, y) => [
      poly(x, y, [[0, 0], [90, 0], [45, 66]], { closed: true }),
      text(x + 45, y + 10, "S", { size: 20, align: "center", width: 20 }),
      text(x + 45, y + 72, "Signal", { size: 13, align: "center", width: 80 }),
    ],
  },
  kanbanPost: {
    w: 90,
    h: 92,
    build: (x, y) => [
      poly(x, y, [[0, 12], [0, 66], [90, 66], [90, 12]], { width: 3 }),
      poly(x, y, [[20, 40], [70, 40]], { width: 2 }),
      text(x + 45, y + 72, "Kanban-Posten", { size: 13, align: "center", width: 100 }),
    ],
  },
  kanbanBatch: {
    w: 120,
    h: 74,
    build: (x, y) =>
      [0, 1, 2].flatMap((i) => [poly(x, y, [[i * 14, i * 8], [i * 14 + 62, i * 8], [i * 14 + 78, i * 8 + 16], [i * 14 + 78, i * 8 + 50], [i * 14, i * 8 + 50]], { closed: true })]).concat([
        text(x + 60, y + 62, "Kanban im Los", { size: 13, align: "center", width: 110 }),
      ]),
  },
  heijunka: {
    w: 150,
    h: 64,
    build: (x, y) => [rect(x, y, 150, 64, { label: "O X O X", size: 22 })],
  },
  goSee: {
    w: 110,
    h: 70,
    build: (x, y) => [
      ellipse(x, y + 8, 44, 36),
      ellipse(x + 66, y + 8, 44, 36),
      poly(x, y, [[44, 22], [66, 22]], { width: 3 }),
      text(x + 55, y + 50, "Go & See", { size: 13, align: "center", width: 80 }),
    ],
  },
  kaizen: {
    w: 140,
    h: 100,
    build: (x, y) => {
      const pts: Pt[] = [];
      for (let i = 0; i < 20; i++) {
        const r = i % 2 === 0 ? 1 : 0.62;
        const a = (Math.PI * 2 * i) / 20 - Math.PI / 2;
        pts.push([70 + Math.cos(a) * 70 * r, 50 + Math.sin(a) * 50 * r]);
      }
      return [poly(x, y, pts, { closed: true, bg: KAIZEN, color: RED }), text(x + 70, y + 40, "Kaizen", { size: 16, align: "center", width: 70, color: RED })];
    },
  },
  operator: {
    w: 50,
    h: 56,
    build: (x, y) => [ellipse(x + 13, y, 24, 24), poly(x, y, [[0, 56], [4, 40], [14, 30], [25, 28], [36, 30], [46, 40], [50, 56]], { width: 3 })],
  },
  timeline: {
    w: 560,
    h: 120,
    build: (x, y) => [
      poly(x, y, [[0, 0], [110, 0], [110, 46], [200, 46], [200, 0], [310, 0], [310, 46], [400, 46], [400, 0], [470, 0]], { width: 2 }),
      text(x + 55, y - 24, "2 Tage", { size: 14, align: "center", width: 80 }),
      text(x + 155, y + 54, "45 s", { size: 14, align: "center", width: 80 }),
      text(x + 255, y - 24, "1,5 Tage", { size: 14, align: "center", width: 80 }),
      text(x + 355, y + 54, "60 s", { size: 14, align: "center", width: 80 }),
      rect(x + 480, y - 14, 80, 74, { label: "DLZ\n3,5 T\nWS\n105 s", size: 13 }),
    ],
  },
} satisfies Record<string, Symbol>;

export type VsmKind = keyof typeof VSM_SYMBOLS;

export const VSM_GROUPS: { title: string; items: { kind: VsmKind; label: string }[] }[] = [
  {
    title: "Materialfluss",
    items: [
      { kind: "process", label: "Prozess" },
      { kind: "dataBox", label: "Datenkasten" },
      { kind: "factory", label: "Lieferant / Kunde" },
      { kind: "inventory", label: "Bestand" },
      { kind: "push", label: "Push-Pfeil" },
      { kind: "supermarket", label: "Supermarkt" },
      { kind: "pull", label: "Entnahme (Pull)" },
      { kind: "fifo", label: "FIFO-Bahn" },
      { kind: "buffer", label: "Puffer / Sicherheit" },
      { kind: "truck", label: "Lieferung (LKW)" },
    ],
  },
  {
    title: "Informationsfluss",
    items: [
      { kind: "control", label: "Produktionssteuerung" },
      { kind: "manualInfo", label: "Info manuell" },
      { kind: "electronicInfo", label: "Info elektronisch" },
      { kind: "productionKanban", label: "Produktionskanban" },
      { kind: "withdrawalKanban", label: "Entnahmekanban" },
      { kind: "signalKanban", label: "Signalkanban" },
      { kind: "kanbanPost", label: "Kanban-Posten" },
      { kind: "kanbanBatch", label: "Kanban im Los" },
      { kind: "heijunka", label: "Nivellierung" },
      { kind: "goSee", label: "Go & See" },
    ],
  },
  {
    title: "Allgemein",
    items: [
      { kind: "kaizen", label: "Kaizen-Blitz" },
      { kind: "operator", label: "Mitarbeiter" },
      { kind: "timeline", label: "Zeitlinie" },
    ],
  },
];

/** Skelette eines Symbols → fertige Elemente als eine Gruppe. */
function materialize(kind: VsmKind, x: number, y: number): ExcalidrawElement[] {
  const group = randomId();
  const els = convertToExcalidrawElements((VSM_SYMBOLS[kind] as Symbol).build(x, y), { regenerateIds: true });
  return els.map((el) => {
    // zentrierte Beschriftungen nach dem echten Messen mittig setzen
    const cx = (el.customData as { cx?: number } | undefined)?.cx;
    const x = typeof cx === "number" ? cx - el.width / 2 : el.x;
    return { ...el, x, groupIds: [group], customData: { tb: "vsm", kind } } as ExcalidrawElement;
  });
}

function commit(api: ExcalidrawImperativeAPI, created: ExcalidrawElement[]) {
  const groups = Object.fromEntries([...new Set(created.map((el) => el.groupIds[0]!))].map((g) => [g, true]));
  api.updateScene({
    elements: [...api.getSceneElementsIncludingDeleted(), ...created],
    appState: { selectedElementIds: Object.fromEntries(created.map((el) => [el.id, true])), selectedGroupIds: groups, editingGroupId: null } as never,
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
}

/** Baupläne eines Symbols für die Vorschau im Menü. */
export function vsmPreview(kind: VsmKind): Skeleton[] {
  return (VSM_SYMBOLS[kind] as Symbol).build(0, 0);
}

export async function insertVsmSymbol(api: ExcalidrawImperativeAPI, kind: VsmKind, at?: { x: number; y: number }) {
  await boardFontsReady();
  const s = VSM_SYMBOLS[kind] as Symbol;
  const c = at ?? viewportCenter(api);
  commit(api, materialize(kind, Math.round(c.x - s.w / 2), Math.round(c.y - s.h / 2)));
}

/* ---------- Gerüste: Ist-Wertstrom in drei Größen ---------- */

export type VsmSize = "klein" | "mittel" | "gross";

export const VSM_TEMPLATES: { size: VsmSize; label: string; hint: string; names: string[] }[] = [
  { size: "klein", label: "Klein", hint: "2 Prozesse", names: ["Fertigung", "Montage"] },
  { size: "mittel", label: "Mittel", hint: "4 Prozesse", names: ["Zuschnitt", "Bearbeitung", "Montage", "Prüfung"] },
  { size: "gross", label: "Groß", hint: "6 Prozesse", names: ["Wareneingang", "Zuschnitt", "Bearbeitung", "Lackieren", "Montage", "Verpacken"] },
];

const CYCLE = [45, 60, 38, 52, 30, 40];
const DAYS = [2, 1.5, 1, 2.5, 0.5, 1, 3];
const SETUP = [20, 35, 15, 45, 10, 25];
const fmt = (v: number) => String(v).replace(".", ",");
const days = (v: number) => `${fmt(v)} ${v === 1 ? "Tag" : "Tage"}`;

type Part = { kind: VsmKind; sk: Skeleton[] };

/** Bauplan eines Ist-Wertstroms mit n Prozessen: Lieferant, Steuerung, Kunde, Prozesse mit Datenkästen, Bestände, Zeitlinie. */
function vsmTemplateParts(size: VsmSize, x0: number, y0: number): Part[] {
  const names = VSM_TEMPLATES.find((t) => t.size === size)!.names;
  const n = names.length;
  const P = 480;
  const inv = (i: number) => x0 + 110 + P * i;
  const proc = (i: number) => inv(i) + 130;
  const lastInv = inv(n);
  const customerX = lastInv - 40;
  const controlX = Math.round((x0 + 170 + customerX) / 2 - 95);
  const parts: Part[] = [];
  const sym = (kind: VsmKind, x: number, y: number, map?: (sk: Skeleton) => Skeleton) => {
    const sk = (VSM_SYMBOLS[kind] as Symbol).build(x, y);
    parts.push({ kind, sk: map ? sk.map(map) : sk });
  };
  const retext = (from: string, to: string) => (sk: Skeleton) => {
    const t = sk as unknown as { type: string; text?: string; label?: { text?: string } };
    if (t.type === "text" && t.text === from) return { ...sk, text: to } as Skeleton;
    if (t.label?.text === from) return { ...sk, label: { ...t.label, text: to } } as Skeleton;
    return sk;
  };

  sym("factory", x0, y0);
  sym("factory", customerX, y0, retext("Lieferant", "Kunde"));
  sym("control", controlX, y0);
  sym("electronicInfo", Math.round((x0 + 170 + controlX) / 2 - 85), y0 + 20);
  sym("electronicInfo", Math.round((controlX + 190 + customerX) / 2 - 85), y0 + 20);
  sym("truck", x0 + 5, y0 + 150);
  sym("truck", customerX + 5, y0 + 150);
  for (let i = 0; i <= n; i++) {
    const d = DAYS[i % DAYS.length]!;
    sym("inventory", inv(i), y0 + 300, retext("300 Stk\n2 Tage", `${Math.round(d * 150)} Stk\n${days(d)}`));
  }
  for (let i = 0; i < n; i++) {
    sym("process", proc(i), y0 + 300, retext("Prozess", names[i]!));
    parts.push({
      kind: "dataBox",
      sk: [rect(proc(i), y0 + 378, 160, 118, { label: `Z/T = ${CYCLE[i % 6]} s\nR/Z = ${SETUP[i % 6]} min\nVerfügbarkeit = ${[90, 85, 95, 80, 92, 88][i % 6]} %\nSchichten = 2\nLosgröße = ${[100, 50, 200, 100, 50, 150][i % 6]}`, size: 14, align: "left", valign: "top" })],
    });
    sym("push", proc(i) + 172, y0 + 316);
  }
  // Zeitlinie: oben Liegezeit unter jedem Bestand, unten Bearbeitungszeit unter jedem Prozess
  const ty = y0 + 560;
  const pts: Pt[] = [[inv(0), 0]];
  const labels: Skeleton[] = [];
  let lastX = inv(0);
  for (let i = 0; i < n; i++) {
    const l = proc(i);
    const r = l + 160;
    labels.push(text((lastX + l) / 2, ty - 24, days(DAYS[i % DAYS.length]!), { size: 14, align: "center", width: 80 }));
    labels.push(text((l + r) / 2, ty + 54, `${CYCLE[i % 6]} s`, { size: 14, align: "center", width: 80 }));
    pts.push([l, 0], [l, 46], [r, 46], [r, 0]);
    lastX = r;
  }
  const end = lastInv + 90;
  labels.push(text((lastX + end) / 2, ty - 24, days(DAYS[n % DAYS.length]!), { size: 14, align: "center", width: 80 }));
  pts.push([end, 0]);
  const dlz = DAYS.slice(0, n + 1).reduce((a, b) => a + b, 0);
  const ws = CYCLE.slice(0, n).reduce((a, b) => a + b, 0);
  parts.push({
    kind: "timeline",
    sk: [poly(0, ty, pts, { width: 2 }), ...labels, rect(end + 20, ty - 14, 96, 74, { label: `DLZ\n${fmt(dlz)} T\nWS\n${ws} s`, size: 13 })],
  });
  parts.push({ kind: "title" as VsmKind, sk: [text(x0, y0 - 60, `Wertstrom – Ist-Zustand (${VSM_TEMPLATES.find((t) => t.size === size)!.label.toLowerCase()})`, { size: 28, width: 520 })] });
  return parts;
}

/** Vorschau eines Gerüsts für das Menü. */
export function vsmTemplatePreview(size: VsmSize): Skeleton[] {
  return vsmTemplateParts(size, 0, 0).flatMap((p) => p.sk);
}

/** Gerüst eines Ist-Wertstroms einfügen (je Symbol eine Gruppe), mittig im Bild. */
export async function insertVsmTemplate(api: ExcalidrawImperativeAPI, size: VsmSize = "klein") {
  await boardFontsReady();
  const n = VSM_TEMPLATES.find((t) => t.size === size)!.names.length;
  const width = 110 + 480 * n + 140;
  const c = viewportCenter(api);
  const x0 = Math.round(c.x - width / 2);
  const y0 = Math.round(c.y - 330);
  const created = vsmTemplateParts(size, x0, y0).flatMap((part) => {
    const group = randomId();
    return convertToExcalidrawElements(part.sk, { regenerateIds: true }).map((el) => {
      const cx = (el.customData as { cx?: number } | undefined)?.cx;
      const x = typeof cx === "number" ? cx - el.width / 2 : el.x;
      return { ...el, x, groupIds: [group], customData: { tb: "vsm", kind: part.kind } } as ExcalidrawElement;
    });
  });
  commit(api, created);
  api.scrollToContent(created, { fitToViewport: true, viewportZoomFactor: 0.85, animate: true, duration: 300 });
}
