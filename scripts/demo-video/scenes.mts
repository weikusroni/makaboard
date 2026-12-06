/* Drehbuch des Produktvideos. Hier Texte und Abläufe ändern – sonst nichts.
 * Jede Szene: id (Dateiname der Stimme), say (Sprechertext = Untertitel), run (Handlung).
 * Szenen laufen so lange, bis Handlung UND Sprechertext fertig sind. */
import type { Page } from "playwright";
import type { SceneText } from "./plan.ts";
import type { Stage } from "./stage.mts";

export interface DemoContext {
  app: string;
  /** Raum, in dem das Board entsteht (vorab angelegt, Ben ist Mitglied) */
  roomId: string;
  /** zweite Person für die Live-Zusammenarbeit (wird nicht aufgenommen) */
  ben: Page;
  boardId?: string;
}

export interface Scene extends SceneText {
  run(s: Stage, ctx: DemoContext): Promise<void>;
}

type Api = {
  getSceneElements(): { id: string; type: string; x: number; y: number; width: number; height: number; customData?: Record<string, unknown> }[];
  getAppState(): { scrollX: number; scrollY: number; zoom: { value: number }; offsetLeft: number; offsetTop: number; selectedElementIds: Record<string, boolean> };
  updateScene(s: unknown): void;
  scrollToContent(el?: unknown, o?: unknown): void;
};
const api = (page: Page) => page.evaluate.bind(page);

/** Board-Ausschnitt animiert auf Elemente setzen (Kamerafahrt). */
async function focus(page: Page, filter: "all" | "lean" | "postits", zoomFactor = 0.85): Promise<void> {
  await api(page)(
    ([f, z]) => {
      const a = (window as unknown as { __tb: { api: Api } }).__tb.api;
      const els = a.getSceneElements();
      const pick =
        f === "lean" ? els.filter((e) => e.type === "frame") : f === "postits" ? els.filter((e) => e.customData && e.customData.tb === "postit") : els;
      a.updateScene({ appState: { selectedElementIds: {} } });
      a.scrollToContent(pick.length ? pick : undefined, { fitToViewport: true, viewportZoomFactor: z, animate: true, duration: 900 });
    },
    [filter, zoomFactor] as const,
  );
  await page.waitForTimeout(1000);
}

/** Kamerafahrt: Bildmitte auf Szenenpunkt (cx, cy) mit Zoom, weich animiert. */
async function camera(page: Page, to: { cx: number; cy: number; zoom: number }, ms = 1100): Promise<void> {
  await api(page)(
    ([t, d]) =>
      new Promise<void>((done) => {
        const a = (window as unknown as { __tb: { api: Api } }).__tb.api;
        const s0 = a.getAppState();
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const z0 = s0.zoom.value;
        // aktuelle Bildmitte in Szenenkoordinaten
        const c0 = { x: vw / 2 / z0 - s0.scrollX, y: vh / 2 / z0 - s0.scrollY };
        const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
        const start = performance.now();
        const step = (now: number) => {
          const k = ease(Math.min(1, (now - start) / d));
          const z = z0 * (t.zoom / z0) ** k; // Zoom logarithmisch – wirkt gleichmäßig
          const cx = c0.x + (t.cx - c0.x) * k;
          const cy = c0.y + (t.cy - c0.y) * k;
          a.updateScene({ appState: { zoom: { value: z }, scrollX: vw / 2 / z - cx, scrollY: vh / 2 / z - cy } });
          if (k < 1) requestAnimationFrame(step);
          else done();
        };
        requestAnimationFrame(step);
      }),
    [to, ms] as const,
  );
}

/** Rahmen der Lean-Vorlage (erster Rahmen auf dem Board) */
async function leanFrame(page: Page): Promise<{ x: number; y: number; w: number; h: number } | null> {
  return api(page)(() => {
    const f = (window as unknown as { __tb: { api: Api } }).__tb.api.getSceneElements().find((e) => e.type === "frame");
    return f ? { x: f.x, y: f.y, w: f.width, h: f.height } : null;
  });
}

