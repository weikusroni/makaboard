import { CaptureUpdateAction, convertToExcalidrawElements, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { connOf, withRoutes } from "./connectors";
import { randomId } from "./scene";
import { rewrap } from "./textwrap";

/**
 * Raster-Vorlagen (Prozessmapping, Makigami, OSI-Referenzmodell …): Spalten und Bahnen einfügen oder
 * entfernen – alles rechts bzw. unterhalb rückt automatisch nach, der Rahmen wächst oder schrumpft mit.
 *
 * Kennzeichen in customData der Vorlagenteile:
 *  - g: "col"  Spaltenkopf (legt Lage und Breite einer Spalte fest)
 *  - g: "lane" Bahnbeschriftung (legt Lage und Höhe einer Bahn fest)
 *  - g: "num"  Spaltennummer (wird nach jeder Änderung neu durchgezählt)
 *  - ph: Text  Eintragsfeld; eine neue Spalte/Bahn bekommt diesen Platzhalter
 * Am Rahmen: grid = { cols?: boolean, lanes?: boolean } – was sich einfügen/entfernen lässt.
 */

type El = ExcalidrawElement;
type Axis = "x" | "y";
type Data = { tpl?: string; g?: string; ph?: string; off?: [number, number]; size?: [number, number]; grid?: { cols?: boolean; lanes?: boolean } };
const dataOf = (el: El) => (el.customData ?? {}) as Data;

export interface Band {
  start: number;
  size: number;
}

export interface GridInfo {
  frame: El;
  cols: Band[];
  lanes: Band[];
  canCols: boolean;
  canLanes: boolean;
  /** Spaltenkörper von oben nach unten: Oberkante der Spaltenköpfe bis Unterkante der letzten Spaltenzelle */
  colTop: number;
  bottom: number;
  /** Bahnkörper von links nach rechts: linke Kante der Bahnbeschriftung bis rechte Kante der letzten Bahnzelle */
  laneLeft: number;
  right: number;
}

/** Teil des Vorlagen-Rasters: gesperrte Vorlagenteile und Eintragsfelder mit fester Breite (folgen den Kanten). */
const isFixed = (el: El, frameId: string) =>
  dataOf(el).tpl === frameId && (el.locked || (el.type === "text" && !el.containerId && (el as El & { autoResize?: boolean }).autoResize === false));

const partsOf = (all: readonly El[], frame: El) => all.filter((el) => !el.isDeleted && el.id !== frame.id && (el.frameId === frame.id || dataOf(el).tpl === frame.id));

/** Raster eines Vorlagen-Rahmens (oder null, wenn der Rahmen keins hat). */
export function gridOf(all: readonly El[], frameId: string): GridInfo | null {
  const frame = all.find((el) => el.id === frameId && el.type === "frame" && !el.isDeleted);
  const grid = frame ? dataOf(frame).grid : undefined;
  if (!frame || !grid) return null;
  const parts = partsOf(all, frame);
  const heads = parts.filter((el) => dataOf(el).g === "col").sort((a, b) => a.x - b.x);
  const laneEls = parts.filter((el) => dataOf(el).g === "lane").sort((a, b) => a.y - b.y);
  const cols = heads.map((el) => ({ start: el.x, size: el.width }));
  const lanes = laneEls.map((el) => ({ start: el.y, size: el.height }));
  const colTop = heads.length ? Math.min(...heads.map((el) => el.y)) : frame.y;
  const laneLeft = laneEls.length ? Math.min(...laneEls.map((el) => el.x)) : frame.x;
  // Zellen des Rasters: Vorlagen-Rechtecke genau so breit wie ein Spaltenkopf bzw. so hoch wie eine Bahn.
  // Sie legen fest, wie weit Spalten nach unten und Bahnen nach rechts reichen – Kopfzeile, Hinweise und
  // Legende liegen außerhalb und werden nie kopiert oder gelöscht, nur verschoben.
  const near = (a: number, b: number) => Math.abs(a - b) < 1;
  const rects = parts.filter((el) => el.locked && dataOf(el).tpl === frame.id && el.type === "rectangle");
  const colCells = [...heads, ...rects.filter((r) => heads.some((h) => near(r.x, h.x) && near(r.width, h.width)))];
  const laneCells = [...laneEls, ...rects.filter((r) => laneEls.some((l) => near(r.y, l.y) && near(r.height, l.height)))];
  const maxOf = (els: El[], f: (el: El) => number, fallback: number) => (els.length ? Math.max(...els.map(f)) : fallback);
  const lastLane = laneEls[laneEls.length - 1];
  const lastCol = heads[heads.length - 1];
  return {
    frame,
    cols,
    lanes,
    canCols: !!grid.cols && cols.length > 0,
    canLanes: !!grid.lanes && lanes.length > 0,
    colTop,
    bottom: maxOf(colCells, (el) => el.y + el.height, lastLane ? lastLane.y + lastLane.height : frame.y + frame.height),
    laneLeft,
    right: maxOf(laneCells, (el) => el.x + el.width, lastCol ? lastCol.x + lastCol.width : frame.x + frame.width),
  };
}

/** Gehört ein Teil quer zur Achse zum Rasterkörper? (Spalten: zwischen Kopf und letzter Zelle; Bahnen: zwischen Beschriftung und letzter Zelle) */
function inBody(el: El, info: GridInfo, axis: Axis, byCenter: boolean): boolean {
  const [lo, hi] = extent(el, axis === "x" ? "y" : "x");
  const [a, b] = axis === "x" ? [info.colTop, info.bottom] : [info.laneLeft, info.right];
  if (byCenter) return (lo + hi) / 2 >= a && (lo + hi) / 2 <= b;
  return lo >= a - 0.5 && hi <= b + 0.5;
}

/** Rahmen-Id, wenn genau ein Raster-Rahmen ausgewählt ist. */
export function selectedGrid(api: ExcalidrawImperativeAPI): GridInfo | null {
  const s = api.getAppState();
  const ids = Object.keys(s.selectedElementIds).filter((id) => s.selectedElementIds[id]);
  if (ids.length !== 1) return null;
  return gridOf(api.getSceneElements(), ids[0]!);
}

type Linear = El & { points: readonly (readonly [number, number])[] };
const isLinear = (el: El): el is Linear => el.type === "line" || el.type === "arrow";

/** Ausdehnung eines Elements auf einer Achse (Linien: über ihre Punkte). */
function extent(el: El, axis: Axis): [number, number] {
  if (isLinear(el)) {
    const vals = el.points.map((p) => (axis === "x" ? el.x + p[0] : el.y + p[1]));
    return [Math.min(...vals), Math.max(...vals)];
  }
  if (el.angle) {
    // gedreht (z. B. senkrechter Text): Umriss des gedrehten Rechtecks
    const c = axis === "x" ? el.x + el.width / 2 : el.y + el.height / 2;
    const cos = Math.abs(Math.cos(el.angle));
    const sin = Math.abs(Math.sin(el.angle));
    const half = axis === "x" ? (el.width * cos + el.height * sin) / 2 : (el.width * sin + el.height * cos) / 2;
    return [c - half, c + half];
  }
  return axis === "x" ? [el.x, el.x + el.width] : [el.y, el.y + el.height];
}

/**
 * Alles ab `at` um `delta` verschieben; was über `at` hinweg reicht, wird länger/kürzer.
 * Beim Entfernen (delta < 0) ist `at` das Ende des entfernten Bereichs [at + delta, at].
 * Vorlagenteile (gesperrt) werden über ihre Kanten abgebildet – wie Zellen in einer Tabellenkalkulation –,
 * eure Inhalte wandern ganz mit (nach ihrer Mitte). Texte mit fester Breite werden neu umbrochen.
 */
function shift(parts: readonly El[], byId: Map<string, El>, frameId: string, axis: Axis, at: number, delta: number, patch: (el: El, p: Record<string, unknown>) => void) {
  const key = axis === "x" ? "x" : "y";
  const sizeKey = axis === "x" ? "width" : "height";
  const start = delta < 0 ? at + delta : at;
  // Einfügen: was an `at` beginnt oder dahinter liegt, rückt nach – was genau an `at` endet, bleibt.
  // Entfernen: Kanten im entfernten Bereich landen auf dessen Anfang, alles dahinter rückt vor.
  const fLo = (v: number) => (delta >= 0 ? (v >= at - 0.5 ? v + delta : v) : v <= start + 0.5 ? v : v >= at - 0.5 ? v + delta : start);
  const fHi = (v: number) => (delta >= 0 ? (v > at + 0.5 ? v + delta : v) : v <= start + 0.5 ? v : v >= at - 0.5 ? v + delta : start);
  const boxes = new Map<string, { pos: number; size: number }>(); // neue Lage der Container (für gebundene Texte)
  for (const el of parts) {
    if (el.type === "text" && el.containerId) continue;
    if (isLinear(el) && connOf(el)) continue; // verwaltete Verbinder werden danach neu gezogen
    const [lo, hi] = extent(el, axis);
    const fixed = isFixed(el, frameId); // Raster der Vorlage: darf länger/kürzer werden
    if (!fixed) {
      // eure Inhalte: wandern ganz mit, wenn ihre Mitte hinter der Stelle liegt – nie gestreckt
      if ((lo + hi) / 2 >= at - 0.5) {
        patch(el, { [key]: el[key] + delta });
        boxes.set(el.id, { pos: el[key] + delta, size: el[sizeKey] });
      }
      continue;
    }
    const nlo = fLo(lo);
    // ganz im entfernten Bereich (z. B. Beschriftung unter dem Raster): Größe behalten, an den Anfang rücken
    const nhi = hi - lo >= 1 && fHi(hi) - nlo < 1 ? nlo + (hi - lo) : fHi(hi);
    if (Math.abs(nlo - lo) < 0.01 && Math.abs(nhi - hi) < 0.01) continue;
    if (isLinear(el)) {
      const pts = el.points.map(([px, py]) => {
        const abs = axis === "x" ? el.x + px : el.y + py;
        const moved = (abs >= hi - 0.01 && hi - lo > 0.01 ? fHi(abs) : fLo(abs)) - abs;
        return (axis === "x" ? [px + moved, py] : [px, py + moved]) as [number, number];
      });
      // erster Punkt bleibt (0,0): Verschiebung des Anfangs ins x/y übernehmen
      const [fx, fy] = pts[0]!;
      const rel = pts.map(([px, py]) => [px - fx, py - fy] as [number, number]);
      const vals = rel.map((p) => (axis === "x" ? p[0] : p[1]));
      patch(el, { x: el.x + fx, y: el.y + fy, points: rel, [sizeKey]: Math.max(...vals) - Math.min(...vals) });
    } else if (el.type === "text") {
      const t = el as El & { autoResize?: boolean; text: string; originalText: string; fontSize: number; fontFamily: number; lineHeight: number };
      const width = nhi - nlo;
      // feste Breite (Eintragsfeld, langer Hinweis): Breite folgt den Kanten, Text wird neu umbrochen
      if (axis === "x" && t.autoResize === false && Math.abs(width - el.width) > 0.5) {
        const w = Math.max(40, width);
        patch(el, { x: el.x + (nlo - lo), width: w, ...rewrap(t, w) });
      } else patch(el, { [key]: el[key] + (nlo - lo) });
    } else {
      const size = Math.max(1, nhi - nlo);
      patch(el, { [key]: el[key] + (nlo - lo), [sizeKey]: size });
      boxes.set(el.id, { pos: el[key] + (nlo - lo), size });
    }
  }
  for (const el of parts) {
    if (el.type !== "text" || !el.containerId) continue;
    const box = boxes.get(el.containerId);
    const c = byId.get(el.containerId);
    if (!box || !c) continue;
    if (box.size === c[sizeKey]) patch(el, { [key]: el[key] + (box.pos - c[key]) });
    else patch(el, { [key]: box.pos + (box.size - el[sizeKey]) / 2 });
  }
}

/** Skelett eines Vorlagenteils (zum Kopieren in eine neue Spalte/Bahn). */
function skeletonOf(el: El, byId: Map<string, El>, dx: number, dy: number): Record<string, unknown> | null {
  const base = {
    id: randomId(),
    x: el.x + dx,
    y: el.y + dy,
    strokeColor: el.strokeColor,
    backgroundColor: el.backgroundColor,
    fillStyle: el.fillStyle,
    strokeWidth: el.strokeWidth,
    strokeStyle: el.strokeStyle,
    roughness: el.roughness,
    opacity: el.opacity,
    locked: el.locked,
    customData: el.customData,
  };
  const data = dataOf(el);
  if (el.type === "rectangle" || el.type === "ellipse" || el.type === "diamond") {
    const textId = el.boundElements?.find((b) => b.type === "text")?.id;
    const t = textId ? (byId.get(textId) as (El & { text: string; fontSize: number; fontFamily: number; textAlign: string; verticalAlign: string }) | undefined) : undefined;
    return {
      ...base,
      type: el.type,
      width: el.width,
      height: el.height,
      roundness: el.roundness,
      ...(t ? { label: { text: t.text, fontSize: t.fontSize, fontFamily: t.fontFamily, strokeColor: t.strokeColor, textAlign: t.textAlign, verticalAlign: t.verticalAlign } } : {}),
    };
  }
  if (el.type === "text") {
    const t = el as El & { text: string; fontSize: number; fontFamily: number; textAlign: string; autoResize?: boolean };
    return {
      ...base,
      type: "text",
      text: data.ph ?? t.text,
      fontSize: t.fontSize,
      fontFamily: t.fontFamily,
      textAlign: t.textAlign,
      customData: { ...(el.customData ?? {}), ...(t.autoResize === false ? { wrapW: el.width } : {}) },
    };
  }
  if (isLinear(el)) {
    const a = el as Linear & { startArrowhead?: unknown; endArrowhead?: unknown };
    return { ...base, type: el.type, width: el.width, height: el.height, points: el.points.map((p) => [p[0], p[1]]), roundness: el.roundness, startArrowhead: a.startArrowhead ?? null, endArrowhead: a.endArrowhead ?? null };
  }
  if (el.type === "image") return { ...base, type: "image", width: el.width, height: el.height, fileId: (el as El & { fileId: string }).fileId, status: "saved" };
  return null;
}

/** Vorlagenteile einer Spalte/Bahn als neue Elemente an anderer Stelle. */
function copyBand(parts: readonly El[], byId: Map<string, El>, info: GridInfo, axis: Axis, from: Band, to: number): El[] {
  const frame = info.frame;
  const d = to - from.start;
  const skeletons: Record<string, unknown>[] = [];
  for (const el of parts) {
    const data = dataOf(el);
    if (data.tpl !== frame.id) continue; // nur Vorlage, nicht eure Post-its
    if (el.type === "text" && el.containerId) continue;
    if (!el.locked && !(el.type === "text" && data.ph !== undefined)) continue;
    if (!inBody(el, info, axis, false)) continue; // Kopfzeile, Hinweise, Legende bleiben einmalig
    const [lo, hi] = extent(el, axis);
    if (lo < from.start - 0.5 || hi > from.start + from.size + 0.5) continue;
    const sk = skeletonOf(el, byId, axis === "x" ? d : 0, axis === "y" ? d : 0);
    if (sk) skeletons.push(sk);
  }
  const converted = convertToExcalidrawElements(skeletons as never, { regenerateIds: false });
  const lockedIds = new Set(skeletons.filter((s) => s.locked).map((s) => s.id as string));
  return converted.map((el) => {
    const container = el.type === "text" && el.containerId ? el.containerId : null;
    const locked = lockedIds.has(el.id) || (container !== null && lockedIds.has(container));
    const wrapW = (el.customData as { wrapW?: number } | undefined)?.wrapW;
    const sized = el.type === "text" && wrapW ? { width: wrapW, autoResize: false } : {};
    const data = { ...((el.customData as Record<string, unknown> | undefined) ?? {}) };
    if (locked && Array.isArray(data.off)) data.off = [Math.round((el.x - frame.x) * 100) / 100, Math.round((el.y - frame.y) * 100) / 100];
    if (container) delete data.wrapW;
    return { ...el, ...sized, locked, frameId: frame.id, customData: data } as El;
  });
}

/** Spaltennummern neu durchzählen (links nach rechts). */
function renumber(elements: El[], frame: El): El[] {
  const nums = elements.filter((el) => !el.isDeleted && el.type === "text" && dataOf(el).g === "num" && (el.frameId === frame.id || dataOf(el).tpl === frame.id)).sort((a, b) => a.x - b.x);
  const next = new Map<string, El>();
  nums.forEach((el, i) => {
    const text = String(i + 1);
    if ((el as El & { text: string }).text !== text) next.set(el.id, newElementWith(el as never, { text, originalText: text } as never));
  });
  return next.size ? elements.map((el) => next.get(el.id) ?? el) : elements;
}

/** Versätze gesperrter Teile (folgen dem Rahmen) und gespeicherte Rahmengröße nachführen. */
function rebase(elements: El[], frame: El): El[] {
  return elements.map((el) => {
    if (el.id === frame.id) return el;
    const data = dataOf(el);
    if (data.tpl !== frame.id || !el.locked || !Array.isArray(data.off)) return el;
    const off: [number, number] = [Math.round((el.x - frame.x) * 100) / 100, Math.round((el.y - frame.y) * 100) / 100];
    if (off[0] === data.off[0] && off[1] === data.off[1]) return el;
    return newElementWith(el, { customData: { ...(el.customData ?? {}), off } });
  });
}

function apply(api: ExcalidrawImperativeAPI, all: readonly El[], patches: Map<string, Record<string, unknown>>, added: El[], frame: El, delta: { w?: number; h?: number }) {
  const fw = frame.width + (delta.w ?? 0);
  const fh = frame.height + (delta.h ?? 0);
  patches.set(frame.id, { ...(patches.get(frame.id) ?? {}), width: fw, height: fh, customData: { ...(frame.customData ?? {}), size: [Math.round(fw * 100) / 100, Math.round(fh * 100) / 100] } });
  let elements: El[] = all.map((el) => (patches.has(el.id) ? newElementWith(el, patches.get(el.id) as never) : el));
  // neue Teile direkt hinter den Rahmen-Inhalt, damit sie unter euren Post-its liegen
  if (added.length) {
    const lastTpl = elements.reduce((acc, el, i) => (dataOf(el).tpl === frame.id && el.locked ? i : acc), -1);
    elements = [...elements.slice(0, lastTpl + 1), ...added, ...elements.slice(lastTpl + 1)];
  }
  const updatedFrame = elements.find((el) => el.id === frame.id)!;
  elements = rebase(renumber(elements, updatedFrame), updatedFrame);
  elements = withRoutes(elements);
  api.updateScene({ elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
}

/** Spalte (axis "x") bzw. Bahn (axis "y") an Stelle `index` einfügen (0 = vor der ersten). */
export function insertBand(api: ExcalidrawImperativeAPI, frameId: string, axis: Axis, index: number): boolean {
  const all = api.getSceneElementsIncludingDeleted();
  const info = gridOf(all, frameId);
  if (!info) return false;
  const bands = axis === "x" ? info.cols : info.lanes;
  if (!bands.length || (axis === "x" ? !info.canCols : !info.canLanes)) return false;
  const i = Math.max(0, Math.min(bands.length, index));
  const proto = bands[Math.max(0, i - 1)]!; // Vorbild: die Spalte/Bahn davor (am Anfang: die erste)
  const at = i < bands.length ? bands[i]!.start : proto.start + proto.size;
  const size = proto.size;
  const frame = info.frame;
  const parts = partsOf(all, frame);
  const byId = new Map(all.map((el) => [el.id, el]));
  const added = copyBand(parts, byId, info, axis, proto, at);
  const patches = new Map<string, Record<string, unknown>>();
  const patch = (el: El, p: Record<string, unknown>) => patches.set(el.id, { ...(patches.get(el.id) ?? {}), ...p });
  shift(parts, byId, frame.id, axis, at, size, patch);
  apply(api, all, patches, added, frame, axis === "x" ? { w: size } : { h: size });
  return true;
}

/** Spalte/Bahn `index` entfernen – mit allem, was darin liegt (Rückgängig holt es zurück). */
export function removeBand(api: ExcalidrawImperativeAPI, frameId: string, axis: Axis, index: number): boolean {
  const all = api.getSceneElementsIncludingDeleted();
  const info = gridOf(all, frameId);
  if (!info) return false;
  const bands = axis === "x" ? info.cols : info.lanes;
  if (bands.length <= 1 || index < 0 || index >= bands.length || (axis === "x" ? !info.canCols : !info.canLanes)) return false;
  const band = bands[index]!;
  const end = band.start + band.size;
  const frame = info.frame;
  const parts = partsOf(all, frame);
  const byId = new Map(all.map((el) => [el.id, el]));
  const patches = new Map<string, Record<string, unknown>>();
  const patch = (el: El, p: Record<string, unknown>) => patches.set(el.id, { ...(patches.get(el.id) ?? {}), ...p });
  // was in der Spalte/Bahn liegt, entfernen: Vorlagenteile ganz darin, eigene Inhalte mit der Mitte darin
  const gone = new Set<string>();
  for (const el of parts) {
    if (el.type === "text" && el.containerId) continue;
    const [lo, hi] = extent(el, axis);
    const fixed = isFixed(el, frame.id);
    const inside = fixed ? lo >= band.start - 0.5 && hi <= end + 0.5 : (lo + hi) / 2 >= band.start && (lo + hi) / 2 < end;
    if (!inside || !inBody(el, info, axis, !fixed)) continue;
    gone.add(el.id);
    for (const b of el.boundElements ?? []) if (b.type === "text") gone.add(b.id);
  }
  // Verbinder, die an Entferntem hängen, verschwinden mit
  for (const el of all) {
    const a = el as El & { startBinding?: { elementId: string } | null; endBinding?: { elementId: string } | null };
    if (!el.isDeleted && isLinear(el) && (gone.has(a.startBinding?.elementId ?? "") || gone.has(a.endBinding?.elementId ?? ""))) gone.add(el.id);
  }
  for (const id of gone) patch(byId.get(id)!, { isDeleted: true });
  shift(
    parts.filter((el) => !gone.has(el.id)),
    byId,
    frame.id,
    axis,
    end,
    -band.size,
    patch,
  );
  apply(api, all, patches, [], frame, axis === "x" ? { w: -band.size } : { h: -band.size });
  return true;
}
