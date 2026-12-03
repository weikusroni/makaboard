import { getCommonBounds, viewportCoordsToSceneCoords } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";

import type { BoardCollaborator } from "../collab/useBoardCollab";
import { IconPencil } from "../components/icons";

/** Erlaubte Reaktionen – dieselbe Liste prüft der Server. */
export const REACTIONS = ["👍", "❤️", "😂", "😮", "🎉", "👀", "✅", "❓", "👎", "🔥"] as const;
const REACTION_NAMES: Record<string, string> = {
  "👍": "Daumen hoch",
  "❤️": "Herz",
  "😂": "Lachen",
  "😮": "Staunen",
  "🎉": "Feiern",
  "👀": "Gesehen",
  "✅": "Erledigt",
  "❓": "Frage",
  "👎": "Daumen runter",
  "🔥": "Top",
};

interface Reactor {
  u: string;
  n: string;
}
type Reactions = Record<string, Reactor[]>;

export function reactionsOf(el: ExcalidrawElement | undefined | null): Reactions | null {
  const r = (el?.customData as { reactions?: unknown } | undefined)?.reactions;
  if (!r || typeof r !== "object") return null;
  const out: Reactions = {};
  for (const emoji of REACTIONS) {
    const list = (r as Record<string, unknown>)[emoji];
    if (Array.isArray(list) && list.length) out[emoji] = list as Reactor[];
  }
  return Object.keys(out).length ? out : null;
}

/** Worauf man reagieren kann: Post-its, Karten, Mindmap-Knoten, Formen, Bilder – keine Linien, Rahmen, Tabellenzellen. */
export function canReact(el: ExcalidrawElement): boolean {
  if (el.isDeleted || el.locked) return false;
  const tb = (el.customData as { tb?: string } | undefined)?.tb;
  if (tb === "table") return false;
  if (tb) return true;
  return el.type === "rectangle" || el.type === "ellipse" || el.type === "diamond" || el.type === "image" || el.type === "embeddable";
}

/** Farbe, die Excalidraw für Mauszeiger und Auswahlrahmen dieser Person nimmt. */
export function collaboratorColor(socketId: string, id?: string): string {
  const key = id || socketId;
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (hash << 5) - hash + key.charCodeAt(i);
  return `hsl(${(Math.abs(hash) % 37) * 10}, 100%, 83%)`;
}

/** Neu zeichnen, wenn sich Szene, Auswahl oder Ansicht ändern – höchstens einmal pro Bild. */
export function useViewTick(api: ExcalidrawImperativeAPI | null) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!api) return;
    let frame = 0;
    const schedule = () => {
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          setTick((t) => (t + 1) % 1_000_000);
        });
    };
    const offChange = api.onChange(schedule);
    const offScroll = api.onScrollChange(schedule);
    schedule();
    return () => {
      offChange();
      offScroll();
      cancelAnimationFrame(frame);
    };
  }, [api]);
}

/* ---------- Wer arbeitet woran ---------- */

/**
 * Namensschild (Vorname) an dem, was andere gerade ausgewählt haben; mit Stift, solange sie darin schreiben.
 * Die farbigen Rahmen zeichnet Excalidraw selbst.
 */
