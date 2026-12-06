/* Bildschirmfotos für README und GitHub-Seite neu erzeugen: baut ein Beispiel-Board im echten Browser auf
 * und fotografiert es. Gleiche Voraussetzungen wie das Produktvideo (docs/DEMOVIDEO.md).
 * Start:  NODE_PATH=$(npm root -g) npm run demo:screenshots
 * Ergebnis: docs/screenshots/*.png (überschreibt die vorhandenen) */
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "playwright";
import { loginAs, setupTeamRoom } from "./session.mts";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const require = createRequire(import.meta.url);
const { chromium } = require("playwright") as typeof import("playwright");

const APP = process.env.APP_URL || "http://localhost:3000";
const OUT = path.resolve(process.env.SHOTS_OUT || path.join(root, "docs/screenshots"));
const FIXTURES = path.join(root, "tests/fixtures");
const VIEW = { width: 1440, height: 900 };
const SCALE = 1.5;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const log = (m: string) => console.log(`[fotos] ${m}`);

type El = { id: string; type: string; x: number; y: number; width: number; height: number; text?: string; containerId?: string | null; customData?: Record<string, unknown> };
type Api = {
  getSceneElements(): El[];
  getAppState(): { scrollX: number; scrollY: number; zoom: { value: number }; offsetLeft: number; offsetTop: number; selectedElementIds: Record<string, boolean> };
  updateScene(s: unknown): void;
  scrollToContent(el?: unknown, o?: unknown): void;
};
declare global {
  interface Window {
    __tb: { api: Api };
  }
}

/** Bildmitte auf Szenenpunkt setzen (neue Elemente landen in der Bildmitte). */
async function view(page: Page, cx: number, cy: number, zoom = 1): Promise<void> {
  await page.evaluate(
    ([x, y, z]) => {
      const a = window.__tb.api;
      a.updateScene({ appState: { selectedElementIds: {}, zoom: { value: z }, scrollX: window.innerWidth / 2 / z - x, scrollY: window.innerHeight / 2 / z - y } });
    },
    [cx, cy, zoom] as const,
  );
  await sleep(250);
}

type Pick = "all" | "frame" | "postit" | "file" | `group:${string}`;
async function fit(page: Page, pick: Pick, factor = 0.9): Promise<void> {
  await page.evaluate(
    ([k, f]) => {
      const a = window.__tb.api;
      const els = a.getSceneElements();
      const sel =
        k === "all"
          ? els
          : k === "frame"
            ? els.filter((e) => e.type === "frame")
            : k.startsWith("group:")
              ? els.filter((e) => ((e as unknown as { groupIds: string[] }).groupIds || []).includes(k.slice(6)))
              : els.filter((e) => e.customData && e.customData.tb === k);
      a.updateScene({ appState: { selectedElementIds: {} } });
      a.scrollToContent(sel, { fitToViewport: true, viewportZoomFactor: f, animate: false });
    },
    [pick, factor] as const,
  );
  await sleep(700);
}

const ids = (page: Page) => page.evaluate(() => window.__tb.api.getSceneElements().map((e) => e.id));

/** Alle seit `before` neuen Elemente gemeinsam verschieben, sodass ihre linke obere Ecke bei (x, y) liegt. Liefert die neue Box. */
async function place(page: Page, before: string[], x: number, y: number): Promise<{ x: number; y: number; w: number; h: number }> {
  const box = await page.evaluate(
    ([old, tx, ty]) => {
      const a = window.__tb.api;
      const known = new Set(old);
      const els = a.getSceneElements() as (El & { version: number; versionNonce: number; updated: number })[];
      const fresh = els.filter((e) => !known.has(e.id));
      if (!fresh.length) return null;
      const minX = Math.min(...fresh.map((e) => e.x));
      const minY = Math.min(...fresh.map((e) => e.y));
      const maxX = Math.max(...fresh.map((e) => e.x + e.width));
      const maxY = Math.max(...fresh.map((e) => e.y + e.height));
      const dx = tx - minX;
      const dy = ty - minY;
      a.updateScene({
        elements: els.map((e) =>
          known.has(e.id) ? e : { ...e, x: e.x + dx, y: e.y + dy, version: e.version + 1, versionNonce: Math.floor(Math.random() * 2 ** 31), updated: Date.now() },
        ),
        appState: { selectedElementIds: {} },
      });
      return { x: tx, y: ty, w: maxX - minX, h: maxY - minY };
    },
    [before, x, y] as const,
  );
  if (!box) throw new Error("nichts Neues zum Verschieben");
  await sleep(300);
  return box;
}