/** Szenenpunkt → Bildschirmpunkt */
async function toScreen(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  return api(page)(
    ([sx, sy]) => {
      const s = (window as unknown as { __tb: { api: Api } }).__tb.api.getAppState();
      return { x: s.offsetLeft + (sx + s.scrollX) * s.zoom.value, y: s.offsetTop + (sy + s.scrollY) * s.zoom.value };
    },
    [x, y] as const,
  );
}

async function postit(s: Stage, color: string, text: string, shiftX = 0): Promise<void> {
  const page = s.page;
  await s.click(page.locator(".toolbar").getByRole("button", { name: "Post-it", exact: true }));
  await s.click(page.getByLabel(`Post-it ${color}`));
  await page.waitForSelector("textarea.excalidraw-wysiwyg", { timeout: 5000 });
  await s.type(text);
  await s.pause(250);
  await s.press("Escape");
  if (!shiftX) return;
  // fertiges Post-it (noch ausgewählt) zur Seite ziehen – wie an der Tafel umhängen
  const box = await api(page)(() => {
    const a = (window as unknown as { __tb: { api: Api } }).__tb.api;
    const id = Object.keys(a.getAppState().selectedElementIds)[0];
    const el = a.getSceneElements().find((e) => e.id === id);
    return el ? { x: el.x + el.width / 2, y: el.y + el.height * 0.75 } : null;
  });
  if (!box) return;
  const p = await toScreen(page, box.x, box.y);
  await s.drag([p, { x: p.x + shiftX * 0.6, y: p.y - 6 }, { x: p.x + shiftX, y: p.y }]);
  await s.pause(200);
}

