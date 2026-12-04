import { getCommonBounds, viewportCoordsToSceneCoords } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useEffect, useRef, useState } from "react";

import { cloneShapeAt, isConnectable } from "../tools/connect";
import { connectElements, isAnchorable, lookForSide, lookOf } from "../tools/connectors";
import { cloneFlowAt, FLOW_SHAPES, flowData, flowLabelOf, flowPreview, insertFlowShape, selectedFlowLabel, type FlowKind } from "../tools/flow";
import { previewSvg } from "../tools/preview";
import { anchorPoint, nearestAnchor, type Fraction } from "../tools/geometry";
import { addMindmapNode, mindmapInfo } from "../tools/mindmap";
import { insertPostit, isPostit } from "../tools/postit";
import { SNAP_PX, screenAnchors } from "./Connectors";
import { useViewTick } from "./Overlays";

type Side = "top" | "right" | "bottom" | "left";
const SIDES: Side[] = ["top", "right", "bottom", "left"];
const DIR: Record<Side, [number, number]> = { top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0] };
const SIDE_ANCHOR: Record<Side, Fraction> = { top: [0.5, 0], right: [1, 0.5], bottom: [0.5, 1], left: [0, 0.5] };
const SIDE_NAME: Record<Side, string> = { top: "oben", right: "rechts", bottom: "unten", left: "links" };

type El = ExcalidrawElement;

/** Was am losgelassenen Pfeilende entstehen kann (Miro: Schnellauswahl). */
type PickKind = "same" | "postit" | FlowKind;
const PICK_KINDS: FlowKind[] = ["process", "rounded", "decision", "terminator", "data", "document", "database", "person", "connector"];
const PICK_LABEL: Partial<Record<FlowKind, string>> = { rounded: "Abgerundet", decision: "Entscheidung", terminator: "Start/Ende", data: "Daten", person: "Mensch" };

interface Pick {
  side: Side;
  /** Pfeilanfang und Loslasspunkt in Bildschirmkoordinaten der Ebene */
  sx: number;
  sy: number;
  x: number;
  y: number;
  /** Loslasspunkt auf dem Board */
  at: { x: number; y: number };
}

const pickPreviews = new Map<string, string>();
function pickPreview(kind: FlowKind) {
  let svg = pickPreviews.get(kind);
  if (!svg) {
    svg = previewSvg(flowPreview(kind) as never, { pad: 6, stroke: 2 });
    pickPreviews.set(kind, svg);
  }
  return svg;
}

interface Drag {
  side: Side;
  sx: number;
  sy: number;
  x: number;
  y: number;
  moved: boolean;
  target: El | null;
  anchor: Fraction | null;
}

/**
 * Verbindungspunkte wie in Miro: Bei einem ausgewählten Post-it/einer Form erscheinen vier Punkte.
 * Ziehen auf ein anderes Element verbindet beide – über der Zielform erscheinen ihre Andockpunkte
 * (Seitenmitten, Ecken), der Pfeil rastet am nächsten ein. Ziehen ins Leere legt ein neues Post-it bzw.
 * eine gleiche Form an und verbindet sie, ein Klick setzt sie direkt daneben.
 * An Mindmap-Knoten legen die Punkte einen Unterpunkt (außen) bzw. Nachbarn (oben/unten) an.
 */
