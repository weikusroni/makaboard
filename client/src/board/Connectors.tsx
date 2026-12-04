import { CaptureUpdateAction, viewportCoordsToSceneCoords } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useEffect, useRef, useState } from "react";

import { CONNECTOR_GAP, computeRoutes, connOf, isAnchorable, setConn, type AnchorSpec, type Conn } from "../tools/connectors";
import { anchorPoint, anchorsOf, bendOf, nearestAnchor, type Pt } from "../tools/geometry";
import { useViewTick } from "./Overlays";

type El = ExcalidrawElement;

/** Fangradius für Andockpunkte in Bildschirmpixeln. */
export const SNAP_PX = 18;

type Linear = El & {
  points: readonly (readonly [number, number])[];
  startBinding?: { elementId: string } | null;
  endBinding?: { elementId: string } | null;
  elbowed?: boolean;
};

const endOf = (a: Linear, which: "s" | "e"): Pt => {
  const [px, py] = which === "s" ? a.points[0]! : a.points[a.points.length - 1]!;
  return { x: a.x + px, y: a.y + py };
};

/** Gerade per Hand bewegter Pfeil (Endpunkt ziehen, Punkte bearbeiten) – den nicht automatisch neu ziehen. */
function handEdited(state: AppState): string | null {
  const sel = state.selectedLinearElement;
  if (sel?.isDragging) return sel.elementId;
  return state.editingLinearElement?.elementId ?? null;
}

/**
 * Nach dem Zeichnen oder Bearbeiten eines Pfeils: Endpunkte, die an einer Form hängen, an den nächsten
 * Andockpunkt (oder automatisch an die passende Seite) setzen. Ein verschobener Mittelpunkt wird als
 * Biegung gemerkt, damit sie beim Verschieben der Formen erhalten bleibt.
 */
function afterArrowEdit(api: ExcalidrawImperativeAPI, arrowId: string, ends: ("s" | "e")[], middleMoved: boolean | number) {
  const all = api.getSceneElementsIncludingDeleted();
  const byId = new Map(all.filter((el) => !el.isDeleted).map((el) => [el.id, el]));
  const arrow = byId.get(arrowId) as Linear | undefined;
  if (!arrow || arrow.type !== "arrow" || arrow.elbowed) return;
  const prev = connOf(arrow);
  if (!prev && arrow.points.length > 2) return; // frei gezeichneter Linienzug: nicht anfassen
  const zoom = api.getAppState().zoom.value;
  const next: Conn = { ...(prev ?? {}), s: prev?.s ?? null, e: prev?.e ?? null, style: prev?.style ?? "straight" };
  for (const which of ends) {
    const binding = which === "s" ? arrow.startBinding : arrow.endBinding;
    const target = binding ? byId.get(binding.elementId) : undefined;
    if (!isAnchorable(target)) {
      next[which] = null;
      continue;
    }
    const snapped = nearestAnchor(target, endOf(arrow, which), SNAP_PX / zoom + CONNECTOR_GAP);
    next[which] = (snapped as AnchorSpec | null) ?? "auto";
  }
  // Enden ohne Bindung sind frei
  for (const which of ["s", "e"] as const) {
    const binding = which === "s" ? arrow.startBinding : arrow.endBinding;
    if (!binding || !isAnchorable(byId.get(binding.elementId))) next[which] = null;
  }
  if (middleMoved !== false && next.style !== "branch") {
    const abs = arrow.points.map(([px, py]) => ({ x: arrow.x + px, y: arrow.y + py }));
    const p0 = abs[0]!;
    const p3 = abs[abs.length - 1]!;
    const curveLike = !prev || !prev.style || prev.style === "curve" || prev.style === "straight";
    if (abs.length === 3) {
      next.style = "curve";
      next.bend = bendOf(p0, abs[1]!, p3);
    } else if (abs.length > 3 && curveLike && typeof middleMoved === "number") {
      // ein Punkt einer (abgetasteten) Kurve gezogen: als Biegung merken – die Enden bleiben senkrecht an den Formen
      next.style = "curve";
      next.bend = bendOf(p0, abs[middleMoved]!, p3);
    } else if (abs.length > 3) next.style = "manual";
  }
  const keep = next.s || next.e ? next : null;
  if (!keep && !prev) return;
  const updated = setConn(arrow, keep);
  const elements = all.map((el) => (el.id === arrowId ? updated : el));
  const routes = computeRoutes(elements);
  api.updateScene({ elements: elements.map((el) => routes.get(el.id) ?? el), captureUpdate: CaptureUpdateAction.NEVER });
}

/**
 * Hält verwaltete Pfeile an ihren Andockpunkten: nach jeder Änderung (Verschieben, Größe, Text) werden
 * betroffene Pfeile neu gezogen. Erkennt außerdem frisch gezeichnete bzw. umgehängte Pfeile.
 */
