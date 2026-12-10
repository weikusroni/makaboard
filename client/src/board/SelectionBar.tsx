import { CaptureUpdateAction, getCommonBounds, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";

import { IconArrangeBottom, IconArrangeHCenter, IconArrangeLeft, IconArrangeRight, IconArrangeTop, IconArrangeVCenter, IconCalendar, IconDistributeH, IconDistributeV, IconChild, IconCornerRound, IconCornerSharp, IconDownload, IconDuplicate, IconExternal, IconHighlighter, IconLayerBottom, IconLayerDown, IconLayerTop, IconLayerUp, IconLink, IconMarker, IconMore, IconOpacity, IconOpen, IconPencilTip, IconPlus, IconSibling, IconTidy, IconTrash, IconLock, IconEye, IconEyeOff } from "../components/icons";
import { forwardKeyToBoard, runBoardAction, type BoardAction } from "../tools/actions";
import { arrangeSelection, selectionUnits, type ArrangeKind } from "../tools/arrange";
import { isArrow, recolor } from "../tools/connect";
import { flowData, flowFill, recolorFlow, selectedFlowLabel } from "../tools/flow";
import { addMindmapNode, relayoutSelectedMindmap } from "../tools/mindmap";
import { PEN_ORDER, penOf, PENS, restyleStrokes, SIZE_LABELS } from "../tools/pen";
import { isPostit, POSTIT_COLORS, recolorPostits } from "../tools/postit";
import { isTableCell, tableCommand, tableIdOf, tableSelection } from "../tools/table";
import { opacitySnapshot, setOpacity, setRoundness, styleState } from "../tools/style";
import { isHighlight } from "../tools/textstyle";
import { isGanttFrame } from "../tools/lean/gantt";
import { frameFill, withFrameFill } from "../tools/frames";
import { commonImageFrame, IMAGE_FRAMES, setImageFrame, type ImageFrame } from "../tools/imageframe";
import { isHiddenFrame, lockAreas, setFramesHidden } from "../tools/moderation";
import { cardData, type CardData } from "./insert";
import { canReact, myReactions, ReactionPicker } from "./Overlays";
import { focusBoard } from "./focus";
import { LineControls } from "./LineControls";
import { TextControls } from "./TextControls";

type Mode = "multi" | "postit" | "mindmap" | "file" | "link" | "video" | "embed" | "table" | "arrow" | "shape" | "flow" | "frame" | "text" | "pen" | "image";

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
  /** Anzahl Einheiten (Gruppe zählt als eine) – ab 2 lässt sich ausrichten, ab 3 verteilen */
  units: number;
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
  if (!mode && elements.every((el) => el.type === "image" && !tbOf(el))) mode = "image";
  if (!mode && elements.every((el) => el.type === "frame")) mode = "frame";
  else if (!mode && elements.every((el) => el.type === "freedraw")) mode = "pen";
  else if (!mode && elements.every((el) => (el.type === "text" && !tbOf(el)) || isHighlight(el))) mode = "text";
  if (!mode && elements.every((el) => PLAIN.has(el.type) && !tbOf(el))) mode = "shape";
  const units = mode === "table" ? 1 : selectionUnits(all, selected).length;
  if (!mode && units >= 2) mode = "multi";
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
      : elements.map((el) => (el.type === "frame" ? (frameFill(el) ?? "transparent") : mode === "postit" || filled(el) ? el.backgroundColor : el.strokeColor)),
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
    // Oben ist der gewohnte Platz. Nur kleine Auswahlen ganz oben bekommen die Leiste darunter;
    // große (z. B. ein Vorlagen-Rahmen) behalten sie oben – am Fensterrand angeheftet.
    below: top < 150 && bottom - top < 240 && bottom + 70 < s.height,
    ids: elements.map((el) => el.id),
    color: colors.size === 1 ? [...colors][0]! : null,
    elementId: elements[0]!.id,
    units,
    ver,
  };
}

