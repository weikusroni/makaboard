/* Produktvideo von MakaBoard erzeugen: Stimme → Aufnahme im echten Browser → Schnitt mit ffmpeg.
 *
 * Voraussetzungen wie beim Endetest: App läuft (APP_URL, Standard http://localhost:3000) mit
 * Mock-OIDC (tests/mock-oidc.mjs) oder AUTH_MODE=dev, Playwright global installiert, Chrome, ffmpeg.
 * Start:  NODE_PATH=$(npm root -g) npm run demo:video
 * Optionen: --no-voice (nur Untertitel), --no-music, --no-captions (Untertitel nicht ins Bild), --keep-frames
 * Ergebnis in demo-video-out/: makaboard-demo.mp4, makaboard-demo.srt, makaboard-demo.jpg
 * Doku: docs/DEMOVIDEO.md */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Browser, Page } from "playwright";
import { buildAudioMix, buildFrameList, buildSrt, shiftCues, validateScenes, type Frame } from "./plan.ts";
import { scenes, type DemoContext } from "./scenes.mts";
import { Stage } from "./stage.mts";
import { renderMusic } from "./music.mts";
import { loginAs, setupTeamRoom, type User } from "./session.mts";
import { prepareVoice } from "./voice.mts";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const require = createRequire(import.meta.url); // berücksichtigt NODE_PATH (globales Playwright)
const { chromium } = require("playwright") as typeof import("playwright");

const args = new Set(process.argv.slice(2));
const APP = process.env.APP_URL || "http://localhost:3000";
const CHROME = process.env.CHROME_PATH || undefined;
const OUT = path.resolve(process.env.DEMO_OUT || path.join(root, "demo-video-out"));
const FRAMES = path.join(OUT, "frames");
const FPS = Number(process.env.DEMO_FPS || 30);
const PRESET = process.env.DEMO_PRESET || "veryfast"; // "slow" für beste Qualität
const CRF = process.env.DEMO_CRF || "18"; // höher = kleinere Datei (23–26 fürs Repository)
// 1440×810 CSS-Pixel bei Faktor 4/3 = Bilder in 1920×1080, Oberfläche etwas größer als am Monitor
const VIEW = { width: 1440, height: 810 };
const SCALE = 4 / 3;

const log = (msg: string) => console.log(`[demo] ${msg}`);

const login = (browser: Browser, user: User, record = false) =>
  loginAs(browser, APP, user, { viewport: VIEW, scale: SCALE, overlay: record ? readFileSync(path.join(here, "overlay.js"), "utf8") : undefined });
const setupRoom = (page: Page) => setupTeamRoom(page, "Team Linie 3", "ben.weber@example.com");

async function record(): Promise<{ frames: Frame[]; cues: import("./plan.ts").Cue[]; fromMs: number; toMs: number }> {
  const errors = validateScenes(scenes);
  if (errors.length) throw new Error(`Drehbuch fehlerhaft:\n- ${errors.join("\n- ")}`);
  const { voice, mode } = prepareVoice(scenes, OUT, { enabled: !args.has("--no-voice") });
  log(`Stimme: ${mode}`);

  const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox", "--hide-scrollbars"] });
  try {
    const anna = { login: "anna.berger", name: "Anna Berger" };
    const ben = { login: "ben.weber", name: "Ben Weber" };
    // Ben einmal anmelden, damit es ihn als Nutzer gibt
    const b = await login(browser, ben);
    const setup = await login(browser, anna);
    const roomId = await setupRoom(setup.page);
    await setup.context.close();

    const { context, page } = await login(browser, anna, true);
    await page.goto(`${APP}/r/${roomId}`);
    await page.waitForSelector("text=Deine Rolle: Besitzer");
    if (args.has("--no-captions")) await page.addStyleTag({ content: "#demo-caption{display:none!important}" });

    // Einzelbilder über das Chrome-DevTools-Protokoll: schärfer als Playwrights eingebautes Video
    rmSync(FRAMES, { recursive: true, force: true });
    mkdirSync(FRAMES, { recursive: true });
    const frames: Frame[] = [];
    const cdp = await context.newCDPSession(page);
    let n = 0;
    cdp.on("Page.screencastFrame", (f: { data: string; sessionId: number; metadata: { timestamp?: number } }) => {
      const file = path.join(FRAMES, `${String(n).padStart(6, "0")}.jpg`);
      n += 1;
      writeFileSync(file, Buffer.from(f.data, "base64"));
      frames.push({ file, t: f.metadata.timestamp ?? Date.now() / 1000 });
      cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => undefined);
    });
    await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: VIEW.width * SCALE, maxHeight: VIEW.height * SCALE, everyNthFrame: 1 });

    const stage = new Stage(page, voice);
    const ctx: DemoContext = { app: APP, roomId, ben: b.page };
    await stage.restore();
    await stage.pause(600);
    const fromMs = Date.now();
    for (const scene of scenes) {
      log(`Szene ${scene.id}`);
      await stage.scene(scene.id, scene.say, () => scene.run(stage, ctx));
    }
    await stage.pause(600);
    const toMs = Date.now();
    await cdp.send("Page.stopScreencast");
    await context.close();
    await b.context.close();
    log(`${frames.length} Einzelbilder aufgenommen`);
    return { frames, cues: stage.cues, fromMs, toMs };
  } finally {
    await browser.close();
  }
}

