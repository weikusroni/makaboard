import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useEffect, useRef, useState, type ReactNode } from "react";

import {
  IconArrowTool,
  IconCursor,
  IconDiamond,
  IconEllipse,
  IconEraser,
  IconFrame,
  IconHand,
  IconLine,
  IconLink,
  IconMindmap,
  IconPaperclip,
  IconPen,
  IconRect,
  IconShapes,
  IconTable,
  IconText,
  IconValueStream,
} from "../components/icons";
import { lastPostitColor, POSTIT_COLORS } from "../tools/postit";
import { VSM_GROUPS, type VsmKind } from "../tools/vsm";
export const POSTIT_DRAG_TYPE = "application/x-makaboard-postit";

type Tool = "selection" | "hand" | "text" | "rectangle" | "ellipse" | "diamond" | "arrow" | "line" | "freedraw" | "frame" | "eraser";
type Flyout = "postit" | "shapes" | "vsm" | null;

interface ToolbarProps {
  api: ExcalidrawImperativeAPI;
  onPostit: (color: string) => void;
  onMindmap: () => void;
  onFiles: (files: File[]) => void;
  onLink: () => void;
  onTable: () => void;
  onVsm: (kind: VsmKind | "template") => void;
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
export function Toolbar({ api, onPostit, onMindmap, onFiles, onLink, onTable, onVsm }: ToolbarProps) {
  const [tool, setTool] = useState<string>(api.getAppState().activeTool.type);
  const [flyout, setFlyout] = useState<Flyout>(null);
  const [color, setColor] = useState(lastPostitColor);
  const [shape, setShape] = useState<"rectangle" | "ellipse" | "diamond">("rectangle");
  const ref = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => api.onChange((_els, s) => setTool(s.activeTool.type)), [api]);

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
          <div className="tool-flyout row" role="menu" aria-label="Formen">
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
                title={label}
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
        )}
      </div>
      <ToolButton label="Pfeil" keyHint="A" active={tool === "arrow"} onClick={() => use("arrow")}>
        <IconArrowTool size={22} />
      </ToolButton>
      <ToolButton label="Linie" keyHint="L" active={tool === "line"} onClick={() => use("line")}>
        <IconLine size={22} />
      </ToolButton>
      <ToolButton label="Stift" keyHint="P" active={tool === "freedraw"} onClick={() => use("freedraw")}>
        <IconPen size={22} />
      </ToolButton>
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
                  <button key={item.kind} type="button" role="menuitem" onClick={run(() => onVsm(item.kind))}>
                    {item.label}
                  </button>
                ))}
              </div>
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
