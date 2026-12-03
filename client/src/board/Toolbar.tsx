import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";

import {
  IconArrowTool,
  IconCursor,
  IconDiamond,
  IconEllipse,
  IconEraser,
  IconFrame,
  IconHand,
  IconHighlighter,
  IconLine,
  IconLink,
  IconMindmap,
  IconPaperclip,
  IconPen,
  IconPencilTip,
  IconRect,
  IconShapes,
  IconTable,
  IconText,
  IconValueStream,
  IconLean,
} from "../components/icons";
import { FLOW_ORDER, FLOW_SHAPES, flowPreview, type FlowKind } from "../tools/flow";
import { applyPen, loadPen, PEN_ORDER, PENS, restoreShapeDefaults, savePen, SIZE_LABELS, type PenSettings } from "../tools/pen";
import { lastPostitColor, POSTIT_COLORS } from "../tools/postit";
import { previewSvg } from "../tools/preview";
import { VSM_GROUPS, vsmPreview, type VsmKind } from "../tools/vsm";
import { LEAN_ITEMS, type LeanKind } from "../tools/lean";
export const POSTIT_DRAG_TYPE = "application/x-makaboard-postit";
export const FLOW_DRAG_TYPE = "application/x-makaboard-shape";
export const VSM_DRAG_TYPE = "application/x-makaboard-vsm";

type Tool = "selection" | "hand" | "text" | "rectangle" | "ellipse" | "diamond" | "arrow" | "line" | "freedraw" | "frame" | "eraser";
type Flyout = "postit" | "shapes" | "pen" | "vsm" | "lean" | null;

const PEN_ICON = { pen: IconPen, pencil: IconPencilTip, marker: IconHighlighter } as const;

// Vorschauen einmal erzeugen (aus denselben Bauplänen wie die Elemente auf dem Board)
const previews = new Map<string, string>();
function preview(key: string, make: () => readonly unknown[]): string {
  let svg = previews.get(key);
  if (!svg) {
    svg = previewSvg(make(), { pad: 4 });
    previews.set(key, svg);
  }
  return svg;
}

function Preview({ svg, className }: { svg: string; className: string }) {
  // Nur selbst erzeugtes SVG aus festen Bauplänen – keine Nutzereingaben
  return <span className={className} aria-hidden="true" dangerouslySetInnerHTML={{ __html: svg }} />;
}

const dragData = (type: string, value: string) => (e: DragEvent) => {
  e.dataTransfer.setData(type, value);
  e.dataTransfer.effectAllowed = "copy";
};

interface ToolbarProps {
  api: ExcalidrawImperativeAPI;
  onPostit: (color: string) => void;
  onFlow: (kind: FlowKind) => void;
  onMindmap: () => void;
  onFiles: (files: File[]) => void;
  onLink: () => void;
  onTable: () => void;
  onVsm: (kind: VsmKind | "template") => void;
  onLean: (kind: LeanKind) => void;
}

