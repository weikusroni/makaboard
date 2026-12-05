import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useEffect, useLayoutEffect, useRef, useState, type DragEvent, type ReactNode } from "react";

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
  IconLaser,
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
import { cleanKuerzel, initialsOf, loadStampPrefs, saveStampPrefs, stampAuthor, stampText, type StampPrefs } from "../tools/stamp";
import { previewSvg } from "../tools/preview";
import { VSM_GROUPS, VSM_TEMPLATES, vsmPreview, vsmTemplatePreview, type VsmKind, type VsmSize } from "../tools/vsm";
import { LEAN_ITEMS, leanPreview, type LeanKind } from "../tools/lean";
import { focusBoard } from "./focus";
export const POSTIT_DRAG_TYPE = "application/x-makaboard-postit";
export const FLOW_DRAG_TYPE = "application/x-makaboard-shape";
export const VSM_DRAG_TYPE = "application/x-makaboard-vsm";

type Tool = "selection" | "hand" | "text" | "rectangle" | "ellipse" | "diamond" | "arrow" | "line" | "freedraw" | "frame" | "eraser" | "laser";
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
  onVsm: (kind: VsmKind | { template: VsmSize }) => void;
  onLean: (kind: LeanKind) => void;
}

function ToolButton({
  label,
  keyHint,
  active,
  onClick,
  children,
  expanded,
  menu,
  className,
}: {
  label: string;
  keyHint?: string;
  active?: boolean;
  onClick: () => void;
  children: ReactNode;
  expanded?: boolean;
  /** öffnet eine Auswahl (kleines Dreieck als Hinweis, der ganze Knopf ist die Klickfläche) */
  menu?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={`tool-btn${active ? " active" : ""}${menu || expanded !== undefined ? " has-menu" : ""}${expanded ? " open" : ""}${className ? ` ${className}` : ""}`}
      title={keyHint ? `${label} (${keyHint})` : label}
      aria-label={label}
      aria-pressed={active}
      aria-expanded={expanded}
      aria-haspopup={menu || expanded !== undefined ? "menu" : undefined}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/**
 * Vermerk auf neuen Post-its: Datum und/oder Kürzel. Gilt nur beim Anlegen – nachträglich lässt sich nichts
 * einschalten, damit anonym angelegte Post-its anonym bleiben.
 */
function StampToggles({ prefs, onChange }: { prefs: StampPrefs; onChange: (p: StampPrefs) => void }) {
  const auto = initialsOf(stampAuthor());
  const preview = stampText(prefs, stampAuthor());
  const chip = (on: boolean, label: string, toggle: () => void) => (
    <button type="button" role="menuitemcheckbox" aria-checked={on} className={`stamp-chip${on ? " on" : ""}`} onClick={toggle}>
      <span className="stamp-check" aria-hidden="true" />
      {label}
    </button>
  );
  return (
    <div className="postit-stamp" role="group" aria-label="Vermerk auf neuen Post-its">
      <div className="palette-title">Auf neuen Post-its vermerken</div>
      <div className="stamp-row">
        {chip(prefs.date, "Datum", () => onChange({ ...prefs, date: !prefs.date }))}
        {chip(prefs.initials, "Kürzel", () => onChange({ ...prefs, initials: !prefs.initials }))}
        <input
          className="stamp-kuerzel"
          value={prefs.kuerzel}
          placeholder={auto || "MW"}
          maxLength={4}
          aria-label="Eigenes Kürzel (leer = aus dem Namen)"
          title="Eigenes Kürzel – leer lassen für die Anfangsbuchstaben des Namens"
          disabled={!prefs.initials}
          onChange={(e) => onChange({ ...prefs, kuerzel: cleanKuerzel(e.target.value) })}
        />
      </div>
      <div className="stamp-preview" aria-live="polite">
        {preview ? <span className="stamp-sample">{preview}</span> : "Ohne Vermerk – Post-its bleiben anonym"}
      </div>
      <p className="palette-hint">Gilt nur beim Anlegen. Später lässt sich nichts nachtragen.</p>
    </div>
  );
}

/** Eine Werkzeugleiste links wie in Miro: Zeichenwerkzeuge und alles zum Einfügen an einem Ort. */
export function Toolbar({ api, onPostit, onFlow, onMindmap, onFiles, onLink, onTable, onVsm, onLean }: ToolbarProps) {
  const [tool, setTool] = useState<string>(api.getAppState().activeTool.type);
  const [flyout, setFlyout] = useState<Flyout>(null);
  const [color, setColor] = useState(lastPostitColor);
  const [shape, setShape] = useState<"rectangle" | "ellipse" | "diamond">("rectangle");
  const [pen, setPen] = useState<PenSettings>(loadPen);
  const [stamp, setStamp] = useState<StampPrefs>(loadStampPrefs);
  const updateStamp = (next: StampPrefs) => {
    setStamp(next);
    saveStampPrefs(next);
  };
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

  // Auswahl-Menüs im Fenster halten: zu tief → nach oben schieben, zu hoch → scrollbar
  useLayoutEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>(".tool-flyout");
    if (!el) return;
    el.style.removeProperty("translate");
    el.style.removeProperty("max-height");
    const margin = 12;
    // ohne Transform messen: die Einblend-Animation skaliert das Menü in diesem Moment noch
    const measure = () => {
      const top = ((el.offsetParent as HTMLElement | null)?.getBoundingClientRect().top ?? 0) + el.offsetTop;
      return { top, bottom: top + el.offsetHeight, height: el.offsetHeight };
    };
    const room = window.innerHeight - 2 * margin;
    if (measure().height > room) {
      el.style.maxHeight = `${room}px`;
      el.style.overflowY = "auto";
    }
    const r2 = measure();
    const below = r2.bottom - (window.innerHeight - margin);
    const above = margin - r2.top;
    if (below > 0) el.style.translate = `0 ${-below}px`;
    else if (above > 0) el.style.translate = `0 ${above}px`;
  }, [flyout]);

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
    focusBoard();
  };
  const run = (fn: () => void) => () => {
    setFlyout(null);
    api.setActiveTool({ type: "selection" });
    focusBoard(); // zuerst: ein Dialog, den fn öffnet, holt sich den Fokus danach selbst
    fn();
  };
  const ShapeIcon = shape === "ellipse" ? IconEllipse : shape === "diamond" ? IconDiamond : IconRect;

  return (
    <div className="toolbar" role="toolbar" aria-label="Werkzeuge" aria-orientation="vertical" ref={ref}>
      <ToolButton label="Auswählen" keyHint="V" active={tool === "selection"} onClick={() => use("selection")}>
        <IconCursor size={22} />
      </ToolButton>
      <ToolButton label="Laserpointer – zeigt allen kurz, wohin du deutest" keyHint="K" active={tool === "laser"} onClick={() => use("laser")}>
        <IconLaser size={22} />
      </ToolButton>
      <ToolButton label="Verschieben" keyHint="H" active={tool === "hand"} onClick={() => use("hand")}>
        <IconHand size={22} />
      </ToolButton>
      <span className="tool-sep" />

      <div className="tool-slot">
        <button
          type="button"
          className={`tool-btn postit-tool has-menu${flyout === "postit" ? " open" : ""}`}
          title="Post-it – Farbe wählen oder aufs Board ziehen"
          aria-label="Post-it"
          aria-haspopup="menu"
          aria-expanded={flyout === "postit"}
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData(POSTIT_DRAG_TYPE, color);
            e.dataTransfer.effectAllowed = "copy";
          }}
          onClick={() => setFlyout(flyout === "postit" ? null : "postit")}
        >
          <span className="tool-postit" style={{ background: color }} />
        </button>
        {flyout === "postit" && (
          <div className="tool-flyout postit-palette" role="menu" aria-label="Post-it-Farbe">
            <div className="palette-title">Post-it – Farbe anklicken oder aufs Board ziehen</div>
            <div className="postit-grid">
              {POSTIT_COLORS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  role="menuitem"
                  className={`dock-swatch${c.value === color ? " active" : ""}`}
                  style={{ background: c.value }}
                  title={c.name}
                  aria-label={`Post-it ${c.name}`}
                  draggable
                  onDragStart={(e) => {
                    setColor(c.value);
                    e.dataTransfer.setData(POSTIT_DRAG_TYPE, c.value);
                    e.dataTransfer.effectAllowed = "copy";
                  }}
                  onClick={run(() => {
                    setColor(c.value);
                    onPostit(c.value);
                  })}
                />
              ))}
            </div>
            <StampToggles prefs={stamp} onChange={updateStamp} />
          </div>
        )}
      </div>
      <ToolButton label="Text" keyHint="T" active={tool === "text"} onClick={() => use("text")}>
        <IconText size={22} />
      </ToolButton>
      <div className="tool-slot">
        <ToolButton
          label="Formen"
          keyHint="R / O / D"
          menu
          active={tool === "rectangle" || tool === "ellipse" || tool === "diamond"}
          expanded={flyout === "shapes"}
          onClick={() => setFlyout(flyout === "shapes" ? null : "shapes")}
        >
          <ShapeIcon size={22} />
        </ToolButton>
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
                  <I size={26} />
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
        <ToolButton
          label={PENS[pen.kind].label}
          keyHint="P"
          menu
          active={tool === "freedraw"}
          expanded={flyout === "pen"}
          onClick={() => {
            if (api.getAppState().activeTool.type !== "freedraw") api.setActiveTool({ type: "freedraw" });
            setFlyout(flyout === "pen" ? null : "pen");
          }}
        >
          <span className="tool-pen">
            <PenIcon size={22} />
            <span className="tool-pen-color" style={{ background: pen.color }} />
          </span>
        </ToolButton>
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
                    <Icon size={28} />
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
                  <span style={{ width: 6 + i * 6, height: 6 + i * 6, background: pen.color, opacity: PENS[pen.kind].opacity / 100 }} />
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
      <ToolButton label="Mindmap" onClick={run(onMindmap)}>
        <IconMindmap size={22} />
      </ToolButton>
      <div className="tool-slot">
        <ToolButton label="Wertstromanalyse" expanded={flyout === "vsm"} onClick={() => setFlyout(flyout === "vsm" ? null : "vsm")}>
          <IconValueStream size={22} />
        </ToolButton>
        {flyout === "vsm" && (
          <div className="tool-flyout vsm-palette" role="menu" aria-label="Wertstrom-Symbole">
            <div className="vsm-group-title">Ist-Wertstrom als Gerüst</div>
            <div className="vsm-templates">
              {VSM_TEMPLATES.map((t) => (
                <button key={t.size} type="button" role="menuitem" aria-label={`Ist-Wertstrom ${t.label.toLowerCase()} (${t.hint})`} className="vsm-template-card" onClick={run(() => onVsm({ template: t.size }))}>
                  <Preview className="vsm-template-thumb" svg={preview(`vsmt:${t.size}`, () => vsmTemplatePreview(t.size))} />
                  <span className="lean-label">{t.label}</span>
                  <span className="lean-hint">{t.hint}</span>
                </button>
              ))}
            </div>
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
        <ToolButton label="Lean-Werkzeuge: Vorlagen" className="lean-tool" expanded={flyout === "lean"} onClick={() => setFlyout(flyout === "lean" ? null : "lean")}>
          <IconLean size={22} />
          <span className="lean-tool-label">Lean</span>
        </ToolButton>
        {flyout === "lean" && (
          <div className="tool-flyout lean-palette" role="menu" aria-label="Lean-Werkzeuge">
            <div className="lean-head">
              <span className="lean-head-title">Lean-Werkzeuge</span>
              <span className="lean-head-sub">Vorlage anklicken – sie erscheint in der Bildmitte</span>
            </div>
            <div className="lean-grid">
              {LEAN_ITEMS.filter((i) => i.group === "lean").map((item) => (
                <button key={item.kind} type="button" role="menuitem" aria-label={item.label} className="lean-item" onClick={run(() => onLean(item.kind))}>
                  <span className="lean-thumb" dangerouslySetInnerHTML={{ __html: leanPreview(item.kind) }} />
                  <span className="lean-label">{item.label}</span>
                  <span className="lean-hint">{item.hint}</span>
                </button>
              ))}
            </div>
            <div className="palette-title">IT-Architektur</div>
            <div className="lean-grid">
              {LEAN_ITEMS.filter((i) => i.group === "it").map((item) => (
                <button key={item.kind} type="button" role="menuitem" aria-label={item.label} className="lean-item" onClick={run(() => onLean(item.kind))}>
                  <span className="lean-thumb" dangerouslySetInnerHTML={{ __html: leanPreview(item.kind) }} />
                  <span className="lean-label">{item.label}</span>
                  <span className="lean-hint">{item.hint}</span>
                </button>
              ))}
            </div>
            <div className="palette-title">Einzeln</div>
            <div className="lean-singles">
              {LEAN_ITEMS.filter((i) => i.group === "single").map((item) => (
                <button key={item.kind} type="button" role="menuitem" aria-label={item.label} className="lean-item single" onClick={run(() => onLean(item.kind))}>
                  <span className="lean-thumb" dangerouslySetInnerHTML={{ __html: leanPreview(item.kind) }} />
                  <span className="lean-label">{item.label}</span>
                </button>
              ))}
            </div>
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

/** Leser: nur Verschieben und Laserpointer (zeigen ist auch ohne Schreibrecht erlaubt). */
export function ViewerToolbar({ api }: { api: ExcalidrawImperativeAPI }) {
  const [tool, setTool] = useState<string>(api.getAppState().activeTool.type);
  useEffect(() => api.onChange((_els, s) => setTool(s.activeTool.type)), [api]);
  const use = (t: "hand" | "laser") => {
    api.setActiveTool({ type: t });
    focusBoard();
  };
  return (
    <div className="toolbar viewer-toolbar" role="toolbar" aria-label="Werkzeuge" aria-orientation="vertical">
      <ToolButton label="Verschieben" keyHint="H" active={tool !== "laser"} onClick={() => use("hand")}>
        <IconHand size={22} />
      </ToolButton>
      <ToolButton label="Laserpointer – zeigt allen kurz, wohin du deutest" keyHint="K" active={tool === "laser"} onClick={() => use("laser")}>
        <IconLaser size={22} />
      </ToolButton>
    </div>
  );
}
