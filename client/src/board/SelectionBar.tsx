import { CaptureUpdateAction, getCommonBounds, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { IconChild, IconDownload, IconExternal, IconHighlighter, IconMarker, IconOpen, IconPencilTip, IconPlus, IconSibling, IconTidy, IconTrash } from "../components/icons";
import { isArrow, isStraight, recolor, updateLinear } from "../tools/connect";
import { flowData, flowFill, recolorFlow, selectedFlowLabel } from "../tools/flow";
import { addMindmapNode, relayoutSelectedMindmap } from "../tools/mindmap";
import { PEN_ORDER, penOf, PENS, restyleStrokes, SIZE_LABELS } from "../tools/pen";
import { isPostit, POSTIT_COLORS, recolorPostits } from "../tools/postit";
import { isTableCell, tableCommand, tableIdOf, tableSelection } from "../tools/table";
import { isHighlight } from "../tools/textstyle";
import { cardData, type CardData } from "./insert";
import { canReact, myReactions, ReactionPicker } from "./Overlays";
import { TextControls } from "./TextControls";

type Mode = "postit" | "mindmap" | "file" | "link" | "video" | "embed" | "table" | "arrow" | "shape" | "flow" | "frame" | "text" | "pen";

const STROKES = ["#232427", "#e03131", "#f08c00", "#2f9e44", "#1971c2", "#9c36b5"];
const FILLS = ["#ffffff", "#fff3bf", "#d3f9d8", "#d0ebff", "#ffe3e3", "#e5dbff"];
/** Rahmen: „Ohne“ plus helle Flächen, auf denen Post-its gut lesbar bleiben */
export const FRAME_FILLS = [
  { value: "transparent", name: "Ohne" },
  { value: "#ffffff", name: "Weiß" },
  { value: "#f1f3f5", name: "Grau" },
  { value: "#fff9db", name: "Gelb" },
  { value: "#ebfbee", name: "Grün" },
  { value: "#e7f5ff", name: "Blau" },
  { value: "#fff0f6", name: "Rosa" },
  { value: "#f3f0ff", name: "Lila" },
];
const PLAIN = new Set(["rectangle", "ellipse", "diamond", "text", "line", "freedraw"]);
/** Abstand der Leiste zur Auswahl (Verbindungspunkt: 16 px Abstand + 12 px Radius) */
const GAP = 34;
const PEN_ICONS = { pen: IconMarker, pencil: IconPencilTip, marker: IconHighlighter } as const;

interface Bar {
  mode: Mode;
  x: number;
  top: number;
  bottom: number;
  below: boolean;
  ids: string[];
  color: string | null;
  elementId: string;
  /** Versionen der Auswahl samt Beschriftungen – damit die Leiste Änderungen (z. B. Schriftgröße) zeigt */
  ver: string;
}

function computeBar(api: ExcalidrawImperativeAPI): Bar | null {
  const s = api.getAppState();
  if (s.editingTextElement || s.selectedElementsAreBeingDragged || s.isResizing || s.isRotating || s.newElement || s.croppingElementId || s.openDialog || s.contextMenu || s.viewModeEnabled) return null;
  const selected = s.selectedElementIds;
  if (!Object.keys(selected).length) return null;
  const elements: ExcalidrawElement[] = api.getSceneElements().filter((el) => selected[el.id] && !(el.type === "text" && el.containerId));
  if (!elements.length) return null;

  const all = api.getSceneElements();
  const tbOf = (el: ExcalidrawElement) => (el.customData as { tb?: string } | undefined)?.tb;
  let mode: Mode | null = null;
  if (elements.every(isTableCell) && new Set(elements.map(tableIdOf)).size === 1) mode = "table";
  else if (elements.every(isPostit)) mode = "postit";
  else if (selectedFlowLabel(elements, all)) mode = "flow";
  else if (elements.length === 1) {
    const tb = tbOf(elements[0]!);
    if (tb === "mindmap") mode = "mindmap";
    else if (tb === "file" || tb === "link" || tb === "video" || tb === "embed") mode = tb;
    else if (isArrow(elements[0])) mode = "arrow";
  }
  if (!mode && elements.every((el) => el.type === "frame")) mode = "frame";
  else if (!mode && elements.every((el) => el.type === "freedraw")) mode = "pen";
  else if (!mode && elements.every((el) => (el.type === "text" && !tbOf(el)) || isHighlight(el))) mode = "text";
  if (!mode && elements.every((el) => PLAIN.has(el.type) && !tbOf(el))) mode = "shape";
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
  const filled = (el: ExcalidrawElement) => el.type === "rectangle" || el.type === "ellipse" || el.type === "diamond" || el.type === "frame";
  const colors = new Set(
    mode === "flow"
      ? [flowFill(all, elements[0]!.groupIds[0] ?? "")]
      : elements.map((el) => (mode === "postit" || filled(el) ? el.backgroundColor : el.strokeColor)),
  );
  const byId = new Map(all.map((el) => [el.id, el]));
  const ver = elements
    .map((el) => {
      const text = el.boundElements?.find((b) => b.type === "text");
      return `${el.version}.${text ? (byId.get(text.id)?.version ?? 0) : 0}`;
    })
    .join(",");
  return {
    mode,
    x,
    top,
    bottom,
    below: top < 150,
    ids: elements.map((el) => el.id),
    color: colors.size === 1 ? [...colors][0]! : null,
    elementId: elements[0]!.id,
    ver,
  };
}

function recolorFrames(api: ExcalidrawImperativeAPI, ids: readonly string[], color: string) {
  const set = new Set(ids);
  const elements = api.getSceneElementsIncludingDeleted().map((el) => (set.has(el.id) && el.type === "frame" ? newElementWith(el, { backgroundColor: color }) : el));
  api.updateScene({ elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
}

function Swatches({ colors, active, onPick, label }: { colors: readonly { value: string; name: string }[]; active: string | null; onPick: (c: string) => void; label: string }) {
  return (
    <div className="bar-swatches" role="group" aria-label={label}>
      {colors.map((c) => (
        <button
          key={c.value}
          type="button"
          className={`bar-swatch${active === c.value ? " active" : ""}${c.value === "transparent" ? " none" : ""}`}
          style={c.value === "transparent" ? undefined : { background: c.value }}
          title={c.name}
          aria-label={`${label} ${c.name}`}
          aria-pressed={active === c.value}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onPick(c.value)}
        />
      ))}
    </div>
  );
}

const named = (colors: string[]) => colors.map((c) => ({ value: c, name: c }));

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
  const barRef = useRef<HTMLDivElement>(null);

  // Breite messen und im sichtbaren Bereich halten (links steht die Werkzeugleiste)
  useLayoutEffect(() => {
    const el = barRef.current;
    if (!el || !bar || !api) return;
    const w = el.offsetWidth;
    const view = api.getAppState().width;
    const min = 84 + w / 2;
    const max = view - 12 - w / 2;
    el.style.left = `${Math.round(max < min ? view / 2 : Math.max(min, Math.min(max, bar.x)))}px`;
  });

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
  const reactable = bar.ids.length === 1 && !!element && canReact(element) && !flowData(element);
  const data = cardData(element);

  let content: ReactNode = null;
  const withText = (node: ReactNode, opts: { highlight?: boolean } = {}) => (
    <>
      {node}
      <TextControls key={bar.elementId} api={api} ids={bar.ids} highlight={opts.highlight ?? false} />
    </>
  );
  if (bar.mode === "postit") {
    content = withText(
      <>
        <Swatches label="Farbe" colors={POSTIT_COLORS} active={bar.color} onPick={(c) => recolorPostits(api, bar.ids, c)} />
        <span className="bar-sep" />
      </>,
    );
  } else if (bar.mode === "frame") {
    content = <Swatches label="Rahmenfarbe" colors={FRAME_FILLS} active={bar.color} onPick={(c) => recolorFrames(api, bar.ids, c)} />;
  } else if (bar.mode === "flow") {
    const groups = new Set(bar.ids.map((id) => api.getSceneElements().find((el) => el.id === id)?.groupIds[0] ?? "").filter(Boolean));
    content = withText(
      <>
        <Swatches label="Füllung" colors={named(FILLS)} active={bar.color} onPick={(c) => recolorFlow(api, groups, c)} />
        <span className="bar-sep" />
      </>,
    );
  } else if (bar.mode === "text") {
    content = <TextControls key={bar.elementId} api={api} ids={bar.ids} highlight />;
  } else if (bar.mode === "pen") {
    const strokes = api.getSceneElements().filter((el) => bar.ids.includes(el.id));
    const pens = strokes.map(penOf);
    const kind = pens.every((p) => p.kind === pens[0]!.kind) ? pens[0]!.kind : null;
    const size = pens.every((p) => p.size === pens[0]!.size) ? pens[0]!.size : null;
    content = (
      <>
        <div className="bar-pens" role="group" aria-label="Stift">
          {PEN_ORDER.map((k) => {
            const Icon = PEN_ICONS[k];
            return (
              <button
                key={k}
                type="button"
                className={`bar-btn bar-icon${kind === k ? " on" : ""}`}
                title={PENS[k].label}
                aria-label={PENS[k].label}
                aria-pressed={kind === k}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => restyleStrokes(api, bar.ids, { kind: k })}
              >
                <Icon size={18} />
              </button>
            );
          })}
        </div>
        <span className="bar-sep" />
        <div className="bar-sizes" role="group" aria-label="Strichstärke">
          {([0, 1, 2] as const).map((i) => (
            <button
              key={i}
              type="button"
              className={`bar-btn bar-icon${size === i ? " on" : ""}`}
              title={SIZE_LABELS[i]}
              aria-label={`Strichstärke ${SIZE_LABELS[i]}`}
              aria-pressed={size === i}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => restyleStrokes(api, bar.ids, { size: i })}
            >
              <span className="size-dot" style={{ width: 4 + i * 4, height: 4 + i * 4 }} />
            </button>
          ))}
        </div>
        <span className="bar-sep" />
        <Swatches label="Farbe" colors={PENS[kind ?? "pen"].colors} active={bar.color} onPick={(c) => restyleStrokes(api, bar.ids, { color: c })} />
      </>
    );
  } else if (bar.mode === "arrow" || bar.mode === "shape") {
    const el = element;
    const fills = bar.mode === "shape" && el && (el.type === "rectangle" || el.type === "ellipse" || el.type === "diamond");
    const palette = fills ? FILLS : STROKES;
    const line = el as unknown as { points?: unknown[]; endArrowhead?: string | null; startArrowhead?: string | null; strokeStyle?: string };
    const straight = el ? isStraight(el) : true;
    content = withText(
      <>
        {bar.mode === "arrow" && el && (
          <>
            <BarButton onClick={() => updateLinear(api, el.id, straight ? "curve" : "straight")} title="Zwischen geschwungen und gerade wechseln">
              {straight ? "Bogen" : "Gerade"}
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
        <Swatches label="Farbe" colors={named(palette)} active={bar.color} onPick={(c) => recolor(api, bar.ids, c)} />
        <span className="bar-sep" />
      </>,
      { highlight: bar.mode === "shape" },
    );
  } else if (bar.mode === "mindmap") {
    content = withText(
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
        <span className="bar-sep" />
      </>,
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
      ref={barRef}
      className={`selection-bar${bar.below ? " below" : ""}`}
      // Abstand so groß, dass die Verbindungspunkte über/unter der Auswahl frei bleiben
      style={{ left: bar.x, top: bar.below ? bar.bottom + GAP : bar.top - GAP }}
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