function ToolButton({ label, keyHint, active, onClick, children, expanded }: { label: string; keyHint?: string; active?: boolean; onClick: () => void; children: ReactNode; expanded?: boolean }) {
  return (
    <button
      type="button"
      className={`tool-btn${active ? " active" : ""}`}
      title={keyHint ? `${label} (${keyHint})` : label}
      aria-label={label}
      aria-pressed={active}
      aria-expanded={expanded}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/** Eine Werkzeugleiste links wie in Miro: Zeichenwerkzeuge und alles zum Einfügen an einem Ort. */
export function Toolbar({ api, onPostit, onFlow, onMindmap, onFiles, onLink, onTable, onVsm, onLean }: ToolbarProps) {
  const [tool, setTool] = useState<string>(api.getAppState().activeTool.type);
  const [flyout, setFlyout] = useState<Flyout>(null);
  const [color, setColor] = useState(lastPostitColor);
  const [shape, setShape] = useState<"rectangle" | "ellipse" | "diamond">("rectangle");
  const [pen, setPen] = useState<PenSettings>(loadPen);
  const ref = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const prevTool = useRef(tool);

  // Stift-Voreinstellung beim Wechsel zum Stift (auch per Taste P), danach Formen wieder normal
  useEffect(
    () =>
      api.onChange((_els, s) => {
        const t = s.activeTool.type;
        setTool(t);
        if (t === prevTool.current) return;
        if (t === "freedraw") applyPen(api, loadPen());
        else if (prevTool.current === "freedraw") restoreShapeDefaults(api);
        prevTool.current = t;
      }),
    [api],
  );

  const choosePen = (next: PenSettings) => {
    setPen(next);
    savePen(next);
    if (api.getAppState().activeTool.type !== "freedraw") api.setActiveTool({ type: "freedraw" });
    applyPen(api, next);
  };
  const PenIcon = PEN_ICON[pen.kind];

  useEffect(() => {
    if (!flyout) return;
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setFlyout(null);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setFlyout(null);
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", close, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [flyout]);

  const use = (t: Tool) => {
    setFlyout(null);
    api.setActiveTool({ type: t });
  };
  const run = (fn: () => void) => () => {
    setFlyout(null);
    api.setActiveTool({ type: "selection" });
    fn();
  };
  const ShapeIcon = shape === "ellipse" ? IconEllipse : shape === "diamond" ? IconDiamond : IconRect;

  return (
    <div className="toolbar" role="toolbar" aria-label="Werkzeuge" aria-orientation="vertical" ref={ref}>
      <ToolButton label="Auswählen" keyHint="V" active={tool === "selection"} onClick={() => use("selection")}>
        <IconCursor size={22} />
      </ToolButton>
      <ToolButton label="Verschieben" keyHint="H" active={tool === "hand"} onClick={() => use("hand")}>
        <IconHand size={22} />
      </ToolButton>
      <span className="tool-sep" />

      <div className="tool-slot">
        <button
          type="button"
          className={`tool-btn postit-tool${flyout === "postit" ? " open" : ""}`}
          title="Post-it – klicken oder aufs Board ziehen; lange Liste: Farbe wählen"
          aria-label="Post-it"
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData(POSTIT_DRAG_TYPE, color);
            e.dataTransfer.effectAllowed = "copy";
          }}
          onClick={run(() => onPostit(color))}
          onContextMenu={(e) => {
            e.preventDefault();
            setFlyout("postit");
          }}
        >
          <span className="tool-postit" style={{ background: color }} />
        </button>
        <button type="button" className="tool-more" aria-label="Post-it-Farbe wählen" onClick={() => setFlyout(flyout === "postit" ? null : "postit")} />
        {flyout === "postit" && (
          <div className="tool-flyout swatches" role="menu" aria-label="Post-it-Farbe">
            {POSTIT_COLORS.map((c) => (
              <button
                key={c.value}
                type="button"
                role="menuitem"
                className={`dock-swatch${c.value === color ? " active" : ""}`}
                style={{ background: c.value }}
                title={c.name}
                aria-label={`Post-it ${c.name}`}
                onClick={run(() => {
                  setColor(c.value);
                  onPostit(c.value);
                })}
              />
            ))}
          </div>
        )}
      </div>
      <ToolButton label="Text" keyHint="T" active={tool === "text"} onClick={() => use("text")}>
        <IconText size={22} />
      </ToolButton>
      <div className="tool-slot">
        <ToolButton label="Formen" keyHint="R / O / D" active={tool === "rectangle" || tool === "ellipse" || tool === "diamond"} onClick={() => use(shape)}>
          <ShapeIcon size={22} />
        </ToolButton>
        <button type="button" className="tool-more" aria-label="Form wählen" onClick={() => setFlyout(flyout === "shapes" ? null : "shapes")} />
        {flyout === "shapes" && (
          <div className="tool-flyout shape-palette" role="menu" aria-label="Formen">
            <div className="palette-title">Zeichnen</div>
            <div className="palette-row">
              {(
                [
                  ["rectangle", "Rechteck", IconRect],
                  ["ellipse", "Ellipse", IconEllipse],
                  ["diamond", "Raute", IconDiamond],
                ] as const
              ).map(([t, label, I]) => (
                <button
                  key={t}
                  type="button"
                  role="menuitem"
                  className="tool-btn"
                  title={`${label} – aufziehen`}
                  aria-label={label}
                  onClick={() => {
                    setShape(t);
                    use(t);
                  }}
                >
                  <I size={22} />
                </button>
              ))}
            </div>
            <div className="palette-title">Flussdiagramm</div>
            <div className="shape-grid">
              {FLOW_ORDER.map((kind) => (
                <button
                  key={kind}
                  type="button"
                  role="menuitem"
                  className="shape-item"
                  title={`${FLOW_SHAPES[kind].label} – klicken oder aufs Board ziehen`}
                  aria-label={FLOW_SHAPES[kind].label}
                  draggable
                  onDragStart={dragData(FLOW_DRAG_TYPE, kind)}
                  onClick={run(() => onFlow(kind))}
                >
                  <Preview className="shape-icon" svg={preview(`flow:${kind}`, () => flowPreview(kind))} />
                  <span className="shape-label">{FLOW_SHAPES[kind].label}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      <ToolButton label="Pfeil" keyHint="A" active={tool === "arrow"} onClick={() => use("arrow")}>
        <IconArrowTool size={22} />
      </ToolButton>
      <ToolButton label="Linie" keyHint="L" active={tool === "line"} onClick={() => use("line")}>
        <IconLine size={22} />
      </ToolButton>
      <div className="tool-slot">
        <ToolButton label={PENS[pen.kind].label} keyHint="P" active={tool === "freedraw"} onClick={() => use("freedraw")}>
          <span className="tool-pen">
            <PenIcon size={22} />
            <span className="tool-pen-color" style={{ background: pen.color }} />
          </span>
        </ToolButton>
        <button type="button" className="tool-more" aria-label="Stift wählen" onClick={() => setFlyout(flyout === "pen" ? null : "pen")} />
        {flyout === "pen" && (
          <div className="tool-flyout pen-palette" role="menu" aria-label="Stift">
            <div className="pen-kinds">
              {PEN_ORDER.map((k) => {
                const Icon = PEN_ICON[k];
                return (
                  <button
                    key={k}
                    type="button"
                    role="menuitemradio"
                    aria-checked={pen.kind === k}
                    className={`pen-kind${pen.kind === k ? " active" : ""}`}
                    onClick={() => choosePen({ kind: k, size: pen.size, color: pen.kind === k ? pen.color : PENS[k].colors[0]!.value })}
                  >
                    <Icon size={22} />
                    <span>{PENS[k].label}</span>
                  </button>
                );
              })}
            </div>
            <div className="pen-row" role="group" aria-label="Strichstärke">
              {([0, 1, 2] as const).map((i) => (
                <button
                  key={i}
                  type="button"
                  className={`pen-size${pen.size === i ? " active" : ""}`}
                  title={SIZE_LABELS[i]}
                  aria-label={`Strichstärke ${SIZE_LABELS[i]}`}
                  aria-pressed={pen.size === i}
                  onClick={() => choosePen({ ...pen, size: i })}
                >
                  <span style={{ width: 4 + i * 5, height: 4 + i * 5, background: pen.color, opacity: PENS[pen.kind].opacity / 100 }} />
                </button>
              ))}
            </div>
            <div className="pen-row" role="group" aria-label="Farbe">
              {PENS[pen.kind].colors.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  className={`pen-color${pen.color === c.value ? " active" : ""}`}
                  style={{ background: c.value }}
                  title={c.name}
                  aria-label={`${PENS[pen.kind].label} ${c.name}`}
                  aria-pressed={pen.color === c.value}
                  onClick={() => choosePen({ ...pen, color: c.value })}
                />
              ))}
            </div>
          </div>
        )}
      </div>
      <ToolButton label="Rahmen" keyHint="F" active={tool === "frame"} onClick={() => use("frame")}>
        <IconFrame size={22} />
      </ToolButton>
      <ToolButton label="Radierer" keyHint="E" active={tool === "eraser"} onClick={() => use("eraser")}>
        <IconEraser size={22} />
      </ToolButton>
      <span className="tool-sep" />

      <ToolButton label="Tabelle – Doppelklick bearbeitet eine Zelle, Tab springt weiter" onClick={run(onTable)}>
        <IconTable size={22} />
      </ToolButton>
      <ToolButton label="Mindmap aus Gliederung" onClick={run(onMindmap)}>
        <IconMindmap size={22} />
      </ToolButton>
      <div className="tool-slot">
        <ToolButton label="Wertstromanalyse" expanded={flyout === "vsm"} onClick={() => setFlyout(flyout === "vsm" ? null : "vsm")}>
          <IconValueStream size={22} />
        </ToolButton>
        {flyout === "vsm" && (
          <div className="tool-flyout vsm-palette" role="menu" aria-label="Wertstrom-Symbole">
            <button type="button" role="menuitem" className="vsm-template" onClick={run(() => onVsm("template"))}>
              Gerüst Ist-Wertstrom einfügen
            </button>
            {VSM_GROUPS.map((g) => (
              <div key={g.title} className="vsm-group">
                <div className="vsm-group-title">{g.title}</div>
                {g.items.map((item) => (
                  <button
                    key={item.kind}
                    type="button"
                    role="menuitem"
                    className="vsm-item"
                    title={`${item.label} – klicken oder aufs Board ziehen`}
                    draggable
                    onDragStart={dragData(VSM_DRAG_TYPE, item.kind)}
                    onClick={run(() => onVsm(item.kind))}
                  >
                    <Preview className="vsm-icon" svg={preview(`vsm:${item.kind}`, () => vsmPreview(item.kind))} />
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="tool-slot">
        <ToolButton label="Lean-Werkzeuge" expanded={flyout === "lean"} onClick={() => setFlyout(flyout === "lean" ? null : "lean")}>
          <IconLean size={22} />
        </ToolButton>
        {flyout === "lean" && (
          <div className="tool-flyout lean-palette" role="menu" aria-label="Lean-Werkzeuge">
            <div className="vsm-group-title">Vorlagen</div>
            {LEAN_ITEMS.filter((i) => i.hint !== "einzeln").map((item) => (
              <button key={item.kind} type="button" role="menuitem" className="lean-item" onClick={run(() => onLean(item.kind))}>
                <span className="lean-label">{item.label}</span>
                <span className="lean-hint">{item.hint}</span>
              </button>
            ))}
            <div className="vsm-group-title">Einzeln</div>
            {LEAN_ITEMS.filter((i) => i.hint === "einzeln").map((item) => (
              <button key={item.kind} type="button" role="menuitem" className="lean-item" onClick={run(() => onLean(item.kind))}>
                <span className="lean-label">{item.label}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      <ToolButton label="Datei hochladen (PDF, Word, Excel, Bilder …)" onClick={run(() => fileInput.current?.click())}>
        <IconPaperclip size={22} />
      </ToolButton>
      <ToolButton label="Link, Video oder Power BI" onClick={run(onLink)}>
        <IconLink size={22} />
      </ToolButton>
      <input
        ref={fileInput}
        type="file"
        multiple
        hidden
        data-testid="file-input"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length) onFiles(files);
        }}
      />
    </div>
  );
}
