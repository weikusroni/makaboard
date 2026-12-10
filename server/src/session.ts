/**
 * Board-Einstellungen und Moderation, die alle Teilnehmenden live teilen: Hintergrund, Timer, „Alle zu mir holen“.
 * Reine Funktionen (ohne Socket/Datenbank) – geprüft in tests/unit/session.test.ts.
 */

export type PaperPattern = "dots" | "grid" | "plain";
export interface Paper {
  pattern: PaperPattern;
  /** Hintergrundfarbe als #rrggbb */
  color: string;
}

const PATTERNS = new Set<PaperPattern>(["dots", "grid", "plain"]);

export function parsePaper(input: unknown): Paper | null {
  if (!input || typeof input !== "object") return null;
  const p = input as Record<string, unknown>;
  if (typeof p["pattern"] !== "string" || !PATTERNS.has(p["pattern"] as PaperPattern)) return null;
  if (typeof p["color"] !== "string" || !/^#[0-9a-f]{6}$/i.test(p["color"])) return null;
  return { pattern: p["pattern"] as PaperPattern, color: p["color"].toLowerCase() };
}

// ---------- Timer ----------

export interface TimerState {
  status: "running" | "paused";
  /** Gesamtdauer in ms (wächst mit „+1 min“) */
  total: number;
  /** Ende (Server-Zeit, ms) – nur wenn er läuft */
  endsAt: number | null;
  /** Restzeit in ms – maßgeblich, wenn er pausiert */
  remaining: number;
  /** Wer ihn zuletzt gestellt hat */
  by: string;
}

export type TimerAction =
  | { action: "start"; seconds: number }
  | { action: "add"; seconds: number }
  | { action: "pause" }
  | { action: "resume" }
  | { action: "stop" };

export const TIMER_MAX_SECONDS = 3 * 60 * 60;
/** Abgelaufene Timer bleiben noch kurz sichtbar („Zeit ist um“), dann verschwinden sie. */
export const TIMER_SHOW_DONE_MS = 2 * 60 * 1000;

export function parseTimerAction(input: unknown): TimerAction | null {
  if (!input || typeof input !== "object") return null;
  const p = input as Record<string, unknown>;
  const seconds = Number(p["seconds"]);
  switch (p["action"]) {
    case "start":
      return Number.isInteger(seconds) && seconds >= 1 && seconds <= TIMER_MAX_SECONDS ? { action: "start", seconds } : null;
    case "add":
      return Number.isInteger(seconds) && Math.abs(seconds) >= 1 && Math.abs(seconds) <= 3600 ? { action: "add", seconds } : null;
    case "pause":
    case "resume":
    case "stop":
      return { action: p["action"] };
    default:
      return null;
  }
}

/** Nächster Zustand des Timers (null = kein Timer). Unpassende Aktionen ändern nichts. */
export function applyTimer(prev: TimerState | null, a: TimerAction, now: number, by: string): TimerState | null {
  const current = liveTimer(prev, now);
  switch (a.action) {
    case "start":
      return { status: "running", total: a.seconds * 1000, endsAt: now + a.seconds * 1000, remaining: a.seconds * 1000, by };
    case "stop":
      return null;
    case "pause":
      if (!current || current.status !== "running" || current.endsAt === null) return current;
      return { ...current, status: "paused", remaining: Math.max(0, current.endsAt - now), endsAt: null, by };
    case "resume":
      if (!current || current.status !== "paused") return current;
      return { ...current, status: "running", endsAt: now + current.remaining, by };
    case "add": {
      if (!current) return current;
      const ms = a.seconds * 1000;
      if (current.status === "paused") {
        const remaining = Math.min(TIMER_MAX_SECONDS * 1000, Math.max(1000, current.remaining + ms));
        return { ...current, remaining, total: Math.max(current.total + ms, remaining), by };
      }
      const left = Math.max(0, (current.endsAt ?? now) - now);
      const remaining = Math.min(TIMER_MAX_SECONDS * 1000, Math.max(1000, left + ms));
      return { ...current, endsAt: now + remaining, remaining, total: Math.max(current.total + ms, remaining), by };
    }
  }
}

/** Timer, die längst abgelaufen sind, gelten als weg. */
export function liveTimer(t: TimerState | null, now: number): TimerState | null {
  if (!t) return null;
  if (t.status === "running" && t.endsAt !== null && now - t.endsAt > TIMER_SHOW_DONE_MS) return null;
  return t;
}

// ---------- „Alle zu mir holen“ ----------

export interface ViewBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Sichtbarer Ausschnitt (Szenen-Koordinaten) der moderierenden Person. */
export function parseView(input: unknown): ViewBox | null {
  if (!input || typeof input !== "object") return null;
  const p = input as Record<string, unknown>;
  const [x, y, width, height] = ["x", "y", "width", "height"].map((k) => Number(p[k]));
  if (![x, y, width, height].every((v) => Number.isFinite(v))) return null;
  if (Math.abs(x!) > 1e7 || Math.abs(y!) > 1e7 || width! <= 1 || height! <= 1 || width! > 1e6 || height! > 1e6) return null;
  return { x: x!, y: y!, width: width!, height: height! };
}