export function useConnectors(api: ExcalidrawImperativeAPI | null, editable: boolean) {
  useEffect(() => {
    if (!api || !editable) return;
    let drawing: string | null = null;
    let dragging: { id: string; indices: number[]; count: number } | null = null;
    let editing: string | null = null;
    let applying = false;

    const unsubscribe = api.onChange((elements, state) => {
      if (applying) return;
      // 1) Pfeil fertig gezeichnet?
      const nowDrawing = state.newElement?.type === "arrow" && !state.multiElement ? state.newElement.id : null;
      const edits: [string, ("s" | "e")[], boolean | number][] = [];
      if (drawing && !nowDrawing && !state.multiElement) {
        edits.push([drawing, ["s", "e"], false]);
        drawing = null;
      }
      drawing = nowDrawing ?? (state.multiElement ? null : drawing);

      // 2) Punkt eines Pfeils losgelassen (Ende umgehängt oder Mittelpunkt verschoben)?
      const sel = state.selectedLinearElement;
      if (sel?.isDragging) {
        const arrow = elements.find((el) => el.id === sel.elementId) as Linear | undefined;
        dragging = { id: sel.elementId, indices: [...(sel.selectedPointsIndices ?? [])], count: arrow?.points.length ?? 0 };
      } else if (dragging) {
        const { id, indices, count } = dragging;
        dragging = null;
        const last = count - 1;
        const ends: ("s" | "e")[] = [];
        if (indices.includes(0)) ends.push("s");
        if (indices.includes(last)) ends.push("e");
        // ein einzelner Mittelpunkt gezogen → seine Lage (für die Biegung), sonst nur „Mitte bewegt“
        const middles = indices.filter((i) => i > 0 && i < last);
        edits.push([id, ends, middles.length === 1 ? middles[0]! : middles.length > 1]);
      }

      // 3) Punkte im Bearbeitungsmodus geändert: Form der Linie übernehmen, nur die Enden andocken
      const nowEditing = state.editingLinearElement?.elementId ?? null;
      if (editing && editing !== nowEditing) edits.push([editing, [], true]);
      editing = nowEditing;

      // Erst die Änderung übernehmen (sonst würde das Nachziehen sie zurücksetzen), dann weiter
      if (edits.length) {
        applying = true;
        try {
          for (const [id, ends, middle] of edits) afterArrowEdit(api, id, ends, middle);
        } finally {
          applying = false;
        }
        return;
      }

      // 4) Verwaltete Pfeile nachziehen (eigene und fremde Änderungen – das Ergebnis ist überall gleich)
      const skip = handEdited(state);
      const routes = computeRoutes(api.getSceneElementsIncludingDeleted(), skip ? (a) => a.id === skip : undefined);
      if (!routes.size) return;
      applying = true;
      try {
        api.updateScene({
          elements: api.getSceneElementsIncludingDeleted().map((el) => routes.get(el.id) ?? el),
          captureUpdate: CaptureUpdateAction.EVENTUALLY,
        });
      } finally {
        applying = false;
      }
    });
    return unsubscribe;
  }, [api, editable]);
}

/** Bindbare Elemente, die Excalidraw beim Ziehen eines Pfeils gerade anbietet. */
function suggested(state: AppState): El[] {
  const out: El[] = [];
  for (const s of state.suggestedBindings ?? []) {
    const el = (Array.isArray(s) ? s[2] : s) as El | undefined;
    if (el && isAnchorable(el) && !out.some((o) => o.id === el.id)) out.push(el);
  }
  return out;
}

/** Andockpunkte einer Form auf dem Bildschirm (für die Anzeige beim Verbinden). */
export function screenAnchors(el: El, state: Pick<AppState, "scrollX" | "scrollY" | "zoom">) {
  const z = state.zoom.value;
  return anchorsOf(el).map((a) => {
    const { p } = anchorPoint(el, a);
    return { a, x: (p.x + state.scrollX) * z, y: (p.y + state.scrollY) * z };
  });
}

/** Punkte, an denen ein Pfeil einrasten kann – erscheinen, sobald ein Pfeilende über einer Form ist. */
export function SnapPoints({ api }: { api: ExcalidrawImperativeAPI | null }) {
  useViewTick(api);
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const [, force] = useState(0);
  useEffect(() => {
    const move = (e: PointerEvent) => {
      pointer.current = { x: e.clientX, y: e.clientY };
      if (api && (api.getAppState().newElement || api.getAppState().selectedLinearElement?.isDragging)) force((n) => (n + 1) % 1_000_000);
    };
    window.addEventListener("pointermove", move, true);
    return () => window.removeEventListener("pointermove", move, true);
  }, [api]);
  if (!api) return null;
  const s = api.getAppState();
  const active = (s.newElement?.type === "arrow" && !s.multiElement) || (s.selectedLinearElement?.isDragging ?? false);
  if (!active) return null;
  const targets = suggested(s);
  if (!targets.length) return null;
  const p = pointer.current ? viewportCoordsToSceneCoords({ clientX: pointer.current.x, clientY: pointer.current.y }, s) : null;
  return (
    <div className="snap-layer" aria-hidden="true">
      {targets.map((el) => {
        const near = p ? nearestAnchor(el, p, SNAP_PX / s.zoom.value) : null;
        return screenAnchors(el, s).map(({ a, x, y }) => (
          <span key={`${el.id}:${a[0]}:${a[1]}`} className={`snap-dot${near && near[0] === a[0] && near[1] === a[1] ? " hot" : ""}`} style={{ left: x, top: y }} />
        ));
      })}
    </div>
  );
}
