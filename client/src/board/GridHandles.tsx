import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useState } from "react";

import { insertBand, removeBand, selectedGrid } from "../tools/grid";
import { focusBoard } from "./focus";
import { useViewTick } from "./Overlays";

type Hover = { kind: "add" | "del"; axis: "x" | "y"; at: number; size?: number } | null;

/** Klick auf einen Griff nimmt dem Board nicht den Fokus – Strg+Z und andere Kürzel wirken weiter. */
const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault();

/**
 * Griffe an einem ausgewählten Raster-Rahmen (Prozessmapping, Makigami, OSI …):
 * über den Spalten „+“ an jeder Grenze (einfügen) und „−“ über jeder Spalte (entfernen),
 * links an den Bahnen ebenso. Beim Überfahren zeigt eine Linie bzw. Fläche, was passiert.
 */
export function GridHandles({ api }: { api: ExcalidrawImperativeAPI | null }) {
  useViewTick(api);
  const [hover, setHover] = useState<Hover>(null);
  if (!api) return null;
  const s = api.getAppState();
  if (s.viewModeEnabled || s.editingTextElement || s.selectedElementsAreBeingDragged || s.isResizing || s.activeTool.type !== "selection") return null;
  const info = selectedGrid(api);
  if (!info || (!info.canCols && !info.canLanes)) return null;
  const z = s.zoom.value;
  const sx = (x: number) => (x + s.scrollX) * z;
  const sy = (y: number) => (y + s.scrollY) * z;
  const frameId = info.frame.id;
  const run = (fn: () => void) => () => {
    setHover(null);
    fn();
    focusBoard();
  };

  const colGap = info.cols.length ? Math.min(...info.cols.map((c) => c.size)) * z : 0;
  const laneGap = info.lanes.length ? Math.min(...info.lanes.map((l) => l.size)) * z : 0;
  // „+“ und „−“ wechseln sich ab: Platz je Griff = halbe Spalten-/Bahnbreite
  const colSize = Math.max(12, Math.min(28, colGap / 2 - 4));
  const laneSize = Math.max(12, Math.min(28, laneGap / 2 - 4));
  const showCols = info.canCols && colGap / 2 >= 14;
  const showLanes = info.canLanes && laneGap / 2 >= 14;
  if (!showCols && !showLanes) return null;

  const top = sy(info.colTop);
  const left = sx(info.laneLeft);
  const gridTop = info.lanes.length ? Math.min(top, sy(info.lanes[0]!.start)) : top;
  const gridBottom = sy(info.bottom);
  const gridLeft = left;
  const gridRight = sx(info.right);

  const colBounds = info.cols.map((c) => c.start).concat(info.cols.length ? [info.cols[info.cols.length - 1]!.start + info.cols[info.cols.length - 1]!.size] : []);
  const laneBounds = info.lanes.map((l) => l.start).concat(info.lanes.length ? [info.lanes[info.lanes.length - 1]!.start + info.lanes[info.lanes.length - 1]!.size] : []);

  const guide =
    hover &&
    (hover.kind === "add" ? (
      <div
        className="table-guide"
        style={hover.axis === "x" ? { left: sx(hover.at) - 1.5, top: gridTop, width: 3, height: gridBottom - gridTop } : { left: gridLeft, top: sy(hover.at) - 1.5, width: gridRight - gridLeft, height: 3 }}
      />
    ) : (
      <div
        className="grid-doomed"
        style={
          hover.axis === "x"
            ? { left: sx(hover.at), top: gridTop, width: (hover.size ?? 0) * z, height: gridBottom - gridTop }
            : { left: gridLeft, top: sy(hover.at), width: gridRight - gridLeft, height: (hover.size ?? 0) * z }
        }
      />
    ));

  return (
    <div className="table-handles grid-handles">
      {guide}
      {showCols &&
        colBounds.map((x, i) => (
          <button
            key={`ca${i}`}
            type="button"
            onPointerDown={keepFocus}
            className="table-plus"
            style={{ left: sx(x), top: top - 18, width: colSize, height: colSize, margin: -colSize / 2 }}
            aria-label={i === 0 ? "Spalte am Anfang einfügen" : i === colBounds.length - 1 ? "Spalte am Ende anhängen" : `Spalte einfügen zwischen Spalte ${i} und ${i + 1}`}
            title="Spalte einfügen – alles rechts davon rückt nach"
            onPointerEnter={() => setHover({ kind: "add", axis: "x", at: x })}
            onPointerLeave={() => setHover(null)}
            onClick={run(() => insertBand(api, frameId, "x", i))}
          >
            <span aria-hidden>+</span>
          </button>
        ))}
      {showCols &&
        info.cols.length > 1 &&
        info.cols.map((c, i) => (
          <button
            key={`cd${i}`}
            type="button"
            onPointerDown={keepFocus}
            className="table-plus grid-minus"
            style={{ left: sx(c.start + c.size / 2), top: top - 18, width: colSize, height: colSize, margin: -colSize / 2 }}
            aria-label={`Spalte ${i + 1} entfernen`}
            title="Spalte entfernen – mit ihrem Inhalt (Rückgängig holt sie zurück)"
            onPointerEnter={() => setHover({ kind: "del", axis: "x", at: c.start, size: c.size })}
            onPointerLeave={() => setHover(null)}
            onClick={run(() => removeBand(api, frameId, "x", i))}
          >
            <span aria-hidden>−</span>
          </button>
        ))}
      {showLanes &&
        laneBounds.map((y, i) => (
          <button
            key={`la${i}`}
            type="button"
            onPointerDown={keepFocus}
            className="table-plus"
            style={{ left: left - 18, top: sy(y), width: laneSize, height: laneSize, margin: -laneSize / 2 }}
            aria-label={i === 0 ? "Bahn oben einfügen" : i === laneBounds.length - 1 ? "Bahn unten anhängen" : `Bahn einfügen zwischen Bahn ${i} und ${i + 1}`}
            title="Bahn einfügen – alles darunter rückt nach"
            onPointerEnter={() => setHover({ kind: "add", axis: "y", at: y })}
            onPointerLeave={() => setHover(null)}
            onClick={run(() => insertBand(api, frameId, "y", i))}
          >
            <span aria-hidden>+</span>
          </button>
        ))}
      {showLanes &&
        info.lanes.length > 1 &&
        info.lanes.map((l, i) => (
          <button
            key={`ld${i}`}
            type="button"
            onPointerDown={keepFocus}
            className="table-plus grid-minus"
            style={{ left: left - 18, top: sy(l.start + l.size / 2), width: laneSize, height: laneSize, margin: -laneSize / 2 }}
            aria-label={`Bahn ${i + 1} entfernen`}
            title="Bahn entfernen – mit ihrem Inhalt (Rückgängig holt sie zurück)"
            onPointerEnter={() => setHover({ kind: "del", axis: "y", at: l.start, size: l.size })}
            onPointerLeave={() => setHover(null)}
            onClick={run(() => removeBand(api, frameId, "y", i))}
          >
            <span aria-hidden>−</span>
          </button>
        ))}
    </div>
  );
}
