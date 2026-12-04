import { CaptureUpdateAction, convertToExcalidrawElements, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { anchorPoint, autoAnchor, branchPoints, centerOf, curvePoints, elbowPoints, toLinear, type Bend, type Fraction, type Pt } from "./geometry";
import { isTableCell } from "./table";

/**
 * Verbinder wie in Miro: Pfeile docken an einem festen Punkt einer Form an (Seitenmitte oder Ecke) oder
 * „automatisch“ an der Seite, die zum Gegenüber zeigt. Wird eine Form verschoben oder größer, laufen die
 * Pfeile mit – als geschwungene Kurve, die senkrecht aus der Form kommt.
 *
 * Gespeichert wird das im Pfeil unter customData.conn; Excalidraws eigene Bindung bleibt zusätzlich bestehen.
 */

type El = ExcalidrawElement;
export type AnchorSpec = Fraction | "auto";
export type ConnStyle = "curve" | "straight" | "elbow" | "branch" | "manual";

export interface Conn {
  s?: AnchorSpec | null;
  e?: AnchorSpec | null;
  style?: ConnStyle;
  /** Von Hand gesetzte Biegung (bleibt beim Verschieben der Formen erhalten) */
  bend?: Bend | null;
}

/** Abstand zwischen Pfeilspitze und Kante (Szeneneinheiten). */
export const CONNECTOR_GAP = 4;
const INK = "#232427";

export const connOf = (el: El | undefined | null): Conn | null => {
  const conn = (el?.customData as { conn?: Conn } | undefined)?.conn;
  return conn && typeof conn === "object" ? conn : null;
};

/** Woran Verbinder andocken können: Formen, Post-its, freie Texte, Bilder, Karten. */
export function isAnchorable(el: El | undefined | null): el is El {
  if (!el || el.isDeleted) return false;
  if (isTableCell(el)) return false;
  // gesperrte Flächen (z. B. Felder einer Lean-Vorlage) sind Untergrund, kein Ziel für Pfeile
  if (el.locked) return false;
  if (el.type === "text") return !el.containerId;
  return el.type === "rectangle" || el.type === "ellipse" || el.type === "diamond" || el.type === "image" || el.type === "embeddable";
}

type LinearLike = El & {
  points: readonly (readonly [number, number])[];
  startBinding?: { elementId: string } | null;
  endBinding?: { elementId: string } | null;
};

const absPoints = (a: LinearLike): Pt[] => a.points.map(([px, py]) => ({ x: a.x + px, y: a.y + py }));

function resolveEnd(arrow: LinearLike, which: "s" | "e", conn: Conn, byId: Map<string, El>, other: Pt, horizontal: boolean, gap: number) {
  const binding = which === "s" ? arrow.startBinding : arrow.endBinding;
  const spec = conn[which];
  const el = binding ? byId.get(binding.elementId) : undefined;
  if (!spec || !isAnchorable(el)) return null;
  const frac = spec === "auto" ? autoAnchor(el, other, horizontal) : spec;
  return anchorPoint(el, frac, gap);
}

/** Wohin der Pfeil laut Andockpunkten gehört (absolute Punkte), oder null, wenn er nicht verwaltet wird. */
export function routeOf(arrow: El, byId: Map<string, El>): Pt[] | null {
  const conn = connOf(arrow);
  if (!conn || (arrow.type !== "arrow" && arrow.type !== "line")) return null;
  const a = arrow as LinearLike;
  if (a.points.length < 2) return null;
  const current = absPoints(a);
  const style: ConnStyle = conn.style ?? (a.points.length > 2 ? "curve" : "straight");
  const branch = style === "branch";
  const gap = branch ? 0 : CONNECTOR_GAP;
  const startEl = a.startBinding ? byId.get(a.startBinding.elementId) : undefined;
  const endEl = a.endBinding ? byId.get(a.endBinding.elementId) : undefined;
  // Bezugspunkt fürs automatische Andocken: ein festes Gegenende zählt mit seinem Andockpunkt
  // (Pfeil rechts aus der Form, Ziel darunter → oben andocken), sonst die Mitte der Gegenform.
  const fixedPoint = (el: El | undefined, spec: AnchorSpec | null | undefined) =>
    spec && spec !== "auto" && isAnchorable(el) ? anchorPoint(el, spec, 0).p : null;
  const startRef = fixedPoint(startEl, conn.s) ?? (isAnchorable(startEl) ? centerOf(startEl) : current[0]!);
  const endRef = fixedPoint(endEl, conn.e) ?? (isAnchorable(endEl) ? centerOf(endEl) : current[current.length - 1]!);
  const s = resolveEnd(a, "s", conn, byId, endRef, branch, gap);
  const e = resolveEnd(a, "e", conn, byId, startRef, branch, gap);
  if (!s && !e) return null;
  const p0 = s?.p ?? current[0]!;
  const p3 = e?.p ?? current[current.length - 1]!;
  if (style === "manual") return [p0, ...current.slice(1, -1), p3];
  if (style === "straight") return [p0, p3];
  if (style === "elbow") return elbowPoints(p0, s?.n ?? null, p3, e?.n ?? null);
  if (branch) return branchPoints(p0, p3);
  return curvePoints(p0, s?.n ?? null, p3, e?.n ?? null, conn.bend);
}

/**
 * Excalidraw erwartet, dass der erste Punkt eines Pfeils bei (0,0) liegt – sonst bricht das Bearbeiten
 * der Punkte ab und der Pfeil verschwindet. Ältere Pfeile (bis 0.3) wurden mit Versatz angelegt.
 */
function normalized(el: El): El | null {
  const pts = (el as LinearLike).points;
  const [fx, fy] = pts[0] ?? [0, 0];
  if (fx === 0 && fy === 0) return null;
  return newElementWith(el, { x: el.x + fx, y: el.y + fy, points: pts.map(([px, py]) => [px - fx, py - fy] as [number, number]) } as never);
}

const samePoints = (a: Pt[], b: Pt[]) => a.length === b.length && a.every((p, i) => Math.abs(p.x - b[i]!.x) < 0.5 && Math.abs(p.y - b[i]!.y) < 0.5);

/** Mitte des Pfeils, wie Excalidraw dort die Beschriftung platziert. */
function labelCenter(points: Pt[]): Pt {
  if (points.length % 2 === 1) return points[Math.floor(points.length / 2)]!;
  const i = points.length / 2 - 1;
  return { x: (points[i]!.x + points[i + 1]!.x) / 2, y: (points[i]!.y + points[i + 1]!.y) / 2 };
}

/**
 * Geänderte Pfeile (und deren Beschriftungen) für eine Elementliste berechnen.
 * skip: Pfeile, die gerade von Hand bearbeitet werden.
 */
export function computeRoutes(elements: readonly El[], skip?: (arrow: El) => boolean): Map<string, El> {
  const byId = new Map<string, El>();
  for (const el of elements) if (!el.isDeleted) byId.set(el.id, el);
  const updates = new Map<string, El>();
  for (const original of elements) {
    if (original.isDeleted || (original.type !== "arrow" && original.type !== "line")) continue;
    if (skip?.(original)) continue;
    // Mindmap-Äste aus 0.3.0 (gerade Linien) bekommen beim Öffnen die geschwungene Form
    const legacyBranch = !connOf(original) && (original.customData as { tb?: string } | undefined)?.tb === "mindmap-link" && !!(original as LinearLike).startBinding && !!(original as LinearLike).endBinding;
    const el = legacyBranch
      ? newElementWith(setConn(original, { s: "auto", e: "auto", style: "branch" }), { roundness: { type: 2 }, startArrowhead: null, endArrowhead: null } as never)
      : original;
    if (legacyBranch) updates.set(el.id, el);
    const route = connOf(el) ? routeOf(el, byId) : null;
    if (!route) {
      const fixed = normalized(el);
      if (fixed) updates.set(el.id, fixed);
      continue;
    }
    if (samePoints(route, absPoints(el as LinearLike)) && !normalized(el)) continue;
    const next = newElementWith(el, toLinear(route) as never);
    updates.set(el.id, next);
    const textId = el.boundElements?.find((b) => b.type === "text")?.id;
    const label = textId ? byId.get(textId) : undefined;
    if (label && label.type === "text") {
      const c = labelCenter(route);
      updates.set(label.id, newElementWith(label, { x: c.x - label.width / 2, y: c.y - label.height / 2 }));
    }
  }
  return updates;
}

/** Elementliste mit neu gezogenen Verbindern – für eigene Änderungen, die Formen verschieben oder vergrößern. */
export function withRoutes(elements: readonly El[]): El[] {
  const updates = computeRoutes(elements);
  return updates.size ? elements.map((el) => updates.get(el.id) ?? el) : [...elements];
}

/** Alle verwalteten Pfeile prüfen und bei Bedarf neu ziehen. Gibt die Anzahl geänderter Pfeile zurück. */
export function rerouteConnectors(api: ExcalidrawImperativeAPI, capture: (typeof CaptureUpdateAction)[keyof typeof CaptureUpdateAction] = CaptureUpdateAction.EVENTUALLY, skip?: (arrow: El) => boolean): number {
  const all = api.getSceneElementsIncludingDeleted();
  const updates = computeRoutes(all, skip);
  if (!updates.size) return 0;
  api.updateScene({ elements: all.map((el) => updates.get(el.id) ?? el), captureUpdate: capture });
  return updates.size;
}

export interface ConnectOptions {
  s?: AnchorSpec;
  e?: AnchorSpec;
  style?: ConnStyle;
  stroke?: string;
  head?: boolean;
  strokeWidth?: number;
  customData?: Record<string, unknown>;
  id?: string;
  /** Aussehen eines vorhandenen Verbinders übernehmen (Spitzen, Strich, Farbe, Form) */
  look?: ConnLook | null;
}

/** Aussehen eines Verbinders – wird für neue Verbindungen von derselben Form übernommen. */
export interface ConnLook {
  style: ConnStyle;
  startArrowhead: string | null;
  endArrowhead: string | null;
  strokeColor: string;
  strokeWidth: number;
  strokeStyle: string;
}

/**
 * Wie sind die vorhandenen Verbindungen dieser Form gestaltet? Bevorzugt eine abgehende, sonst eine
 * ankommende – die jüngste zählt. So geht es „im gleichen Stil“ weiter (z. B. Linien ohne Spitze im 5×Warum).
 */
export function lookOf(elements: readonly El[], elementId: string): ConnLook | null {
  let best: El | null = null;
  let bestScore = -Infinity;
  for (const el of elements) {
    if (el.isDeleted || (el.type !== "arrow" && el.type !== "line")) continue;
    const a = el as LinearLike;
    const out = a.startBinding?.elementId === elementId;
    const inn = a.endBinding?.elementId === elementId;
    if (!out && !inn) continue;
    const score = (out ? 1e14 : 0) + (el.updated ?? 0);
    if (score > bestScore) {
      best = el;
      bestScore = score;
    }
  }
  if (!best) return null;
  const line = best as LinearLike & { startArrowhead?: string | null; endArrowhead?: string | null };
  const conn = connOf(best);
  const style: ConnStyle = conn?.style && conn.style !== "manual" ? conn.style : line.points.length > 2 ? "curve" : "straight";
  return {
    style,
    startArrowhead: line.startArrowhead ?? null,
    endArrowhead: line.endArrowhead ?? null,
    strokeColor: best.strokeColor,
    strokeWidth: best.strokeWidth,
    strokeStyle: best.strokeStyle,
  };
}

/** Stil für eine neue Verbindung aus einer Seite: Mindmap-Äste („branch“) laufen nur waagerecht – nach oben/unten als Bogen. */
export function lookForSide(look: ConnLook | null, side: "top" | "right" | "bottom" | "left"): ConnLook | null {
  if (!look) return null;
  if (look.style === "branch" && (side === "top" || side === "bottom")) return { ...look, style: "curve" };
  return look;
}

/** Neuen Verbinder zwischen zwei Elementen bauen (ohne zu speichern). */
export function buildConnector(byId: Map<string, El>, fromId: string, toId: string, opts: ConnectOptions = {}): El | null {
  const from = byId.get(fromId);
  const to = byId.get(toId);
  if (!isAnchorable(from) || !isAnchorable(to)) return null;
  const look = opts.look ?? null;
  const conn: Conn = { s: opts.s ?? "auto", e: opts.e ?? "auto", style: opts.style ?? look?.style ?? "curve" };
  const gap = conn.style === "branch" ? 0 : CONNECTOR_GAP;
  const probe = {
    ...from,
    type: "arrow",
    id: "probe",
    x: 0,
    y: 0,
    points: [
      [0, 0],
      [1, 1],
    ],
    startBinding: { elementId: from.id, focus: 0, gap },
    endBinding: { elementId: to.id, focus: 0, gap },
    customData: { conn },
  } as unknown as El;
  const route = routeOf(probe, byId);
  if (!route) return null;
  const [arrow] = convertToExcalidrawElements(
    [
      {
        type: "arrow",
        ...(opts.id ? { id: opts.id } : {}),
        ...toLinear(route),
        strokeColor: opts.stroke ?? look?.strokeColor ?? INK,
        strokeWidth: opts.strokeWidth ?? look?.strokeWidth ?? 2,
        strokeStyle: look?.strokeStyle ?? "solid",
        roughness: 0,
        roundness: conn.style === "straight" || conn.style === "elbow" ? null : { type: 2 },
        endArrowhead: opts.head === false ? null : look ? look.endArrowhead : "arrow",
        startArrowhead: look ? look.startArrowhead : null,
      } as never,
    ],
    { regenerateIds: !opts.id },
  );
  return {
    ...arrow!,
    startBinding: { elementId: from.id, focus: 0, gap: Math.max(1, gap) },
    endBinding: { elementId: to.id, focus: 0, gap: Math.max(1, gap) },
    customData: { ...(opts.customData ?? {}), conn },
    groupIds: [],
  } as El;
}

/** Pfeil in den boundElements der beiden Enden eintragen. */
export function linkEnds(elements: readonly El[], arrow: El): El[] {
  const a = arrow as LinearLike;
  const ends = new Set([a.startBinding?.elementId, a.endBinding?.elementId].filter(Boolean) as string[]);
  return elements.map((el) =>
    ends.has(el.id) && !el.boundElements?.some((b) => b.id === arrow.id)
      ? newElementWith(el, { boundElements: [...(el.boundElements ?? []), { type: "arrow" as const, id: arrow.id }] })
      : el,
  );
}

/** Zwei Elemente verbinden. Gibt die Id des Pfeils zurück (oder null). */
export function connectElements(api: ExcalidrawImperativeAPI, fromId: string, toId: string, opts: ConnectOptions & { select?: boolean } = {}): string | null {
  const all = api.getSceneElementsIncludingDeleted();
  const byId = new Map(all.filter((el) => !el.isDeleted).map((el) => [el.id, el]));
  const arrow = buildConnector(byId, fromId, toId, opts);
  if (!arrow) return null;
  api.updateScene({
    elements: [...linkEnds(all, arrow), arrow],
    ...(opts.select ? { appState: { selectedElementIds: { [arrow.id]: true }, selectedGroupIds: {} } as never } : {}),
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  return arrow.id;
}

/** Andockpunkte eines Pfeils setzen (z. B. nach dem Zeichnen mit dem Pfeil-Werkzeug). */
export function setConn(arrow: El, conn: Conn | null): El {
  const data = { ...((arrow.customData as Record<string, unknown> | undefined) ?? {}) };
  if (conn) data.conn = conn;
  else delete data.conn;
  return newElementWith(arrow, { customData: data });
}
