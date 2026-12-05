import { CaptureUpdateAction, getCommonBounds, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";

/** Ausrichten an der gemeinsamen Kante/Mitte oder gleichmäßig verteilen (gleiche Abstände). */
export type ArrangeKind = "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom" | "distH" | "distV";

type El = ExcalidrawElement;

/** Eine Einheit bewegt sich als Ganzes: Gruppe (Tabelle, Flussdiagramm-Form …) oder einzelnes Element. */
export interface Unit {
  key: string;
  /** ausgewählte Elemente der Einheit */
  els: El[];
  /** alles, was mitwandert: Beschriftungen, Rahmeninhalt, Vorlagenteile */
  movers: string[];
  box: { x1: number; y1: number; x2: number; y2: number };
}

const tplOf = (el: El) => (el.customData as { tpl?: string } | undefined)?.tpl;

/**
 * Auswahl in Einheiten zerlegen. Gebundene Texte und Inhalte eines mit ausgewählten Rahmens
 * zählen nicht als eigene Einheit – sie wandern mit ihrem Behälter.
 */
export function selectionUnits(all: readonly El[], selectedIds: Readonly<Record<string, boolean>>): Unit[] {
  const live = all.filter((el) => !el.isDeleted);
  const selected = live.filter((el) => selectedIds[el.id]);
  const frames = new Set(selected.filter((el) => el.type === "frame").map((el) => el.id));
  const carried = (el: El) => (el.frameId && frames.has(el.frameId)) || (tplOf(el) !== undefined && frames.has(tplOf(el)!));
  const groups = new Map<string, El[]>();
  for (const el of selected) {
    if (el.type === "text" && el.containerId) continue;
    if (carried(el)) continue;
    // angedockte Pfeile richten sich nach ihren Enden, nicht nach der Ausrichtung
    if (el.type === "arrow" && ((el.customData as { conn?: unknown } | undefined)?.conn || el.startBinding || el.endBinding)) continue;
    const key = el.groupIds.length ? `g:${el.groupIds[el.groupIds.length - 1]}` : el.id;
    groups.set(key, [...(groups.get(key) ?? []), el]);
  }
  return [...groups].map(([key, els]) => {
    const ids = new Set(els.map((e) => e.id));
    const group = key.startsWith("g:") ? key.slice(2) : null;
    const ownFrames = new Set(els.filter((e) => e.type === "frame").map((e) => e.id));
    const inUnit = new Set(
      live
        .filter((el) => ids.has(el.id) || (group !== null && el.groupIds.includes(group)) || ownFrames.has(el.frameId ?? "") || ownFrames.has(tplOf(el) ?? ""))
        .map((el) => el.id),
    );
    // Beschriftungen (in Formen gebundene Texte) wandern mit
    for (const el of live) if (el.type === "text" && el.containerId && inUnit.has(el.containerId)) inUnit.add(el.id);
    // Box: bei Rahmen nur der Rahmen, sonst die Gruppe ohne Beschriftungen
    const boxEls = ownFrames.size ? els : live.filter((el) => inUnit.has(el.id) && !(el.type === "text" && el.containerId));
    const [x1, y1, x2, y2] = getCommonBounds(boxEls);
    return { key, els, movers: [...inUnit], box: { x1, y1, x2, y2 } };
  });
}

/** Verschiebung je Element-Id. Leer, wenn es nichts zu tun gibt (weniger als 2 bzw. 3 Einheiten). */
export function arrangeOffsets(units: readonly Unit[], kind: ArrangeKind): Map<string, { dx: number; dy: number }> {
  const out = new Map<string, { dx: number; dy: number }>();
  const dist = kind === "distH" || kind === "distV";
  if (units.length < (dist ? 3 : 2)) return out;
  const minX = Math.min(...units.map((u) => u.box.x1));
  const maxX = Math.max(...units.map((u) => u.box.x2));
  const minY = Math.min(...units.map((u) => u.box.y1));
  const maxY = Math.max(...units.map((u) => u.box.y2));
  const shift = (u: Unit, dx: number, dy: number) => {
    if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return;
    for (const id of u.movers) out.set(id, { dx, dy });
  };

  if (dist) {
    const h = kind === "distH";
    const lo = (u: Unit) => (h ? u.box.x1 : u.box.y1);
    const size = (u: Unit) => (h ? u.box.x2 - u.box.x1 : u.box.y2 - u.box.y1);
    const sorted = [...units].sort((a, b) => lo(a) + size(a) / 2 - (lo(b) + size(b) / 2));
    const first = sorted[0]!;
    const last = sorted[sorted.length - 1]!;
    const span = lo(last) + size(last) - lo(first);
    const gap = (span - sorted.reduce((s, u) => s + size(u), 0)) / (sorted.length - 1);
    let pos = lo(first);
    for (const u of sorted) {
      const d = pos - lo(u);
      shift(u, h ? d : 0, h ? 0 : d);
      pos += size(u) + gap;
    }
    return out;
  }

  for (const u of units) {
    const { x1, y1, x2, y2 } = u.box;
    if (kind === "left") shift(u, minX - x1, 0);
    else if (kind === "right") shift(u, maxX - x2, 0);
    else if (kind === "hcenter") shift(u, (minX + maxX) / 2 - (x1 + x2) / 2, 0);
    else if (kind === "top") shift(u, 0, minY - y1);
    else if (kind === "bottom") shift(u, 0, maxY - y2);
    else shift(u, 0, (minY + maxY) / 2 - (y1 + y2) / 2);
  }
  return out;
}

/** Auswahl ausrichten/verteilen – ein Schritt für Strg+Z. Liefert, ob sich etwas bewegt hat. */
export function arrangeSelection(api: ExcalidrawImperativeAPI, kind: ArrangeKind): boolean {
  const all = api.getSceneElementsIncludingDeleted();
  const offsets = arrangeOffsets(selectionUnits(all, api.getAppState().selectedElementIds), kind);
  if (!offsets.size) return false;
  api.updateScene({
    elements: all.map((el) => {
      const o = offsets.get(el.id);
      return o ? newElementWith(el, { x: el.x + o.dx, y: el.y + o.dy }) : el;
    }),
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  return true;
}