function recolorFrames(api: ExcalidrawImperativeAPI, ids: readonly string[], color: string) {
  const set = new Set(ids);
  const elements = api.getSceneElementsIncludingDeleted().map((el) => (set.has(el.id) && el.type === "frame" ? withFrameFill(el, color) : el));
  api.updateScene({ elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
}

/** Kleine Vorschau je Bildrahmen-Stil (Bild = blaue Fläche mit Berg und Sonne). */
function ImageFrameIcon({ kind }: { kind: ImageFrame }) {
  const pic = (x: number, y: number, w: number, h: number) => (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={0.6} fill="#8fb8de" />
      <path d={`M${x} ${y + h} l${w * 0.35} ${-h * 0.55} l${w * 0.25} ${h * 0.3} l${w * 0.15} ${-h * 0.15} l${w * 0.25} ${h * 0.4} z`} fill="#4f7fae" />
      <circle cx={x + w * 0.75} cy={y + h * 0.3} r={Math.min(w, h) * 0.12} fill="#fff4c2" />
    </g>
  );
  return (
    <svg width={24} height={20} viewBox="0 0 24 20" aria-hidden="true">
      {(kind === "shadow" || kind === "lifted") && (
        <>
          <defs>
            <filter id={`mb-imgf-${kind}`} x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation={kind === "lifted" ? 1.6 : 0.9} />
            </filter>
          </defs>
          <rect x={6} y={kind === "lifted" ? 7.5 : 5.5} width={12} height={9} fill="rgba(20,20,30,0.45)" filter={`url(#mb-imgf-${kind})`} />
        </>
      )}
      {kind === "mat" && <rect x={3} y={2.5} width={18} height={15} fill="#fff" stroke="#9aa0a6" strokeWidth={0.8} />}
      {kind === "polaroid" && <rect x={4.5} y={1} width={15} height={18} fill="#fff" stroke="#9aa0a6" strokeWidth={0.8} />}
      {kind === "mat" ? pic(5.5, 5, 13, 10) : kind === "polaroid" ? pic(6.5, 3, 11, 10) : pic(5, 4, 14, 11)}
      {kind === "line" && <rect x={5} y={4} width={14} height={11} fill="none" stroke="#232427" strokeWidth={1} />}
      {kind === "lifted" && <rect x={5} y={2.5} width={14} height={11} fill="none" />}
    </svg>
  );
}

function ImageFramePicker({ active, onPick }: { active: ImageFrame | null; onPick: (f: ImageFrame) => void }) {
  return (
    <div className="bar-swatches bar-imgframes" role="group" aria-label="Bildrahmen">
      {IMAGE_FRAMES.map((f) => (
        <button
          key={f.id}
          type="button"
          className={`bar-btn bar-icon${active === f.id ? " on" : ""}`}
          title={`${f.name} – ${f.hint}`}
          aria-label={`Bildrahmen ${f.name}`}
          aria-pressed={active === f.id}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onPick(f.id)}
        >
          <ImageFrameIcon kind={f.id} />
        </button>
      ))}
    </div>
  );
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

/**
 * Aufklappmenü der Kontextleiste im Fenster halten: reicht der Platz über der Leiste nicht, klappt es nach
 * unten auf (und umgekehrt).
 */
function useFlip(menu: RefObject<HTMLDivElement | null>, open: boolean, below: boolean): boolean {
  const [side, setSide] = useState(below);
  const decided = useRef(false);
  useLayoutEffect(() => {
    if (!open) {
      decided.current = false;
      setSide(below);
      return;
    }
    if (decided.current) return;
    const m = menu.current;
    const trigger = m?.parentElement?.getBoundingClientRect();
    if (!m || !trigger) return;
    decided.current = true;
    const need = m.offsetHeight + 18;
    const above = trigger.top;
    const under = window.innerHeight - trigger.bottom;
    const fits = below ? under >= need : above >= need;
    if (!fits && (below ? above > under : under > above)) setSide(!below);
  }, [open, below, menu]);
  return side;
}

const ARRANGE: { kind: ArrangeKind; label: string; Icon: (p: { size?: number }) => ReactNode }[] = [
  { kind: "left", label: "Links ausrichten", Icon: IconArrangeLeft },
  { kind: "hcenter", label: "Mittig ausrichten (waagrecht)", Icon: IconArrangeHCenter },
  { kind: "right", label: "Rechts ausrichten", Icon: IconArrangeRight },
  { kind: "distH", label: "Waagrecht verteilen – gleiche Abstände", Icon: IconDistributeH },
  { kind: "top", label: "Oben ausrichten", Icon: IconArrangeTop },
  { kind: "vcenter", label: "Mittig ausrichten (senkrecht)", Icon: IconArrangeVCenter },
  { kind: "bottom", label: "Unten ausrichten", Icon: IconArrangeBottom },
  { kind: "distV", label: "Senkrecht verteilen – gleiche Abstände", Icon: IconDistributeV },
];

/** Ausrichten-Knopf mit Auswahl (wie in Miro): sechs Kanten/Mitten, ab drei Objekten auch verteilen. */
function ArrangeMenu({ api, units, below }: { api: ExcalidrawImperativeAPI; units: number; below: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const down = useFlip(menu, open, below);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", close, true);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <span className="bar-arrange" ref={ref}>
      <button
        type="button"
        className={`bar-btn${open ? " on" : ""}`}
        title="Ausrichten und verteilen"
        aria-haspopup="menu"
        aria-expanded={open}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((v) => !v)}
      >
        <IconArrangeLeft size={17} /> Ausrichten
      </button>
      {open && (
        <div ref={menu} className={`arrange-menu ${down ? "below" : "above"}`} role="menu" aria-label="Ausrichten und verteilen">
          {ARRANGE.map(({ kind, label, Icon }) => {
            const disabled = (kind === "distH" || kind === "distV") && units < 3;
            return (
              <button
                key={kind}
                type="button"
                role="menuitem"
                className="bar-btn bar-icon"
                title={disabled ? `${label} (ab drei Objekten)` : label}
                aria-label={label}
                disabled={disabled}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  arrangeSelection(api, kind);
                  focusBoard(); // Strg+Z soll direkt danach wirken
                }}
              >
                <Icon size={18} />
              </button>
            );
          })}
        </div>
      )}
    </span>
  );
}

