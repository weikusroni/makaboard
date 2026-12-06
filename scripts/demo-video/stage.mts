/* Regie für die Aufnahme: Mausbewegungen wie ein Mensch, Tippen, Untertitel, Szenen-Takt.
 * Läuft in Node, steuert eine Playwright-Seite. */
import type { Locator, Page } from "playwright";
import { sceneHoldMs, type Cue } from "./plan.ts";

export interface Voice {
  /** Sprechdauer in ms und (falls vorhanden) Tondatei je Szenen-Id */
  get(id: string): { ms: number; audio?: string };
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export class Stage {
  readonly cues: Cue[] = [];
  private pos = { x: 720, y: 460 };
  private captionText = "";
  private spokenUntil = 0;

  readonly page: Page;
  private voice: Voice;
  /** Uhr in ms – dieselbe Basis wie die Zeitstempel der Einzelbilder */
  private now: () => number;

  // (keine Parameter-Eigenschaften: Node führt .mts ohne Übersetzung aus)
  constructor(page: Page, voice: Voice, now: () => number = () => Date.now()) {
    this.page = page;
    this.voice = voice;
    this.now = now;
  }

  /** Nach einem Seitenwechsel: Zeiger und Untertitel wiederherstellen. */
  async restore(): Promise<void> {
    await this.page.waitForFunction(() => Boolean((window as unknown as { __demo?: unknown }).__demo)).catch(() => undefined);
    await this.page.mouse.move(this.pos.x, this.pos.y);
    await this.page.evaluate((t) => (window as unknown as { __demo: { caption(t: string): void } }).__demo.caption(t), this.captionText).catch(() => undefined);
  }

  async caption(text: string): Promise<void> {
    this.captionText = text;
    await this.page.evaluate((t) => (window as unknown as { __demo: { caption(t: string): void } }).__demo.caption(t), text);
  }

  async card(title: string, subtitle = ""): Promise<void> {
    await this.page.evaluate(([t, s]) => (window as unknown as { __demo: { card(t: string, s: string): void } }).__demo.card(t, s), [title, subtitle]);
  }

  /**
   * Eine Szene: Untertitel zeigen, Sprecher starten (Zeitpunkt merken), Handlung ausführen,
   * dann stehen lassen, bis der Text zu Ende gesprochen ist.
   */
  async scene(id: string, say: string, run: () => Promise<void>): Promise<void> {
    const { ms, audio } = this.voice.get(id);
    const start = this.now();
    this.spokenUntil = start + ms;
    await this.caption(say);
    await run();
    const rest = start + sceneHoldMs(ms) - this.now();
    if (rest > 0) await sleep(rest);
    this.cues.push({ id, text: say, startMs: start, endMs: start + ms, audio });
    await this.caption("");
    await sleep(350);
  }

  /** Maus weich zu einem Element oder Punkt bewegen (Dauer nach Entfernung). */
  async moveTo(target: Locator | { x: number; y: number }, opts: { dx?: number; dy?: number } = {}): Promise<{ x: number; y: number }> {
    let to: { x: number; y: number };
    if ("boundingBox" in target) {
      await target.scrollIntoViewIfNeeded().catch(() => undefined);
      const box = await target.boundingBox();
      if (!box) throw new Error("Element nicht sichtbar");
      to = { x: box.x + box.width / 2 + (opts.dx ?? 0), y: box.y + box.height / 2 + (opts.dy ?? 0) };
    } else to = { x: target.x + (opts.dx ?? 0), y: target.y + (opts.dy ?? 0) };
    const from = { ...this.pos };
    const dist = Math.hypot(to.x - from.x, to.y - from.y);
    const duration = Math.min(950, Math.max(260, dist * 0.9));
    // nach der Uhr statt nach Schritten: jeder mouse.move kostet Zeit, die Dauer bleibt trotzdem gleich
    const bend = Math.min(60, dist * 0.08);
    const t0 = Date.now();
    for (;;) {
      const raw = Math.min(1, (Date.now() - t0) / duration);
      const t = ease(raw);
      const arc = Math.sin(Math.PI * t) * bend;
      const x = from.x + (to.x - from.x) * t + (dist ? (-(to.y - from.y) / dist) * arc : 0);
      const y = from.y + (to.y - from.y) * t + (dist ? ((to.x - from.x) / dist) * arc : 0);
      await this.page.mouse.move(x, y);
      if (raw >= 1) break;
      await sleep(12);
    }
    this.pos = to;
    return to;
  }

  async click(target: Locator | { x: number; y: number }, opts: { dx?: number; dy?: number } = {}): Promise<void> {
    const p = await this.moveTo(target, opts);
    await sleep(140);
    await this.page.mouse.down();
    await sleep(70);
    await this.page.mouse.up();
    this.pos = p;
    await sleep(220);
  }

  /** Ziehen mit gedrückter Maustaste (z. B. Laserpointer, Bereich aufziehen). */
  async drag(path: { x: number; y: number }[], speedMsPerPx = 2.2): Promise<void> {
    if (path.length === 0) return;
    await this.moveTo(path[0]);
    await this.page.mouse.down();
    if (path.length < 2) {
      await this.page.mouse.up();
      return;
    }
    // Gesamtdauer aus der Weglänge, Position nach der Uhr
    const lens = path.slice(1).map((b, i) => Math.hypot(b.x - path[i].x, b.y - path[i].y));
    const total = lens.reduce((a, b) => a + b, 0);
    const duration = Math.min(1400, Math.max(300, total * speedMsPerPx));
    const t0 = Date.now();
    for (;;) {
      const k = Math.min(1, (Date.now() - t0) / duration);
      let d = ease(k) * total;
      let i = 0;
      while (i < lens.length - 1 && d > lens[i]) d -= lens[i++];
      const a = path[i];
      const b = path[i + 1];
      const f = lens[i] ? Math.min(1, d / lens[i]) : 1;
      await this.page.mouse.move(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f);
      if (k >= 1) break;
      await sleep(12);
    }
    await this.page.mouse.up();
    this.pos = path[path.length - 1];
  }

  /** Tippen in menschlichem Tempo (leicht unregelmäßig). */
  async type(text: string, cps = 20): Promise<void> {
    for (const ch of text) {
      await this.page.keyboard.type(ch);
      await sleep(1000 / cps + (Math.random() - 0.5) * 40);
    }
  }

  async press(key: string): Promise<void> {
    await this.page.keyboard.press(key);
    await sleep(180);
  }

  /** Warten, bis der Sprechertext der laufenden Szene zu Ende ist (plus Nachlauf). */
  async untilSpoken(extraMs = 0): Promise<void> {
    const rest = this.spokenUntil + extraMs - this.now();
    if (rest > 0) await sleep(rest);
  }

  pause(ms: number): Promise<void> {
    return sleep(ms);
  }
}