export const scenes: Scene[] = [
  {
    id: "intro",
    say: "Das ist MakaBoard – das Whiteboard für Lean-Teams, das ihr selbst betreibt.",
    // Aussprache für die Sprachsynthese (Untertitel bleibt „say“)
    speak: "Das ist Makabord – das Weitbord für Lien-Tiems, das ihr selbst betreibt.",
    async run(s) {
      await s.card("MakaBoard", "Das Whiteboard für Lean-Teams – selbst gehostet, Open Source");
      await s.untilSpoken(400);
      await s.card("");
      await s.pause(500);
    },
  },
  {
    id: "board",
    say: "Ein Board ist in Sekunden angelegt – im eigenen Team-Raum, mit Rechten für Bearbeiter und Leser.",
    // Aussprache für die Sprachsynthese (Untertitel bleibt „say“)
    speak: "Ein Bord ist in Sekunden angelegt – im eigenen Tiem-Raum, mit Rechten für Bearbeiter und Leser.",
    async run(s, ctx) {
      const page = s.page;
      await s.click(page.getByRole("button", { name: "Neues Board" }).first());
      const name = page.locator("input[maxlength='120']");
      await s.click(name);
      await s.type("Rüstzeit Linie 3");
      await s.click(page.getByRole("button", { name: "Anlegen", exact: true }));
      await page.waitForURL(/\/b\//);
      ctx.boardId = page.url().split("/b/")[1];
      await page.waitForSelector(".status-dot.connected", { timeout: 20000 });
      await page.waitForFunction(() => Boolean((window as unknown as { __tb?: unknown }).__tb), null, { timeout: 20000 });
      await s.restore();
    },
  },
  {
    id: "postits",
    say: "Ideen sammelt ihr wie an der Tafel: Post-its in Farbe, direkt beschriftet.",
    // Aussprache für die Sprachsynthese (Untertitel bleibt „say“)
    speak: "Ideen sammelt ihr wie an der Tafel: Post-Its in Farbe, direkt beschriftet.",
    async run(s) {
      await postit(s, "Gelb", "Werkzeug suchen", -250);
      await postit(s, "Rosa", "Material fehlt");
      await postit(s, "Grün", "Werte unklar", 250);
    },
  },
  {
    id: "lean",
    say: "Die Lean-Werkzeuge bringen fertige Vorlagen mit: Problemlösungsstory mit 5-Warum-Baum, Ishikawa, Kata, SIPOC, Makigami und Wertstrom.",
    // Aussprache für die Sprachsynthese (Untertitel bleibt „say“)
    speak: "Die Lien-Werkzeuge bringen fertige Vorlagen mit: Problemlösungs-Stori mit Fünf-Warum-Baum, Ishikawa, Kata, Sipock, Makigami und Wertstrom.",
    async run(s) {
      const page = s.page;
      // Platz schaffen: Ausschnitt nach rechts schieben, damit die Vorlage die Post-its nicht verdeckt
      const here = await api(page)(() => {
        const st = (window as unknown as { __tb: { api: Api } }).__tb.api.getAppState();
        return { cx: window.innerWidth / 2 / st.zoom.value - st.scrollX, cy: window.innerHeight / 2 / st.zoom.value - st.scrollY, zoom: st.zoom.value };
      });
      await camera(page, { cx: here.cx + 3200, cy: here.cy, zoom: here.zoom }, 700);
      await s.click(page.locator(".toolbar").getByRole("button", { name: /^Lean-Werkzeuge/ }));
      await s.pause(500);
      // einmal durchs Menü fahren, damit man die Auswahl sieht, dann die PLS nehmen
      for (const name of [/^Makigami/, /^SIPOC/, /^Kata-Storyboard/]) {
        await s.moveTo(page.getByRole("menuitem", { name }));
        await s.pause(350);
      }
      const item = page.getByRole("menuitem", { name: /Problemlösungsstory mit N5W-Baum/ });
      await s.moveTo(item);
      await s.pause(400);
      await s.click(item);
      await s.pause(600);
      await s.press("Escape"); // Auswahl aufheben, Kontextleiste weg
      const f = await leanFrame(page);
      if (f) {
        const vw = page.viewportSize()?.width ?? 1440;
        await focus(page, "lean", 0.92);
        await s.pause(900);
        // dann näher ran: obere Hälfte mit 5-Warum-Baum lesbar
        const zoom = Math.min(1, (vw * 0.92) / f.w);
        await camera(page, { cx: f.x + f.w / 2, cy: f.y + (810 / 2 / zoom) * 0.92, zoom }, 1400);
      }
    },
  },
  {
    id: "live",
    say: "Das Team arbeitet live zusammen. Jeder sieht Änderungen und Mauszeiger der anderen sofort.",
    // Aussprache für die Sprachsynthese (Untertitel bleibt „say“)
    speak: "Das Tiem arbeitet leif zusammen. Jeder sieht Änderungen und Mauszeiger der anderen sofort.",
    async run(s, ctx) {
      const page = s.page;
      const ben = ctx.ben;
      await ben.goto(`${ctx.app}/b/${ctx.boardId}`);
      await ben.waitForSelector(".status-dot.connected", { timeout: 20000 });
      await ben.waitForFunction(() => Boolean((window as unknown as { __tb?: unknown }).__tb), null, { timeout: 20000 });
      // Ben sieht denselben Ausschnitt wie Anna
      const view = await api(page)(() => {
        const st = (window as unknown as { __tb: { api: Api } }).__tb.api.getAppState();
        return { scrollX: st.scrollX, scrollY: st.scrollY, zoom: st.zoom };
      });
      await api(ben)((v) => (window as unknown as { __tb: { api: Api } }).__tb.api.updateScene({ appState: v }), view);
      // Bens Mauszeiger wandert über das Board (wird live an Anna übertragen)
      const frame = await leanFrame(page);
      if (frame) {
        const pts = [
          [0.15, 0.2],
          [0.35, 0.35],
          [0.55, 0.3],
          [0.5, 0.55],
        ];
        for (const [fx, fy] of pts) {
          const p = await toScreen(ben, frame.x + frame.w * fx, frame.y + frame.h * fy);
          await ben.mouse.move(p.x, p.y, { steps: 18 });
          await ben.waitForTimeout(250);
        }
      }
      // Ben trägt die erste Antwort ins Feld „weil …“ unter „Warum 1“ ein – erscheint sofort bei Anna
      const box = await api(ben)(() => {
        const els = (window as unknown as { __tb: { api: Api } }).__tb.api.getSceneElements() as unknown as {
          id: string; type: string; x: number; y: number; width: number; height: number; text?: string; containerId?: string | null;
        }[];
        const boxes = els
          .filter((e) => e.type === "text" && e.text === "weil …" && e.containerId)
          .map((t) => els.find((e) => e.id === t.containerId))
          .filter((e): e is NonNullable<typeof e> => Boolean(e))
          .sort((a, b) => a.y - b.y || a.x - b.x);
        const first = boxes[0];
        return first ? { x: first.x + first.width / 2, y: first.y + first.height / 2 } : null;
      });
      if (box) {
        const p = await toScreen(ben, box.x, box.y);
        await ben.mouse.move(p.x, p.y, { steps: 20 });
        await ben.mouse.dblclick(p.x, p.y);
        await ben.waitForSelector("textarea.excalidraw-wysiwyg", { timeout: 5000 });
        await ben.keyboard.press("Control+a");
        await ben.keyboard.type("weil der Rüstwagen fehlt", { delay: 65 });
        await ben.keyboard.press("Escape");
        await ben.mouse.move(p.x + 160, p.y + 140, { steps: 15 }); // Zeiger aus dem Text nehmen
      }
      await s.pause(1200);
    },
  },
  {
    id: "laser",
    say: "Mit dem Laserpointer zeigt ihr im Meeting, worüber gerade gesprochen wird.",
    // Aussprache für die Sprachsynthese (Untertitel bleibt „say“)
    speak: "Mit dem Leiser-Pointer zeigt ihr im Mieting, worüber gerade gesprochen wird.",
    async run(s) {
      const page = s.page;
      await s.click(page.locator(".toolbar").getByRole("button", { name: /^Laserpointer/ }));
      const vw = page.viewportSize() ?? { width: 1440, height: 810 };
      const cx = vw.width * 0.5;
      const cy = vw.height * 0.45;
      await s.drag([
        { x: cx - 160, y: cy - 40 },
        { x: cx - 40, y: cy - 90 },
        { x: cx + 120, y: cy - 30 },
        { x: cx + 40, y: cy + 60 },
        { x: cx - 120, y: cy + 20 },
      ], 3.2);
      await s.press("v");
    },
  },
  {
    id: "print",
    say: "Drucken oder als Vektor-PDF speichern – bis zum Poster in A0 für die Tafel am Shopfloor.",
    // Aussprache für die Sprachsynthese (Untertitel bleibt „say“)
    speak: "Drucken oder als Vektor-Pe-De-Eff speichern – bis zum Poster in A Null für die Tafel am Schoppflohr.",
    async run(s) {
      const page = s.page;
      await s.press("Control+p");
      await page.waitForSelector("text=Drucken / PDF", { timeout: 8000 });
      await s.pause(900);
      // Papier A0 wählen (die native Auswahlliste erscheint nicht im Bild, daher direkt setzen)
      const paper = page.getByLabel("Papierformat");
      await s.moveTo(paper);
      await paper.selectOption("A0");
      await s.pause(1600);
      await s.click(page.getByRole("button", { name: "Abbrechen" }));
    },
  },
  {
    id: "outro",
    say: "MakaBoard ist Open Source unter MIT-Lizenz. Probiert es aus – den Link findet ihr auf GitHub.",
    // Aussprache für die Sprachsynthese (Untertitel bleibt „say“)
    speak: "Makabord ist Ohpen Sors, unter Em-I-Te-Lizenz. Probiert es aus – den Link findet ihr auf Gitt-Häbb.",
    async run(s) {
      await focus(s.page, "all", 0.8);
      await s.pause(1400);
      await s.card("MakaBoard", "Open Source · MIT-Lizenz · github.com/weikusroni/makaboard");
      await s.untilSpoken(1200);
    },
  },
];