/** Elemente einer selbst angelegten Tabelle (Gruppe der Zelle mit diesem Text) */
async function tableGroup(page: Page, text: string): Promise<string | null> {
  return page.evaluate((t) => {
    const els = window.__tb.api.getSceneElements() as (El & { groupIds: string[] })[];
    // nur Beschriftungen von Tabellenzellen (ein Post-it kann denselben Text tragen)
    for (const label of els) {
      if (label.type !== "text" || !label.containerId) continue;
      if (String((label as unknown as { originalText?: string }).originalText ?? label.text ?? "").replace(/\u200b/g, "") !== t) continue;
      const cell = els.find((e) => e.id === label.containerId);
      if (cell && cell.customData && cell.customData.tb === "table") return cell.groupIds[0] ?? null;
    }
    return null;
  }, text);
}

async function toScreen(page: Page, x: number, y: number) {
  return page.evaluate(([sx, sy]) => {
    const s = window.__tb.api.getAppState();
    return { x: s.offsetLeft + (sx + s.scrollX) * s.zoom.value, y: s.offsetTop + (sy + s.scrollY) * s.zoom.value };
  }, [x, y] as const);
}

async function postit(page: Page, at: [number, number], color: string, text: string): Promise<void> {
  await view(page, at[0], at[1]);
  await page.locator(".toolbar").getByRole("button", { name: "Post-it", exact: true }).click();
  await page.getByLabel(`Post-it ${color}`).click();
  await page.waitForSelector("textarea.excalidraw-wysiwyg", { timeout: 5000 });
  await page.keyboard.type(text);
  await page.keyboard.press("Escape");
  await page.waitForSelector("textarea.excalidraw-wysiwyg", { state: "detached", timeout: 5000 });
  await page.keyboard.press("Escape");
}

async function lean(page: Page, at: [number, number], label: RegExp): Promise<void> {
  await view(page, at[0], at[1], 0.3);
  await page.locator(".toolbar").getByRole("button", { name: /^Lean-Werkzeuge/ }).click();
  await page.getByRole("menuitem", { name: label }).click();
  await sleep(900);
  await page.keyboard.press("Escape");
}

/** Text in ein Feld der Vorlage schreiben (Feld = Rechteck mit gebundenem Text `placeholder`, n-tes von oben links). */
async function fillBox(page: Page, placeholder: string, index: number, text: string): Promise<void> {
  const c = await page.evaluate(
    ([ph, i]) => {
      const els = window.__tb.api.getSceneElements();
      const boxes = els
        .filter((e) => e.type === "text" && e.text === ph && e.containerId)
        .map((t) => els.find((e) => e.id === t.containerId))
        .filter((e): e is El => Boolean(e))
        .sort((a, b) => a.y - b.y || a.x - b.x);
      const b = boxes[i];
      return b ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : null;
    },
    [placeholder, index] as const,
  );
  if (!c) throw new Error(`Feld „${placeholder}“ #${index} nicht gefunden`);
  await view(page, c.x, c.y, 1);
  const p = await toScreen(page, c.x, c.y);
  await page.mouse.dblclick(p.x, p.y);
  await page.waitForSelector("textarea.excalidraw-wysiwyg", { timeout: 5000 });
  await page.keyboard.press("Control+a");
  await page.keyboard.type(text);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
}

