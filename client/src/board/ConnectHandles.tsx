import { getCommonBounds, viewportCoordsToSceneCoords } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useRef, useState } from "react";

import { cloneShapeAt, connect, isConnectable } from "../tools/connect";
import { insertPostit, isPostit } from "../tools/postit";
import { useViewTick } from "./Overlays";

type Side = "top" | "right" | "bottom" | "left";
const SIDES: Side[] = ["top", "right", "bottom", "left"];
const DIR: Record<Side, [number, number]> = { top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0] };

interface Drag {
  side: Side;
  sx: number;
  sy: number;
  x: number;
  y: number;
  moved: boolean;
  target: ExcalidrawElement | null;
}

/**
 * Verbindungspunkte wie in Miro: Bei einem ausgewählten Post-it/einer Form erscheinen vier Punkte.
 * Ziehen auf ein anderes Element verbindet beide mit einem geschwungenen Pfeil, Ziehen ins Leere legt ein
 * neues Post-it (bzw. eine gleiche Form) an und verbindet es, ein Klick setzt es direkt daneben.
 */
export function ConnectHandles({ api }: { api: ExcalidrawImperativeAPI | null }) {
  useViewTick(api);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  if (!api) return null;
  const s = api.getAppState();
  if (s.viewModeEnabled || s.editingTextElement || s.selectedElementsAreBeingDragged || s.isResizing || s.isRotating || s.newElement || s.activeTool.type !== "selection") return null;
  const selected = api.getSceneElements().filter((el) => s.selectedElementIds[el.id] && !(el.type === "text" && el.containerId));
  const source = selected.length === 1 && isConnectable(selected[0]) ? selected[0]! : null;
  if (!source && !drag) return null;
  const src = source ?? null;
  const z = s.zoom.value;
  const toScreen = (x: number, y: number) => ({ x: (x + s.scrollX) * z, y: (y + s.scrollY) * z });

  const targetAt = (clientX: number, clientY: number): ExcalidrawElement | null => {
    const p = viewportCoordsToSceneCoords({ clientX, clientY }, api.getAppState());
    const els = api.getSceneElements();
    for (let i = els.length - 1; i >= 0; i--) {
      const el = els[i]!;
      if (!isConnectable(el) || el.id === src?.id) continue;
      if (p.x >= el.x && p.x <= el.x + el.width && p.y >= el.y && p.y <= el.y + el.height) return el;
    }
    return null;
  };

  const finish = (d: Drag, clientX: number, clientY: number) => {
    if (!src) return;
    const st = api.getAppState();
    if (d.target) {
      connect(api, src.id, d.target.id);
      api.updateScene({ appState: { selectedElementIds: { [d.target.id]: true }, selectedGroupIds: {} } as never });
      return;
    }
    // Ins Leere gezogen oder nur geklickt: neues Element daneben bzw. am Loslassen
    let at: { x: number; y: number };
    if (d.moved) at = viewportCoordsToSceneCoords({ clientX, clientY }, st);
    else {
      const [dx, dy] = DIR[d.side];
      const gap = 110;
      at = { x: src.x + src.width / 2 + dx * (src.width + gap), y: src.y + src.height / 2 + dy * (src.height + gap) };
    }
    const id = isPostit(src) ? insertPostit(api, src.backgroundColor, at) : cloneShapeAt(api, src, at);
    connect(api, src.id, id);
  };

  const [x1, y1, x2, y2] = src ? getCommonBounds([src]) : [0, 0, 0, 0];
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
  if (drag?.moved) {
    const [dx, dy] = DIR[drag.side];
    const reach = Math.max(40, Math.hypot(drag.x - drag.sx, drag.y - drag.sy) * 0.45);
    const c1 = { x: drag.sx + dx * reach, y: drag.sy + dy * reach };
    const t = drag.target ? getCommonBounds([drag.target]) : null;
    const tA = t ? toScreen(t[0], t[1]) : null;
    const tB = t ? toScreen(t[2], t[3]) : null;
    preview = (
      <svg className="connect-preview" aria-hidden="true">
        {tA && tB && <rect x={tA.x - 4} y={tA.y - 4} width={tB.x - tA.x + 8} height={tB.y - tA.y + 8} rx={8} />}
        <path d={`M${drag.sx},${drag.sy} Q${c1.x},${c1.y} ${drag.x},${drag.y}`} />
        <circle cx={drag.x} cy={drag.y} r={4} />
      </svg>
    );
  }

  return (
    <div className="connect-layer">
      {preview}
      {src &&
        !tooSmall &&
        SIDES.map((side) => (
          <button
            key={side}
            type="button"
            className="connect-dot"
            style={{ left: pos[side].x, top: pos[side].y }}
            title="Ziehen: verbinden oder neues Element anlegen. Klicken: neues Element daneben."
            aria-label={`Verbinden nach ${side === "top" ? "oben" : side === "right" ? "rechts" : side === "bottom" ? "unten" : "links"}`}
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              e.currentTarget.setPointerCapture(e.pointerId);
              const layer = e.currentTarget.parentElement!.getBoundingClientRect();
              const d: Drag = { side, sx: pos[side].x, sy: pos[side].y, x: e.clientX - layer.left, y: e.clientY - layer.top, moved: false, target: null };
              dragRef.current = d;
              setDrag(d);
            }}
            onPointerMove={(e) => {
              const d = dragRef.current;
              if (!d) return;
              const layer = e.currentTarget.parentElement!.getBoundingClientRect();
              const x = e.clientX - layer.left;
              const y = e.clientY - layer.top;
              const next = { ...d, x, y, moved: d.moved || Math.hypot(x - d.sx, y - d.sy) > 8, target: targetAt(e.clientX, e.clientY) };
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
