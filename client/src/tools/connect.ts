import { CaptureUpdateAction, convertToExcalidrawElements, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { computeRoutes, connOf, setConn } from "./connectors";
import { elbowPoints } from "./geometry";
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

export type LineShape = "straight" | "curve" | "elbow";
export type Arrowhead = null | "arrow" | "triangle" | "circle" | "diamond" | "bar";
export type LinearChange =
  | LineShape
  | "dashed"
  | "head"
  | "both"
  | "reverse"
  | { stroke: "solid" | "dashed" | "dotted" }
  | { width: number }
  | { start: Arrowhead }
  | { end: Arrowhead };

type Linear = El & { points: readonly [number, number][]; startArrowhead: Arrowhead; endArrowhead: Arrowhead };

/** Form der Linie eines Pfeils, wie die Auswahlleiste sie anzeigt. */
export function lineShapeOf(el: El): LineShape {
  const conn = connOf(el);
  if (conn?.style === "elbow") return "elbow";
  if (conn?.style === "straight") return "straight";
  if (conn?.style) return "curve";
  const pts = (el as Linear).points;
  if (pts.length <= 2) return "straight";
  if (!el.roundness && pts.every((p, i) => i === 0 || p[0] === pts[i - 1]![0] || p[1] === pts[i - 1]![1])) return "elbow";
  return "curve";
}

/** Pfeile/Linien der Auswahl ändern: Form, Strichart, Stärke, Spitzen, Richtung. */
export function updateLinear(api: ExcalidrawImperativeAPI, ids: string | readonly string[], change: LinearChange) {
  const set = new Set(typeof ids === "string" ? [ids] : ids);
  const all = api.getSceneElementsIncludingDeleted();
  const elements = all.map((el) => {
    if (!set.has(el.id) || (el.type !== "arrow" && el.type !== "line")) return el;
    const line = el as Linear;
    const pts = line.points;
    const first = pts[0]!;
    const last = pts[pts.length - 1]!;
    const conn = connOf(el);
    if (change === "straight" || change === "curve" || change === "elbow") {
      const roundness = change === "curve" ? { type: 2 } : null;
      // Angedockte Pfeile: Form der Linie wechseln, die Enden bleiben an ihren Punkten
      if (conn) return newElementWith(setConn(el, { ...conn, style: change, bend: undefined }), { roundness } as never);
      if (change === "straight") return newElementWith(el, { points: [first, last], roundness: null } as never);
      if (change === "elbow") {
        const abs = elbowPoints({ x: first[0], y: first[1] }, null, { x: last[0], y: last[1] }, null).map((p) => [p.x, p.y] as [number, number]);
        return newElementWith(el, { points: abs, roundness: null } as never);
      }
      const dx = last[0] - first[0];
      const dy = last[1] - first[1];
      const len = Math.hypot(dx, dy) || 1;
      const bend = Math.min(60, len * 0.15);
      const mid: [number, number] = [first[0] + dx / 2 - (dy / len) * bend, first[1] + dy / 2 + (dx / len) * bend];
      return newElementWith(el, { points: [first, mid, last], roundness } as never);
    }
    if (change === "dashed") return newElementWith(el, { strokeStyle: el.strokeStyle === "dashed" ? "solid" : "dashed" });
    if (change === "head") return newElementWith(el, { endArrowhead: line.endArrowhead ? null : "arrow" } as never);
    if (change === "both") return newElementWith(el, { startArrowhead: line.startArrowhead ? null : "arrow", endArrowhead: "arrow" } as never);
    if (change === "reverse") return newElementWith(el, { startArrowhead: line.endArrowhead, endArrowhead: line.startArrowhead } as never);
    if ("stroke" in change) return newElementWith(el, { strokeStyle: change.stroke });
    if ("width" in change) return newElementWith(el, { strokeWidth: change.width });
    if ("start" in change) return newElementWith(el, { startArrowhead: change.start } as never);
    if ("end" in change) return newElementWith(el, { endArrowhead: change.end } as never);
    return el;
  });
  const routes = computeRoutes(elements);
  api.updateScene({ elements: elements.map((el) => routes.get(el.id) ?? el), captureUpdate: CaptureUpdateAction.IMMEDIATELY });
}

/** Ist der Pfeil gerade (zwei Punkte bzw. als „gerade“ angedockt)? */
export function isStraight(el: El): boolean {
  const conn = connOf(el);
  if (conn?.style) return conn.style === "straight";
  return ((el as unknown as { points?: unknown[] }).points?.length ?? 2) <= 2;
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
