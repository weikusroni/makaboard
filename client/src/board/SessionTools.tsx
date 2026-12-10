import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { formatTimer, PAPER_COLORS, PAPER_PATTERNS, playGong, timerLeft, type Paper, type SharedTimer } from "../collab/session";
import { IconGather, IconPaper, IconPause, IconPlay, IconStop, IconTimer } from "../components/icons";

/** Popover an einem Knopf: schließt bei Klick daneben und mit Esc. */
function Pop({ label, icon, children, open, onOpen }: { label: string; icon: ReactNode; children: ReactNode; open: boolean; onOpen: (v: boolean) => void }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") onOpen(false);
    };
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("keydown", esc, true);
    return () => {
      window.removeEventListener("pointerdown", away, true);
      window.removeEventListener("keydown", esc, true);
    };
  }, [open, onOpen]);
  return (
    <span className="room-tool" ref={ref}>
      <button type="button" className={`room-btn${open ? " on" : ""}`} title={label} aria-label={label} aria-haspopup="dialog" aria-expanded={open} onClick={() => onOpen(!open)}>
        {icon}
      </button>
      {open && (
        <div className="room-pop" role="dialog" aria-label={label}>
          {children}
        </div>
      )}
    </span>
  );
}

const PRESETS = [1, 3, 5, 10, 15, 25];

/**
 * Moderation rechts oben: Timer stellen, alle zu sich holen, Hintergrund wählen.
 * Sichtbar für Bearbeiter; der Server prüft die Rechte noch einmal.
 */
export function RoomTools({
  api,
  paper,
  onPaper,
  timer,
  onTimer,
  onSummon,
}: {
  api: ExcalidrawImperativeAPI | null;
  paper: Paper;
  onPaper: (p: Paper) => void;
  timer: SharedTimer | null;
  onTimer: (action: "start" | "add" | "pause" | "resume" | "stop", seconds?: number) => void;
  onSummon: () => void;
}) {
  const [open, setOpen] = useState<"timer" | "paper" | null>(null);
  const [minutes, setMinutes] = useState("5");
  const [gathered, setGathered] = useState(false);
  const toggle = (which: "timer" | "paper") => (v: boolean) => setOpen(v ? which : null);
  const custom = Math.round(Number(minutes.replace(",", ".")) * 60);
  return (
    <div className="room-tools" role="toolbar" aria-label="Moderation">
      <Pop label="Timer" icon={<IconTimer size={19} />} open={open === "timer"} onOpen={toggle("timer")}>
        <p className="room-pop-title">Timer für alle</p>
        <div className="room-presets">
          {PRESETS.map((m) => (
            <button
              key={m}
              type="button"
              className="room-chip"
              onClick={() => {
                onTimer("start", m * 60);
                setOpen(null);
              }}
            >
              {m} min
            </button>
          ))}
        </div>
        <form
          className="room-custom"
          onSubmit={(e) => {
            e.preventDefault();
            if (custom >= 1) {
              onTimer("start", Math.min(custom, 3 * 3600));
              setOpen(null);
            }
          }}
        >
          <label>
            <input aria-label="Minuten" inputMode="decimal" value={minutes} onChange={(e) => setMinutes(e.target.value)} /> min
          </label>
          <button type="submit" className="btn primary small" disabled={!(custom >= 1)}>
            Starten
          </button>
        </form>
        {timer && (
          <button type="button" className="room-chip danger" onClick={() => onTimer("stop")}>
            Laufenden Timer beenden
          </button>
        )}
      </Pop>
      <button
        type="button"
        className={`room-btn${gathered ? " on" : ""}`}
        title="Alle zu mir holen – alle sehen danach deinen Ausschnitt"
        aria-label="Alle zu mir holen"
        disabled={!api}
        onClick={() => {
          onSummon();
          setGathered(true);
          window.setTimeout(() => setGathered(false), 1200);
        }}
      >
        <IconGather size={19} />
      </button>
      <Pop label="Hintergrund" icon={<IconPaper size={19} />} open={open === "paper"} onOpen={toggle("paper")}>
        <p className="room-pop-title">Hintergrund für alle</p>
        <div className="room-patterns" role="radiogroup" aria-label="Muster">
          {PAPER_PATTERNS.map((p) => (
            <button
              key={p.value}
              type="button"
              role="radio"
              aria-checked={paper.pattern === p.value}
              className={`room-pattern ${p.value}${paper.pattern === p.value ? " on" : ""}`}
              onClick={() => onPaper({ ...paper, pattern: p.value })}
            >
              <span className="room-pattern-preview" style={{ backgroundColor: paper.color }} aria-hidden="true" />
              {p.name}
            </button>
          ))}
        </div>
        <div className="room-colors" role="radiogroup" aria-label="Farbe">
          {PAPER_COLORS.map((c) => (
            <button
              key={c.value}
              type="button"
              role="radio"
              aria-checked={paper.color === c.value}
              aria-label={`Hintergrund ${c.name}`}
              title={c.name}
              className={`room-color${paper.color === c.value ? " on" : ""}`}
              style={{ backgroundColor: c.value }}
              onClick={() => onPaper({ ...paper, color: c.value })}
            />
          ))}
          <label className="room-color custom" title="Eigene Farbe">
            <input type="color" aria-label="Eigene Hintergrundfarbe" value={paper.color} onChange={(e) => onPaper({ ...paper, color: e.target.value.toLowerCase() })} />
          </label>
        </div>
      </Pop>
    </div>
  );
}

