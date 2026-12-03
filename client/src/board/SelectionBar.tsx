import { getCommonBounds } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { IconChild, IconDownload, IconExternal, IconOpen, IconPlus, IconSibling, IconTidy, IconTrash } from "../components/icons";
import { isArrow, recolor, updateLinear } from "../tools/connect";
import { addMindmapNode, relayoutSelectedMindmap } from "../tools/mindmap";
import { isPostit, POSTIT_COLORS, recolorPostits } from "../tools/postit";
import { isTableCell, tableCommand, tableIdOf, tableSelection } from "../tools/table";
import { cardData, type CardData } from "./insert";
import { canReact, myReactions, ReactionPicker } from "./Overlays";

type Mode = "postit" | "mindmap" | "file" | "link" | "video" | "embed" | "table" | "arrow" | "shape";

const STROKES = ["#232427", "#e03131", "#f08c00", "#2f9e44", "#1971c2", "#9c36b5"];
const FILLS = ["#ffffff", "#fff3bf", "#d3f9d8", "#d0ebff", "#ffe3e3", "#e5dbff"];
const PLAIN = new Set(["rectangle", "ellipse", "diamond", "text", "line", "freedraw"]);

interface Bar {
  mode: Mode;
  x: number;
  top: number;
  bottom: number;
  below: boolean;
  ids: string[];
  color: string | null;
  elementId: string;
}

function computeBar(api: ExcalidrawImperativeAPI): Bar | null {
  const s = api.getAppState();
  if (s.editingTextElement || s.selectedElementsAreBeingDragged || s.isResizing || s.isRotating || s.newElement || s.croppingElementId || s.openDialog || s.contextMenu || s.viewModeEnabled) return null;
  const selected = s.selectedElementIds;
  if (!Object.keys(selected).length) return null;
  const elements: ExcalidrawElement[] = api.getSceneElements().filter((el) => selected[el.id] && !(el.type === "text" && el.containerId));
  if (!elements.length) return null;

  let mode: Mode | null = null;
  if (elements.every(isTableCell) && new Set(elements.map(tableIdOf)).size === 1) mode = "table";
  else if (elements.every(isPostit)) mode = "postit";
  else if (elements.length === 1) {
    const tb = (elements[0]!.customData as { tb?: string } | undefined)?.tb;
    if (tb === "mindmap") mode = "mindmap";
    else if (tb === "file" || tb === "link" || tb === "video" || tb === "embed") mode = tb;
    else if (isArrow(elements[0])) mode = "arrow";
  }
  if (!mode && elements.every((el) => PLAIN.has(el.type) && !(el.customData as { tb?: string } | undefined)?.tb)) mode = "shape";
  if (!mode) return null;

  // Bei Tabellen über der ganzen Tabelle, nicht über der Zelle – sonst verdeckt die Leiste die Zeile darüber
  const boundsOf =
    mode === "table" ? api.getSceneElements().filter((el) => isTableCell(el) && tableIdOf(el) === tableIdOf(elements[0]!)) : elements;
  const [minX, minY, maxX, maxY] = getCommonBounds(boundsOf);
  const z = s.zoom.value;
  const top = (minY + s.scrollY) * z;
  const bottom = (maxY + s.scrollY) * z;
  const x = ((minX + maxX) / 2 + s.scrollX) * z;
  if (bottom < 0 || top > s.height || x < -40 || x > s.width + 40) return null;
  const filled = (el: ExcalidrawElement) => el.type === "rectangle" || el.type === "ellipse" || el.type === "diamond";
  const colors = new Set(elements.map((el) => (mode === "postit" || filled(el) ? el.backgroundColor : el.strokeColor)));
  return {
    mode,
    x: Math.max(160, Math.min(s.width - 160, x)),
    top,
    bottom,
    below: top < 130,
    ids: elements.map((el) => el.id),
    color: colors.size === 1 ? [...colors][0]! : null,
    elementId: elements[0]!.id,
  };
}