export function PresenceTags({ api }: { api: ExcalidrawImperativeAPI | null }) {
  useViewTick(api);
  if (!api) return null;
  const s = api.getAppState();
  if (!s.collaborators.size) return null;
  const byId = new Map(api.getSceneElements().map((el) => [el.id, el]));
  const z = s.zoom.value;
  const spots = new Map<string, { left: number; top: number; people: { key: string; name: string; color: string; editing: boolean }[] }>();
  for (const [socketId, c] of s.collaborators) {
    const ids = c.selectedElementIds ? Object.keys(c.selectedElementIds) : [];
    const els = ids.map((id) => byId.get(id)).filter((el): el is NonNullable<typeof el> => !!el);
    if (!els.length) continue;
    const [x1, y1, x2, y2] = getCommonBounds(els);
    // Rechts oben: dort ist bei linksbündigem Text (Tabellen, Karten) meist Platz
    const left = (x2 + s.scrollX) * z;
    const top = (y1 + s.scrollY) * z;
    if (left < 0 || (x1 + s.scrollX) * z > s.width || (y2 + s.scrollY) * z < 0 || top > s.height) continue;
    const key = `${Math.round(left)}:${Math.round(top)}`;
    const spot = spots.get(key) ?? { left, top, people: [] };
    spot.people.push({
      key: socketId,
      name: c.username || "Jemand",
      color: collaboratorColor(socketId, c.id),
      editing: (c as BoardCollaborator).tbEditing === true,
    });
    spots.set(key, spot);
  }
  if (!spots.size) return null;
  return (
    <div className="presence-layer" aria-hidden="true">
      {[...spots.entries()].map(([key, spot]) => (
        <div key={key} className="presence-spot" style={{ left: Math.min(s.width - 4, spot.left + 4), top: Math.max(30, spot.top - 7) }}>
          {spot.people.map((p) => (
            <span key={p.key} className={`presence-tag${p.editing ? " editing" : ""}`} style={{ background: p.color }}>
              {p.editing && <IconPencil size={13} />}
              {p.name.split(/\s+/)[0]}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

/* ---------- Reaktionen ---------- */

export function ReactionPicker({
  mine,
  onPick,
  onClose,
  style,
  className = "",
}: {
  mine: ReadonlySet<string>;
  onPick: (emoji: string) => void;
  onClose: () => void;
  style?: CSSProperties;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    ref.current?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [onClose]);
  return (
    <div ref={ref} className={`reaction-picker ${className}`} style={style} role="menu" aria-label="Reaktion wählen">
      {REACTIONS.map((emoji) => (
        <button
          key={emoji}
          type="button"
          role="menuitemcheckbox"
          aria-checked={mine.has(emoji)}
          className={mine.has(emoji) ? "mine" : ""}
          title={REACTION_NAMES[emoji]}
          aria-label={REACTION_NAMES[emoji]}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            onPick(emoji);
            onClose();
          }}
        >
          {emoji}
        </button>
      ))}
    </div>
  );
}

export function myReactions(el: ExcalidrawElement | undefined | null, meId: string): Set<string> {
  const r = reactionsOf(el);
  return new Set(r ? Object.entries(r).filter(([, list]) => list.some((p) => p.u === meId)).map(([emoji]) => emoji) : []);
}

function namesOf(list: Reactor[], meId: string): string {
  const names = list.map((p) => (p.u === meId ? "du" : p.n));
  return names.length > 8 ? `${names.slice(0, 8).join(", ")} und ${names.length - 8} weitere` : names.join(", ");
}

/** Topmost element under the pointer that one can react to. */
function reactableAt(api: ExcalidrawImperativeAPI, x: number, y: number): ExcalidrawElement | null {
  const elements = api.getSceneElements();
  for (let i = elements.length - 1; i >= 0; i--) {
    const el = elements[i]!;
    if (!canReact(el)) continue;
    const [x1, y1, x2, y2] = getCommonBounds([el]);
    if (x >= x1 && x <= x2 && y >= y1 && y <= y2) return el;
  }
  return null;
}

/**
 * Emoji-Reaktionen unten an Post-its und Karten. Klick auf eine Reaktion = eigene setzen/entfernen.
 * Wer nur lesen darf, bekommt beim Darüberfahren ein „+“, alle anderen wählen über die Auswahlleiste.
 */
export function ReactionLayer({
  api,
  wrapperRef,
  meId,
  hoverAdd,
  onReact,
}: {
  api: ExcalidrawImperativeAPI | null;
  wrapperRef: RefObject<HTMLDivElement | null>;
  meId: string;
  hoverAdd: boolean;
  onReact: (elementId: string, emoji: string) => void;
}) {
  useViewTick(api);
  const [hover, setHover] = useState<string | null>(null);
  const [picker, setPicker] = useState<string | null>(null);
  const overButton = useRef(false);

  useEffect(() => {
    const wrapper = wrapperRef.current;
    if (!api || !wrapper || !hoverAdd) {
      setHover(null);
      return;
    }
    let frame = 0;
    let clear = 0;
    let last: PointerEvent | null = null;
    const check = () => {
      frame = 0;
      if (!last || !(last.target instanceof HTMLCanvasElement) || last.buttons) return;
      const p = viewportCoordsToSceneCoords({ clientX: last.clientX, clientY: last.clientY }, api.getAppState());
      const el = reactableAt(api, p.x, p.y);
      if (el) {
        window.clearTimeout(clear);
        clear = 0;
        setHover(el.id);
      } else if (!clear) {
        clear = window.setTimeout(() => {
          clear = 0;
          if (!overButton.current) setHover(null);
        }, 350);
      }
    };
    const onMove = (e: PointerEvent) => {
      last = e;
      if (!frame) frame = requestAnimationFrame(check);
    };
    wrapper.addEventListener("pointermove", onMove, true);
    return () => {
      wrapper.removeEventListener("pointermove", onMove, true);
      cancelAnimationFrame(frame);
      window.clearTimeout(clear);
    };
  }, [api, wrapperRef, hoverAdd]);

  if (!api) return null;
  const s = api.getAppState();
  const z = s.zoom.value;
  const rows: ReactNode[] = [];
  for (const el of api.getSceneElements()) {
    const reactions = reactionsOf(el);
    const showAdd = hoverAdd && (hover === el.id || picker === el.id) && canReact(el);
    if (!reactions && !showAdd) continue;
    const [x1, , x2, y2] = getCommonBounds([el]);
    const left = (x1 + s.scrollX) * z;
    const width = (x2 - x1) * z;
    const bottom = (y2 + s.scrollY) * z;
    if (width < 44 || left + width < 0 || left > s.width || bottom < 0 || bottom > s.height + 30) continue;
    const entries = reactions ? Object.entries(reactions) : [];
    const compact = width < 110 && entries.length > 1;
    const mine = myReactions(el, meId);
    rows.push(
      <div key={el.id} className="reaction-row" style={{ left: left + Math.min(10, width * 0.06), top: bottom - 13, maxWidth: Math.max(width - 12, 70) }}>
        {compact ? (
          <span className="reaction-pill static" title={entries.map(([e, l]) => `${e} ${namesOf(l, meId)}`).join("\n")}>
            {entries[0]![0]} {entries.reduce((n, [, l]) => n + l.length, 0)}
          </span>
        ) : (
          entries.map(([emoji, list]) => (
            <button
              key={emoji}
              type="button"
              className={`reaction-pill${mine.has(emoji) ? " mine" : ""}`}
              title={`${REACTION_NAMES[emoji]}: ${namesOf(list, meId)}`}
              aria-label={`${REACTION_NAMES[emoji]}, ${list.length}. ${mine.has(emoji) ? "Eigene Reaktion entfernen" : "Mit reagieren"}`}
              aria-pressed={mine.has(emoji)}
              onClick={() => onReact(el.id, emoji)}
            >
              <span className="reaction-emoji">{emoji}</span>
              {list.length}
            </button>
          ))
        )}
        {showAdd && (
          <span className="reaction-add-wrap" onPointerEnter={() => (overButton.current = true)} onPointerLeave={() => (overButton.current = false)}>
            <button type="button" className="reaction-pill add" title="Reagieren" aria-label="Reaktion hinzufügen" aria-expanded={picker === el.id} onClick={() => setPicker(picker === el.id ? null : el.id)}>
              <span className="reaction-emoji" aria-hidden="true">
                ☺
              </span>
              +
            </button>
            {picker === el.id && (
              <ReactionPicker
                className="below"
                mine={mine}
                onPick={(emoji) => onReact(el.id, emoji)}
                onClose={() => {
                  setPicker(null);
                  overButton.current = false;
                }}
              />
            )}
          </span>
        )}
      </div>,
    );
  }
  if (!rows.length) return null;
  return <div className="reaction-layer">{rows}</div>;
}
