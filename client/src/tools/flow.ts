import { CaptureUpdateAction, convertToExcalidrawElements, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { randomId, viewportCenter } from "./scene";

/**
 * Formen für Flussdiagramme. Excalidraw kennt nur Rechteck, Ellipse und Raute; alle anderen Formen sind eine
 * Gruppe aus Umriss (geschlossene Linie) und einem unsichtbaren Rechteck darüber, das den Text trägt und an
 * dem Pfeile andocken. Das Rechteck ist so gelegt, dass seine Seitenmitten auf dem Umriss liegen.
 * Alles sind echte Excalidraw-Elemente: Export, Rückgängig und Zusammenarbeit funktionieren wie gewohnt.
 */

type El = ExcalidrawElement;
type P = [number, number];
type Skeleton = Parameters<typeof convertToExcalidrawElements>[0] extends readonly (infer T)[] | null | undefined ? T : never;

const INK = "#232427";
export const FLOW_FILL = "#ffffff";

export type FlowKind =
  | "process"
  | "rounded"
  | "decision"
  | "terminator"
  | "data"
  | "document"
  | "predefined"
  | "database"
  | "manualInput"
  | "preparation"
  | "connector"
  | "offpage"
  | "delay"
  | "manualOperation"
  | "merge"
  | "triangle"
  | "blockArrow"
  | "person";

interface FlowDef {
  label: string;
  w: number;
  h: number;
  /** Eingebaute Excalidraw-Form (ein Element) */
  native?: "rectangle" | "ellipse" | "diamond";
  rounded?: boolean;
  /** Umriss als geschlossener Linienzug, relativ zu 0..w / 0..h */
  outline?: (w: number, h: number) => P[];
  /** Zusätzliche Linien im Inneren */
  extra?: (w: number, h: number) => P[][];
  /** Textfeld/Andockfläche relativ: [links, oben, rechts, unten] (Standard: ganze Fläche) */
  box?: (w: number, h: number) => [number, number, number, number];
  /** Das Textfeld selbst ist der sichtbare Rahmen */
  framed?: boolean;
}

function arc(cx: number, cy: number, rx: number, ry: number, from: number, to: number, steps = 18): P[] {
  const out: P[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = ((from + ((to - from) * i) / steps) * Math.PI) / 180;
    out.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  return out;
}

export const FLOW_SHAPES: Record<FlowKind, FlowDef> = {
  process: { label: "Prozess", w: 170, h: 80, native: "rectangle" },
  rounded: { label: "Abgerundeter Prozess", w: 170, h: 80, native: "rectangle", rounded: true },
  decision: { label: "Entscheidung", w: 170, h: 110, native: "diamond" },
  terminator: {
    label: "Start / Ende",
    w: 170,
    h: 64,
    outline: (w, h) => {
      const r = h / 2;
      return [...arc(w - r, r, r, r, -90, 90), ...arc(r, r, r, r, 90, 270)];
    },
  },
  data: {
    label: "Daten (Ein-/Ausgabe)",
    w: 170,
    h: 80,
    outline: (w, h) => {
      const s = Math.min(24, w * 0.16);
      return [
        [s, 0],
        [w, 0],
        [w - s, h],
        [0, h],
      ];
    },
    box: (w, h) => {
      const s = Math.min(24, w * 0.16);
      return [s / 2, 0, w - s / 2, h];
    },
  },
  document: {
    label: "Dokument",
    w: 170,
    h: 92,
    outline: (w, h) => {
      const base = h * 0.82;
      const amp = h * 0.11;
      const wave: P[] = [];
      for (let i = 20; i >= 0; i--) wave.push([(w * i) / 20, base + amp * Math.sin((2 * Math.PI * i) / 20)]);
      return [[0, 0], [w, 0], ...wave];
    },
    box: (w, h) => [0, 0, w, h * 0.82],
  },
  predefined: {
    label: "Unterprozess",
    w: 170,
    h: 80,
    framed: true,
    extra: (w, h) => [
      [
        [14, 0],
        [14, h],
      ],
      [
        [w - 14, 0],
        [w - 14, h],
      ],
    ],
  },
  database: {
    label: "Datenbank",
    w: 120,
    h: 100,
    outline: (w, h) => {
      const ry = Math.min(16, h * 0.16);
      return [...arc(w / 2, ry, w / 2, ry, 180, 360), ...arc(w / 2, h - ry, w / 2, ry, 0, 180)];
    },
    extra: (w, h) => {
      const ry = Math.min(16, h * 0.16);
      return [arc(w / 2, ry, w / 2, ry, 180, 0)];
    },
  },
  manualInput: {
    label: "Manuelle Eingabe",
    w: 170,
    h: 80,
    outline: (w, h) => [
      [0, h * 0.3],
      [w, 0],
      [w, h],
      [0, h],
    ],
    box: (w, h) => [0, h * 0.15, w, h],
  },
  preparation: {
    label: "Vorbereitung",
    w: 170,
    h: 80,
    outline: (w, h) => {
      const k = Math.min(w * 0.2, h * 0.45);
      return [
        [k, 0],
        [w - k, 0],
        [w, h / 2],
        [w - k, h],
        [k, h],
        [0, h / 2],
      ];
    },
  },
  connector: { label: "Verbinder", w: 64, h: 64, native: "ellipse" },
  offpage: {
    label: "Seitenverweis",
    w: 90,
    h: 90,
    outline: (w, h) => [
      [0, 0],
      [w, 0],
      [w, h * 0.62],
      [w / 2, h],
      [0, h * 0.62],
    ],
  },
  delay: {
    label: "Verzögerung",
    w: 150,
    h: 80,
    outline: (w, h) => {
      const r = h / 2;
      return [[0, 0], ...arc(w - r, r, r, r, -90, 90), [0, h]];
    },
  },
  manualOperation: {
    label: "Manuelle Tätig\u00adkeit",
    w: 170,
    h: 80,
    outline: (w, h) => {
      const k = w * 0.15;
      return [
        [0, 0],
        [w, 0],
        [w - k, h],
        [k, h],
      ];
    },
    box: (w, h) => [w * 0.075, 0, w - w * 0.075, h],
  },
  merge: {
    label: "Zusammen\u00adführung",
    w: 120,
    h: 90,
    outline: (w, h) => [
      [0, 0],
      [w, 0],
      [w / 2, h],
    ],
    box: (w, h) => [w / 4, 0, (w * 3) / 4, h],
  },
  triangle: {
    label: "Dreieck",
    w: 120,
    h: 100,
    outline: (w, h) => [
      [w / 2, 0],
      [w, h],
      [0, h],
    ],
    box: (w, h) => [w / 4, 0, (w * 3) / 4, h],
  },
  person: {
    label: "Mensch / Rolle",
    w: 150,
    h: 140,
    // Oberkörper mit runden Schultern, darin die Beschriftung; der Kopf sitzt darüber
    outline: (w, h) => {
      const top = h * 0.36;
      const sh = Math.min(h * 0.22, w * 0.3);
      return [...arc(w / 2, top + sh, w * 0.46, sh, 180, 360), [w * 0.96, h], [w * 0.04, h]];
    },
    extra: (w, h) => [arc(w / 2, h * 0.17, Math.min(w, h) * 0.15, Math.min(w, h) * 0.15, 0, 360, 28)],
    box: (w, h) => [w * 0.04, h * 0.36, w * 0.96, h],
  },
  blockArrow: {
    label: "Blockpfeil",
    w: 170,
    h: 80,
    outline: (w, h) => [
      [0, h * 0.25],
      [w * 0.68, h * 0.25],
      [w * 0.68, 0],
      [w, h / 2],
      [w * 0.68, h],
      [w * 0.68, h * 0.75],
      [0, h * 0.75],
    ],
    box: (w, h) => [0, h * 0.25, w, h * 0.75],
  },
};

/** Reihenfolge im Menü */
export const FLOW_ORDER: FlowKind[] = [
  "terminator",
  "process",
  "decision",
  "data",
  "document",
  "predefined",
  "database",
  "manualInput",
  "preparation",
  "manualOperation",
  "delay",
  "connector",
  "offpage",
  "merge",
  "rounded",
  "triangle",
  "blockArrow",
  "person",
];

export interface FlowPartData {
  tb: "flow";
  kind: FlowKind;
  part: "shape" | "deco" | "label";
}

export const flowData = (el: El | undefined | null): FlowPartData | null => {
  const data = el?.customData as Partial<FlowPartData> | undefined;
  return data?.tb === "flow" && data.kind && data.part ? (data as FlowPartData) : null;
};

/** Baupläne (Skelette) einer Form an x/y – auch für die Vorschau im Menü. */
export function flowSkeletons(kind: FlowKind, x: number, y: number, opts: { w?: number; h?: number; fill?: string; text?: string; fontFamily?: number; fontSize?: number } = {}): Skeleton[] {
  const def = FLOW_SHAPES[kind];
  const w = opts.w ?? def.w;
  const h = opts.h ?? def.h;
  const fill = opts.fill ?? FLOW_FILL;
  const font = opts.fontFamily ? { fontFamily: opts.fontFamily } : {};
  const label = opts.text ? { label: { text: opts.text, fontSize: opts.fontSize ?? 18, ...font, textAlign: "center", verticalAlign: "middle", strokeColor: INK } } : {};
  if (def.native) {
    return [
      {
        type: def.native,
        x,
        y,
        width: w,
        height: h,
        backgroundColor: fill,
        fillStyle: "solid",
        strokeColor: INK,
        strokeWidth: 2,
        roughness: 0,
        roundness: def.rounded ? { type: 3 } : null,
        ...label,
      } as Skeleton,
    ];
  }
  const out: Skeleton[] = [];
  const data = (part: FlowPartData["part"]) => ({ tb: "flow", kind, part });
  const line = (pts: P[], closed: boolean, part: FlowPartData["part"]): Skeleton => {
    const all = closed ? [...pts, pts[0]!] : pts;
    const [ox, oy] = all[0]!;
    const xs = all.map(([px]) => px);
    const ys = all.map(([, py]) => py);
    return {
      type: "line",
      x: x + ox,
      y: y + oy,
      // Maße aus den Punkten – sonst stimmen Auswahlrahmen, Export und Rahmen-Zugehörigkeit nicht
      width: Math.max(...xs) - Math.min(...xs),
      height: Math.max(...ys) - Math.min(...ys),
      points: all.map(([px, py]) => [px - ox, py - oy]),
      backgroundColor: closed ? fill : "transparent",
      fillStyle: "solid",
      strokeColor: INK,
      strokeWidth: 2,
      roughness: 0,
      roundness: null,
      customData: data(part),
    } as Skeleton;
  };
  const [bl, bt, br, bb] = def.box ? def.box(w, h) : [0, 0, w, h];
  const container = {
    type: "rectangle",
    x: x + bl,
    y: y + bt,
    width: br - bl,
    height: bb - bt,
    strokeColor: def.framed ? INK : "transparent",
    backgroundColor: def.framed ? fill : "transparent",
    fillStyle: "solid",
    strokeWidth: 2,
    roughness: 0,
    roundness: null,
    customData: data("label"),
    ...label,
  } as Skeleton;
  if (def.framed) out.push(container);
  if (def.outline) out.push(line(def.outline(w, h), true, "shape"));
  for (const pts of def.extra?.(w, h) ?? []) out.push(line(pts, false, "deco"));
  if (!def.framed) out.push(container);
  return out;
}

let cascade = 0;

/**
 * Form einfügen (Bildschirmmitte oder an `at`), ausgewählt – lostippen beschriftet sie.
 * Gibt die Id des Elements zurück, das den Text trägt.
 */
export function insertFlowShape(api: ExcalidrawImperativeAPI, kind: FlowKind, at?: { x: number; y: number }, opts: { w?: number; h?: number; fill?: string } = {}): string {
  const def = FLOW_SHAPES[kind];
  const w = opts.w ?? def.w;
  const h = opts.h ?? def.h;
  let c = at;
  if (!c) {
    const v = viewportCenter(api);
    cascade = (cascade + 1) % 6;
    c = { x: v.x + cascade * 24, y: v.y + cascade * 24 };
  }
  const els = convertToExcalidrawElements(flowSkeletons(kind, Math.round(c.x - w / 2), Math.round(c.y - h / 2), { w, h, fill: opts.fill }), { regenerateIds: true });
  const group = def.native ? null : randomId();
  const created = group ? els.map((el) => ({ ...el, groupIds: [group] }) as El) : els;
  const target = created.find((el) => flowData(el)?.part === "label") ?? created[0]!;
  api.updateScene({
    elements: [...api.getSceneElementsIncludingDeleted(), ...created],
    appState: {
      selectedElementIds: Object.fromEntries(created.filter((el) => !(el.type === "text" && el.containerId)).map((el) => [el.id, true])),
      selectedGroupIds: group ? { [group]: true } : {},
      editingGroupId: null,
    } as never,
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  return target.id;
}

/** Textfeld (Andockfläche) der Flussdiagramm-Gruppe, zu der el gehört. */
export function flowLabelOf(el: El | undefined | null, elements: readonly El[]): El | null {
  if (!el || !flowData(el)) return null;
  if (flowData(el)!.part === "label") return el;
  const group = el.groupIds[0];
  if (!group) return null;
  return elements.find((x) => !x.isDeleted && x.groupIds[0] === group && flowData(x)?.part === "label") ?? null;
}

/** Ist die Auswahl genau eine Flussdiagramm-Form? Dann deren Textfeld. */
export function selectedFlowLabel(selected: readonly El[], elements: readonly El[]): El | null {
  const own = selected.filter((el) => !(el.type === "text" && el.containerId));
  if (!own.length || !own.every((el) => flowData(el))) return null;
  const groups = new Set(own.map((el) => el.groupIds[0] ?? el.id));
  if (groups.size !== 1) return null;
  return flowLabelOf(own[0], elements);
}

/** Füllfarbe einer Flussdiagramm-Form ändern (Umriss bzw. sichtbares Textfeld). */
export function recolorFlow(api: ExcalidrawImperativeAPI, groupIds: ReadonlySet<string>, color: string) {
  const elements = api.getSceneElementsIncludingDeleted().map((el) => {
    const data = flowData(el);
    if (!data || !groupIds.has(el.groupIds[0] ?? "")) return el;
    const visible = data.part === "shape" || (data.part === "label" && el.strokeColor !== "transparent");
    return visible ? newElementWith(el, { backgroundColor: color, fillStyle: "solid" }) : el;
  });
  api.updateScene({ elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
}

/** Aktuelle Füllfarbe einer Flussdiagramm-Gruppe. */
export function flowFill(elements: readonly El[], groupId: string): string | null {
  const el = elements.find((x) => !x.isDeleted && x.groupIds[0] === groupId && (flowData(x)?.part === "shape" || (flowData(x)?.part === "label" && x.strokeColor !== "transparent")));
  return el ? el.backgroundColor : null;
}

/** Gleiche Form wie die Gruppe von `label` an `at` anlegen (für Verbindungspunkte). Gibt das neue Textfeld zurück. */
export function cloneFlowAt(api: ExcalidrawImperativeAPI, label: El, at: { x: number; y: number }): string {
  const data = flowData(label)!;
  const all = api.getSceneElements();
  const group = label.groupIds[0];
  const parts = group ? all.filter((el) => el.groupIds[0] === group) : [label];
  const xs = parts.flatMap((el) => [el.x, el.x + el.width]);
  const ys = parts.flatMap((el) => [el.y, el.y + el.height]);
  const w = Math.max(...xs) - Math.min(...xs);
  const h = Math.max(...ys) - Math.min(...ys);
  return insertFlowShape(api, data.kind, at, { w, h, fill: group ? (flowFill(all, group) ?? undefined) : undefined });
}

/** Vorschau-Skelette für das Menü (feste Größe, mittig bei 0/0). */
export function flowPreview(kind: FlowKind): Skeleton[] {
  const def = FLOW_SHAPES[kind];
  return flowSkeletons(kind, 0, 0, { w: def.w, h: def.h });
}
