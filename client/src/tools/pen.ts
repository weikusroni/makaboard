import { CaptureUpdateAction, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

/**
 * Stifte: Filzstift, Bleistift, Textmarker – je mit drei Größen und eigener Farbpalette.
 * Excalidraw zeichnet alle drei mit seinem Freihand-Werkzeug; sie unterscheiden sich in Strichbreite,
 * Deckkraft und Farbe. Der Textmarker ist halbtransparent und lässt darunterliegenden Text lesbar.
 */

export type PenKind = "pen" | "pencil" | "marker";

export interface PenDef {
  label: string;
  /** Strichbreiten für S, M, L (Excalidraw-Einheiten) */
  sizes: [number, number, number];
  opacity: number;
  colors: { value: string; name: string }[];
}

export const PENS: Record<PenKind, PenDef> = {
  pen: {
    label: "Stift",
    sizes: [1, 2, 4],
    opacity: 100,
    colors: [
      { value: "#232427", name: "Schwarz" },
      { value: "#e03131", name: "Rot" },
      { value: "#f08c00", name: "Orange" },
      { value: "#2f9e44", name: "Grün" },
      { value: "#1971c2", name: "Blau" },
      { value: "#9c36b5", name: "Violett" },
    ],
  },
  pencil: {
    label: "Bleistift",
    sizes: [0.5, 0.8, 1.4],
    opacity: 80,
    colors: [
      { value: "#4f535b", name: "Graphit" },
      { value: "#c92a2a", name: "Rot" },
      { value: "#1864ab", name: "Blau" },
      { value: "#2b8a3e", name: "Grün" },
    ],
  },
  marker: {
    label: "Textmarker",
    sizes: [6, 9, 13],
    opacity: 40,
    colors: [
      { value: "#fcc419", name: "Gelb" },
      { value: "#51cf66", name: "Grün" },
      { value: "#f06595", name: "Pink" },
      { value: "#ff922b", name: "Orange" },
      { value: "#339af0", name: "Blau" },
    ],
  },
};

export const PEN_ORDER: PenKind[] = ["pen", "pencil", "marker"];
export const SIZE_LABELS = ["Fein", "Mittel", "Dick"] as const;

export interface PenSettings {
  kind: PenKind;
  size: 0 | 1 | 2;
  color: string;
}

const KEY = "makaboard-pen";
const DEFAULT: PenSettings = { kind: "pen", size: 1, color: "#232427" };

export function loadPen(): PenSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<PenSettings> | null;
    if (raw && raw.kind && raw.kind in PENS) {
      const size = raw.size === 0 || raw.size === 1 || raw.size === 2 ? raw.size : 1;
      const color = typeof raw.color === "string" && /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color : PENS[raw.kind].colors[0]!.value;
      return { kind: raw.kind, size, color };
    }
  } catch {
    // ohne Speicher: Standardstift
  }
  return DEFAULT;
}

export function savePen(p: PenSettings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    // ignorieren
  }
}

/** Voreinstellung für neue Striche setzen. */
export function applyPen(api: ExcalidrawImperativeAPI, p: PenSettings) {
  const def = PENS[p.kind];
  api.updateScene({
    appState: { currentItemStrokeColor: p.color, currentItemStrokeWidth: def.sizes[p.size], currentItemOpacity: def.opacity, currentItemStrokeStyle: "solid" } as never,
    captureUpdate: CaptureUpdateAction.NEVER,
  });
}

/** Nach dem Zeichnen: Formen und Linien wieder deckend und normal breit. */
export function restoreShapeDefaults(api: ExcalidrawImperativeAPI) {
  const s = api.getAppState();
  if (s.currentItemOpacity === 100 && s.currentItemStrokeWidth === 2) return;
  api.updateScene({
    appState: { currentItemStrokeColor: "#1e1e1e", currentItemStrokeWidth: 2, currentItemOpacity: 100 } as never,
    captureUpdate: CaptureUpdateAction.NEVER,
  });
}

/** Welcher Stift hat diesen Strich gezeichnet (aus Breite und Deckkraft abgeleitet)? */
export function penOf(el: ExcalidrawElement): { kind: PenKind; size: 0 | 1 | 2 } {
  const kind: PenKind = el.opacity <= 60 ? "marker" : el.strokeWidth < 1 ? "pencil" : "pen";
  const sizes = PENS[kind].sizes;
  let best: 0 | 1 | 2 = 0;
  for (const i of [0, 1, 2] as const) if (Math.abs(sizes[i] - el.strokeWidth) < Math.abs(sizes[best] - el.strokeWidth)) best = i;
  return { kind, size: best };
}

/** Ausgewählte Striche ändern (Farbe, Größe oder Stiftart). */
export function restyleStrokes(api: ExcalidrawImperativeAPI, ids: readonly string[], change: { color?: string; size?: 0 | 1 | 2; kind?: PenKind }) {
  const set = new Set(ids);
  const elements = api.getSceneElementsIncludingDeleted().map((el) => {
    if (!set.has(el.id) || el.type !== "freedraw") return el;
    const current = penOf(el);
    const kind = change.kind ?? current.kind;
    const size = change.size ?? current.size;
    const def = PENS[kind];
    const color = change.color ?? (change.kind && change.kind !== current.kind ? def.colors[0]!.value : el.strokeColor);
    return newElementWith(el, { strokeColor: color, strokeWidth: def.sizes[size], opacity: def.opacity });
  });
  api.updateScene({ elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
}
