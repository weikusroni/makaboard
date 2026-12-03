import { CaptureUpdateAction, convertToExcalidrawElements, newElementWith, FONT_FAMILY } from "@excalidraw/excalidraw";
import type { ExcalidrawElementSkeleton } from "@excalidraw/excalidraw/data/transform";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { buildConnector, computeRoutes, connOf, linkEnds, setConn } from "./connectors";
import { commitElements, randomId, selectedElements, viewportCenter } from "./scene";

export interface OutlineNode {
  text: string;
  children: OutlineNode[];
}

interface MindmapData {
  tb: "mindmap";
  depth: number;
  side: 1 | -1;
  parentId: string | null;
  color: string;
  stroke: string;
}

const BRANCHES = [
  { fill: "#b2f2bb", stroke: "#2f9e44" },
  { fill: "#ffec99", stroke: "#f08c00" },
  { fill: "#ffc9c9", stroke: "#e03131" },
  { fill: "#d0bfff", stroke: "#6741d9" },
  { fill: "#99e9f2", stroke: "#0c8599" },
  { fill: "#ffd8a8", stroke: "#e8590c" },
];
const ROOT = { fill: "#a5d8ff", stroke: "#1971c2" };

const H_GAP = 70;
const V_GAP = 18;

/**
 * Gliederung einlesen: eine Zeile pro Punkt, Einrückung (Leerzeichen/Tab) bestimmt die Ebene.
 * Aufzählungszeichen wie "-", "*", "•" oder "1." werden ignoriert.
 */
export function parseOutline(source: string): OutlineNode | null {
  const lines = source
    .split(/\r?\n/)
    .map((raw) => {
      const match = /^(\s*)(?:[-*•+]\s+|\d+[.)]\s+)?(.*)$/.exec(raw.replace(/\t/g, "    "))!;
      return { indent: match[1]!.length, text: match[2]!.trim() };
    })
    .filter((line) => line.text.length > 0);
  if (lines.length === 0) return null;

  const roots: OutlineNode[] = [];
  const stack: { indent: number; node: OutlineNode }[] = [];
  for (const line of lines) {
    const node: OutlineNode = { text: line.text.slice(0, 300), children: [] };
    while (stack.length > 0 && stack[stack.length - 1]!.indent >= line.indent) stack.pop();
    if (stack.length > 0) stack[stack.length - 1]!.node.children.push(node);
    else roots.push(node);
    stack.push({ indent: line.indent, node });
  }
  return roots.length === 1 ? roots[0]! : { text: "Mindmap", children: roots };
}

function measure(text: string, depth: number) {
  const fontSize = depth === 0 ? 24 : depth === 1 ? 20 : 16;
  const minW = depth === 0 ? 170 : 120;
  const maxW = depth === 0 ? 280 : 230;
  const pad = 20;
  const textW = text.length * fontSize * 0.58;
  const w = Math.min(maxW, Math.max(minW, textW + pad * 2));
  const lines = Math.max(1, Math.ceil(textW / (w - pad * 2)));
  const h = Math.max(depth === 0 ? 70 : 46, lines * fontSize * 1.3 + pad);
  return { w: Math.round(w), h: Math.round(h), fontSize };
}

function nodeSkeleton(id: string, text: string, x: number, y: number, size: ReturnType<typeof measure>, data: MindmapData): ExcalidrawElementSkeleton {
  const isRoot = data.depth === 0;
  return {
    type: "rectangle",
    id,
    x,
    y,
    width: size.w,
    height: size.h,
    backgroundColor: data.depth <= 1 ? data.color : "#ffffff",
    fillStyle: "solid",
    strokeColor: data.stroke,
    strokeWidth: isRoot ? 2 : 1,
    roughness: 0,
    roundness: { type: 3 },
    customData: data as unknown as Record<string, unknown>,
    label: { text, fontSize: size.fontSize, fontFamily: FONT_FAMILY.Nunito, textAlign: "center", verticalAlign: "middle" },
  };
}

/** Geschwungener Ast vom Eltern- zum Kindknoten (ohne Pfeilspitze), bleibt beim Verschieben angedockt. */
function branchLink(byId: Map<string, ExcalidrawElement>, parentId: string, childId: string, stroke: string, id?: string): ExcalidrawElement | null {
  return buildConnector(byId, parentId, childId, {
    s: "auto",
    e: "auto",
    style: "branch",
    head: false,
    stroke,
    strokeWidth: 2,
    customData: { tb: "mindmap-link" },
    id,
  });
}

