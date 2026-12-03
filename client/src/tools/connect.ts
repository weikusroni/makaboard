import { CaptureUpdateAction, convertToExcalidrawElements, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { computeRoutes, connOf, setConn } from "./connectors";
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

export function updateLinear(api: ExcalidrawImperativeAPI, id: string, change: "curve" | "straight" | "dashed" | "head" | "both") {
  const all = api.getSceneElementsIncludingDeleted();
  const elements = all.map((el) => {
    if (el.id !== id || (el.type !== "arrow" && el.type !== "line")) return el;
    const pts = (el as unknown as { points: readonly [number, number][] }).points;
    const first = pts[0]!;
    const last = pts[pts.length - 1]!;
    const conn = connOf(el);
    if (conn && (change === "straight" || change === "curve")) {
      // Angedockte Pfeile: Form der Linie wechseln, die Enden bleiben an ihren Punkten
      return newElementWith(setConn(el, { ...conn, style: change }), { roundness: change === "curve" ? { type: 2 } : null } as never);
    }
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