/** Bildschirmausschnitt um die gewählten Elemente (mit Rand), für kleine Bilder in der README-Tabelle. */
async function around(page: Page, pick: Pick, pad = 70, only?: number[]): Promise<{ x: number; y: number; width: number; height: number }> {
  const r = await page.evaluate(
    ([k, idx]) => {
      const a = window.__tb.api;
      const st = a.getAppState();
      const els = a.getSceneElements();
      const sel = k.startsWith("group:")
        ? els.filter((e) => ((e as unknown as { groupIds: string[] }).groupIds || []).includes(k.slice(6)))
        : els.filter((e) => e.customData && e.customData.tb === k);
      const chosen = idx ? sel.filter((_, i) => idx.includes(i)) : sel;
      const z = st.zoom.value;
      const xs = chosen.flatMap((e) => [(e.x + st.scrollX) * z + st.offsetLeft, (e.x + e.width + st.scrollX) * z + st.offsetLeft]);
      const ys = chosen.flatMap((e) => [(e.y + st.scrollY) * z + st.offsetTop, (e.y + e.height + st.scrollY) * z + st.offsetTop]);
      return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
    },
    [pick, only ?? null] as const,
  );
  const x = Math.max(0, Math.floor(r.x0 - pad));
  const y = Math.max(0, Math.floor(r.y0 - pad));
  return { x, y, width: Math.min(VIEW.width - x, Math.ceil(r.x1 - r.x0 + 2 * pad)), height: Math.min(VIEW.height - y, Math.ceil(r.y1 - r.y0 + 2 * pad)) };
}

