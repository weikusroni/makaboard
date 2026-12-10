/** Geteilter Board-Zustand neben den Elementen: Hintergrund, Timer, „Alle zu mir holen“ (Gegenstück: server/src/session.ts). */

export type PaperPattern = "dots" | "grid" | "plain";
export interface Paper {
  pattern: PaperPattern;
  color: string;
}

export const DEFAULT_PAPER: Paper = { pattern: "dots", color: "#efeee8" };

/** Helle Hintergründe, auf denen Post-its und schwarze Schrift gut lesbar bleiben – plus zwei dunkle. */
export const PAPER_COLORS: readonly { value: string; name: string }[] = [
  { value: "#efeee8", name: "Papier" },
  { value: "#ffffff", name: "Weiß" },
  { value: "#f1f3f5", name: "Hellgrau" },
  { value: "#f6f0e1", name: "Sand" },
  { value: "#e9f5ee", name: "Mint" },
  { value: "#e8f1fb", name: "Himmel" },
  { value: "#f1edf9", name: "Flieder" },
  { value: "#fbeef0", name: "Rosé" },
  { value: "#2f3a35", name: "Tafel" },
  { value: "#1f2430", name: "Nacht" },
];

export const PAPER_PATTERNS: readonly { value: PaperPattern; name: string }[] = [
  { value: "dots", name: "Punkte" },
  { value: "grid", name: "Kästchen" },
  { value: "plain", name: "Leer" },
];

/** Dunkle Farbe? (dann helles Raster und heller Hinweistext) */
export function isDark(color: string): boolean {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  if (!m) return false;
  const [r, g, b] = [m[1], m[2], m[3]].map((h) => parseInt(h!, 16) / 255) as [number, number, number];
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b) < 0.25;
}

export interface TimerState {
  status: "running" | "paused";
  total: number;
  endsAt: number | null;
  remaining: number;
  by: string;
}

/** Timer mit Uhrzeit-Abgleich: offset = Server-Zeit − eigene Zeit beim Empfang. */
export interface SharedTimer {
  state: TimerState;
  offset: number;
}

/** Restzeit in ms (0 = abgelaufen). */
export function timerLeft(t: SharedTimer, now = Date.now()): number {
  if (t.state.status === "paused" || t.state.endsAt === null) return Math.max(0, t.state.remaining);
  return Math.max(0, t.state.endsAt - (now + t.offset));
}

export function formatTimer(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = h ? String(m).padStart(2, "0") : String(m);
  return `${h ? `${h}:` : ""}${mm}:${String(s).padStart(2, "0")}`;
}

export interface ViewBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Ausschnitt einer anderen Person so einpassen, dass er ganz zu sehen ist (Zoom/Scroll für Excalidraw). */
export function fitView(view: ViewBox, width: number, height: number): { zoom: number; scrollX: number; scrollY: number } {
  const zoom = Math.min(30, Math.max(0.1, Math.min(width / view.width, height / view.height)));
  const cx = view.x + view.width / 2;
  const cy = view.y + view.height / 2;
  return { zoom, scrollX: width / 2 / zoom - cx, scrollY: height / 2 / zoom - cy };
}

let audio: AudioContext | null = null;

/** Gong am Ende des Timers – synthetisch (keine Tondatei, keine Lizenzfragen). */
export function playGong() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    audio ??= new Ctx();
    const ctx = audio;
    if (ctx.state === "suspended") void ctx.resume();
    const t = ctx.currentTime + 0.02;
    const out = ctx.createGain();
    out.gain.value = 0.32;
    out.connect(ctx.destination);
    // Grundton und unharmonische Obertöne wie bei einer Klangschale
    for (const [freq, gain, decay] of [
      [196, 1, 4.2],
      [392.8, 0.5, 3.2],
      [523.5, 0.32, 2.6],
      [786, 0.2, 1.8],
      [1043, 0.12, 1.2],
    ] as const) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      osc.connect(g).connect(out);
      osc.start(t);
      osc.stop(t + decay + 0.05);
    }
  } catch {
    // ohne Ton geht es auch
  }
}