/**
 * Laufender Timer oben in der Mitte – für alle sichtbar. Am Ende ein Gong (nur wenn man das Ablaufen miterlebt).
 */
export function TimerBadge({ timer, canControl, onTimer }: { timer: SharedTimer | null; canControl: boolean; onTimer: (action: "add" | "pause" | "resume" | "stop", seconds?: number) => void }) {
  const [, tick] = useState(0);
  const wasRunning = useRef(false);
  const left = timer ? timerLeft(timer) : 0;
  const running = !!timer && timer.state.status === "running" && left > 0;
  useEffect(() => {
    if (!timer) return;
    const id = window.setInterval(() => tick((n) => n + 1), 250);
    return () => window.clearInterval(id);
  }, [timer]);
  useEffect(() => {
    if (running) wasRunning.current = true;
    else if (wasRunning.current && timer && timer.state.status === "running" && left === 0) {
      wasRunning.current = false;
      playGong();
      document.querySelector(".timer-badge")?.setAttribute("data-gong", String(Date.now()));
    } else if (!timer) wasRunning.current = false;
  });
  if (!timer) return null;
  const done = timer.state.status === "running" && left === 0;
  const paused = timer.state.status === "paused";
  const share = timer.state.total > 0 ? Math.max(0, Math.min(1, left / timer.state.total)) : 0;
  return (
    <div className={`timer-badge${done ? " done" : ""}${paused ? " paused" : ""}${left > 0 && left <= 10_000 && !paused ? " soon" : ""}`} role="timer" aria-live="off" aria-label="Timer">
      <span className="timer-icon" aria-hidden="true">
        <IconTimer size={18} />
      </span>
      <span className="timer-time">{done ? "Zeit ist um" : formatTimer(left)}</span>
      {paused && <span className="timer-state">Pause</span>}
      {canControl && !done && (
        <span className="timer-controls">
          <button type="button" className="timer-btn" aria-label={paused ? "Weiter" : "Anhalten"} title={paused ? "Weiter" : "Anhalten"} onClick={() => onTimer(paused ? "resume" : "pause")}>
            {paused ? <IconPlay size={17} /> : <IconPause size={17} />}
          </button>
          <button type="button" className="timer-btn text" title="Eine Minute dazu" onClick={() => onTimer("add", 60)}>
            +1 min
          </button>
        </span>
      )}
      {canControl && (
        <button type="button" className="timer-btn" aria-label="Timer beenden" title="Timer beenden" onClick={() => onTimer("stop")}>
          <IconStop size={16} />
        </button>
      )}
      <span className="timer-progress" aria-hidden="true" style={{ transform: `scaleX(${share})` }} />
    </div>
  );
}