export function ConnectHandles({ api }: { api: ExcalidrawImperativeAPI | null }) {
  useViewTick(api);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [pick, setPick] = useState<Pick | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const pickRef = useRef<HTMLDivElement>(null);

  // Schnellauswahl schließen: Escape oder Klick daneben (dann entsteht nichts)
  useEffect(() => {
    if (!pick) return;
    const close = (e: PointerEvent) => {
      if (!pickRef.current?.contains(e.target as Node)) setPick(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setPick(null);
      }
    };
    document.addEventListener("pointerdown", close, true);
    window.addEventListener("keydown", onKey, true);
    pickRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    return () => {
      document.removeEventListener("pointerdown", close, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [pick]);

  if (!api) return null;
  const s = api.getAppState();
  if (s.viewModeEnabled || s.editingTextElement || s.selectedElementsAreBeingDragged || s.isResizing || s.isRotating || s.newElement || s.activeTool.type !== "selection") return null;
  const all = api.getSceneElements();
  const selected = all.filter((el) => s.selectedElementIds[el.id] && !(el.type === "text" && el.containerId));
  // Quelle: einzelnes Element oder eine Flussdiagramm-Form (Gruppe → ihr Textfeld)
  const flowLabel = selectedFlowLabel(selected, all);
  const source = flowLabel ?? (selected.length === 1 && isConnectable(selected[0]) ? selected[0]! : null);
  if (!source && !drag && !pick) return null;
  const src = source ?? null;
  const parts = flowLabel ? selected : src ? [src] : [];
  const z = s.zoom.value;
  const toScreen = (x: number, y: number) => ({ x: (x + s.scrollX) * z, y: (y + s.scrollY) * z });
  const mindmap = src ? mindmapInfo(src) : null;

  const targetAt = (clientX: number, clientY: number): El | null => {
    const p = viewportCoordsToSceneCoords({ clientX, clientY }, api.getAppState());
    const els = api.getSceneElements();
    const own = new Set(parts.map((el) => el.id));
    for (let i = els.length - 1; i >= 0; i--) {
      const el = els[i]!;
      if (own.has(el.id) || (el.type === "text" && el.containerId)) continue;
      const pad = 12 / z;
      if (p.x < el.x - pad || p.x > el.x + el.width + pad || p.y < el.y - pad || p.y > el.y + el.height + pad) continue;
      const label = flowData(el) ? flowLabelOf(el, els) : null;
      const candidate = label ?? el;
      if (candidate.id === src?.id || own.has(candidate.id)) continue;
      if (isAnchorable(candidate)) return candidate;
    }
    return null;
  };

  const finish = (d: Drag, clientX: number, clientY: number) => {
    if (!src) return;
    const st = api.getAppState();
    if (mindmap && !d.target) {
      // Mindmap: außen = Unterpunkt, Richtung Elternknoten oder oben/unten = Nachbar
      const outward = d.side === "right" ? 1 : d.side === "left" ? -1 : 0;
      const child = mindmap.root ? outward !== 0 : outward === mindmap.side;
      if (child) addMindmapNode(api, "child", undefined, { side: (outward || 1) as 1 | -1 });
      else addMindmapNode(api, "sibling", undefined, { before: d.side === "top" });
      return;
    }
    // neue Verbindung im Stil der vorhandenen Verbindungen dieser Form (Linie/Pfeil, Bogen/gerade, Farbe)
    const look = lookForSide(lookOf(api.getSceneElements(), src.id), d.side);
    if (d.target) {
      connectElements(api, src.id, d.target.id, { s: SIDE_ANCHOR[d.side], e: d.anchor ?? "auto", look });
      api.updateScene({ appState: { selectedElementIds: { [d.target.id]: true }, selectedGroupIds: {} } as never });
      return;
    }
    // Ins Leere gezogen: Schnellauswahl, was dort entstehen soll; nur geklickt: gleiche Form daneben
    let at: { x: number; y: number };
    const [x1, y1, x2, y2] = getCommonBounds(parts);
    if (d.moved) {
      setPick({ side: d.side, sx: d.sx, sy: d.sy, x: d.x, y: d.y, at: viewportCoordsToSceneCoords({ clientX, clientY }, st) });
      return;
    } else {
      const [dx, dy] = DIR[d.side];
      const gap = 110;
      at = { x: (x1 + x2) / 2 + dx * (x2 - x1 + gap), y: (y1 + y2) / 2 + dy * (y2 - y1 + gap) };
    }
    const id = isPostit(src) ? insertPostit(api, src.backgroundColor, at) : flowLabel ? cloneFlowAt(api, src, at) : cloneShapeAt(api, src, at);
    connectElements(api, src.id, id, { s: SIDE_ANCHOR[d.side], e: "auto", look });
  };

  /** Auswahl am Pfeilende umsetzen: Element anlegen und vom Quell-Element aus verbinden */
  const create = (p: Pick, kind: PickKind) => {
    setPick(null);
    if (!src) return;
    let id: string;
    if (kind === "same") id = isPostit(src) ? insertPostit(api, src.backgroundColor, p.at) : flowLabel ? cloneFlowAt(api, src, p.at) : cloneShapeAt(api, src, p.at);
    else if (kind === "postit") id = insertPostit(api, isPostit(src) ? src.backgroundColor : "#fff3bf", p.at);
    else id = insertFlowShape(api, kind, p.at);
    const look = lookForSide(lookOf(api.getSceneElements(), src.id), p.side);
    connectElements(api, src.id, id, { s: SIDE_ANCHOR[p.side], e: "auto", look });
  };

  const [x1, y1, x2, y2] = parts.length ? getCommonBounds(parts) : [0, 0, 0, 0];
  const a = toScreen(x1, y1);
  const b = toScreen(x2, y2);
  const off = 16;
  const pos: Record<Side, { x: number; y: number }> = {
    top: { x: (a.x + b.x) / 2, y: a.y - off },
    right: { x: b.x + off, y: (a.y + b.y) / 2 },
    bottom: { x: (a.x + b.x) / 2, y: b.y + off },
    left: { x: a.x - off, y: (a.y + b.y) / 2 },
  };
  const tooSmall = b.x - a.x < 24 && b.y - a.y < 24;

  let preview = null;
  if (pick) {
    preview = (
      <svg className="connect-preview" aria-hidden="true">
        <path d={`M${pick.sx},${pick.sy} L${pick.x},${pick.y}`} />
        <circle className="end" cx={pick.x} cy={pick.y} r={4} />
      </svg>
    );
  } else if (drag?.moved) {
    const [dx, dy] = DIR[drag.side];
    let end = { x: drag.x, y: drag.y };
    if (drag.target && drag.anchor) {
      const p = anchorPoint(drag.target, drag.anchor).p;
      end = toScreen(p.x, p.y);
    }
    const reach = Math.max(40, Math.hypot(end.x - drag.sx, end.y - drag.sy) * 0.45);
    const c1 = { x: drag.sx + dx * reach, y: drag.sy + dy * reach };
    const anchors = drag.target ? screenAnchors(drag.target, s) : [];
    preview = (
      <svg className="connect-preview" aria-hidden="true">
        <path d={`M${drag.sx},${drag.sy} Q${c1.x},${c1.y} ${end.x},${end.y}`} />
        {anchors.map(({ a: an, x, y }) => (
          <circle
            key={`${an[0]}:${an[1]}`}
            className={`snap${drag.anchor && drag.anchor[0] === an[0] && drag.anchor[1] === an[1] ? " hot" : ""}`}
            cx={x}
            cy={y}
            r={drag.anchor && drag.anchor[0] === an[0] && drag.anchor[1] === an[1] ? 7 : 4.5}
          />
        ))}
        {!drag.anchor && <circle className="end" cx={end.x} cy={end.y} r={4} />}
      </svg>
    );
  }

  const tip = (side: Side) => {
    if (!mindmap) return "Ziehen: verbinden oder neues Element anlegen. Klicken: neues Element daneben.";
    const outward = side === "right" ? 1 : side === "left" ? -1 : 0;
    const child = mindmap.root ? outward !== 0 : outward === mindmap.side;
    return child ? "Klicken: Unterpunkt anlegen. Ziehen auf ein Element: verbinden." : "Klicken: Punkt auf gleicher Ebene anlegen. Ziehen auf ein Element: verbinden.";
  };

  const sameLabel = src ? (isPostit(src) ? "Post-it" : flowLabel ? (FLOW_SHAPES[flowData(src)?.kind as FlowKind]?.label ?? "Gleiche Form") : "Gleiche Form") : "Gleiche Form";
  const picker = pick && (
    <div
      ref={pickRef}
      className="connect-pick"
      role="menu"
      aria-label="Was soll am Pfeilende entstehen?"
      style={{ left: Math.min(pick.x + 12, window.innerWidth - 380), top: Math.min(pick.y + 12, window.innerHeight - 200) }}
    >
      <button type="button" role="menuitem" className="pick-item same" onClick={() => create(pick, "same")} title="Gleiche Form wie am Anfang">
        <span className="pick-icon same-icon">=</span>
        <span className="pick-label">{sameLabel}</span>
      </button>
      <button type="button" role="menuitem" className="pick-item" onClick={() => create(pick, "postit")} title="Post-it">
        <span className="pick-icon">
          <span className="pick-postit" />
        </span>
        <span className="pick-label">Post-it</span>
      </button>
      {PICK_KINDS.map((k) => (
        <button key={k} type="button" role="menuitem" className="pick-item" onClick={() => create(pick, k)} title={FLOW_SHAPES[k].label} aria-label={FLOW_SHAPES[k].label}>
          <span className="pick-icon" dangerouslySetInnerHTML={{ __html: pickPreview(k) }} />
          <span className="pick-label">{PICK_LABEL[k] ?? FLOW_SHAPES[k].label}</span>
        </button>
      ))}
    </div>
  );

  return (
    <div className="connect-layer">
      {preview}
      {picker}
      {src &&
        !tooSmall &&
        SIDES.map((side) => (
          <button
            key={side}
            type="button"
            className={`connect-dot${mindmap ? " plus" : ""}`}
            style={{ left: pos[side].x, top: pos[side].y }}
            title={tip(side)}
            aria-label={`Verbinden nach ${SIDE_NAME[side]}`}
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              e.currentTarget.setPointerCapture(e.pointerId);
              const layer = e.currentTarget.parentElement!.getBoundingClientRect();
              const d: Drag = { side, sx: pos[side].x, sy: pos[side].y, x: e.clientX - layer.left, y: e.clientY - layer.top, moved: false, target: null, anchor: null };
              dragRef.current = d;
              setDrag(d);
            }}
            onPointerMove={(e) => {
              const d = dragRef.current;
              if (!d) return;
              const layer = e.currentTarget.parentElement!.getBoundingClientRect();
              const x = e.clientX - layer.left;
              const y = e.clientY - layer.top;
              const target = targetAt(e.clientX, e.clientY);
              const scene = viewportCoordsToSceneCoords({ clientX: e.clientX, clientY: e.clientY }, api.getAppState());
              const anchor = target ? nearestAnchor(target, scene, SNAP_PX / api.getAppState().zoom.value) : null;
              const next = { ...d, x, y, moved: d.moved || Math.hypot(x - d.sx, y - d.sy) > 8, target, anchor };
              dragRef.current = next;
              setDrag(next);
            }}
            onPointerUp={(e) => {
              const d = dragRef.current;
              dragRef.current = null;
              setDrag(null);
              if (d) finish(d, e.clientX, e.clientY);
            }}
            onPointerCancel={() => {
              dragRef.current = null;
              setDrag(null);
            }}
          >
            <span />
          </button>
        ))}
    </div>
  );
}