/** Knoten + Äste speichern: Äste werden erst nach den Knoten gebaut, damit sie deren echte Maße kennen. */
function withBranches(nodes: readonly ExcalidrawElement[], links: { parent: string; child: string; stroke: string }[], existing: readonly ExcalidrawElement[] = []) {
  let elements = [...existing, ...nodes];
  const byId = new Map(elements.filter((el) => !el.isDeleted).map((el) => [el.id, el]));
  const arrows: ExcalidrawElement[] = [];
  for (const link of links) {
    const arrow = branchLink(byId, link.parent, link.child, link.stroke);
    if (!arrow) continue;
    arrows.push(arrow);
    elements = linkEnds(elements, arrow);
  }
  return { elements: [...elements, ...arrows], arrows };
}

interface Placed {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Komplette Mindmap aus einer Gliederung erzeugen, beidseitig um den Mittelpunkt angeordnet. */
export function insertMindmap(api: ExcalidrawImperativeAPI, root: OutlineNode) {
  const heights = new Map<OutlineNode, number>();
  const sizeOf = (node: OutlineNode, depth: number) => measure(node.text, depth);
  const subtreeHeight = (node: OutlineNode, depth: number): number => {
    const cached = heights.get(node);
    if (cached !== undefined) return cached;
    const own = sizeOf(node, depth).h;
    const kids = node.children.reduce((sum, c) => sum + subtreeHeight(c, depth + 1), 0) + V_GAP * Math.max(0, node.children.length - 1);
    const value = Math.max(own, kids);
    heights.set(node, value);
    return value;
  };

  const skeletons: ExcalidrawElementSkeleton[] = [];
  const links: { parent: string; child: string; stroke: string }[] = [];
  const center = viewportCenter(api);
  const rootSize = sizeOf(root, 0);
  const rootPlaced: Placed = { id: randomId(), x: center.x - rootSize.w / 2, y: center.y - rootSize.h / 2, w: rootSize.w, h: rootSize.h };
  skeletons.push(nodeSkeleton(rootPlaced.id, root.text, rootPlaced.x, rootPlaced.y, rootSize, { tb: "mindmap", depth: 0, side: 1, parentId: null, color: ROOT.fill, stroke: ROOT.stroke }));

  const placeChildren = (parent: Placed, children: OutlineNode[], depth: number, side: 1 | -1, branch: { fill: string; stroke: string } | null, branchStart: number) => {
    const total = children.reduce((sum, c) => sum + subtreeHeight(c, depth), 0) + V_GAP * Math.max(0, children.length - 1);
    let top = parent.y + parent.h / 2 - total / 2;
    children.forEach((child, i) => {
      const colors = branch ?? BRANCHES[(branchStart + i) % BRANCHES.length]!;
      const size = sizeOf(child, depth);
      const sh = subtreeHeight(child, depth);
      const cy = top + sh / 2;
      const x = side > 0 ? parent.x + parent.w + H_GAP : parent.x - H_GAP - size.w;
      const placed: Placed = { id: randomId(), x, y: cy - size.h / 2, w: size.w, h: size.h };
      skeletons.push(
        nodeSkeleton(placed.id, child.text, placed.x, placed.y, size, {
          tb: "mindmap",
          depth,
          side,
          parentId: parent.id,
          color: colors.fill,
          stroke: colors.stroke,
        }),
      );
      links.push({ parent: parent.id, child: placed.id, stroke: colors.stroke });
      placeChildren(placed, child.children, depth + 1, side, colors, 0);
      top += sh + V_GAP;
    });
  };

  // Hauptäste möglichst gleichmäßig auf rechts und links verteilen.
  const total = root.children.reduce((sum, c) => sum + subtreeHeight(c, 1), 0);
  const right: OutlineNode[] = [];
  const left: OutlineNode[] = [];
  let acc = 0;
  for (const child of root.children) {
    if (right.length === 0 || acc + subtreeHeight(child, 1) / 2 <= total / 2) {
      right.push(child);
      acc += subtreeHeight(child, 1);
    } else left.push(child);
  }
  placeChildren(rootPlaced, right, 1, 1, null, 0);
  placeChildren(rootPlaced, left, 1, -1, null, right.length);

  const nodes = convertToExcalidrawElements(skeletons, { regenerateIds: false });
  const { elements } = withBranches(nodes, links);
  commitElements(api, elements, [rootPlaced.id]);
}

const dataOf = (el: ExcalidrawElement | undefined): MindmapData | null =>
  el && el.customData && (el.customData as { tb?: string }).tb === "mindmap" ? (el.customData as unknown as MindmapData) : null;

/** Das einzelne ausgewählte Mindmap-Element (oder null). */
export function selectedMindmapNode(api: ExcalidrawImperativeAPI): ExcalidrawElement | null {
  const selected = selectedElements(api).filter((el) => el.type !== "text");
  if (selected.length !== 1) return null;
  return dataOf(selected[0]) ? selected[0]! : null;
}

type Geometry = { x: number; y: number; w: number; h: number; side: 1 | -1 };

/**
 * Ordnet den ganzen Baum, zu dem `anyNodeId` gehört, neu an (Wurzel bleibt stehen).
 * Reihenfolge der Geschwister = aktuelle Höhe auf der Fläche, damit Umsortieren per Ziehen erhalten bleibt.
 * Liefert die geänderten Elemente (Knoten, deren Texte und Verbindungen) – ohne sie zu speichern.
 */
function computeRelayout(elements: readonly ExcalidrawElement[], anyNodeId: string): Map<string, ExcalidrawElement> {
  const live = elements.filter((el) => !el.isDeleted);
  const byId = new Map(live.map((el) => [el.id, el]));
  const updates = new Map<string, ExcalidrawElement>();

  let root = byId.get(anyNodeId);
  const seen = new Set<string>();
  while (root && dataOf(root)?.parentId && !seen.has(root.id)) {
    seen.add(root.id);
    const parent = byId.get(dataOf(root)!.parentId!);
    if (!parent || !dataOf(parent)) break;
    root = parent;
  }
  if (!root || !dataOf(root)) return updates;

  const childrenOf = new Map<string, ExcalidrawElement[]>();
  for (const el of live) {
    const pid = dataOf(el)?.parentId;
    if (!pid) continue;
    if (!childrenOf.has(pid)) childrenOf.set(pid, []);
    childrenOf.get(pid)!.push(el);
  }
  for (const list of childrenOf.values()) list.sort((a, b) => a.y - b.y || a.x - b.x);

  const heights = new Map<string, number>();
  const subtree = (el: ExcalidrawElement): number => {
    const cached = heights.get(el.id);
    if (cached !== undefined) return cached;
    heights.set(el.id, el.height); // Schutz gegen Zyklen
    const kids = childrenOf.get(el.id) ?? [];
    const kidsHeight = kids.reduce((sum, k) => sum + subtree(k), 0) + V_GAP * Math.max(0, kids.length - 1);
    const value = Math.max(el.height, kidsHeight);
    heights.set(el.id, value);
    return value;
  };

  const geometry = new Map<string, Geometry>();
  geometry.set(root.id, { x: root.x, y: root.y, w: root.width, h: root.height, side: 1 });
  const place = (parent: Geometry, kids: ExcalidrawElement[], side: 1 | -1) => {
    const total = kids.reduce((sum, k) => sum + subtree(k), 0) + V_GAP * Math.max(0, kids.length - 1);
    let top = parent.y + parent.h / 2 - total / 2;
    for (const kid of kids) {
      if (geometry.has(kid.id)) continue;
      const sh = subtree(kid);
      const x = side > 0 ? parent.x + parent.w + H_GAP : parent.x - H_GAP - kid.width;
      const g: Geometry = { x, y: top + sh / 2 - kid.height / 2, w: kid.width, h: kid.height, side };
      geometry.set(kid.id, g);
      place(g, childrenOf.get(kid.id) ?? [], side);
      top += sh + V_GAP;
    }
  };
  const rootKids = childrenOf.get(root.id) ?? [];
  place(geometry.get(root.id)!, rootKids.filter((k) => dataOf(k)!.side !== -1), 1);
  place(geometry.get(root.id)!, rootKids.filter((k) => dataOf(k)!.side === -1), -1);

  for (const [id, g] of geometry) {
    const el = byId.get(id)!;
    const dx = g.x - el.x;
    const dy = g.y - el.y;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
    updates.set(id, newElementWith(el, { x: g.x, y: g.y }));
    for (const text of live) {
      if (text.type === "text" && text.containerId === id) updates.set(text.id, newElementWith(text, { x: text.x + dx, y: text.y + dy }));
    }
  }

  // Äste neu ziehen – ältere Mindmaps (gerade Linien) bekommen dabei die geschwungenen Äste
  const moved = live.map((el) => updates.get(el.id) ?? el);
  const byIdMoved = new Map(moved.map((el) => [el.id, el]));
  for (const el of moved) {
    if (el.type !== "arrow") continue;
    const startId = el.startBinding?.elementId;
    const endId = el.endBinding?.elementId;
    if (!startId || !endId) continue;
    const child = byIdMoved.get(endId);
    if (!child || dataOf(child)?.parentId !== startId || !geometry.has(endId)) continue;
    const conn = connOf(el);
    if (conn?.style === "branch") continue;
    const upgraded = newElementWith(setConn(el, { s: "auto", e: "auto", style: "branch" }), { roundness: { type: 2 }, startArrowhead: null, endArrowhead: null } as never);
    updates.set(el.id, upgraded);
  }
  const routed = computeRoutes(live.map((el) => updates.get(el.id) ?? el));
  for (const [id, el] of routed) updates.set(id, el);
  return updates;
}

function commitWithRelayout(api: ExcalidrawImperativeAPI, elements: ExcalidrawElement[], anyNodeId: string, select: string[]) {
  const updates = computeRelayout(elements, anyNodeId);
  api.updateScene({
    elements: elements.map((el) => updates.get(el.id) ?? el),
    appState: { selectedElementIds: Object.fromEntries(select.map((id) => [id, true as const])) },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
}

/** Mindmap des ausgewählten Knotens neu anordnen (z. B. nach manuellem Verschieben). */
export function relayoutSelectedMindmap(api: ExcalidrawImperativeAPI): boolean {
  const node = selectedMindmapNode(api);
  if (!node) return false;
  commitWithRelayout(api, [...api.getSceneElementsIncludingDeleted()], node.id, [node.id]);
  return true;
}

/**
 * Unterpunkt („child“) oder Nachbarpunkt („sibling“) zum ausgewählten Mindmap-Knoten anlegen.
 * Gibt die Id des neuen Knotens zurück (oder null, wenn kein Mindmap-Knoten ausgewählt ist).
 * opts.side: Seite erzwingen (nur an der Wurzel), opts.before: Nachbar über statt unter dem Knoten.
 */
export function addMindmapNode(
  api: ExcalidrawImperativeAPI,
  mode: "child" | "sibling",
  text = "Neuer Punkt",
  opts: { side?: 1 | -1; before?: boolean } = {},
): string | null {
  const selected = selectedMindmapNode(api);
  if (!selected) return null;
  const live = api.getSceneElements();
  const byId = new Map(live.map((el) => [el.id, el]));
  const selectedData = dataOf(selected)!;

  let parent = selected;
  if (mode === "sibling" && selectedData.parentId) {
    const p = byId.get(selectedData.parentId);
    if (p && dataOf(p)) parent = p;
  }
  const parentData = dataOf(parent)!;
  const depth = parentData.depth + 1;
  const children = live.filter((el) => dataOf(el)?.parentId === parent.id);

  let side: 1 | -1 = parentData.side;
  if (parentData.depth === 0) {
    if (mode === "sibling" && parent !== selected) side = selectedData.side;
    else if (opts.side) side = opts.side;
    else {
      const rightCount = children.filter((c) => dataOf(c)!.side === 1).length;
      side = rightCount <= children.length - rightCount ? 1 : -1;
    }
  }

  let colors = { fill: parentData.color, stroke: parentData.stroke };
  if (depth === 1) colors = BRANCHES[children.length % BRANCHES.length]!;

  const sameSide = children.filter((c) => dataOf(c)!.side === side);
  const size = measure(text, depth);
  const x = side > 0 ? parent.x + parent.width + H_GAP : parent.x - H_GAP - size.w;
  // Vorläufige Höhe bestimmt nur die Reihenfolge: Nachbar direkt unter (bzw. über) dem ausgewählten Punkt, Unterpunkt ans Ende.
  const y =
    mode === "sibling" && parent !== selected
      ? selected.y + (opts.before ? -size.h / 2 - 1 : selected.height / 2)
      : sameSide.length > 0
        ? Math.max(...sameSide.map((c) => c.y + c.height)) + V_GAP
        : parent.y + parent.height / 2 - size.h / 2;

  const nodeId = randomId();
  const node = convertToExcalidrawElements(
    [nodeSkeleton(nodeId, text, x, y, size, { tb: "mindmap", depth, side, parentId: parent.id, color: colors.fill, stroke: colors.stroke })],
    { regenerateIds: false },
  );
  const { elements } = withBranches(node, [{ parent: parent.id, child: nodeId, stroke: colors.stroke }], api.getSceneElementsIncludingDeleted());
  // Ganze Mindmap neu anordnen, damit nichts überlappt – ein Schritt im Rückgängig-Verlauf.
  commitWithRelayout(api, elements, nodeId, [nodeId]);
  return nodeId;
}

/** Ist das ein Mindmap-Knoten? */
export const isMindmapNode = (el: ExcalidrawElement | undefined | null) => !!dataOf(el ?? undefined);

/** Seite eines Mindmap-Knotens (1 = rechts der Wurzel, -1 = links) und ob es die Wurzel ist. */
export function mindmapInfo(el: ExcalidrawElement): { side: 1 | -1; root: boolean } | null {
  const data = dataOf(el);
  return data ? { side: data.side, root: data.depth === 0 } : null;
}

export const MINDMAP_EXAMPLE = `Projekt Linie 3
  Ziele
    Ausbringung +10 %
    Rüstzeit halbieren
  Risiken
    Lieferzeiten Ersatzteile
    Personal in der Urlaubszeit
  Maßnahmen
    SMED-Workshop
    Wartungsplan anpassen
  Team
    Instandhaltung
    Produktion`;
