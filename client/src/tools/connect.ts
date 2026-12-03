import { CaptureUpdateAction, convertToExcalidrawElements, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { isTableCell } from "./table";

type El = ExcalidrawElement;
type Pt = { x: number; y: number };
const INK = "#232427";

/** Was sich per Verbindungspunkt verbinden lässt: Post-its, Formen, Karten, Bilder, freie Texte. */
export function isConnectable(el: El | undefined | null): el is El {
  if (!el || el.isDeleted || el.locked) return false;
  if (isTableCell(el)) return false;
  if (el.type === "text") return !el.containerId;
  return el.type === "rectangle" || el.type === "ellipse" || el.type === "diamond" || el.type === "image" || el.type === "embeddable";
}

const center = (el: El): Pt => ({ x: el.x + el.width / 2, y: el.y + el.height / 2 });

/** Punkt auf dem Rand von el in Richtung toward (Rechteck/Ellipse), mit kleinem Abstand. */
function edgePoint(el: El, toward: Pt, gap = 6): Pt {
  const c = center(el);
  const dx = toward.x - c.x;
  const dy = toward.y - c.y;
  if (!dx && !dy) return c;
  const a = el.width / 2 + gap;
  const b = el.height / 2 + gap;
  let t: number;
  if (el.type === "ellipse") t = 1 / Math.sqrt((dx / a) ** 2 + (dy / b) ** 2);
  else if (el.type === "diamond") t = 1 / (Math.abs(dx) / a + Math.abs(dy) / b);
  else t = Math.min(a / Math.abs(dx || 1e-9), b / Math.abs(dy || 1e-9));
  return { x: c.x + dx * t, y: c.y + dy * t };
}

/** Geschwungener Pfeil von a nach b, an beide gebunden – Excalidraw führt ihn beim Verschieben mit. */
export function connect(api: ExcalidrawImperativeAPI, fromId: string, toId: string, select = false) {
  const all = api.getSceneElementsIncludingDeleted();
  const from = all.find((el) => el.id === fromId);
  const to = all.find((el) => el.id === toId);
  if (!from || !to) return;
  const p1 = edgePoint(from, center(to));
  const p2 = edgePoint(to, center(from));
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const len = Math.hypot(dx, dy) || 1;
  // leichter Bogen: Mittelpunkt um 12 % der Länge seitlich versetzt
  const bend = Math.min(60, len * 0.12);
  const mid = { x: p1.x + dx / 2 - (dy / len) * bend, y: p1.y + dy / 2 + (dx / len) * bend };
  const [arrow] = convertToExcalidrawElements(
    [
      {
        type: "arrow",
        x: p1.x,
        y: p1.y,
        points: [
          [0, 0],
          [mid.x - p1.x, mid.y - p1.y],
          [dx, dy],
        ],
        strokeColor: INK,
        strokeWidth: 2,
        roughness: 0,
        roundness: { type: 2 },
        endArrowhead: "arrow",
        startArrowhead: null,
      } as never,
    ],
    { regenerateIds: true },
  );
  const bound = {
    ...arrow!,
    startBinding: { elementId: from.id, focus: 0, gap: 6 },
    endBinding: { elementId: to.id, focus: 0, gap: 6 },
    groupIds: [],
  } as El;
  const link = (el: El) => newElementWith(el, { boundElements: [...(el.boundElements ?? []), { type: "arrow" as const, id: bound.id }] });
  const elements = all.map((el) => (el.id === from.id || el.id === to.id ? link(el) : el));
  elements.push(bound);
  api.updateScene({
    elements,
    ...(select ? { appState: { selectedElementIds: { [bound.id]: true }, selectedGroupIds: {} } as never } : {}),
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
}

/** Neue Form wie die Ausgangsform (ohne Text), mittig an at. Gibt die neue Id zurück. */
export function cloneShapeAt(api: ExcalidrawImperativeAPI, src: El, at: Pt): string {
  const type = src.type === "ellipse" || src.type === "diamond" ? src.type : "rectangle";
  const w = Math.max(80, Math.min(src.width, 320));
  const h = Math.max(60, Math.min(src.height, 240));
  const [el] = convertToExcalidrawElements(
    [
      {
        type,
        x: at.x - w / 2,
        y: at.y - h / 2,
        width: w,
        height: h,
        strokeColor: src.type === "text" || src.type === "image" ? INK : src.strokeColor,
        backgroundColor: src.type === "text" || src.type === "image" ? "transparent" : src.backgroundColor,
        fillStyle: "solid",
        strokeWidth: src.type === "text" ? 2 : src.strokeWidth,
        roughness: 0,
        roundness: src.type === "rectangle" ? src.roundness : null,
      } as never,
    ],
    { regenerateIds: true },
  );
  api.updateScene({
    elements: [...api.getSceneElementsIncludingDeleted(), el!],
    appState: { selectedElementIds: { [el!.id]: true }, selectedGroupIds: {} } as never,
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  return el!.id;
}

/* ---------- Pfeil anpassen (Auswahlleiste) ---------- */

export function isArrow(el: El | undefined | null): boolean {
  return !!el && !el.isDeleted && el.type === "arrow";
}

export function updateLinear(api: ExcalidrawImperativeAPI, id: string, change: "curve" | "straight" | "dashed" | "head" | "both", value?: string) {
  const all = api.getSceneElementsIncludingDeleted();
  const elements = all.map((el) => {
    if (el.id !== id || (el.type !== "arrow" && el.type !== "line")) return el;
    const pts = (el as unknown as { points: readonly [number, number][] }).points;
    const first = pts[0]!;
    const last = pts[pts.length - 1]!;
    if (change === "straight") return newElementWith(el, { points: [first, last], roundness: null } as never);
    if (change === "curve") {
      const dx = last[0] - first[0];
      const dy = last[1] - first[1];
      const len = Math.hypot(dx, dy) || 1;
      const bend = Math.min(60, len * 0.15);
      const mid: [number, number] = [first[0] + dx / 2 - (dy / len) * bend, first[1] + dy / 2 + (dx / len) * bend];
      return newElementWith(el, { points: pts.length > 2 ? pts : [first, mid, last], roundness: { type: 2 } } as never);
    }
    if (change === "dashed") return newElementWith(el, { strokeStyle: el.strokeStyle === "dashed" ? "solid" : "dashed" });
    if (change === "head") {
      const end = (el as unknown as { endArrowhead: string | null }).endArrowhead;
      return newElementWith(el, { endArrowhead: end ? null : "arrow" } as never);
    }
    if (change === "both") {
      const start = (el as unknown as { startArrowhead: string | null }).startArrowhead;
      return newElementWith(el, { startArrowhead: start ? null : "arrow", endArrowhead: "arrow" } as never);
    }
    return el;
  });
  void value;
  api.updateScene({ elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
}

/** Farbe für Formen (Füllung) bzw. Linien, Pfeile, Text, Stift (Strich). */
export function recolor(api: ExcalidrawImperativeAPI, ids: readonly string[], color: string) {
  const set = new Set(ids);
  const elements = api.getSceneElementsIncludingDeleted().map((el) => {
    if (!set.has(el.id)) return el;
    const filled = el.type === "rectangle" || el.type === "ellipse" || el.type === "diamond";
    return filled ? newElementWith(el, { backgroundColor: color, fillStyle: "solid" }) : newElementWith(el, { strokeColor: color });
  });
  api.updateScene({ elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
}
