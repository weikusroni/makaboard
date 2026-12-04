import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useState } from "react";

import { tableCommand, tableLines, tableSelection } from "../tools/table";
import { useViewTick } from "./Overlays";

type Hover = { kind: "row" | "col"; at: number } | null;

/**
 * „+“-Griffe an einer ausgewählten Tabelle (wie Miro): links an jeder Zeilengrenze, unter der Tabelle an jeder Spaltengrenze
 * (oben liegen Kontextleiste und Drehgriff, an den Ecken die Größengriffe – daher mit Abstand).
 * Ein Klick fügt genau dort eine Zeile bzw. Spalte ein. Beim Überfahren zeigt eine Linie, wo sie entsteht.
 */
export function TableHandles({ api }: { api: ExcalidrawImperativeAPI | null }) {
  useViewTick(api);
  const [hover, setHover] = useState<Hover>(null);
  if (!api) return null;
  const s = api.getAppState();
  if (s.viewModeEnabled || s.editingTextElement || s.selectedElementsAreBeingDragged || s.isResizing || s.activeTool.type !== "selection") return null;
  const sel = tableSelection(api);
  if (!sel) return null;
  const lines = tableLines(api.getSceneElements(), sel.tableId);
  if (!lines) return null;
  const z = s.zoom.value;
  const sx = (x: number) => (x + s.scrollX) * z;
  const sy = (y: number) => (y + s.scrollY) * z;
  if ((lines.right - lines.left) * z < 120) return null; // zu klein zum sinnvollen Treffen

  const left = sx(lines.left);
  const top = sy(lines.top);
  const width = (lines.right - lines.left) * z;
  const height = (lines.bottom - lines.top) * z;
  const insert = (kind: "row" | "col", at: number) => {
    setHover(null);
    tableCommand(api, sel, kind === "row" ? "addRow" : "addCol", at);
  };

  return (
    <div className="table-handles">
      {hover && (
        <div
          className="table-guide"
          style={
            hover.kind === "row"
              ? { left, top: sy(lines.rowY[hover.at]!) - 1.5, width, height: 3 }
              : { left: sx(lines.colX[hover.at]!) - 1.5, top, width: 3, height }
          }
        />
      )}
      {lines.rowY.map((y, i) =>
        i === 0 ? null : (
          <button
            key={`r${i}`}
            type="button"
            className="table-plus"
            style={{ left: left - 26, top: sy(y) }}
            aria-label={i === lines.rowY.length - 1 ? "Zeile unten anhängen" : `Zeile einfügen zwischen Zeile ${i} und ${i + 1}`}
            title="Zeile einfügen"
            onPointerEnter={() => setHover({ kind: "row", at: i })}
            onPointerLeave={() => setHover(null)}
            onClick={() => insert("row", i)}
          >
            <span aria-hidden>+</span>
          </button>
        ),
      )}
      {lines.colX.map((x, i) => (
        <button
          key={`c${i}`}
          type="button"
          className="table-plus"
          style={{ left: sx(x), top: top + height + 26 }}
          aria-label={i === 0 ? "Spalte links einfügen" : i === lines.colX.length - 1 ? "Spalte rechts anhängen" : `Spalte einfügen zwischen Spalte ${i} und ${i + 1}`}
          title="Spalte einfügen"
          onPointerEnter={() => setHover({ kind: "col", at: i })}
          onPointerLeave={() => setHover(null)}
          onClick={() => insert("col", i)}
        >
          <span aria-hidden>+</span>
        </button>
      ))}
    </div>
  );
}