/**
 * „Mehr“ (⋯): Ebenen, Duplizieren, Link und Löschen – Excalidraws eigene Aktionen, wie im Eigenschaften-Feld
 * von Excalidraw, nur kompakt hinter einem Knopf (wie in Miro).
 */
function MoreMenu({ below, single }: { below: boolean; single: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const down = useFlip(menu, open, below);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", close, true);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const item = (action: BoardAction, label: string, Icon: (p: { size?: number }) => ReactNode, hint?: string, danger = false) => (
    <button
      key={action}
      type="button"
      role="menuitem"
      className={`more-item${danger ? " danger" : ""}`}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        setOpen(false);
        focusBoard(); // Kürzel und Strg+Z wirken danach direkt
        runBoardAction(action);
      }}
    >
      <Icon size={18} />
      <span className="more-label">{label}</span>
      {hint && <span className="more-hint">{hint}</span>}
    </button>
  );
  return (
    <span className="bar-more" ref={ref}>
      <button
        type="button"
        className={`bar-btn bar-icon${open ? " on" : ""}`}
        title="Mehr: Ebenen, Duplizieren, Link, Löschen"
        aria-label="Mehr"
        aria-haspopup="menu"
        aria-expanded={open}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((v) => !v)}
      >
        <IconMore size={18} />
      </button>
      {open && (
        <div ref={menu} className={`more-menu ${down ? "below" : "above"}`} role="menu" aria-label="Mehr">
          <div className="more-title">Ebene</div>
          {item("toFront", "Ganz nach vorne", IconLayerTop)}
          {item("forward", "Eine Ebene nach vorne", IconLayerUp)}
          {item("backward", "Eine Ebene nach hinten", IconLayerDown)}
          {item("toBack", "Ganz nach hinten", IconLayerBottom)}
          <span className="more-sep" />
          {item("duplicate", "Duplizieren", IconDuplicate, "Strg+D")}
          {single && item("link", "Link anhängen …", IconLink, "Strg+K")}
          {item("delete", "Löschen", IconTrash, "Entf", true)}
        </div>
      )}
    </span>
  );
}