function render(rec: { frames: Frame[]; cues: import("./plan.ts").Cue[]; fromMs: number; toMs: number }): void {
  const totalMs = rec.toMs - rec.fromMs;
  const cues = shiftCues(rec.cues, rec.fromMs);
  const list = path.join(OUT, "frames.ffconcat");
  writeFileSync(list, buildFrameList(rec.frames, rec.fromMs / 1000, rec.toMs / 1000));
  writeFileSync(path.join(OUT, "makaboard-demo.srt"), buildSrt(cues));
  writeFileSync(path.join(OUT, "timeline.json"), JSON.stringify({ totalMs, cues }, null, 2));

  // Musik: eigene Datei demo-video-out/musik.* hat Vorrang, sonst selbst erzeugt
  let music: { file: string; volume: number } | undefined;
  if (!args.has("--no-music")) {
    const own = ["mp3", "wav", "m4a", "ogg"].map((e) => path.join(OUT, `musik.${e}`)).find((f) => existsSync(f));
    if (own) music = { file: own, volume: Number(process.env.DEMO_MUSIC_VOLUME || 0.3) };
    else {
      const gen = path.join(OUT, "musik-generiert.wav");
      renderMusic(gen, totalMs / 1000 + 2);
      music = { file: gen, volume: Number(process.env.DEMO_MUSIC_VOLUME || 0.35) };
    }
    log(`Musik: ${own ? path.basename(own) : "selbst erzeugt"}`);
  }
  const audio = buildAudioMix(cues, totalMs, 1, music);
  const total = (totalMs / 1000).toFixed(3);
  const fadeOut = Math.max(0, totalMs / 1000 - 0.6).toFixed(3);
  const video = `[0:v]fps=${FPS},scale=1920:1080:flags=lanczos,setsar=1,format=yuv420p,fade=t=in:st=0:d=0.4,fade=t=out:st=${fadeOut}:d=0.6[vout]`;
  const filter = [video, audio.filter].filter(Boolean).join(";");
  const mp4 = path.join(OUT, "makaboard-demo.mp4");
  execFileSync(
    "ffmpeg",
    [
      "-y", "-loglevel", "error",
      "-f", "concat", "-safe", "0", "-i", list,
      ...audio.inputs,
      "-filter_complex", filter,
      "-map", "[vout]", "-map", audio.label,
      "-t", total,
      "-c:v", "libx264", "-preset", PRESET, "-crf", CRF, "-r", String(FPS),
      "-c:a", "aac", "-b:a", "160k",
      "-movflags", "+faststart",
      mp4,
    ],
    { stdio: "inherit" },
  );
  // Vorschaubild (z. B. für README/YouTube): Moment mit Lean-Vorlage
  const lean = cues.find((c) => c.id === "lean");
  const at = ((lean ? lean.endMs : totalMs / 2) / 1000).toFixed(2);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-ss", at, "-i", mp4, "-frames:v", "1", "-q:v", "2", path.join(OUT, "makaboard-demo.jpg")]);
  log(`fertig: ${mp4} (${total} s)`);
}

mkdirSync(OUT, { recursive: true });
const rec = await record();
render(rec);
if (!args.has("--keep-frames")) rmSync(FRAMES, { recursive: true, force: true });