async function shot(page: Page, name: string, clip?: { x: number; y: number; width: number; height: number }): Promise<void> {
  await page.mouse.move(VIEW.width - 4, VIEW.height - 4);
  await sleep(400);
  await page.screenshot({ path: path.join(OUT, `${name}.png`), clip });
  log(`${name}.png`);
}

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ["--no-sandbox", "--hide-scrollbars"] });
try {
  const opts = { viewport: VIEW, scale: SCALE };
  const ben = await loginAs(browser, APP, { login: "ben.weber", name: "Ben Weber" }, opts);
  const { page: a } = await loginAs(browser, APP, { login: "anna.berger", name: "Anna Berger" }, opts);
  const roomId = await setupTeamRoom(a, "KVP Linie 3", "ben.weber@example.com");
  await a.goto(`${APP}/r/${roomId}`);
  await a.getByRole("button", { name: "Neues Board" }).first().click();
  await a.fill("input[maxlength='120']", "Workshop Rüstzeit Linie 3");
  await a.getByRole("button", { name: "Anlegen", exact: true }).click();
  await a.waitForURL(/\/b\//);
  const boardId = a.url().split("/b/")[1];
  await a.waitForSelector(".status-dot.connected", { timeout: 20000 });
  await a.waitForFunction(() => Boolean(window.__tb), null, { timeout: 20000 });

  // --- Inhalt aufbauen ---
  log("Post-its");
  const notes: [string, string][] = [
    ["Gelb", "Werkzeug suchen dauert"],
    ["Rosa", "Material fehlt am Platz"],
    ["Blau", "Einstellwerte unklar"],
    ["Grün", "Rüstwagen vorbereiten"],
    ["Orange", "Checkliste fürs Umrüsten"],
    ["Lila", "Wer macht was beim Rüsten?"],
  ];
  for (let i = 0; i < notes.length; i += 1) {
    const before = await ids(a);
    await postit(a, [0, 0], notes[i][0], notes[i][1]);
    await place(a, before, (i % 3) * 250, Math.floor(i / 3) * 250);
  }

  log("Mindmap");
  let before = await ids(a);
  await view(a, 0, 0, 0.6);
  await a.locator(".toolbar").getByRole("button", { name: "Mindmap", exact: true }).click();
  await a.getByRole("menuitem", { name: /Projekt planen/ }).click();
  await a.getByRole("button", { name: "Einfügen" }).click();
  await sleep(900);
  await a.keyboard.press("Escape");
  const mm = await place(a, before, 0, 620);

  log("Dateien");
  before = await ids(a);
  await view(a, 0, 0, 0.8);
  await a.setInputFiles('[data-testid="file-input"]', ["Wartungsplan_KW49.pdf", "Stillstaende_Oktober.xlsx", "Protokoll_Schichtuebergabe.docx"].map((f) => path.join(FIXTURES, f)));
  await a.waitForFunction(() => window.__tb.api.getSceneElements().filter((e) => e.customData && e.customData.tb === "file").length === 3, null, { timeout: 20000 });
  await sleep(1500);
  const files = await place(a, before, 0, mm.y + mm.h + 140);

  log("Tabelle");
  before = await ids(a);
  await view(a, 0, 0, 1);
  await a.locator(".toolbar").getByRole("button", { name: /^Tabelle/ }).click();
  await a.waitForSelector("textarea.excalidraw-wysiwyg", { timeout: 5000 });
  for (const t of ["Maßnahme", "Wer", "Bis wann", "Rüstwagen vorbereiten", "Ben", "KW 51", "Checkliste Umrüsten", "Anna", "KW 2"]) {
    await a.keyboard.type(t);
    await a.keyboard.press("Tab");
    await sleep(200);
  }
  await a.keyboard.press("Escape");
  await a.keyboard.press("Escape");
  await sleep(600);
  await place(a, before, 0, files.y + files.h + 140);
  const group = await tableGroup(a, "Rüstwagen vorbereiten");
  if (!group) throw new Error("Tabelle nicht gefunden");
  const table = `group:${group}` as const;

  log("Problemlösungsstory");
  const right = Math.max(mm.x + mm.w, files.x + files.w, 750) + 200;
  before = await ids(a);
  await lean(a, [0, 0], /Problemlösungsstory mit N5W-Baum/);
  await place(a, before, right, 0);
  await fillBox(a, "weil …", 0, "weil der Rüstwagen fehlt");
  await fillBox(a, "weil …", 0, "weil keiner ihn bestückt");
  await fillBox(a, "weil …", 3, "weil Teile gesucht werden");

  // Ben öffnet das Board
  await ben.page.goto(`${APP}/b/${boardId}`);
  await ben.page.waitForSelector(".status-dot.connected", { timeout: 20000 });
  await ben.page.waitForFunction(() => Boolean(window.__tb), null, { timeout: 20000 });

  // --- Fotos ---
  // 1) Überblick
  await fit(a, "all", 0.92);
  await shot(a, "board");

  // 2) Post-its: Ausschnitt mit offener Farbauswahl
  await fit(a, "postit", 0.55);
  await a.locator(".toolbar").getByRole("button", { name: "Post-it", exact: true }).click();
  await sleep(400);
  await shot(a, "sticky-notes");
  await a.keyboard.press("Escape");

  // 3) Lean-Vorlage
  // obere Hälfte mit 5×Warum-Baum, lesbar
  const f = await a.evaluate(() => {
    const fr = window.__tb.api.getSceneElements().find((e) => e.type === "frame");
    return fr ? { x: fr.x, y: fr.y, w: fr.width, h: fr.height } : null;
  });
  if (f) {
    const z = Math.min(1, (VIEW.width - 140) / f.w);
    await view(a, f.x + f.w / 2 - 40 / z, f.y + (VIEW.height / 2 - 60) / z, z);
  }
  await shot(a, "lean");

  // 4) Dateien
  await fit(a, "file", 0.8);
  await shot(a, "files", await around(a, "file", 60));

  // 5) Tabelle, Ben schreibt gerade in einer Zelle
  await fit(a, table, 0.6);
  const annaView = await a.evaluate(() => {
    const st = window.__tb.api.getAppState();
    return { scrollX: st.scrollX, scrollY: st.scrollY, zoom: st.zoom };
  });
  await ben.page.evaluate((v) => window.__tb.api.updateScene({ appState: v }), annaView);
  // Ben wählt die Zelle „KW 2“ und schreibt hinein (Enter öffnet die Bearbeitung wie im Endetest)
  const cell = await ben.page.evaluate(() => {
    const els = window.__tb.api.getSceneElements();
    const label = els.find((e) => e.type === "text" && String((e as unknown as { originalText?: string }).originalText ?? e.text ?? "").replace(/\u200b/g, "") === "KW 2");
    const c = label && els.find((e) => e.id === label.containerId);
    if (!c) return null;
    window.__tb.api.updateScene({ appState: { selectedElementIds: { [c.id]: true } } });
    return { x: c.x + c.width / 2, y: c.y + c.height / 2 };
  });
  if (cell) {
    const p = await toScreen(ben.page, cell.x, cell.y);
    await ben.page.mouse.move(p.x - 60, p.y + 30, { steps: 10 });
    await ben.page.evaluate(() => document.querySelector(".excalidraw__canvas.interactive")?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    await ben.page.waitForSelector("textarea.excalidraw-wysiwyg", { timeout: 5000 });
    await ben.page.keyboard.press("Control+a");
    await ben.page.keyboard.type("KW 1", { delay: 50 });
    await sleep(800);
  }
  await shot(a, "table", await around(a, table, 90));
  await ben.page.keyboard.press("Escape");
  await ben.page.keyboard.press("Escape");

  // 6) Wer schreibt gerade: Ben bearbeitet ein Post-it (untere Reihe, Zoom 1)
  await view(a, 360, 350, 1);
  const view2 = await a.evaluate(() => {
    const s = window.__tb.api.getAppState();
    return { scrollX: s.scrollX, scrollY: s.scrollY, zoom: s.zoom };
  });
  await ben.page.evaluate((v) => window.__tb.api.updateScene({ appState: v }), view2);
  await ben.page.evaluate(() => {
    const a2 = window.__tb.api;
    const p = a2.getSceneElements().filter((e) => e.customData && e.customData.tb === "postit")[4];
    a2.updateScene({ appState: { selectedElementIds: { [p.id]: true } } });
  });
  await ben.page.evaluate(() => document.querySelector(".excalidraw__canvas.interactive")?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  await ben.page.waitForSelector("textarea.excalidraw-wysiwyg", { timeout: 5000 });
  await ben.page.keyboard.press("End");
  await ben.page.keyboard.type(" – mache ich!", { delay: 50 });
  await a.waitForFunction(() => document.querySelector(".presence-tag.editing"), null, { timeout: 6000 }).catch(() => undefined);
  await sleep(500);
  await shot(a, "presence", await around(a, "postit", 70, [3, 4]));
  await ben.page.keyboard.press("Escape");
  await ben.page.keyboard.press("Escape");

  // 7) Reaktionen: Ben und Anna reagieren auf ein Post-it (obere Reihe, Zoom 1)
  await view(a, 360, 100, 1);
  // über „Reagieren“ in der Kontextleiste des ausgewählten Post-its
  for (const [page, emoji] of [
    [ben.page, "Daumen hoch"],
    [ben.page, "Top"],
    [a, "Herz"],
    [a, "Daumen hoch"],
  ] as const) {
    await page.evaluate(() => {
      const api = window.__tb.api;
      const p = api.getSceneElements().find((e) => e.customData && e.customData.tb === "postit");
      if (p) api.updateScene({ appState: { selectedElementIds: { [p.id]: true } } });
    });
    await page.locator(".selection-bar").getByRole("button", { name: /Reagieren/ }).click({ timeout: 5000 });
    await page.getByRole("menuitemcheckbox", { name: emoji }).click();
    await sleep(500);
    await page.keyboard.press("Escape");
    await page.evaluate(() => window.__tb.api.updateScene({ appState: { selectedElementIds: {} } }));
  }
  await sleep(800);
  await shot(a, "reactions", await around(a, "postit", 70, [0, 1]));

  // 8) Drucken / PDF
  await fit(a, "all", 0.9);
  await a.keyboard.press("Control+p");
  await a.waitForSelector("text=Drucken / PDF", { timeout: 8000 });
  await a.getByLabel("Papierformat").selectOption("A1");
  await sleep(1200);
  await shot(a, "print");
  await a.getByRole("button", { name: "Abbrechen" }).click();
  await ben.context.close();
} finally {
  await browser.close();
}