/**
 * Stil (wie in Miro hinter einem Knopf): Deckkraft 0–100 % für alles außer Rahmen, Kanten rund/eckig für
 * Rechteck, Raute und Post-it. Ziehen zeigt live, Loslassen ergibt einen Schritt für Strg+Z.
 */
function StyleMenu({ api, ids, below }: { api: ExcalidrawImperativeAPI; ids: string[]; below: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const slider = useRef<HTMLInputElement>(null);
  const down = useFlip(menu, open, below);
  const state = styleState(api.getSceneElements(), ids);
  const [drag, setDrag] = useState<number | null>(null);
  const before = useRef<Map<string, number> | null>(null); // Stand vor dem Ziehen
  const value = drag ?? state.opacity ?? 100;
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", close, true);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  // natives „change“ kommt beim Loslassen (Maus) bzw. je Pfeiltaste – dann festschreiben
  useEffect(() => {
    const el = slider.current;
    if (!el) return;
    const commit = () => {
      setOpacity(api, ids, Number(el.value), true, before.current ?? undefined);
      before.current = null;
      setDrag(null);
    };
    el.addEventListener("change", commit);
    return () => el.removeEventListener("change", commit);
  });
  return (
    <span className="bar-style" ref={ref}>
      <button
        type="button"
        className={`bar-btn bar-icon${open ? " on" : ""}`}
        title="Stil: Deckkraft und Kanten"
        aria-label="Stil"
        aria-haspopup="dialog"
        aria-expanded={open}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((v) => !v)}
      >
        <IconOpacity size={18} />
      </button>
      {open && (
        <div ref={menu} className={`style-menu ${down ? "below" : "above"}`} role="dialog" aria-label="Stil">
          <label className="style-row">
            <span className="style-label">Deckkraft</span>
            <input
              ref={slider}
              type="range"
              min={0}
              max={100}
              step={1}
              value={value}
              aria-label="Deckkraft"
              aria-valuetext={`${value} %`}
              // Pfeiltasten bewegen den Regler, nicht die Auswahl; Strg+Z/Y gehen ans Board
              onKeyDown={(e) => {
                if (e.key === "Escape") return;
                e.stopPropagation();
                if ((e.ctrlKey || e.metaKey) && /^[zy]$/i.test(e.key)) {
                  e.preventDefault();
                  forwardKeyToBoard(e.nativeEvent);
                }
              }}
              onChange={(e) => {
                const v = Number(e.target.value);
                before.current ??= opacitySnapshot(api.getSceneElementsIncludingDeleted(), ids);
                setDrag(v);
                setOpacity(api, ids, v, false);
              }}
            />
            <span className="style-value">{state.opacity === null && drag === null ? "–" : `${value} %`}</span>
          </label>
          {state.roundable && (
            <div className="style-row">
              <span className="style-label">Kanten</span>
              <div className="style-seg" role="group" aria-label="Kanten">
                {([false, true] as const).map((round) => {
                  const Icon = round ? IconCornerRound : IconCornerSharp;
                  const label = round ? "Rund" : "Eckig";
                  return (
                    <button
                      key={label}
                      type="button"
                      className={`bar-btn${state.round === round ? " on" : ""}`}
                      aria-pressed={state.round === round}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setRoundness(api, ids, round);
                        focusBoard();
                      }}
                    >
                      <Icon size={16} /> {label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </span>
  );
}

/** Kontextleiste über der Auswahl: Post-it-Farben, Mindmap-Aktionen, Datei/Link öffnen. */
export function SelectionBar({
  api,
  onOpenCard,
  meId,
  onReact,
  onPrintFrame,
  onGanttAxis,
}: {
  api: ExcalidrawImperativeAPI | null;
  /** Drucken / PDF für einen Rahmen öffnen */
  onPrintFrame?: (frameId: string) => void;
  /** Zeitachse eines Zeitplans (Gantt) ändern */
  onGanttAxis?: (frameId: string) => void;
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
  } else if (bar.mode === "image") {
    const current = commonImageFrame(api.getSceneElements().filter((el) => bar.ids.includes(el.id)));
    content = <ImageFramePicker active={current} onPick={(f) => setImageFrame(api, bar.ids, f)} />;
  } else if (bar.mode === "frame") {
    content = (
      <>
        <Swatches label="Rahmenfarbe" colors={FRAME_FILLS} active={bar.color} onPick={(c) => recolorFrames(api, bar.ids, c)} />
        <span className="bar-sep" />
        <BarButton onClick={() => lockAreas(api, bar.ids, true)} title="Bereich sperren – Rahmen und Inhalt lassen sich nicht mehr verschieben (Entsperren über die Plakette am Rahmen)">
          <IconLock size={16} /> Sperren
        </BarButton>
        {(() => {
          const hidden = api.getSceneElements().some((el) => bar.ids.includes(el.id) && isHiddenFrame(el));
          return (
            <BarButton
              onClick={() => setFramesHidden(api, bar.ids, !hidden)}
              title={hidden ? "Für alle einblenden" : "Für Leser und Gäste verbergen – zum Präsentieren Schritt für Schritt einblenden"}
            >
              {hidden ? <IconEye size={16} /> : <IconEyeOff size={16} />} {hidden ? "Einblenden" : "Verbergen"}
            </BarButton>
          );
        })()}
        {bar.ids.length === 1 && (
          <>
            <span className="bar-sep" />
            {isGanttFrame(element) && (
              <BarButton onClick={() => onGanttAxis?.(bar.ids[0]!)} title="Darstellung (Tage, Kalenderwochen, Monate, Quartale) und Zeitraum ändern – Termine bleiben">
                <IconCalendar size={16} /> Zeitachse
              </BarButton>
            )}
            <BarButton onClick={() => onPrintFrame?.(bar.ids[0]!)} title="Rahmen drucken oder als PDF speichern (gestochen scharf)">
              <IconDownload size={16} /> PDF / Drucken
            </BarButton>
          </>
        )}
      </>
    );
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
    content = withText(
      <>
        {bar.mode === "arrow" && el && (
          <>
            <LineControls api={api} ids={bar.ids} />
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
        <IconExternal size={18} /> {data.provider === "html" ? "In neuem Tab öffnen" : "In Power BI öffnen"}
      </BarButton>
    );
  } else if (data?.tb === "link" || data?.tb === "video") {
    content = (
      <BarButton onClick={() => onOpenCard(data)} title={data.url}>
        <IconExternal size={18} /> {data.tb === "video" ? "Im Browser öffnen" : "Link öffnen"}
      </BarButton>
    );
  }
  if (bar.mode === "multi") content = <></>;
  const arrange = bar.units >= 2 && bar.mode !== "table";
  // Ebenen/Duplizieren/Löschen: nicht für Tabellenzellen, Rahmen (Vorlagen) und Mindmap-Äste – die haben eigene Regeln
  const more = bar.mode !== "table" && bar.mode !== "frame" && bar.mode !== "mindmap";
  // Stil (Deckkraft/Kanten): überall, wo es das Mehr-Menü gibt – Rahmen selbst sind ausgenommen
  const style = more && styleState(api.getSceneElements(), bar.ids).any;
  if (!content && !arrange) return null;

  return (
    <div
      ref={barRef}
      className={`selection-bar${bar.below ? " below" : ""}`}
      // Abstand so groß, dass die Verbindungspunkte über/unter der Auswahl frei bleiben
      style={{ left: bar.x, top: bar.below ? bar.bottom + GAP : Math.max(bar.top, 150) - GAP }}
      role="toolbar"
      aria-label="Auswahl"
    >
      {content}
      {arrange && (
        <>
          {bar.mode !== "multi" && <span className="bar-sep" />}
          <ArrangeMenu api={api} units={bar.units} below={bar.below} />
        </>
      )}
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
      {style && (
        <>
          <span className="bar-sep" />
          <StyleMenu key={bar.ids.join(",")} api={api} ids={bar.ids} below={bar.below} />
        </>
      )}
      {more && (
        <>
          {!style && <span className="bar-sep" />}
          <MoreMenu below={bar.below} single={bar.ids.length === 1} />
        </>
      )}
    </div>
  );
}