function BarButton({ onClick, title, children }: { onClick: () => void; title: string; children: ReactNode }) {
  return (
    <button type="button" className="bar-btn" title={title} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>
      {children}
    </button>
  );
}

/** Kontextleiste über der Auswahl: Post-it-Farben, Mindmap-Aktionen, Datei/Link öffnen. */
export function SelectionBar({
  api,
  onOpenCard,
  meId,
  onReact,
}: {
  api: ExcalidrawImperativeAPI | null;
  onOpenCard: (data: CardData, download?: boolean) => void;
  meId: string;
  onReact: (elementId: string, emoji: string) => void;
}) {
  const [bar, setBar] = useState<Bar | null>(null);
  const [picker, setPicker] = useState(false);
  const lastKey = useRef("");

  useEffect(() => {
    if (!api) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const next = computeBar(api);
      const key = next ? JSON.stringify(next) : "";
      if (key !== lastKey.current) {
        if (next?.elementId !== JSON.parse(lastKey.current || "null")?.elementId) setPicker(false);
        lastKey.current = key;
        setBar(next);
      }
    };
    const unsubscribe = api.onChange(() => {
      if (!frame) frame = requestAnimationFrame(update);
    });
    return () => {
      unsubscribe();
      cancelAnimationFrame(frame);
    };
  }, [api]);

  if (!api || !bar) return null;
  const element = api.getSceneElements().find((el) => el.id === bar.elementId);
  const reactable = bar.ids.length === 1 && !!element && canReact(element);
  const data = cardData(element);

  let content: ReactNode = null;
  if (bar.mode === "postit") {
    content = (
      <div className="bar-swatches" role="group" aria-label="Farbe">
        {POSTIT_COLORS.map((c) => (
          <button
            key={c.value}
            type="button"
            className={`bar-swatch${bar.color === c.value ? " active" : ""}`}
            style={{ background: c.value }}
            title={c.name}
            aria-label={`Farbe ${c.name}`}
            aria-pressed={bar.color === c.value}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => recolorPostits(api, bar.ids, c.value)}
          />
        ))}
      </div>
    );
  } else if (bar.mode === "arrow" || bar.mode === "shape") {
    const el = element;
    const fills = bar.mode === "shape" && el && (el.type === "rectangle" || el.type === "ellipse" || el.type === "diamond");
    const palette = fills ? FILLS : STROKES;
    const line = el as unknown as { points?: unknown[]; endArrowhead?: string | null; startArrowhead?: string | null; strokeStyle?: string };
    content = (
      <>
        {bar.mode === "arrow" && el && (
          <>
            <BarButton onClick={() => updateLinear(api, el.id, (line.points?.length ?? 2) > 2 ? "straight" : "curve")} title="Zwischen geschwungen und gerade wechseln">
              {(line.points?.length ?? 2) > 2 ? "Gerade" : "Bogen"}
            </BarButton>
            <BarButton onClick={() => updateLinear(api, el.id, "dashed")} title="Gestrichelt ein/aus">
              {line.strokeStyle === "dashed" ? "Durchgezogen" : "Gestrichelt"}
            </BarButton>
            <BarButton onClick={() => updateLinear(api, el.id, "both")} title="Pfeilspitze an beiden Enden ein/aus">
              {line.startArrowhead ? "→" : "↔"}
            </BarButton>
            <BarButton onClick={() => updateLinear(api, el.id, "head")} title="Pfeilspitze am Ende ein/aus">
              {line.endArrowhead ? "Ohne Spitze" : "Mit Spitze"}
            </BarButton>
            <span className="bar-sep" />
          </>
        )}
        <div className="bar-swatches" role="group" aria-label="Farbe">
          {palette.map((c) => (
            <button
              key={c}
              type="button"
              className={`bar-swatch${bar.color === c ? " active" : ""}`}
              style={{ background: c }}
              title="Farbe"
              aria-label={`Farbe ${c}`}
              aria-pressed={bar.color === c}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => recolor(api, bar.ids, c)}
            />
          ))}
        </div>
      </>
    );
  } else if (bar.mode === "mindmap") {
    content = (
      <>
        <BarButton onClick={() => addMindmapNode(api, "child")} title="Unterpunkt anlegen (Alt + →)">
          <IconChild size={18} /> Unterpunkt
        </BarButton>
        <BarButton onClick={() => addMindmapNode(api, "sibling")} title="Punkt auf gleicher Ebene anlegen (Alt + ↓)">
          <IconSibling size={18} /> Nachbar
        </BarButton>
        <span className="bar-sep" />
        <BarButton onClick={() => relayoutSelectedMindmap(api)} title="Mindmap automatisch neu anordnen">
          <IconTidy size={18} /> Ordnen
        </BarButton>
      </>
    );
  } else if (data?.tb === "file") {
    content = (
      <>
        <BarButton onClick={() => onOpenCard(data)} title="Datei öffnen (Doppelklick)">
          <IconOpen size={18} /> Öffnen
        </BarButton>
        <BarButton onClick={() => onOpenCard(data, true)} title="Datei herunterladen">
          <IconDownload size={18} /> Herunterladen
        </BarButton>
      </>
    );
  } else if (bar.mode === "table") {
    const sel = tableSelection(api);
    if (sel) {
      const one = !!sel.cell;
      content = (
        <>
          <BarButton onClick={() => tableCommand(api, sel, "addRow")} title={one ? "Zeile darunter einfügen" : "Zeile unten anhängen"}>
            <IconPlus size={17} /> Zeile
          </BarButton>
          <BarButton onClick={() => tableCommand(api, sel, "addCol")} title={one ? "Spalte rechts daneben einfügen" : "Spalte rechts anhängen"}>
            <IconPlus size={17} /> Spalte
          </BarButton>
          <span className="bar-sep" />
          <BarButton onClick={() => tableCommand(api, sel, "delRow")} title={one ? "Diese Zeile löschen" : "Letzte Zeile löschen"}>
            <IconTrash size={17} /> Zeile
          </BarButton>
          <BarButton onClick={() => tableCommand(api, sel, "delCol")} title={one ? "Diese Spalte löschen" : "Letzte Spalte löschen"}>
            <IconTrash size={17} /> Spalte
          </BarButton>
        </>
      );
    }
  } else if (data?.tb === "embed") {
    content = (
      <BarButton onClick={() => onOpenCard(data)} title={data.source}>
        <IconExternal size={18} /> In Power BI öffnen
      </BarButton>
    );
  } else if (data?.tb === "link" || data?.tb === "video") {
    content = (
      <BarButton onClick={() => onOpenCard(data)} title={data.url}>
        <IconExternal size={18} /> {data.tb === "video" ? "Im Browser öffnen" : "Link öffnen"}
      </BarButton>
    );
  }
  if (!content) return null;

  return (
    <div
      className={`selection-bar${bar.below ? " below" : ""}`}
      style={{ left: bar.x, top: bar.below ? bar.bottom + 14 : bar.top - 14 }}
      role="toolbar"
      aria-label="Auswahl"
    >
      {content}
      {reactable && (
        <>
          <span className="bar-sep" />
          <span className="bar-react">
            <BarButton onClick={() => setPicker((v) => !v)} title="Reagieren">
              <span className="bar-emoji" aria-hidden="true">
                ☺
              </span>
              Reagieren
            </BarButton>
            {picker && (
              <ReactionPicker
                className={bar.below ? "below" : "above"}
                mine={myReactions(element, meId)}
                onPick={(emoji) => onReact(bar.elementId, emoji)}
                onClose={() => setPicker(false)}
              />
            )}
          </span>
        </>
      )}
    </div>
  );
}
