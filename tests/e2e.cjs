/* Ende-zu-Ende-Test mit echtem Browser gegen App + Test-OIDC.
 * Voraussetzungen: App läuft auf http://localhost:3000 (AUTH_MODE=oidc gegen tests/mock-oidc.mjs),
 * Postgres erreichbar, Playwright installiert (npm i -g playwright) und Chrome vorhanden.
 * Start: NODE_PATH=$(npm root -g) node tests/e2e.cjs
 */
const { chromium } = require("playwright");
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const { io } = require(path.join(__dirname, "../node_modules/socket.io-client"));

const APP = process.env.APP_URL || "http://localhost:3000";
const SHOTS = process.env.SHOTS_DIR || "/tmp/makaboard-shots";
const PSQL = ["-h", "localhost", "-p", process.env.PGPORT || "5433", "-U", "postgres", "-d", "makaboard", "-tAc"];
const CHROME = process.env.CHROME_PATH || "/usr/bin/google-chrome";
const FIXTURES = process.env.FIXTURES_DIR || path.join(__dirname, "fixtures");

let failures = 0;
const check = (ok, label, extra = "") => {
  console.log(`${ok ? "OK  " : "FAIL"} ${label}${extra ? ` – ${extra}` : ""}`);
  if (!ok) failures += 1;
};
const sql = (q) => execFileSync("psql", [...PSQL, q], { encoding: "utf8" }).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function newUser(browser, login) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "de-DE" });
  await context.addInitScript(() => {
    try {
      window.localStorage.setItem("makaboard-debug", "1");
    } catch {
      // eingebettete Seiten (z. B. Video) ohne localStorage
    }
  });
  // Die Testumgebung hat kein Internet: YouTube-Einbettung durch eine Platzhalterseite ersetzen
  await context.route(/app\.powerbi\.com\//, (route) =>
    route.fulfill({ contentType: "text/html", body: "<body style='margin:0;background:#f3f2f1;font:18px sans-serif;display:grid;place-items:center;height:100vh'>Power BI</body>" }),
  );
  await context.route(/youtube(-nocookie)?\.com\/embed\//, (route) =>
    route.fulfill({ contentType: "text/html", body: "<body style='margin:0;background:#111;color:#fff;font:16px sans-serif;display:grid;place-items:center;height:100vh'>Video</body>" }),
  );
  const page = await context.newPage();
  page.errors = [];
  page.on("console", (msg) => {
    if (msg.type() !== "error" || !page.url().startsWith(APP)) return; // nur Fehler der App, nicht der Anmeldeseite
    // Excalidraws eingebauter CDN-Fallback für Schriften wird absichtlich per CSP blockiert (Schriften kommen vom eigenen Server).
    if (/esm\.sh\/@excalidraw/.test(msg.text())) return;
    // Excalidraw registriert intern einen "unload"-Handler; neuere Chrome-Versionen melden das nur.
    if (/Permissions policy violation: unload/.test(msg.text())) return;
    page.errors.push(msg.text());
  });
  page.on("pageerror", (err) => page.errors.push(`pageerror: ${err.message}`));
  page.on("response", (res) => {
    if (res.status() >= 400 && res.url().startsWith(APP)) console.log(`     (HTTP ${res.status()} ${res.request().method()} ${res.url().slice(APP.length)})`);
  });
  await page.goto(APP);
  await page.getByRole("link", { name: /anmelden/i }).click();
  await page.waitForSelector('input[name="login"]');
  await page.fill('input[name="login"]', login);
  await page.fill('input[name="password"]', "egal");
  await page.click('button[type="submit"]');
  // Zustimmungsseite des Test-Anmeldedienstes
  for (let i = 0; i < 3 && !page.url().startsWith(APP); i += 1) {
    await page.waitForLoadState("networkidle");
    if (page.url().startsWith(APP)) break;
    const btn = page.locator('button[type="submit"]');
    if (await btn.count()) await btn.first().click();
  }
  await page.waitForURL((url) => url.href.startsWith(APP), { timeout: 15000 });
  await page.waitForSelector(".topbar", { timeout: 15000 });
  return { context, page };
}

/** Post-it über das Dock (Farbauswahl) anlegen, Text tippen, Bearbeitung beenden. */
async function addPostit(page, color, text) {
  await page.locator(".toolbar").getByRole("button", { name: "Post-it", exact: true }).click();
  await page.getByLabel(`Post-it ${color}`).click();
  await page.waitForSelector("textarea.excalidraw-wysiwyg", { timeout: 5000 });
  await page.keyboard.type(text);
  await page.keyboard.press("Escape");
  await page.waitForSelector("textarea.excalidraw-wysiwyg", { state: "detached", timeout: 5000 });
}

/** Karte in die Bildschirmmitte holen und ihren Mittelpunkt in Bildschirmkoordinaten liefern. */
async function cardCenter(page, attachmentId) {
  await page.evaluate((id) => {
    const api = window.__tb.api;
    const card = api.getSceneElements().find((e) => e.customData && e.customData.attachmentId === id);
    api.updateScene({ appState: { selectedElementIds: {} } });
    api.scrollToContent([card], { fitToViewport: true, viewportZoomFactor: 0.5, animate: false });
  }, attachmentId);
  await sleep(400);
  return page.evaluate((id) => {
    const api = window.__tb.api;
    const card = api.getSceneElements().find((e) => e.customData && e.customData.attachmentId === id);
    const s = api.getAppState();
    return { x: (card.x + card.width / 2 + s.scrollX) * s.zoom.value + s.offsetLeft, y: (card.y + card.height / 2 + s.scrollY) * s.zoom.value + s.offsetTop };
  }, attachmentId);
}

const elementCount = (page) => page.evaluate(() => window.__tb.api.getSceneElements().length);
async function waitForCount(page, expected, timeout = 8000) {
  const start = Date.now();
  let n = -1;
  while (Date.now() - start < timeout) {
    n = await elementCount(page).catch(() => -1);
    if (n === expected) return n;
    await sleep(150);
  }
  return n;
}
async function openBoard(page, boardId) {
  await page.goto(`${APP}/b/${boardId}`);
  await page.waitForSelector(".status-dot.connected", { timeout: 20000 });
  await page.waitForFunction(() => Boolean(window.__tb), null, { timeout: 20000 });
}

/** Szenenkoordinaten → Bildschirmkoordinaten (für Mausaktionen auf dem Board). */
async function sceneToClient(page, x, y) {
  return page.evaluate(
    ([sx, sy]) => {
      const s = window.__tb.api.getAppState();
      return { x: s.offsetLeft + (sx + s.scrollX) * s.zoom.value, y: s.offsetTop + (sy + s.scrollY) * s.zoom.value };
    },
    [x, y],
  );
}

async function socketFor(context) {
  const cookies = await context.cookies(APP);
  const sid = cookies.find((c) => c.name === "makaboard.sid");
  const socket = io(APP, { path: "/socket.io", transports: ["websocket"], extraHeaders: { Cookie: `makaboard.sid=${sid.value}` } });
  await new Promise((resolve, reject) => {
    socket.on("connect", resolve);
    socket.on("connect_error", reject);
  });
  return socket;
}

(async () => {
  const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] });
  try {
    // 1) Markus meldet sich an und legt Raum, Mitglieder und Board an
    const markus = await newUser(browser, "markus");
    const { page: a } = markus;
    const welcome = await a.waitForSelector("h1:has-text('Meine Boards')", { timeout: 10000 }).then(() => true).catch(() => false);
    check(welcome, "Anmeldung über OIDC, Start im eigenen Bereich „Meine Boards“");
    await a.screenshot({ path: `${SHOTS}/01-start-leer.png` });

    await a.getByRole("button", { name: "Neuer Raum" }).click();
    await a.fill('input[placeholder="z. B. Instandhaltung"]', "Instandhaltung");
    await a.getByRole("button", { name: "Anlegen", exact: true }).click();
    await a.waitForSelector("text=Deine Rolle: Besitzer");
    const roomId = a.url().split("/r/")[1];
    check(Boolean(roomId), "Raum angelegt", roomId);

    await a.getByRole("button", { name: "Mitglieder" }).click();
    const memberInput = a.locator('input[placeholder="E-Mail oder Benutzername"]');
    await memberInput.fill("anna@example.com");
    await a.selectOption('select[aria-label="Rolle"]', "editor");
    await a.getByRole("button", { name: "Hinzufügen" }).click();
    await a.waitForSelector("text=anna@example.com");
    await memberInput.fill("otto@example.com");
    await a.selectOption('select[aria-label="Rolle"]', "viewer");
    await a.getByRole("button", { name: "Hinzufügen" }).click();
    await a.waitForSelector("text=otto@example.com");
    await a.screenshot({ path: `${SHOTS}/02-mitglieder.png` });
    const memberRows = sql(`select string_agg(principal || ':' || role, ',' order by principal) from room_members where room_id = '${roomId}'`);
    check(memberRows === "anna@example.com:editor,markus@example.com:owner,otto@example.com:viewer", "Mitglieder + Rollen gespeichert", memberRows);
    await a.getByRole("button", { name: "Schließen" }).click();

    await a.getByRole("button", { name: "Neues Board" }).first().click();
    await a.fill("input[maxlength='120']", "Workshop Linie 3");
    await a.getByRole("button", { name: "Anlegen", exact: true }).click();
    await a.waitForURL(/\/b\//);
    const boardId = a.url().split("/b/")[1];
    await a.waitForSelector(".status-dot.connected", { timeout: 20000 });
    await a.waitForFunction(() => Boolean(window.__tb), null, { timeout: 20000 });
    check(true, "Board angelegt und live verbunden", boardId);

    // 2) Papier, Post-it und Mindmap
    const paper = await a.evaluate(() => ({
      background: window.__tb.api.getAppState().viewBackgroundColor,
      layer: Boolean(document.querySelector("canvas.paper-layer")),
      empty: Boolean(document.querySelector(".empty-board")),
    }));
    check(paper.background === "transparent" && paper.layer && paper.empty, "Punktpapier unter transparenter Zeichenfläche, Hinweis auf leerem Board", JSON.stringify(paper));
    await addPostit(a, "Gelb", "Rüstzeit halbieren");
    check((await waitForCount(a, 2)) === 2, "Post-it über das Dock eingefügt und direkt beschriftet (Rechteck + Text)");
    const postit = await a.evaluate(() => {
      const els = window.__tb.api.getSceneElements();
      const note = els.find((e) => e.customData && e.customData.tb === "postit");
      const text = els.find((e) => e.type === "text" && e.containerId === note.id);
      return { color: note.backgroundColor, text: text && text.text, font: text && text.fontFamily, fits: text && text.width <= note.width };
    });
    check(postit.color === "#fff27a" && /Rüstzeit/.test(postit.text) && postit.font === 5 && postit.fits, "Post-it: Farbe, Handschrift, Text passt hinein", JSON.stringify(postit));
    // Schatten: unter der Unterkante dunkler als freies Papier
    const shadow = await a.evaluate(() => {
      const api = window.__tb.api;
      const s = api.getAppState();
      const note = api.getSceneElements().find((e) => e.customData && e.customData.tb === "postit");
      const canvas = document.querySelector("canvas.paper-layer");
      const ctx = canvas.getContext("2d");
      const dpr = canvas.width / canvas.getBoundingClientRect().width;
      const z = s.zoom.value;
      const px = (x, y) => ctx.getImageData(Math.round(x * dpr), Math.round(y * dpr), 1, 1).data;
      const alpha = (d) => d[3];
      const cx = (note.x + note.width * 0.2 + s.scrollX) * z;
      const below = (note.y + note.height + s.scrollY) * z + 6 * z;
      // Schatten-Deckkraft direkt unter der Kante vs. ein Stück weiter weg (dort nur Papier; Punkte über Minimum ausgeblendet)
      const samples = (y) => [0, 5, 11, 17, 23].map((dx) => alpha(px(cx + dx * z, y)));
      return { under: Math.min(...samples(below)), free: Math.min(...samples(below + 160 * z)) };
    });
    check(shadow.under > shadow.free + 12, "Post-it wirft einen Schatten aufs Papier", JSON.stringify(shadow));

    await a.locator(".toolbar").getByRole("button", { name: "Mindmap", exact: true }).click();
    check((await a.locator(".mm-grid .lean-item svg").count()) >= 6, "Mindmap-Start: Auswahl mit Vorschaubildern");
    await a.getByRole("menuitem", { name: /Projekt planen/ }).click();
    await a.getByRole("button", { name: "Einfügen" }).click();
    // Beispiel: 13 Knoten (+13 Texte) und 12 Verbindungen = 38 Elemente, plus Post-it = 40
    check((await waitForCount(a, 40)) === 40, "Mindmap aus Gliederung eingefügt", `${await elementCount(a)} Elemente`);
    const mindmapCheck = await a.evaluate(() => {
      const els = window.__tb.api.getSceneElements();
      const nodes = els.filter((e) => e.customData && e.customData.tb === "mindmap");
      const links = els.filter((e) => e.type === "arrow");
      const bound = links.filter((l) => l.startBinding && l.endBinding).length;
      const texts = els.filter((e) => e.type === "text" && e.containerId).length;
      return { nodes: nodes.length, links: links.length, bound, texts };
    });
    check(mindmapCheck.nodes === 13 && mindmapCheck.links === 12 && mindmapCheck.bound === 12 && mindmapCheck.texts === 14, "Mindmap-Struktur korrekt (Knoten, verbundene Pfeile, Texte)", JSON.stringify(mindmapCheck));

    // Unterpunkt per Alt+→ an einem Hauptast
    const branchId = await a.evaluate(() => {
      const api = window.__tb.api;
      const branch = api.getSceneElements().find((e) => e.customData && e.customData.tb === "mindmap" && e.customData.depth === 1);
      api.updateScene({ appState: { selectedElementIds: { [branch.id]: true } } });
      return branch.id;
    });
    await a.waitForSelector(".selection-bar >> text=Unterpunkt");
    await a.locator(".excalidraw canvas").last().focus().catch(() => undefined);
    await a.keyboard.press("Alt+ArrowRight");
    check((await waitForCount(a, 43)) === 43, "Unterpunkt per Alt+→ angelegt");
    const childOk = await a.evaluate((parentId) => {
      const els = window.__tb.api.getSceneElements();
      const parent = els.find((e) => e.id === parentId);
      const child = els.filter((e) => e.customData && e.customData.parentId === parentId).pop();
      const arrow = els.find((e) => e.type === "arrow" && e.endBinding && e.endBinding.elementId === child.id);
      return Boolean(arrow && arrow.startBinding && arrow.startBinding.elementId === parentId && parent.boundElements.some((b) => b.id === arrow.id));
    }, branchId);
    check(childOk, "Neuer Unterpunkt korrekt mit Elternknoten verbunden");
    await a.locator(".selection-bar").getByRole("button", { name: "Nachbar" }).click();
    check((await waitForCount(a, 46)) === 46, "Nachbarpunkt über Button angelegt");
    const overlaps = await a.evaluate(() => {
      const nodes = window.__tb.api.getSceneElements().filter((e) => e.customData && e.customData.tb === "mindmap");
      const hits = [];
      for (let i = 0; i < nodes.length; i += 1)
        for (let j = i + 1; j < nodes.length; j += 1) {
          const p = nodes[i];
          const q = nodes[j];
          if (p.x < q.x + q.width && q.x < p.x + p.width && p.y < q.y + q.height && q.y < p.y + p.height) hits.push(`${p.id}/${q.id}`);
        }
      const links = window.__tb.api.getSceneElements().filter((e) => e.type === "arrow" && e.customData && e.customData.tb === "mindmap-link");
      const byId = new Map(nodes.map((n) => [n.id, n]));
      const detached = links.filter((l) => {
        const child = byId.get(l.endBinding && l.endBinding.elementId);
        if (!child) return true;
        const endX = l.x + l.points[l.points.length - 1][0];
        const endY = l.y + l.points[l.points.length - 1][1];
        return Math.abs(endY - (child.y + child.height / 2)) > 2 || (Math.abs(endX - child.x) > 2 && Math.abs(endX - (child.x + child.width)) > 2);
      });
      return { overlaps: hits.length, nodes: nodes.length, detached: detached.length };
    });
    check(overlaps.overlaps === 0 && overlaps.detached === 0, "Mindmap nach dem Erweitern ohne Überlappung, Linien hängen an den Knoten", JSON.stringify(overlaps));
    await sleep(400);
    await a.screenshot({ path: `${SHOTS}/03-board-mindmap.png` });

    // 3) Anna (Bearbeiten) sieht alles und arbeitet live mit
    const anna = await newUser(browser, "anna");
    const b = anna.page;
    await openBoard(b, boardId);
    check((await waitForCount(b, 46)) === 46, "Anna sieht denselben Stand (46 Elemente)");
    await addPostit(b, "Blau", "Checkliste digital");
    check((await waitForCount(b, 48)) === 48, "Anna fügt Post-it ein");
    check((await waitForCount(a, 48, 5000)) === 48, "Markus sieht Annas Post-it live");
    // Mauszeiger von Anna bei Markus sichtbar
    await b.mouse.move(700, 450);
    await b.mouse.move(720, 470);
    await sleep(500);
    const collab = await a.evaluate(() => [...window.__tb.api.getAppState().collaborators.values()].map((c) => c.username));
    check(collab.includes("Anna Test"), "Live-Zeiger/Teilnehmer bei Markus sichtbar", collab.join(", "));
    await a.screenshot({ path: `${SHOTS}/04-board-zwei-nutzer.png` });

    // 3b) Dateien (PDF, Excel, Word) hochladen: Karte mit Vorschau, live bei Anna
    await a.setInputFiles('[data-testid="file-input"]', [`${FIXTURES}/Wartungsplan_KW49.pdf`, `${FIXTURES}/Stillstaende_Oktober.xlsx`, `${FIXTURES}/Protokoll_Schichtuebergabe.docx`]);
    const cardCount = async (page, n) => {
      for (let i = 0; i < 100; i += 1) {
        const k = await page.evaluate(() => window.__tb.api.getSceneElements().filter((e) => e.customData && e.customData.tb === "file").length);
        if (k === n) return k;
        await sleep(200);
      }
      return -1;
    };
    check((await cardCount(a, 3)) === 3, "Drei Dateien als Karten auf dem Board");
    const cards = await a.evaluate(() => {
      const api = window.__tb.api;
      const files = api.getFiles();
      return api
        .getSceneElements()
        .filter((e) => e.customData && e.customData.tb === "file")
        .map((e) => {
          const url = files[e.fileId] && files[e.fileId].dataURL;
          const svg = url ? new TextDecoder().decode(Uint8Array.from(atob(url.split(",")[1]), (ch) => ch.charCodeAt(0))) : "";
          return { kind: e.customData.kind, id: e.customData.attachmentId, mime: files[e.fileId] && files[e.fileId].mimeType, svg };
        });
    });
    const byKind = Object.fromEntries(cards.map((c) => [c.kind, c]));
    check(byKind.pdf && /PDF, 4 Seiten/.test(byKind.pdf.svg) && /data:image\/jpeg/.test(byKind.pdf.svg), "PDF-Karte mit gerenderter erster Seite und Seitenzahl");
    check(byKind.excel && /Presse 2/.test(byKind.excel.svg) && /Oktober/.test(byKind.excel.svg), "Excel-Karte zeigt Tabelleninhalt und Blattnamen");
    check(byKind.word && /Protokoll Schicht/.test(byKind.word.svg) && /Störungen/.test(byKind.word.svg), "Word-Karte zeigt Text des Dokuments");
    check(sql(`select count(*) from board_attachments where board_id = '${boardId}'`) === "3", "Dateien in der Datenbank gespeichert");
    check((await cardCount(b, 3)) === 3, "Anna sieht die Dateikarten live");
    const pdfId = byKind.pdf.id;

    // Öffnen per Doppelklick → Vorschaufenster mit PDF
    const pdfCenter = await cardCenter(a, pdfId);
    await a.mouse.dblclick(pdfCenter.x, pdfCenter.y);
    await a.waitForSelector(".modal.viewer iframe", { timeout: 5000 }).catch(() => undefined);
    const viewerSrc = await a.locator(".modal.viewer iframe").getAttribute("src").catch(() => null);
    check(Boolean(viewerSrc && viewerSrc.includes(pdfId)), "Doppelklick öffnet PDF im Vorschaufenster");
    await a.screenshot({ path: `${SHOTS}/04b-pdf-vorschau.png` });
    await a.keyboard.press("Escape");
    await a.waitForSelector(".modal.viewer", { state: "detached", timeout: 5000 });
    // Auswahl zeigt Kontextleiste mit Öffnen/Herunterladen
    await a.mouse.click(pdfCenter.x, pdfCenter.y);
    check(await a.locator(".selection-bar").getByRole("button", { name: "Herunterladen" }).isVisible().catch(() => false), "Ausgewählte Dateikarte: Leiste mit „Herunterladen“");
    await a.keyboard.press("Escape");

    // Links: YouTube über den Dialog (wird eingebettet), SharePoint-Link als Karte
    await a.locator(".toolbar").getByRole("button", { name: "Link, Video oder Power BI" }).click();
    await a.fill('input[placeholder^="https://"]', "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    await a.getByRole("button", { name: "Einfügen" }).click();
    await a.waitForFunction(() => window.__tb.api.getSceneElements().some((e) => e.type === "embeddable"));
    // Video zur Seite schieben, damit es die Dateikarten nicht verdeckt
    await a.evaluate(() => {
      const api = window.__tb.api;
      api.updateScene({
        elements: api.getSceneElementsIncludingDeleted().map((e) =>
          e.type === "embeddable" ? { ...e, x: 1600, y: -700, version: e.version + 1, versionNonce: Math.floor(Math.random() * 2 ** 31) } : e,
        ),
      });
      window.__tb.insertLink("https://firma.sharepoint.com/sites/team/Shared%20Documents/Ersatzteile.xlsx", undefined, 1600, -300);
    });
    const links = await a.evaluate(() => {
      const els = window.__tb.api.getSceneElements();
      const video = els.find((e) => e.type === "embeddable");
      const link = els.find((e) => e.customData && e.customData.tb === "link");
      return { video: video && video.link, linkKind: link && link.customData.kind, title: link && link.customData.title };
    });
    check(/youtube\.com\/watch/.test(links.video || ""), "YouTube-Link als abspielbares Video eingebettet");
    check(links.linkKind === "excel" && links.title === "Ersatzteile.xlsx", "SharePoint-Link als Excel-Karte erkannt", JSON.stringify(links));
    check((await waitForCount(a, 53)) === 53, "Board-Stand nach Dateien und Links", `${await elementCount(a)} Elemente`);
    check((await waitForCount(b, 53)) === 53, "Anna hat denselben Stand");

    // Ablegen per Drag & Drop: Text → Post-it, Datei → Karte
    const dropped = await b.evaluate(async () => {
      const target = document.querySelector(".board-canvas canvas.interactive") || document.querySelector(".board-canvas");
      const rect = target.getBoundingClientRect();
      const fire = (dt, dx) => {
        const opts = { dataTransfer: dt, clientX: rect.left + rect.width / 2 + dx, clientY: rect.top + rect.height / 2, bubbles: true, cancelable: true };
        target.dispatchEvent(new DragEvent("dragenter", opts));
        target.dispatchEvent(new DragEvent("dragover", opts));
        target.dispatchEvent(new DragEvent("drop", opts));
      };
      const text = new DataTransfer();
      text.setData("text/plain", "Idee aus der Mail: Ersatzteile vorhalten");
      fire(text, -200);
      const file = new DataTransfer();
      file.items.add(new File(["Notiz vom Rundgang\n- Halle 2 aufräumen"], "Rundgang.txt", { type: "text/plain" }));
      fire(file, 200);
      return true;
    });
    check(dropped && (await waitForCount(b, 56, 12000)) === 56, "Abgelegter Text wird Post-it, abgelegte Datei wird Karte", `${await elementCount(b)} Elemente`);
    check((await waitForCount(a, 56)) === 56, "Markus sieht die abgelegten Elemente");

    // 4) Otto (nur Lesen)
    const otto = await newUser(browser, "otto");
    const c = otto.page;
    await openBoard(c, boardId);
    check((await waitForCount(c, 56)) === 56, "Otto sieht das Board", `${await elementCount(c)} Elemente`);
    check((await c.locator(".toolbar:not(.viewer-toolbar)").count()) === 0 && (await c.locator(".viewer-toolbar").count()) === 1, "Otto hat keine Werkzeugleiste (nur Verschieben/Laserpointer)");
    check(await c.getByText("Nur lesen").isVisible(), "Otto sieht Hinweis „Nur lesen“");
    const viewMode = await c.evaluate(() => window.__tb.api.getAppState().viewModeEnabled);
    check(viewMode === true, "Zeichenfläche für Otto im Lesemodus");
    // Im Lesemodus öffnet ein Klick auf die Karte die Datei
    const ottoPdf = await cardCenter(c, pdfId);
    await c.mouse.click(ottoPdf.x, ottoPdf.y);
    check(await c.waitForSelector(".modal.viewer", { timeout: 5000 }).then(() => true).catch(() => false), "Otto öffnet die PDF mit einem Klick");
    await c.keyboard.press("Escape");
    // Dateien: Rechte und sichere Auslieferung
    const ottoPdfRes = await c.request.get(`${APP}/api/attachments/${pdfId}?board=${boardId}`);
    const head = ottoPdfRes.headers();
    check(
      ottoPdfRes.status() === 200 && head["content-type"] === "application/pdf" && /^inline/.test(head["content-disposition"]) && head["x-content-type-options"] === "nosniff",
      "PDF für Leser abrufbar (inline, nosniff)",
      `${ottoPdfRes.status()} ${head["content-type"]} ${head["content-disposition"]}`,
    );
    const ottoDl = await c.request.get(`${APP}/api/attachments/${byKind.excel.id}?board=${boardId}&download=1`);
    check(/^attachment/.test(ottoDl.headers()["content-disposition"] || "") && (await ottoDl.body()).length === 5127, "Excel wird als Download ausgeliefert (unverändert)");
    const ottoUpload = await c.request.post(`${APP}/api/boards/${boardId}/attachments`, {
      headers: { Origin: APP, "Content-Type": "application/octet-stream", "X-File-Name": "x.pdf" },
      data: Buffer.from("%PDF-1.4"),
    });
    check(ottoUpload.status() === 403, "Leser darf keine Dateien hochladen", String(ottoUpload.status()));
    const exe = await a.request.post(`${APP}/api/boards/${boardId}/attachments`, {
      headers: { Origin: APP, "Content-Type": "application/octet-stream", "X-File-Name": "setup.exe" },
      data: Buffer.from("MZ"),
    });
    check(exe.status() === 415, "Ausführbare Dateien werden abgelehnt", String(exe.status()));

    // 5) Rechte serverseitig: Otto darf nicht schreiben, Eve sieht nichts
    const ottoSocket = await socketFor(otto.context);
    const joinOtto = await new Promise((r) => ottoSocket.emit("board:join", { boardId }, r));
    check(joinOtto.role === "viewer", "Otto-Socket: Rolle viewer");
    const rejected = await new Promise((resolve) => {
      ottoSocket.once("board:error", () => resolve(true));
      ottoSocket.emit("board:update", { boardId, elements: [{ id: "hack", type: "rectangle", version: 1, versionNonce: 1 }] });
      setTimeout(() => resolve(false), 2000);
    });
    check(rejected, "Server lehnt Schreibversuch des Lesers ab");
    ottoSocket.disconnect();

    const eve = await newUser(browser, "eve");
    const evePdf = await eve.page.request.get(`${APP}/api/attachments/${pdfId}?board=${boardId}`);
    check(evePdf.status() === 404, "Eve kommt nicht an die Datei", String(evePdf.status()));
    const roomForEve = await eve.page.request.get(`${APP}/api/rooms/${roomId}`);
    check(roomForEve.status() === 404, "Eve (kein Mitglied) bekommt Raum nicht", String(roomForEve.status()));
    const rename = await eve.page.request.patch(`${APP}/api/boards/${boardId}`, { data: { name: "gehackt" }, headers: { Origin: APP } });
    check(rename.status() === 404, "Eve kann Board nicht umbenennen", String(rename.status()));
    const cross = await eve.page.request.post(`${APP}/api/rooms`, { data: { name: "x" }, headers: { Origin: "https://evil.example" } });
    check(cross.status() === 403, "Fremde Herkunft (CSRF) wird abgelehnt", String(cross.status()));
    const eveSocket = await socketFor(eve.context);
    const joinEve = await new Promise((r) => eveSocket.emit("board:join", { boardId }, r));
    check(joinEve.error === "forbidden", "Eve-Socket: Zugriff verweigert");
    eveSocket.disconnect();
    // Raum für alle Angemeldeten (lesen) öffnen → Eve sieht ihn, danach wieder schließen
    await a.request.patch(`${APP}/api/rooms/${roomId}`, { data: { openToAll: "viewer" }, headers: { Origin: APP } });
    const openRoom = await eve.page.request.get(`${APP}/api/rooms/${roomId}`);
    check(openRoom.status() === 200 && (await openRoom.json()).role === "viewer", "Raum „Alle Angemeldeten: lesen“ wirkt für Eve");
    await a.request.patch(`${APP}/api/rooms/${roomId}`, { data: { openToAll: "none" }, headers: { Origin: APP } });
    check((await eve.page.request.get(`${APP}/api/rooms/${roomId}`)).status() === 404, "Nach Zurücksetzen wieder kein Zugriff für Eve");
    await eve.context.close();

    // Bild einfügen: Datei wird gespeichert und an andere verteilt
    const imageOk = await a.evaluate(async () => {
      const api = window.__tb.api;
      const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
      const fileId = "testbild-1";
      api.addFiles([{ id: fileId, mimeType: "image/png", dataURL: png, created: Date.now() }]);
      const img = {
        type: "image", id: "img-1", x: 0, y: -400, width: 120, height: 120, angle: 0, strokeColor: "transparent", backgroundColor: "transparent",
        fillStyle: "solid", strokeWidth: 1, strokeStyle: "solid", roughness: 0, opacity: 100, groupIds: [], frameId: null, roundness: null,
        seed: 1, version: 1, versionNonce: 1, isDeleted: false, boundElements: null, updated: Date.now(), link: null, locked: false,
        status: "saved", fileId, scale: [1, 1], crop: null, index: null,
      };
      api.updateScene({ elements: [...api.getSceneElementsIncludingDeleted(), img] });
      return true;
    });
    check(imageOk, "Bild auf dem Board eingefügt");
    const bFiles = await (async () => {
      for (let i = 0; i < 40; i += 1) {
        const has = await b.evaluate(() => Boolean(window.__tb.api.getFiles()["testbild-1"]));
        if (has) return true;
        await sleep(150);
      }
      return false;
    })();
    check(bFiles, "Anna erhält das Bild live");
    check(sql(`select count(*) from board_files where board_id = '${boardId}' and mime_type = 'image/png'`) === "1", "Bild in der Datenbank gespeichert");

    // 6) Speichern in der Datenbank und Neuladen
    // Speichern läuft verzögert im Server: abfragen, bis es angekommen ist (statt fester Wartezeit)
    const storedCount = () => Number(sql(`select count(*) from boards b, jsonb_array_elements(b.elements) e where b.id = '${boardId}' and coalesce((e->>'isDeleted')::boolean, false) = false`));
    let stored = storedCount();
    for (let i = 0; i < 40 && stored !== 57; i += 1) {
      await sleep(250);
      stored = storedCount();
    }
    check(stored === 57, "Board in Postgres gespeichert", `${stored} Elemente`);
    await a.reload();
    await a.waitForSelector(".status-dot.connected", { timeout: 20000 });
    await a.waitForFunction(() => Boolean(window.__tb), null, { timeout: 20000 });
    check((await waitForCount(a, 57)) === 57, "Nach Neuladen alles da (inkl. Bild, Dateien, Video)", `${await elementCount(a)} Elemente`);

    // 7) Rolle live ändern: Otto wird Bearbeiter
    const put = await a.request.put(`${APP}/api/rooms/${roomId}/members`, { data: { principal: "otto@example.com", role: "editor" }, headers: { Origin: APP } });
    check(put.ok(), "Rolle von Otto auf Bearbeiten geändert");
    await c.waitForSelector(".toolbar", { timeout: 8000 }).catch(() => undefined);
    check((await c.locator(".toolbar").count()) === 1, "Otto bekommt die Werkzeugleiste ohne Neuladen");

    // 7b) Wer arbeitet woran: Auswahl und Schreiben der anderen sichtbar, Text erscheint live
    await b.evaluate(() => {
      const api = window.__tb.api;
      const p = api.getSceneElements().find((e) => e.customData && e.customData.tb === "postit");
      api.updateScene({ appState: { selectedElementIds: { [p.id]: true } } });
    });
    await a.waitForFunction(() => [...document.querySelectorAll(".presence-tag")].some((t) => t.textContent.includes("Anna")), null, { timeout: 6000 }).catch(() => undefined);
    check((await a.locator(".presence-tag").allInnerTexts()).some((t) => t.includes("Anna")), "Markus sieht, was Anna ausgewählt hat (Namensschild)");
    await b.evaluate(() => document.querySelector(".excalidraw__canvas.interactive").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    await b.waitForSelector("textarea.excalidraw-wysiwyg", { timeout: 5000 });
    await b.keyboard.press("End");
    await b.keyboard.type(" – live");
    const writing = await a.waitForFunction(() => [...document.querySelectorAll(".presence-tag.editing")].some((t) => t.textContent.includes("Anna")), null, { timeout: 6000 }).then(() => true).catch(() => false);
    check(writing, "Markus sieht, dass Anna gerade schreibt (Stift am Namensschild)");
    const liveText = await a.waitForFunction(() => window.__tb.api.getSceneElements().some((e) => e.type === "text" && e.originalText.includes("– live")), null, { timeout: 6000 }).then(() => true).catch(() => false);
    check(liveText, "Annas Text erscheint bei Markus schon während des Tippens");
    await a.screenshot({ path: `${SHOTS}/06-wer-schreibt.png` });
    await b.keyboard.press("Escape");
    await b.waitForSelector("textarea.excalidraw-wysiwyg", { state: "detached", timeout: 5000 });
    await b.evaluate(() => window.__tb.api.updateScene({ appState: { selectedElementIds: {} } }));

    // 7c) Tabelle: über das Dock einfügen, mit Tab ausfüllen, Zeile anhängen, aus Excel einfügen
    const tableCells = (page) =>
      page.evaluate(() => {
        const els = window.__tb.api.getSceneElements();
        return els
          .filter((e) => e.customData && e.customData.tb === "table")
          .map((c) => {
            const t = els.find((x) => x.containerId === c.id);
            return { g: c.groupIds[0], r: c.customData.r, c: c.customData.c, x: c.x, y: c.y, w: c.width, h: c.height, text: t ? t.originalText.replace(/​/g, "") : null };
          });
      });
    await a.evaluate(() => window.__tb.api.updateScene({ appState: { selectedElementIds: {} } }));
    await a.locator(".toolbar").getByRole("button", { name: /^Tabelle/ }).click();
    await a.waitForSelector("textarea.excalidraw-wysiwyg", { timeout: 5000 });
    for (const text of ["Maßnahme", "Wer", "Bis", "Rüstzeit halbieren mit SMED-Workshop für das ganze Team", "Anna", "KW 51"]) {
      await a.keyboard.type(text);
      await a.keyboard.press("Tab");
      await sleep(250);
    }
    await a.keyboard.press("Escape");
    await sleep(600);
    let cells = await tableCells(a);
    const at = (r, c) => cells.find((x) => x.r === r && x.c === c);
    const gridOk =
      cells.length === 12 &&
      at(0, 0).text === "Maßnahme" &&
      at(1, 2).text === "KW 51" &&
      at(1, 1).h === at(1, 0).h &&
      at(1, 0).h > at(0, 0).h + 20 &&
      Math.abs(at(1, 1).x - (at(1, 0).x + at(1, 0).w)) < 1 &&
      Math.abs(at(2, 0).y - (at(1, 0).y + at(1, 0).h)) < 1;
    check(gridOk, "Tabelle mit Tab ausgefüllt; Zeilenhöhe wächst mit dem Text, keine Lücken", JSON.stringify(cells.map((x) => [x.r, x.c, Math.round(x.h), x.text])));
    await a.locator(".selection-bar").getByRole("button", { name: "Zeile" }).first().click();
    await sleep(500);
    cells = await tableCells(a);
    check(cells.length === 15, "Zeile über die Auswahlleiste eingefügt", `${cells.length} Zellen`);
    check((await waitForCount(b, (await elementCount(a)))) === (await elementCount(a)), "Anna sieht die Tabelle live");
    await a.mouse.move(640, 760);
    await a.evaluate(() => {
      window.__tb.api.updateScene({ appState: { selectedElementIds: {} } });
      const dt = new DataTransfer();
      dt.setData("text/plain", "Ursache\tMaßnahme\tStatus\r\nVerschleiß Führung\tWartungsplan anpassen\toffen\r\n\"Rüsten\nohne Standard\"\tSMED\terledigt\r\n");
      document.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true }));
    });
    await sleep(900);
    cells = await tableCells(a);
    const pasted = cells.filter((x) => x.g !== cells.find((y) => y.text === "Maßnahme" && y.r === 0 && y.c === 0).g);
    check(pasted.length === 9 && pasted.some((x) => x.text === "Rüsten\nohne Standard"), "Aus Excel kopierte Zellen werden eine Tabelle", `${pasted.length} Zellen`);
    await a.screenshot({ path: `${SHOTS}/07-tabelle.png` });

    // 7c2) Wertstromanalyse: Gerüst und einzelnes Symbol über das Dock
    await a.evaluate(() => window.__tb.api.updateScene({ appState: { selectedElementIds: {}, selectedGroupIds: {} } }));
    await a.locator(".toolbar").getByRole("button", { name: "Wertstromanalyse" }).click();
    await a.getByRole("menuitem", { name: /Ist-Wertstrom klein/ }).click();
    await sleep(600);
    await a.locator(".toolbar").getByRole("button", { name: "Wertstromanalyse" }).click();
    await a.getByRole("menuitem", { name: "Kaizen-Blitz" }).click();
    await sleep(600);
    const vsm = await a.evaluate(() => {
      const els = window.__tb.api.getSceneElements().filter((e) => e.customData && e.customData.tb === "vsm");
      return { n: els.length, kinds: [...new Set(els.map((e) => e.customData.kind))].sort().join(","), groups: new Set(els.map((e) => e.groupIds[0])).size };
    });
    check(vsm.n > 40 && /control/.test(vsm.kinds) && /inventory/.test(vsm.kinds) && /kaizen/.test(vsm.kinds) && /timeline/.test(vsm.kinds), "Wertstrom-Gerüst und Kaizen-Blitz eingefügt (je Symbol eine Gruppe)", JSON.stringify(vsm));
    check((await waitForCount(b, await elementCount(a))) === (await elementCount(a)), "Anna sieht den Wertstrom live");

    // 7c3) Verbinden wie in Miro: Punkt am Post-it ziehen/klicken → neues Post-it mit geschwungenem, gebundenem Pfeil
    await a.evaluate(() => window.__tb.api.updateScene({ appState: { selectedElementIds: {}, selectedGroupIds: {} } }));
    await addPostit(a, "Gelb", "Start");
    await sleep(300);
    const dotCount = await a.locator(".connect-dot").count();
    await a.locator(".connect-dot").nth(1).click();
    await a.waitForSelector("textarea.excalidraw-wysiwyg", { timeout: 5000 });
    await a.keyboard.type("Folgeschritt");
    await a.keyboard.press("Escape");
    await sleep(500);
    const link = await a.evaluate(() => {
      const els = window.__tb.api.getSceneElements();
      const arrow = els.filter((e) => e.type === "arrow").pop();
      const ids = new Set(els.filter((e) => e.customData && e.customData.tb === "postit").map((e) => e.id));
      return arrow && { bound: ids.has(arrow.startBinding?.elementId) && ids.has(arrow.endBinding?.elementId), curved: !!arrow.roundness && arrow.points.length === 3 };
    });
    check(dotCount === 4 && !!link && link.bound && link.curved, "Verbindungspunkte: neues Post-it mit geschwungenem, gebundenem Pfeil", JSON.stringify({ dotCount, link }));

    // 7d) Power BI: Berichts-Link aus dem Browser wird zum eingebetteten Bericht
    await a.evaluate(() => window.__tb.api.updateScene({ appState: { selectedElementIds: {} } }));
    await a.locator(".toolbar").getByRole("button", { name: "Link, Video oder Power BI" }).click();
    await a.fill('input[placeholder^="https://"]', "https://app.powerbi.com/groups/me/reports/0f1e2d3c-4b5a-6978-8a9b-0c1d2e3f4a5b/ReportSection3?ctid=72f988bf-86f1-41af-91ab-2d7cd011db47&experience=power-bi");
    check(/Power-BI-Bericht/.test(await a.locator(".modal .hint").innerText()), "Link-Dialog erkennt den Power-BI-Bericht");
    await a.getByRole("button", { name: "Einfügen" }).click();
    await sleep(800);
    const pbi = await a.evaluate(() => {
      const e = window.__tb.api.getSceneElements().find((x) => x.customData && x.customData.tb === "embed");
      return e ? { type: e.type, link: e.link } : null;
    });
    check(
      !!pbi && pbi.type === "embeddable" && /^https:\/\/app\.powerbi\.com\/reportEmbed\?reportId=0f1e2d3c-4b5a-6978-8a9b-0c1d2e3f4a5b&autoAuth=true&ctid=72f988bf-86f1-41af-91ab-2d7cd011db47&pageName=ReportSection3$/.test(pbi.link),
      "Power-BI-Bericht eingebettet (sicheres Einbetten, Anmeldung mit eigenem Konto)",
      pbi ? pbi.link : "fehlt",
    );
    const frame = await a.waitForSelector('iframe[src*="app.powerbi.com/reportEmbed"]', { timeout: 8000 }).then(() => true).catch(() => false);
    check(frame, "Bericht wird im Rahmen auf dem Board angezeigt");

    // 7e) Einzelnes Board teilen: Berta (kein Raum-Mitglied) bekommt nur dieses Board
    await a.getByRole("button", { name: "Teilen" }).first().click();
    await a.fill('input[aria-label="Person einladen: E-Mail oder Name"]', "berta@example.com");
    await a.selectOption('select[aria-label="Recht"]', "viewer");
    await a.getByRole("button", { name: "Einladen" }).click();
    await a.waitForSelector(".share-list >> text=berta@example.com", { timeout: 5000 });
    check(sql(`select role from board_members where board_id = '${boardId}' and principal = 'berta@example.com'`) === "viewer", "Board einzeln mit Berta geteilt (Lesen)");
    await a.screenshot({ path: `${SHOTS}/08-teilen.png` });
    await a.getByRole("button", { name: "Fertig" }).click();
    const berta = await newUser(browser, "berta");
    const d = berta.page;
    await d.getByRole("link", { name: /Mit mir geteilt/ }).click();
    await d.waitForSelector(".board-card", { timeout: 8000 });
    check((await d.locator(".board-card-title").allInnerTexts()).includes("Workshop Linie 3"), "Berta findet das Board unter „Mit mir geteilt“");
    check((await d.request.get(`${APP}/api/rooms/${roomId}`)).status() === 404, "Berta sieht den Raum nicht – nur das geteilte Board");
    await openBoard(d, boardId);
    check((await d.getByText("Nur lesen").isVisible()) && (await d.locator(".toolbar:not(.viewer-toolbar)").count()) === 0, "Berta kann nur lesen");
    check((await d.locator(".board-title-room").innerText()) === "Mit mir geteilt", "Zurück-Link führt Berta zu „Mit mir geteilt“");

    // 7f) Reaktionen: Berta (nur Lesen) reagiert auf ein Post-it, Markus sieht es und reagiert mit
    await a.evaluate(() => window.__tb.api.updateScene({ appState: { selectedElementIds: {} } }));
    const postitOnScreen = async (page) => {
      await page.evaluate(() => {
        const api = window.__tb.api;
        const p = api.getSceneElements().find((e) => e.customData && e.customData.tb === "postit");
        api.scrollToContent([p], { animate: false });
      });
      await sleep(300);
      return page.evaluate(() => {
        const api = window.__tb.api;
        const s = api.getAppState();
        const p = api.getSceneElements().find((e) => e.customData && e.customData.tb === "postit");
        return { x: (p.x + p.width / 2 + s.scrollX) * s.zoom.value + s.offsetLeft, y: (p.y + p.height / 2 + s.scrollY) * s.zoom.value + s.offsetTop };
      });
    };
    const pd = await postitOnScreen(d);
    await d.mouse.move(pd.x, pd.y);
    await d.mouse.move(pd.x + 4, pd.y + 4);
    await d.locator(".reaction-pill.add").click({ timeout: 5000 });
    await d.getByRole("menuitemcheckbox", { name: "Daumen hoch" }).click();
    await postitOnScreen(a);
    const seen = await a.waitForFunction(() => [...document.querySelectorAll(".reaction-pill")].some((p) => /👍\s*1/.test(p.textContent)), null, { timeout: 6000 }).then(() => true).catch(() => false);
    check(seen, "Berta reagiert mit 👍, Markus sieht es live");
    await a.locator(".reaction-pill", { hasText: "👍" }).first().click();
    // Auf den Zustand warten statt auf eine feste Zeit: Zähler bei Berta, Namen im Tooltip bei Markus
    await postitOnScreen(d);
    const both = await d.waitForFunction(() => [...document.querySelectorAll(".reaction-pill")].some((p) => /👍\s*2/.test(p.textContent)), null, { timeout: 8000 }).then(() => true).catch(() => false);
    const names = await a
      .waitForFunction(() => {
        const pill = [...document.querySelectorAll(".reaction-pill")].find((p) => p.textContent.includes("👍"));
        const t = pill?.getAttribute("title") || "";
        return /Berta Test/.test(t) && /du/.test(t) ? t : null;
      }, null, { timeout: 8000 })
      .then((h) => h.jsonValue())
      .catch(() => a.locator(".reaction-pill", { hasText: "👍" }).first().getAttribute("title"));
    check(both && /Berta Test/.test(names || "") && /du/.test(names || ""), "Markus reagiert mit – Zähler 2, Namen im Tooltip", names || "");
    await a.screenshot({ path: `${SHOTS}/09-reaktionen.png` });

    // 7g) Rechte live: Berta darf bearbeiten, dann wird die Freigabe entzogen
    await a.request.put(`${APP}/api/boards/${boardId}/members`, { data: { principal: "berta@example.com", role: "editor" }, headers: { Origin: APP } });
    await d.waitForSelector(".toolbar", { timeout: 8000 }).catch(() => undefined);
    check((await d.locator(".toolbar").count()) === 1, "Berta darf nach der Freigabe sofort mitarbeiten");
    await a.request.delete(`${APP}/api/boards/${boardId}/members/${encodeURIComponent("berta@example.com")}`, { headers: { Origin: APP } });
    const kicked = await d.waitForSelector(".overlay .card h2", { timeout: 8000 }).then(() => true).catch(() => false);
    check(kicked, "Freigabe entzogen – Berta verliert den Zugriff sofort");

    // 7h) Formen, Verbinder, Lostippen, Textformat, Rahmenfarbe, Stifte – auf einem eigenen Board von Markus
    {
      const e = await markus.context.newPage();
      e.errors = [];
      e.on("console", (msg) => {
        if (msg.type() === "error" && e.url().startsWith(APP) && !/esm\.sh\/@excalidraw|unload|favicon|Failed to load resource/.test(msg.text())) e.errors.push(msg.text());
      });
      e.on("pageerror", (err) => e.errors.push(`pageerror: ${err.message}`));
      await e.goto(`${APP}/`);
      await e.getByRole("button", { name: "Neues Board" }).first().click();
      await e.fill("input[maxlength='120']", "Formen und Text");
      await e.getByRole("button", { name: "Anlegen", exact: true }).click();
      await e.waitForURL(/\/b\//);
      await e.waitForSelector(".status-dot.connected", { timeout: 20000 });
      await e.waitForFunction(() => Boolean(window.__tb), null, { timeout: 20000 });
      await e.evaluate(() => window.__tb.api.updateScene({ appState: { scrollX: 200, scrollY: 150 } }));
      await sleep(300);
      const scene = () => e.evaluate(() => window.__tb.api.getSceneElements());
      const blank = async () => {
        await e.evaluate(() => window.__tb.api.updateScene({ appState: { selectedElementIds: {}, selectedGroupIds: {}, editingGroupId: null } }));
        await sleep(150);
      };

      // Menüs: Vorschau für jede Form und jedes Wertstrom-Symbol
      await e.locator(".toolbar").getByRole("button", { name: "Formen" }).click();
      const shapeMenu = await e.evaluate(() => ({ items: document.querySelectorAll(".shape-item").length, svgs: document.querySelectorAll(".shape-item .shape-icon svg").length }));
      check(shapeMenu.items >= 17 && shapeMenu.items === shapeMenu.svgs, "Formen-Menü: Flussdiagramm-Formen mit Vorschau", JSON.stringify(shapeMenu));
      // Start/Ende per Klick, dann einfach lostippen
      await e.getByRole("menuitem", { name: "Start / Ende" }).click();
      await sleep(300);
      await e.keyboard.type("Start");
      await sleep(400);
      await e.keyboard.press("Escape");
      await sleep(300);
      let els = await scene();
      const term = els.find((x) => x.customData && x.customData.tb === "flow" && x.customData.kind === "terminator" && x.customData.part === "label");
      const termText = term && els.find((x) => x.type === "text" && x.containerId === term.id);
      const termParts = term ? els.filter((x) => x.groupIds[0] === term.groupIds[0]).length : 0;
      check(!!termText && termText.text === "Start" && termParts === 3, "Start/Ende eingefügt (Umriss + Textfeld als Gruppe), Lostippen beschriftet die Form", JSON.stringify({ text: termText && termText.text, termParts }));
      // Daten-Form per Ziehen aufs Board
      await blank();
      await e.locator(".toolbar").getByRole("button", { name: "Formen" }).click();
      const canvasBox = await e.locator(".board-canvas .excalidraw__canvas.interactive").boundingBox();
      const dropAt = await sceneToClient(e, term.x + 420, term.y + term.height / 2);
      await e.getByRole("menuitem", { name: "Daten (Ein-/Ausgabe)" }).dragTo(e.locator(".board-canvas .excalidraw__canvas.interactive"), { targetPosition: { x: dropAt.x - canvasBox.x, y: dropAt.y - canvasBox.y } });
      await sleep(500);
      els = await scene();
      const data = els.find((x) => x.customData && x.customData.kind === "data" && x.customData.part === "label");
      const dataCenter = data && { x: data.x + data.width / 2, y: data.y + data.height / 2 };
      check(!!data && Math.abs(dataCenter.x - (term.x + 420)) < 3 && Math.abs(dataCenter.y - (term.y + term.height / 2)) < 3, "Form per Ziehen aus dem Menü genau an der Ablagestelle eingefügt");

      // Verbinden mit Fangpunkten: Punkt rechts am Start ziehen, über der Daten-Form erscheinen 8 Andockpunkte
      await blank();
      const tc = await sceneToClient(e, term.x + term.width / 2, term.y + term.height / 2);
      await e.mouse.click(tc.x, tc.y);
      await sleep(300);
      const dot = await e.locator('.connect-dot[aria-label="Verbinden nach rechts"]').boundingBox();
      const leftMid = await sceneToClient(e, data.x, data.y + data.height / 2);
      await e.mouse.move(dot.x + dot.width / 2, dot.y + dot.height / 2);
      await e.mouse.down();
      await e.mouse.move(leftMid.x - 40, leftMid.y + 6, { steps: 6 });
      await e.mouse.move(leftMid.x + 4, leftMid.y + 3, { steps: 3 });
      await sleep(150);
      const snaps = await e.evaluate(() => ({ all: document.querySelectorAll(".connect-preview circle.snap").length, hot: document.querySelectorAll(".connect-preview circle.snap.hot").length }));
      await e.mouse.up();
      await sleep(500);
      els = await scene();
      let arrow = els.find((x) => x.type === "arrow");
      const end = arrow && { x: arrow.x + arrow.points[arrow.points.length - 1][0], y: arrow.y + arrow.points[arrow.points.length - 1][1] };
      const conn = arrow && arrow.customData && arrow.customData.conn;
      check(
        snaps.all === 8 && snaps.hot === 1 && !!arrow && arrow.startBinding.elementId === term.id && arrow.endBinding.elementId === data.id && conn && conn.e[0] === 0 && conn.e[1] === 0.5 && Math.abs(end.y - (data.y + data.height / 2)) < 1,
        "Fangpunkte beim Verbinden (Seitenmitten + Ecken), Pfeil rastet an der linken Seitenmitte ein",
        JSON.stringify({ snaps, conn }),
      );
      // Ziel verschieben: Pfeil bleibt an seinem Punkt
      await e.evaluate((id) => {
        const api = window.__tb.api;
        api.updateScene({ elements: api.getSceneElements().map((x) => (x.groupIds[0] && x.groupIds[0] === api.getSceneElements().find((y) => y.id === id).groupIds[0] ? { ...x, y: x.y + 160, version: x.version + 1, versionNonce: x.versionNonce + 1 } : x)) });
      }, data.id);
      await sleep(400);
      els = await scene();
      arrow = els.find((x) => x.type === "arrow");
      const moved = els.find((x) => x.id === data.id);
      const end2 = { x: arrow.x + arrow.points[arrow.points.length - 1][0], y: arrow.y + arrow.points[arrow.points.length - 1][1] };
      check(Math.abs(end2.y - (moved.y + moved.height / 2)) < 1 && Math.abs(end2.x - (moved.x - 4)) < 1.5, "Verschobene Form: Pfeil bleibt am gewählten Andockpunkt", JSON.stringify({ end2, target: [moved.x, moved.y + moved.height / 2] }));

      // Mittelpunkt des Pfeils ziehen (früher verschwand der Pfeil): bleibt, Biegung wird gemerkt
      await blank();
      const mid = await sceneToClient(e, arrow.x + arrow.points[1][0], arrow.y + arrow.points[1][1]);
      await e.mouse.click(mid.x, mid.y);
      await sleep(300);
      await e.mouse.move(mid.x, mid.y);
      await e.mouse.down();
      await e.mouse.move(mid.x - 30, mid.y - 70, { steps: 8 });
      await e.mouse.up();
      await sleep(500);
      const bent = await e.evaluate((id) => {
        const x = window.__tb.api.getSceneElementsIncludingDeleted().find((y) => y.id === id);
        return { deleted: x.isDeleted, first: x.points[0], bend: x.customData && x.customData.conn && x.customData.conn.bend, bound: !!x.startBinding && !!x.endBinding };
      }, arrow.id);
      check(!bent.deleted && bent.first[0] === 0 && bent.first[1] === 0 && Array.isArray(bent.bend) && bent.bound, "Pfeil-Mittelpunkt verschieben: Pfeil bleibt, Biegung bleibt erhalten", JSON.stringify(bent));

      // Ältere Pfeile mit Versatz (bis 0.3) werden automatisch repariert
      const legacy = await e.evaluate(async () => {
        const api = window.__tb.api;
        const [made] = window.__tb.convertToExcalidrawElements([{ type: "arrow", x: -180, y: 700, points: [[0, 0], [150, 40]] }], { regenerateIds: true });
        // So lagen Pfeile aus 0.3 vor: erster Punkt um 0,5 versetzt
        const old = { ...made, points: [[0.5, 0.5], [150, 40]] };
        api.updateScene({ elements: [...api.getSceneElements(), old] });
        await new Promise((r) => setTimeout(r, 400));
        const now = api.getSceneElements().find((x) => x.id === old.id);
        return { after: now.points[0], x: now.x };
      });
      check(legacy.after[0] === 0 && legacy.after[1] === 0 && legacy.x === -179.5, "Alte, nicht normalisierte Pfeile werden beim Laden repariert", JSON.stringify(legacy));

      // Mindmap-Äste aus 0.3.0 (gerade, mit Pfeilspitze) werden beim Öffnen geschwungen
      const oldBranch = await e.evaluate(async () => {
        const api = window.__tb.api;
        const made = window.__tb.convertToExcalidrawElements([
          { type: "rectangle", id: "mm-old-a", x: -420, y: 900, width: 120, height: 50 },
          { type: "rectangle", id: "mm-old-b", x: -200, y: 1000, width: 120, height: 50 },
          { type: "arrow", x: -300, y: 925, points: [[0, 0], [100, 100]], start: { id: "mm-old-a" }, end: { id: "mm-old-b" } },
        ], { regenerateIds: false }).map((x) => (x.type === "arrow" ? { ...x, customData: { tb: "mindmap-link" } } : x));
        api.updateScene({ elements: [...api.getSceneElements(), ...made] });
        await new Promise((r) => setTimeout(r, 400));
        const link = api.getSceneElements().find((x) => x.type === "arrow" && x.startBinding && x.startBinding.elementId === "mm-old-a");
        return { style: link && link.customData && link.customData.conn && link.customData.conn.style, points: link && link.points.length, head: link && link.endArrowhead };
      });
      check(oldBranch.style === "branch" && oldBranch.points === 9 && oldBranch.head === null, "Alte Mindmap-Äste werden beim Öffnen geschwungen", JSON.stringify(oldBranch));

      // Pfeil-Werkzeug: Ende rastet an der oberen Seitenmitte einer Form ein
      await blank();
      await e.evaluate(() => {
        window.__tb.insertPostit("#fff2a8", 0, 420, "A");
        window.__tb.insertPostit("#fff2a8", 420, 640, "B");
      });
      await sleep(400);
      const notes = await e.evaluate(() => window.__tb.api.getSceneElements().filter((x) => x.customData && x.customData.tb === "postit").map((x) => ({ id: x.id, x: x.x, y: x.y, w: x.width, h: x.height })));
      const [pa, pb] = notes;
      await blank();
      const from = await sceneToClient(e, pa.x + pa.w - 2, pa.y + pa.h / 2);
      const to = await sceneToClient(e, pb.x + pb.w / 2 + 3, pb.y + 2);
      await e.locator(".toolbar").getByRole("button", { name: "Pfeil" }).click();
      await e.mouse.move(from.x, from.y);
      await e.mouse.down();
      await e.mouse.move(to.x - 20, to.y - 20, { steps: 8 });
      await e.mouse.move(to.x, to.y, { steps: 3 });
      await sleep(150);
      const snapDots = await e.locator(".snap-dot").count();
      await e.mouse.up();
      await sleep(500);
      const drawn = await e.evaluate((ids) => {
        const x = window.__tb.api.getSceneElements().filter((y) => y.type === "arrow" && y.startBinding && y.startBinding.elementId === ids[0]).pop();
        return x && { conn: x.customData && x.customData.conn, end: x.endBinding && x.endBinding.elementId === ids[1] };
      }, [pa.id, pb.id]);
      check(snapDots >= 8 && !!drawn && drawn.end && drawn.conn && drawn.conn.e[0] === 0.5 && drawn.conn.e[1] === 0, "Pfeil-Werkzeug: Andockpunkte sichtbar, Ende rastet oben mittig ein", JSON.stringify({ snapDots, drawn }));

      // Lostippen statt Werkzeug-Kürzel: Post-it auswählen, „rot“ tippen
      await e.keyboard.press("Escape");
      await blank();
      await e.evaluate((id) => window.__tb.api.updateScene({ appState: { selectedElementIds: { [id]: true } } }), pa.id);
      await sleep(200);
      await e.keyboard.type("rot");
      await sleep(400);
      await e.keyboard.press("Escape");
      await sleep(300);
      const typed = await e.evaluate((id) => {
        const els2 = window.__tb.api.getSceneElements();
        return { text: (els2.find((x) => x.type === "text" && x.containerId === id) || {}).text, tool: window.__tb.api.getAppState().activeTool.type };
      }, pa.id);
      check(typed.text === "rot" && typed.tool === "selection", "Lostippen: Buchstaben ersetzen den Text statt Werkzeuge umzuschalten", JSON.stringify(typed));

      // Textformat: Größe, Schriftart, fett/kursiv/unterstrichen
      await e.evaluate((id) => window.__tb.api.updateScene({ appState: { selectedElementIds: { [id]: true } } }), pa.id);
      await sleep(300);
      const handDisabled = await e.locator(".selection-bar").getByTitle(/Fett gibt es/).isDisabled();
      await e.locator(".selection-bar").getByTitle("Schriftgröße").click();
      await e.locator(".bar-pop").getByRole("menuitemradio", { name: "48" }).click();
      await sleep(400);
      await e.locator(".selection-bar").getByTitle("Schriftart").click();
      await e.locator(".bar-pop").getByRole("menuitemradio", { name: "Standard" }).click();
      await sleep(400);
      for (const t of ["Fett", "Kursiv", "Unterstrichen"]) {
        await e.locator(".selection-bar").getByTitle(t, { exact: true }).click();
        await sleep(350);
      }
      const styled = await e.evaluate((id) => {
        const t = window.__tb.api.getSceneElements().find((x) => x.type === "text" && x.containerId === id);
        return { fontFamily: t.fontFamily, fontSize: t.fontSize };
      }, pa.id);
      check(handDisabled && styled.fontFamily === 107 && styled.fontSize === 48, "Textformat: Größe 48, Schrift „Standard“ fett + kursiv + unterstrichen (Handschrift ohne Fett)", JSON.stringify({ handDisabled, ...styled }));

      // Freier Text hervorheben und wieder entfernen
      await blank();
      const tp = await sceneToClient(e, -40, 600);
      await e.locator(".toolbar").getByRole("button", { name: "Text" }).click();
      await e.mouse.click(tp.x, tp.y);
      await e.waitForSelector("textarea.excalidraw-wysiwyg", { timeout: 5000 });
      await e.keyboard.type("Wichtig");
      await e.keyboard.press("Escape");
      await sleep(300);
      const tid = await e.evaluate(() => window.__tb.api.getSceneElements().find((x) => x.type === "text" && x.originalText === "Wichtig").id);
      await e.evaluate((id) => window.__tb.api.updateScene({ appState: { selectedElementIds: { [id]: true } } }), tid);
      await sleep(300);
      await e.locator(".selection-bar").getByTitle("Hervorheben").click();
      await e.locator(".bar-pop").getByLabel("Hervorheben Gelb").click();
      await sleep(400);
      const hl = await e.evaluate((id) => {
        const els2 = window.__tb.api.getSceneElements();
        const t = els2.find((x) => x.id === id);
        const c = els2.find((x) => x.id === t.containerId);
        return { bg: c && c.backgroundColor, tb: c && c.customData && c.customData.tb };
      }, tid);
      await e.locator(".selection-bar").getByTitle("Hervorheben").click();
      await e.locator(".bar-pop").getByLabel("Ohne Hervorhebung").click();
      await sleep(400);
      const freed = await e.evaluate((id) => window.__tb.api.getSceneElements().find((x) => x.id === id).containerId, tid);
      check(hl.bg === "#fff3a3" && hl.tb === "highlight" && freed === null, "Text hervorheben (farbiger Hintergrund) und wieder entfernen", JSON.stringify({ hl, freed }));

      // Rahmen einfärben
      await blank();
      const f1 = await sceneToClient(e, 900, 380);
      await e.locator(".toolbar").getByRole("button", { name: "Rahmen" }).click();
      await e.mouse.move(f1.x, f1.y);
      await e.mouse.down();
      await e.mouse.move(f1.x + 260, f1.y + 180, { steps: 6 });
      await e.mouse.up();
      await sleep(400);
      await e.evaluate(() => {
        const f = window.__tb.api.getSceneElements().find((x) => x.type === "frame");
        window.__tb.api.updateScene({ appState: { selectedElementIds: { [f.id]: true } } });
      });
      await sleep(300);
      await e.locator(".selection-bar").getByLabel("Rahmenfarbe Blau").click();
      await sleep(400);
      const framePx = await e.evaluate(([x, y]) => {
        const f = window.__tb.api.getSceneElements().find((el) => el.type === "frame");
        const c = document.querySelector("canvas.paper-layer");
        const r = c.getBoundingClientRect();
        const dpr = c.width / r.width;
        const px = c.getContext("2d").getImageData(Math.round((x - r.left) * dpr), Math.round((y - r.top) * dpr), 1, 1).data;
        return { bg: f.customData && f.customData.fill, own: f.backgroundColor, px: [px[0], px[1], px[2]] };
      }, [f1.x + 130, f1.y + 90]);
      check(framePx.bg === "#e7f5ff" && framePx.own === "transparent" && framePx.px[0] === 231 && framePx.px[2] === 255, "Rahmenfarbe ändern: Fläche wird eingefärbt (Farbe am Rahmen gespeichert, Fläche bleibt durchlässig)", JSON.stringify(framePx));

      // Stifte: Textmarker halbtransparent, danach zeichnen Formen wieder deckend
      await blank();
      await e.locator(".toolbar").getByRole("button", { name: /^(Stift|Bleistift|Textmarker)$/ }).click();
      const penOpen = await e.evaluate(() => ({ menu: !!document.querySelector(".pen-palette"), tool: window.__tb.api.getAppState().activeTool.type }));
      check(penOpen.menu && penOpen.tool === "freedraw", "Stift-Knopf: ein Klick wählt den Stift und öffnet die Stiftauswahl", JSON.stringify(penOpen));
      await e.getByRole("menuitemradio", { name: "Textmarker" }).click();
      const m1 = await sceneToClient(e, -50, 615);
      await e.mouse.move(m1.x, m1.y);
      await e.mouse.down();
      await e.mouse.move(m1.x + 120, m1.y + 2, { steps: 10 });
      await e.mouse.up();
      await sleep(300);
      const marker = await e.evaluate(() => {
        const st = window.__tb.api.getSceneElements().filter((x) => x.type === "freedraw").pop();
        return st && { opacity: st.opacity, color: st.strokeColor, width: st.strokeWidth };
      });
      await e.keyboard.press("Escape");
      await e.locator(".toolbar").getByRole("button", { name: "Auswählen" }).click();
      await sleep(200);
      const after = await e.evaluate(() => ({ opacity: window.__tb.api.getAppState().currentItemOpacity, width: window.__tb.api.getAppState().currentItemStrokeWidth }));
      check(!!marker && marker.opacity === 40 && marker.width === 9 && after.opacity === 100 && after.width === 2, "Textmarker: halbtransparent und breit, danach Formen wieder normal", JSON.stringify({ marker, after }));

      // Wertstrom-Menü: jedes Symbol mit Vorschau
      await e.locator(".toolbar").getByRole("button", { name: "Wertstromanalyse" }).click();
      const vsmMenu = await e.evaluate(() => ({ items: document.querySelectorAll(".vsm-item").length, svgs: document.querySelectorAll(".vsm-item .vsm-icon svg").length }));
      check(vsmMenu.items >= 20 && vsmMenu.items === vsmMenu.svgs, "Wertstrom-Menü zeigt eine Vorschau je Symbol", JSON.stringify(vsmMenu));
      await e.keyboard.press("Escape");

      // Mindmap: Plus-Punkt legt Unterpunkt mit gleichem, geschwungenem Ast an
      await e.locator(".toolbar").getByRole("button", { name: "Mindmap", exact: true }).click();
      await e.getByRole("menuitem", { name: /Projekt planen/ }).click();
      await e.getByRole("button", { name: "Einfügen" }).click();
      await sleep(800);
      const branchId = await e.evaluate(() => {
        const api = window.__tb.api;
        const n = api.getSceneElements().find((x) => x.customData && x.customData.tb === "mindmap" && x.customData.depth === 1 && x.customData.side === 1);
        api.updateScene({ appState: { selectedElementIds: { [n.id]: true } } });
        return n.id;
      });
      await sleep(300);
      await e.locator('.connect-dot[aria-label="Verbinden nach rechts"]').click();
      await sleep(600);
      const mm = await e.evaluate((id) => {
        const els2 = window.__tb.api.getSceneElements();
        const links = els2.filter((x) => x.type === "arrow" && x.customData && x.customData.tb === "mindmap-link");
        const kids = els2.filter((x) => x.customData && x.customData.parentId === id);
        return { kids: kids.length, links: links.length, branch: links.every((l) => l.customData.conn && l.customData.conn.style === "branch" && l.points.length > 3 && !l.endArrowhead) };
      }, branchId);
      check(mm.kids === 3 && mm.branch, "Mindmap: Plus-Punkt legt Unterpunkt an, alle Äste geschwungen ohne Pfeilspitze", JSON.stringify(mm));

      // Tabelle: Zeile und Spalte mitten hinein über die „+“-Griffe
      await blank();
      await e.locator(".toolbar").getByRole("button", { name: /^Tabelle/ }).click();
      await sleep(600);
      await e.keyboard.press("Escape");
      const tblId = await e.evaluate(() => {
        const api = window.__tb.api;
        const cells = api.getSceneElements().filter((x) => x.customData && x.customData.tb === "table" && x.type === "rectangle");
        const id = cells[cells.length - 1].groupIds[0];
        const mine = cells.filter((c) => c.groupIds[0] === id);
        api.updateScene({ appState: { zoom: { value: 1 }, selectedElementIds: Object.fromEntries(mine.map((c) => [c.id, true])), selectedGroupIds: { [id]: true }, editingGroupId: null } });
        api.scrollToContent(mine, { animate: false });
        return id;
      });
      await sleep(400);
      const tableShape = () => e.evaluate((id) => {
        const cells = window.__tb.api.getSceneElements().filter((x) => x.customData && x.customData.tb === "table" && x.type === "rectangle" && x.groupIds[0] === id);
        const rows = Math.max(...cells.map((c) => c.customData.r)) + 1;
        const cols = Math.max(...cells.map((c) => c.customData.c)) + 1;
        const ys = [...new Set(cells.map((c) => Math.round(c.y)))].sort((a, b) => a - b);
        return { rows, cols, cells: cells.length, ordered: ys.length === rows };
      }, tblId);
      const t0 = await tableShape();
      await e.getByRole("button", { name: "Zeile einfügen zwischen Zeile 1 und 2" }).click();
      await sleep(400);
      await e.getByRole("button", { name: "Spalte einfügen zwischen Spalte 1 und 2" }).click();
      await sleep(400);
      const t1 = await tableShape();
      check(t1.rows === t0.rows + 1 && t1.cols === t0.cols + 1 && t1.cells === t1.rows * t1.cols && t1.ordered, "Tabelle: Zeile und Spalte mitten hinein einfügen („+“ an den Grenzen)", JSON.stringify({ t0, t1 }));
      await e.keyboard.press("Escape");

      // Mindmap vorausfüllen: leer starten, Enter = neue Zeile, Tab = Unterpunkt, Strg+Enter = einfügen
      await blank();
      await e.locator(".toolbar").getByRole("button", { name: "Mindmap", exact: true }).click();
      await e.getByRole("menuitem", { name: /^Leer/ }).click();
      await e.keyboard.type("Rüstzeit senken");
      await e.keyboard.press("ArrowDown");
      await e.keyboard.type("Vorbereitung");
      await e.keyboard.press("Enter");
      await e.keyboard.type("Werkzeug bereitlegen");
      await e.keyboard.press("Tab");
      await e.keyboard.press("Enter");
      await e.keyboard.type("Checkliste");
      await e.keyboard.press("Control+Enter");
      await sleep(800);
      const prefilled = await e.evaluate(() => {
        const els = window.__tb.api.getSceneElements();
        const textOf = (n) => els.find((t) => t.containerId === n.id)?.originalText;
        const nodes = els.filter((x) => x.customData && x.customData.tb === "mindmap");
        const root = nodes.find((n) => textOf(n) === "Rüstzeit senken" && n.customData.depth === 0);
        const kids = root ? nodes.filter((n) => n.customData.parentId === root.id) : [];
        const branch = kids.find((k) => textOf(k) === "Vorbereitung");
        const grand = branch ? nodes.filter((n) => n.customData.parentId === branch.id).map(textOf).sort() : [];
        return { root: !!root, kids: kids.map(textOf), grand };
      });
      check(prefilled.root && prefilled.kids.length === 1 && prefilled.grand.join("|") === "Checkliste|Werkzeug bereitlegen", "Mindmap vorausfüllen: Thema, Ast und eingerückte Unterpunkte", JSON.stringify(prefilled));

      // Lean-Werkzeuge: Problemlösungsstory (N5W / Ishikawa) und Kata-Storyboard als Raster-Vorlagen
      {
      let leanItems = 0;
      const insertLeanVia = async (label) => {
        await blank();
        await e.evaluate(() => window.__tb.api.updateScene({ appState: { scrollX: -20000 - Math.random() * 5000, scrollY: -20000, zoom: { value: 1 } } }));
        await e.locator(".toolbar").getByRole("button", { name: "Lean-Werkzeuge" }).click();
        leanItems = await e.evaluate(() => {
          // Menü liegt ganz im Fenster (auch bei kleiner Fensterhöhe, siehe unten); passt es nicht, scrollt es in sich
          const menu = document.querySelector(".lean-palette");
          const top = menu.offsetParent.getBoundingClientRect().top + menu.offsetTop + (parseFloat(getComputedStyle(menu).translate.split(" ")[1]) || 0);
          const fits = top >= 0 && top + menu.offsetHeight <= window.innerHeight;
          const scrolls = menu.scrollHeight <= menu.clientHeight + 1 || getComputedStyle(menu).overflowY === "auto";
          return fits && scrolls ? menu.querySelectorAll(".lean-item").length : -1;
        });
        await e.getByRole("menuitem", { name: new RegExp(label) }).click();
        await sleep(1000);
        return e.evaluate(() => {
          const api = window.__tb.api;
          const sel = Object.keys(api.getAppState().selectedElementIds);
          const frame = api.getSceneElements().find((x) => x.id === sel[0]);
          return frame && frame.type === "frame" ? frame.id : null;
        });
      };
      const leanInfo = (frameId) =>
        e.evaluate((fid) => {
          const all = window.__tb.api.getSceneElements();
          const f = all.find((x) => x.id === fid);
          const kids = all.filter((x) => x.frameId === fid);
          return {
            name: f.name,
            locked: kids.filter((x) => x.locked).length,
            links: kids.filter((x) => x.type === "arrow" && x.startBinding && x.endBinding && x.customData.conn).length,
            cells: kids.filter((x) => x.type === "rectangle" && x.customData && x.customData.tb === "table").length,
            bones: kids.filter((x) => x.type === "line" && x.locked && x.strokeColor === "#232427" && x.strokeWidth >= 2).length,
            texts: kids.filter((x) => x.type === "text").map((x) => x.text),
            rel: kids.map((x) => `${Math.round(x.x - f.x)},${Math.round(x.y - f.y)}`).join(";"),
            fx: f.x,
            fy: f.y,
          };
        }, frameId);
      await e.setViewportSize({ width: 1280, height: 700 });
      const plsId = await insertLeanVia("Problemlösungsstory mit N5W-Baum");
      await e.setViewportSize({ width: 1440, height: 900 });
      await sleep(300);
      const pls = await leanInfo(plsId);
      check(
        leanItems === 13 && pls.name === "Problemlösungsstory" && pls.locked >= 30 && pls.links === 10 && pls.cells === 65 && pls.texts.includes("Grund-\nproblem") && pls.texts.includes("Warum 5") && pls.texts.includes("PLS-Nr.:") && pls.texts.includes("Moderator:"),
        "Problemlösungsstory wie die Papiervorlage: Kopf mit Moderator/PLS-Nr., 5×Warum-Spalten mit Baum, Maßnahmen-Tabelle (12 Zeilen), Lean-Menü im Bild (scrollt bei wenig Höhe)",
        JSON.stringify({ leanItems, ...pls, texts: pls.texts.length, rel: undefined }),
      );
      // Felder im Uhrzeigersinn: 1 oben links, 2 oben rechts, 3 unten rechts, 4 unten links; Warum-Bereich groß
      const order = await e.evaluate((fid) => {
        const all = window.__tb.api.getSceneElements().filter((x) => x.frameId === fid);
        const at = (t) => {
          const el = all.find((x) => x.type === "text" && x.text.startsWith(t));
          return el ? [Math.round(el.x), Math.round(el.y)] : null;
        };
        const area = all.filter((x) => x.type === "rectangle" && x.locked && x.strokeStyle === "dashed").sort((a, b) => b.width * b.height - a.width * a.height)[0];
        const f = window.__tb.api.getSceneElements().find((x) => x.id === fid);
        return { one: at("1. Problemdarstellung"), two: at("2. Problemursache"), three: at("3. Maßnahmen"), four: at("4. Wirksamkeitsüberprüfung"), share: area ? (area.width * area.height) / (f.width * f.height) : 0 };
      }, plsId);
      check(
        !!order.one && !!order.two && !!order.three && !!order.four && order.two[0] > order.one[0] && order.three[0] > order.four[0] && order.three[1] > order.two[1] && order.four[1] > order.one[1] && order.share > 0.2,
        "Problemlösungsstory: Felder 1→2→3→4 im Uhrzeigersinn, 5×Warum-Bereich groß",
        JSON.stringify(order),
      );
      // Ursachenbereich durchsichtig (Punktraster bleibt sichtbar), übrige Felder weiß
      const causeBg = await e.evaluate((fid) => {
        const all = window.__tb.api.getSceneElements().filter((x) => x.frameId === fid && x.type === "rectangle" && x.locked);
        const title = window.__tb.api.getSceneElements().find((x) => x.frameId === fid && x.type === "text" && x.text.startsWith("2. Problemursache"));
        const box = all.filter((r) => title && r.x <= title.x && r.y <= title.y && r.x + r.width >= title.x && r.y + r.height >= title.y).sort((a, b) => a.width * a.height - b.width * b.height)[0];
        return box ? box.backgroundColor : null;
      }, plsId);
      check(causeBg === "transparent", "PLS: Ursachenbereich (5×Warum) ohne weißen Untergrund", String(causeBg));
      // PDF-Export des Rahmens über die Kontextleiste
      await e.evaluate((fid) => window.__tb.api.updateScene({ appState: { selectedElementIds: { [fid]: true }, selectedGroupIds: {}, editingGroupId: null } }), plsId);
      await sleep(300);
      await e.locator(".selection-bar").getByRole("button", { name: /PDF/ }).click();
      await e.waitForSelector(".print-dialog", { timeout: 5000 });
      const presetFrame = await e.locator(".print-dialog .seg-btn.on").first().innerText();
      const pdfDl = await Promise.all([
        e.waitForEvent("download", { timeout: 30000 }),
        e.getByRole("button", { name: "Bild-PDF herunterladen" }).click(),
      ]).then(([d]) => d).catch(() => null);
      let pdfInfo = null;
      if (pdfDl) {
        const pdfPath = await pdfDl.path();
        const buf = require("node:fs").readFileSync(pdfPath);
        pdfInfo = { name: pdfDl.suggestedFilename(), head: buf.subarray(0, 5).toString(), kb: Math.round(buf.length / 1024) };
      }
      check(presetFrame === "Rahmen" && !!pdfInfo && pdfInfo.head === "%PDF-" && /^Problemlosungsstory-\d{4}-\d{2}-\d{2}\.pdf$/.test(pdfInfo.name) && pdfInfo.kb > 100, "Lean-Rahmen: „PDF / Drucken“ öffnet den Druckdialog; Bild-PDF als Sofort-Download", JSON.stringify({ presetFrame, pdfInfo }));
      // Vektor-PDF über den Druckdialog: Seiten mit echter Schrift, Rahmen samt Inhalt, A3 quer
      await e.evaluate(() => {
        window.__mbPrintKeep = true;
        window.print = () => {
          window.__printed = (window.__printed || 0) + 1;
        };
      });
      await e.getByRole("button", { name: "Drucken / als PDF speichern" }).click();
      await e.waitForFunction(() => window.__printed >= 1, null, { timeout: 30000 });
      const sheet = await e.evaluate(() => ({
        pages: document.querySelectorAll(".mb-print-root .mb-page").length,
        css: (document.getElementById("mb-print-page") || {}).textContent || "",
        hasCause: [...document.querySelectorAll(".mb-print-root svg text")].some((t) => /Problemursache/.test(t.textContent)),
        images: document.querySelectorAll(".mb-print-root svg image").length,
        dialogClosed: !document.querySelector(".print-dialog"),
      }));
      const vecPdf = (await e.pdf({ preferCSSPageSize: true })).toString("latin1");
      await e.evaluate(() => window.__mbPrintCleanup && window.__mbPrintCleanup());
      const media = (vecPdf.match(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/) || []).slice(1).map(Number);
      const vec = {
        ...sheet,
        pdfPages: (vecPdf.match(/\/Type\s*\/Page[^s]/g) || []).length,
        fonts: /\/FontFile2?/.test(vecPdf),
        media,
      };
      check(
        vec.pages === 1 && /size: (420mm 297mm|297mm 420mm)/.test(vec.css) && vec.hasCause && vec.images === 0 && vec.dialogClosed && vec.pdfPages === 1 && vec.fonts &&
          Math.abs(media[0] - (Number((vec.css.match(/size: (\d+)mm/) || [])[1]) * 72) / 25.4) < 2,
        "Drucken / PDF: Rahmen als Vektor-PDF (echte Schrift, kein Bild), A3 in passender Ausrichtung",
        JSON.stringify(vec),
      );
      await blank();
      // Rahmen am Namen verschieben: alles (auch Gesperrtes) wandert mit
      const grip = await sceneToClient(e, pls.fx + 40, pls.fy - 16 / (await e.evaluate(() => window.__tb.api.getAppState().zoom.value)));
      await e.mouse.move(grip.x, grip.y);
      await e.mouse.down();
      await e.mouse.move(grip.x + 80, grip.y + 50, { steps: 8 });
      await e.mouse.up();
      await sleep(500);
      const leanMoved = await leanInfo(plsId);
      check(leanMoved.fx !== pls.fx && leanMoved.rel === pls.rel, "Vorlage am Rahmen verschoben: Felder, Texte und Baum bleiben an ihrem Platz", `${pls.fx}→${leanMoved.fx}`);
      // Kopffeld anklicken und lostippen
      const themaAt = await e.evaluate((fid) => {
        const t = window.__tb.api.getSceneElements().find((x) => x.frameId === fid && x.type === "text" && x.text === "Thema eintragen");
        return [t.x + 20, t.y + t.height / 2];
      }, plsId);
      const tp = await sceneToClient(e, themaAt[0], themaAt[1]);
      await e.mouse.click(tp.x, tp.y);
      await sleep(200);
      await e.keyboard.type("Ausschuss Linie 3");
      await sleep(300);
      await e.keyboard.press("Escape");
      await sleep(300);
      check((await leanInfo(plsId)).texts.includes("Ausschuss Linie 3"), "Problemlösungsstory: Thema anklicken und lostippen");
      // Rahmen löschen und zurückholen
      const zoomNow = await e.evaluate(() => window.__tb.api.getAppState().zoom.value);
      const nameAt = await sceneToClient(e, leanMoved.fx + 40, leanMoved.fy - 16 / zoomNow);
      await e.mouse.click(nameAt.x, nameAt.y);
      await sleep(200);
      await e.keyboard.press("Delete");
      await sleep(400);
      const gone = await e.evaluate((fid) => window.__tb.api.getSceneElements().filter((x) => x.id === fid || (x.customData && x.customData.tb === "lean" && x.customData.kind === "pls-n5w")).length, plsId);
      await e.keyboard.press("Control+z");
      await sleep(500);
      const back = await leanInfo(plsId);
      check(gone === 0 && back.locked === pls.locked && back.rel === leanMoved.rel, "Vorlage löschen entfernt alle Teile, Rückgängig holt sie vollständig zurück", JSON.stringify({ gone, locked: back.locked }));

      const ishId = await insertLeanVia("Problemlösungsstory mit Ishikawa");
      const ish = await leanInfo(ishId);
      check(
        ish.bones === 7 && ["Mensch", "Maschine", "Methode", "Material", "Mitwelt", "Messung"].every((m) => ish.texts.includes(m)) && ish.texts.includes("Problem /\nWirkung"),
        "Problemlösungsstory mit Ishikawa: Gräte mit 6 M und Problemkopf",
        JSON.stringify({ bones: ish.bones, texts: ish.texts.length }),
      );
      const kataId = await insertLeanVia("Kata-Storyboard");
      const kt = await leanInfo(kataId);
      check(
        kt.name === "Kata-Storyboard" && kt.cells === 25 && ["Herausforderung", "Zielzustand", "Ist-Zustand", "Hindernisse", "Experimente (PDCA)"].every((t) => kt.texts.includes(t)) && kt.texts.some((t) => t.startsWith("Die fünf Coaching-Fragen") && t.includes("welches EINE")),
        "Kata-Storyboard: Herausforderung, Ziel, Ist, Hindernisse, fünf Coaching-Fragen, Experimente-Tabelle",
        JSON.stringify({ cells: kt.cells, texts: kt.texts.length }),
      );
      const makId = await insertLeanVia("Makigami");
      const mak = await leanInfo(makId);
      check(
        mak.name === "Makigami" && mak.links === 1 && ["Kunde", "Stelle 2", "Stelle 3", "Stelle 4", "Bearbeitungszeit", "Probleme", "Ideen", "Kennzahlen"].every((t) => mak.texts.includes(t)),
        "Makigami: vier umbenennbare Bahnen, Zeiten, Probleme, Ideen, Kennzahlen und ein verbundenes Beispiel",
        JSON.stringify({ links: mak.links, texts: mak.texts.length }),
      );
      const pmId = await insertLeanVia("Process Mapping");
      const pm = await leanInfo(pmId);
      // Kurven treffen die Karten senkrecht – nicht schräg und nicht über die Karte hinweg
      const ends = await e.evaluate((fid) => {
        const all = window.__tb.api.getSceneElements();
        const byId = new Map(all.map((x) => [x.id, x]));
        const bad = [];
        for (const a of all.filter((x) => x.frameId === fid && x.type === "arrow" && x.customData && x.customData.conn && x.customData.conn.style === "curve")) {
          const n = a.points.length;
          for (const [b, p, q] of [
            [a.startBinding, a.points[0], a.points[1]],
            [a.endBinding, a.points[n - 1], a.points[n - 2]],
          ]) {
            const t = b && byId.get(b.elementId);
            if (!t) continue;
            const px = a.x + p[0];
            const py = a.y + p[1];
            const d = [Math.abs(px - t.x), Math.abs(px - (t.x + t.width)), Math.abs(py - t.y), Math.abs(py - (t.y + t.height))];
            const side = d.indexOf(Math.min(...d)); // 0 links, 1 rechts, 2 oben, 3 unten
            const dx = Math.abs(q[0] - p[0]);
            const dy = Math.abs(q[1] - p[1]);
            if (side < 2 ? dy > dx * 0.27 : dx > dy * 0.27) bad.push({ side, dx: Math.round(dx), dy: Math.round(dy) });
          }
        }
        return bad;
      }, pmId);
      check(
        pm.name === "Process Mapping" && pm.links === 3 && ends.length === 0 && ["Kunde / Anforderer", "Abteilung A", "Lieferant", "Ausführungszeit", "Durchlaufzeit", "Legende", "Kennzahlen", "Summe"].every((t) => pm.texts.includes(t)),
        "Process Mapping: Abteilungen × Schritte, Zeiten mit Summen, Legende; Beispiel verbunden, Kurven treffen senkrecht",
        JSON.stringify({ links: pm.links, ends, texts: pm.texts.length }),
      );
      // Spalten und Bahnen über die Griffe am ausgewählten Rahmen: der Rest rückt nach, Strg+Z stellt alles her
      const grid = () =>
        e.evaluate((fid) => {
          const all = window.__tb.api.getSceneElements();
          const f = all.find((x) => x.id === fid);
          const tag = (g) => all.filter((x) => x.frameId === fid && x.customData && x.customData.g === g);
          const task = all.find((x) => x.type === "text" && x.originalText === "Angebote einholen");
          const box = task && all.find((x) => x.id === task.containerId);
          return {
            w: Math.round(f.width),
            h: Math.round(f.height),
            cols: tag("col").length,
            lanes: tag("lane").length,
            nums: tag("num").sort((a, b) => a.x - b.x).map((x) => x.text).join(""),
            task: box ? Math.round(box.x - f.x) : null,
            header: all.filter((x) => x.frameId === fid && x.type === "text" && x.text === "Bereich / Supportfunktion").length,
          };
        }, pmId);
      const gr0 = await grid();
      await e.evaluate((fid) => {
        const api = window.__tb.api;
        const f = api.getSceneElements().find((x) => x.id === fid);
        api.updateScene({ appState: { selectedElementIds: { [fid]: true } } });
        api.scrollToContent([f], { fitToViewport: true, viewportZoomFactor: 0.8, animate: false });
      }, pmId);
      await sleep(400);
      const handles = await e.locator(".grid-handles button").count();
      await e.getByRole("button", { name: "Spalte einfügen zwischen Spalte 2 und 3" }).click();
      await sleep(400);
      const gr1 = await grid();
      await e.getByRole("button", { name: "Bahn 5 entfernen" }).click();
      await sleep(400);
      const gr2 = await grid();
      await e.keyboard.press("Control+z");
      await sleep(300);
      await e.keyboard.press("Control+z");
      await sleep(400);
      const gr3 = await grid();
      check(
        handles === 28 && gr1.cols === 9 && gr1.nums === "123456789" && gr1.w === gr0.w + 240 && gr1.task === gr0.task + 240 && gr1.header === 1 && gr2.lanes === 4 && gr2.h === gr0.h - 200 && JSON.stringify(gr3) === JSON.stringify(gr0),
        "Process Mapping: Spalte per + einfügen (Rest rückt nach, Nummern zählen neu), Bahn per − entfernen, Strg+Z stellt alles her",
        JSON.stringify({ handles, gr0, gr1, gr2, gr3 }),
      );

      // IT-Architektur: OSI-Referenzmodell, Beispiel mit Flussdiagramm-Formen, Data Lakehouse
      const archInfo = (fid) =>
        e.evaluate((id) => {
          const api = window.__tb.api;
          const kids = api.getSceneElements().filter((x) => x.frameId === id);
          const files = api.getFiles();
          const imgs = kids.filter((x) => x.type === "image");
          const kinds = new Set(kids.filter((x) => x.customData && x.customData.tb === "flow").map((x) => x.customData.kind));
          return {
            name: api.getSceneElements().find((x) => x.id === id).name,
            layers: kids.filter((x) => x.type === "text" && /^[1-7] {2}\S/.test(x.text)).map((x) => x.text.slice(3)),
            imgs: imgs.length,
            loaded: imgs.filter((x) => files[x.fileId] && files[x.fileId].dataURL.startsWith("data:image/svg")).length,
            cols: kids.filter((x) => x.customData && x.customData.g === "col").length,
            links: kids.filter((x) => x.type === "arrow" && x.startBinding && x.endBinding && x.customData.conn).length,
            person: kinds.has("person"),
            db: kinds.has("database"),
            texts: kids.filter((x) => x.type === "text").map((x) => x.text),
          };
        }, fid);
      const osi = await archInfo(await insertLeanVia("OSI-Referenzmodell"));
      check(
        osi.name === "OSI-Referenzmodell" && osi.layers.length === 7 && osi.layers.includes("Transportschicht") && osi.imgs === 7 && osi.loaded === 7 && osi.cols === 4 && osi.texts.includes("TCP/IP-Modell"),
        "OSI-Referenzmodell: 7 Schichten mit Symbolen und Bedeutung, Spalten für eure Systeme, TCP/IP-Zuordnung",
        JSON.stringify({ ...osi, texts: osi.texts.length }),
      );
      const osib = await archInfo(await insertLeanVia("OSI-Beispiel"));
      check(osib.name === "OSI-Beispiel" && osib.person && osib.db && osib.links >= 10 && osib.imgs === 7, "OSI-Beispiel: Mensch, Datenbank und der Weg durch die Schichten als verbundene Flussdiagramm-Formen", JSON.stringify({ ...osib, texts: osib.texts.length }));
      const lake = await archInfo(await insertLeanVia("Data Lakehouse"));
      check(
        lake.name === "Data Lakehouse" && lake.layers.length === 7 && ["Bronze", "Silber", "Gold"].every((w) => lake.layers.some((t) => t.startsWith(w))) && lake.cols === 4 && lake.person && lake.db && lake.links >= 15,
        "Data Lakehouse: Quellen bis Nutzung in Schichten (Bronze, Silber, Gold), Domänen als Spalten, Beispiel verbunden",
        JSON.stringify({ ...lake, texts: lake.texts.length }),
      );
      // SIPOC: fünf Spalten, Spalte per + einfügen, Strg+Z
      const sipocId = await insertLeanVia("SIPOC");
      const sipocInfo = () =>
        e.evaluate((fid) => {
          const all = window.__tb.api.getSceneElements();
          const f = all.find((x) => x.id === fid);
          return {
            name: f.name,
            w: Math.round(f.width),
            cols: all.filter((x) => x.frameId === fid && x.customData && x.customData.g === "col").length,
            heads: all.filter((x) => x.frameId === fid && x.type === "text" && x.customData && x.customData.ph === "Spalte").sort((p, q) => p.x - q.x).map((x) => x.text),
          };
        }, sipocId);
      const sp0 = await sipocInfo();
      await e.evaluate((fid) => {
        const api = window.__tb.api;
        const f = api.getSceneElements().find((x) => x.id === fid);
        api.updateScene({ appState: { selectedElementIds: { [fid]: true } } });
        api.scrollToContent([f], { fitToViewport: true, viewportZoomFactor: 0.8, animate: false });
      }, sipocId);
      await sleep(400);
      await e.getByRole("button", { name: "Spalte einfügen zwischen Spalte 3 und 4" }).click();
      await sleep(400);
      const sp1 = await sipocInfo();
      await e.keyboard.press("Control+z");
      await sleep(400);
      const sp2 = await sipocInfo();
      check(
        sp0.name === "SIPOC" && sp0.cols === 5 && sp0.heads.join("|") === "S · Lieferant|I · Eingabe|P · Prozess|O · Ergebnis|C · Kunde" && sp1.cols === 6 && sp1.w === sp0.w + 420 && sp1.heads[3] === "Spalte" && JSON.stringify(sp2) === JSON.stringify(sp0),
        "SIPOC: Lieferant, Eingabe, Prozess, Ergebnis, Kunde; Spalte per + einfügen, Strg+Z",
        JSON.stringify({ sp0, sp1, sp2 }),
      );
      // Zeitplan (Gantt): Dialog mit Darstellung, Zeitraum und Zeilen; Balken rasten ein; Zeitachse ändern behält Termine
      {
        // an eine freie Stelle, damit der Zeitplan nicht auf anderen Vorlagen landet
        const freeSpot = () => e.evaluate(() => window.__tb.api.updateScene({ appState: { scrollX: -40000 - Math.random() * 5000, scrollY: -20000, zoom: { value: 1 } } }));
        await blank();
        await freeSpot();
        await e.locator(".toolbar").getByRole("button", { name: "Lean-Werkzeuge" }).click();
        await e.getByRole("menuitem", { name: /Zeitplan/ }).click();
        await e.waitForSelector(".gantt-dialog", { timeout: 5000 });
        const dlg = e.locator(".gantt-dialog");
        await dlg.getByRole("button", { name: "Monate", exact: true }).click();
        await dlg.getByLabel("Von").fill("2027-01-01");
        await dlg.getByLabel("Bis").fill("2027-06-30");
        await dlg.getByRole("button", { name: "Weniger Zeilen" }).click();
        await dlg.getByRole("button", { name: "Weniger Zeilen" }).click();
        const facts = await dlg.locator(".gantt-facts").innerText();
        const rowsText = await dlg.locator(".gantt-rows-value").innerText();
        await dlg.getByRole("button", { name: "Einfügen" }).click();
        await e.waitForSelector(".gantt-dialog", { state: "detached", timeout: 5000 });
        await sleep(900);
        const ganttInfo = () =>
          e.evaluate(() => {
            const api = window.__tb.api;
            const all = api.getSceneElements();
            const f = all.find((x) => x.type === "frame" && x.customData && x.customData.kind === "gantt" && api.getAppState().selectedElementIds[x.id]) || all.filter((x) => x.type === "frame" && x.customData && x.customData.kind === "gantt").pop();
            const own = all.filter((x) => x.customData && x.customData.tpl === f.id);
            const area = own.find((x) => x.customData.ga === "area");
            const lanes = own.filter((x) => x.customData.g === "lane").sort((a, b) => a.y - b.y);
            const items = own.filter((x) => x.customData.gantt).map((x) => ({ id: x.id, type: x.type, x: x.x, y: x.y, w: x.width, h: x.height, dates: x.customData.gantt, lane: lanes.findIndex((l) => x.y + x.height / 2 >= l.y && x.y + x.height / 2 < l.y + l.height) }));
            const unitTexts = own.filter((x) => x.type === "text" && x.containerId && own.some((c) => c.id === x.containerId && c.customData.ga === "unit")).sort((a, b) => a.x - b.x).map((x) => x.text);
            const foot = own.find((x) => x.customData.ga === "foot");
            const lines = own.filter((x) => x.customData.ga === "line");
            const today = own.find((x) => x.customData.ga === "today");
            return {
              id: f.id,
              name: f.name,
              meta: f.customData.gantt,
              w: Math.round(f.width),
              x0: area.x,
              colW: area.width / f.customData.gantt.n,
              lanes: lanes.length,
              laneY: lanes.map((l) => l.y),
              items,
              unitTexts,
              footY: Math.round(foot.y),
              linesToFoot: lines.every((l) => Math.abs(l.y + l.height - (foot.y + foot.height)) < 1),
              shades: own.filter((x) => x.customData.ga === "shade").length,
              today: today && { opacity: today.opacity, gd: today.customData.gd, inside: today.x >= area.x && today.x <= area.x + area.width },
            };
          });
        const g0 = await ganttInfo();
        const bars0 = g0.items.filter((i) => i.type === "rectangle").sort((a, b) => a.y - b.y);
        check(
          /6 Monate/.test(facts) && /Januar 2027 bis Juni 2027/.test(facts) && rowsText.startsWith("4") &&
            g0.name === "Zeitplan" && g0.meta.scale === "month" && g0.meta.from === "2027-01-01" && g0.meta.to === "2027-06-30" && g0.meta.n === 6 &&
            g0.lanes === 4 && g0.unitTexts.join("|") === "Januar|Februar|März|April|Mai|Juni" && bars0.length === 2 && g0.items.some((i) => i.type === "diamond") &&
            bars0[0].dates.s === "2027-01-01" && bars0[0].dates.e === "2027-02-28",
          "Zeitplan (Gantt): Dialog (Monate, von–bis, Zeilen, Spaltenzahl live), Zeitachse Januar–Juni, 4 Zeilen, Beispielbalken und Meilenstein",
          JSON.stringify({ facts, rowsText, meta: g0.meta, lanes: g0.lanes, units: g0.unitTexts, bars: bars0.map((b) => b.dates) }),
        );
        // ersten Balken mit der Maus 1,4 Spalten nach rechts ziehen → rastet um einen Monat ein; Strg+Z
        await blank();
        const grab = await sceneToClient(e, bars0[0].x + 30, bars0[0].y + bars0[0].h / 2);
        const zoom = await e.evaluate(() => window.__tb.api.getAppState().zoom.value);
        await e.mouse.move(grab.x, grab.y);
        await e.mouse.down();
        for (let i = 1; i <= 10; i++) await e.mouse.move(grab.x + (1.4 * g0.colW * zoom * i) / 10, grab.y + (10 * zoom * i) / 10);
        await e.mouse.up();
        await sleep(500);
        const g1 = await ganttInfo();
        const moved = g1.items.find((i) => i.id === bars0[0].id);
        await e.keyboard.press("Control+z");
        await sleep(500);
        const g2 = await ganttInfo();
        const undone = g2.items.find((i) => i.id === bars0[0].id);
        check(
          moved.dates.s === "2027-02-01" && moved.dates.e === "2027-03-31" && Math.abs(moved.x - (g0.x0 + g0.colW)) < 0.5 && Math.abs(moved.y - bars0[0].y) < 0.5 &&
            undone.dates.s === "2027-01-01" && Math.abs(undone.x - bars0[0].x) < 0.5,
          "Zeitplan: gezogener Balken rastet um ganze Monate ein (Dauer und Zeile bleiben), Strg+Z stellt ihn zurück",
          JSON.stringify({ moved: moved.dates, dx: moved.x - g0.x0, undone: undone.dates }),
        );
        // Strg+D: Kopie landet in der nächsten freien Zeile
        await e.evaluate((id) => window.__tb.api.updateScene({ appState: { selectedElementIds: { [id]: true }, selectedGroupIds: {}, editingGroupId: null } }), bars0[0].id);
        await sleep(200);
        await e.keyboard.press("Control+d");
        await sleep(600);
        const g3 = await ganttInfo();
        const copy = g3.items.find((i) => !g2.items.some((o) => o.id === i.id));
        // Rechteck in Zeile 4 zeichnen (Formen → Rechteck) → wird Balken (Kanten auf Monatsgrenzen)
        await blank();
        await e.locator(".toolbar").getByRole("button", { name: "Formen" }).click();
        await e.getByRole("menuitem", { name: "Rechteck", exact: true }).click();
        const from = await sceneToClient(e, g3.x0 + 2.3 * g3.colW, g3.laneY[3] + 12);
        await e.mouse.move(from.x, from.y);
        await e.mouse.down();
        for (let i = 1; i <= 8; i++) await e.mouse.move(from.x + (1.5 * g3.colW * zoom * i) / 8, from.y + (24 * zoom * i) / 8);
        await e.mouse.up();
        await sleep(600);
        await e.screenshot({ path: `${SHOTS}/04h-zeitplan.png` });
        const g4 = await ganttInfo();
        const drawn = g4.items.find((i) => !g3.items.some((o) => o.id === i.id));
        check(
          !!copy && copy.lane === 2 && copy.dates.s === "2027-01-01" && copy.dates.e === "2027-02-28" && !!drawn && drawn.type === "rectangle" && drawn.lane === 3 && drawn.dates.s === "2027-03-01" && drawn.dates.e === "2027-04-30",
          "Zeitplan: Strg+D legt die Kopie in die nächste freie Zeile, ein gezeichnetes Rechteck wird zum eingerasteten Balken",
          JSON.stringify({ copy: copy && { lane: copy.lane, dates: copy.dates }, drawn: drawn && { lane: drawn.lane, dates: drawn.dates, type: drawn.type } }),
        );
        // Zeile unten anhängen: Fußzeile rückt nach, Linien wachsen mit
        await e.evaluate((fid) => window.__tb.api.updateScene({ appState: { selectedElementIds: { [fid]: true }, selectedGroupIds: {}, editingGroupId: null } }), g4.id);
        await sleep(400);
        await e.getByRole("button", { name: "Bahn unten anhängen" }).click();
        await sleep(400);
        const g5 = await ganttInfo();
        check(g5.lanes === 5 && g5.footY === g4.footY + 56 && g5.linesToFoot, "Zeitplan: Zeile per + anhängen – Fußzeile rückt nach, Spaltenlinien wachsen mit", JSON.stringify({ lanes: g5.lanes, foot: [g4.footY, g5.footY] }));
        // Zeitachse ändern über die Kontextleiste: Kalenderwochen – Termine bleiben, Strg+Z zurück zu Monaten
        await e.locator(".selection-bar").getByRole("button", { name: /Zeitachse/ }).click();
        await e.waitForSelector(".gantt-dialog", { timeout: 5000 });
        const title = await e.locator(".modal h2").innerText();
        await e.locator(".gantt-dialog").getByRole("button", { name: "Kalenderwochen", exact: true }).click();
        await e.getByRole("button", { name: "Übernehmen" }).click();
        await sleep(900);
        const g6 = await ganttInfo();
        const datesKept = g5.items.every((i) => {
          const now = g6.items.find((o) => o.id === i.id);
          return now && JSON.stringify(now.dates) === JSON.stringify(i.dates);
        });
        const first = g6.items.find((i) => i.id === bars0[0].id);
        // 1.1.2027 ist ein Freitag: Woche ab Montag 28.12.2026 (KW 53), der Balken beginnt bei 4/7 der ersten Spalte
        await e.keyboard.press("Control+z");
        await sleep(600);
        const g7 = await ganttInfo();
        check(
          title === "Zeitachse ändern" && g6.meta.scale === "week" && g6.meta.from === "2026-12-28" && g6.meta.n === 27 && g6.unitTexts[0] === "KW 53\n28.12." && datesKept && g6.lanes === 5 &&
            Math.abs(first.x - (g6.x0 + (4 / 7) * g6.colW)) < 0.5 && g7.meta.scale === "month" && g7.unitTexts.length === 6 && g7.lanes === 5,
          "Zeitplan: Zeitachse auf Kalenderwochen ändern (Termine bleiben, ISO-KW am Jahreswechsel), Strg+Z zurück zu Monaten",
          JSON.stringify({ title, meta: g6.meta, first: g6.unitTexts[0], datesKept, back: g7.meta.scale }),
        );
        // Neuer Zeitplan: Dialog merkt sich die Darstellung; Tage ab Montag dieser Woche mit Wochenenden und roter Linie heute
        await blank();
        await freeSpot();
        await e.locator(".toolbar").getByRole("button", { name: "Lean-Werkzeuge" }).click();
        await e.getByRole("menuitem", { name: /Zeitplan/ }).click();
        await e.waitForSelector(".gantt-dialog", { timeout: 5000 });
        const remembered = await e.locator(".gantt-dialog").getByRole("button", { name: "Monate", exact: true }).getAttribute("aria-pressed");
        await e.locator(".gantt-dialog").getByRole("button", { name: "Tage", exact: true }).click();
        const dayFacts = await e.locator(".gantt-facts").innerText();
        await e.getByRole("button", { name: "Einfügen" }).click();
        await sleep(900);
        const g8 = await ganttInfo();
        const todayIso = await e.evaluate(() => {
          const d = new Date();
          return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        });
        check(
          remembered === "true" && /28 Tage/.test(dayFacts) && g8.meta.scale === "day" && g8.meta.n === 28 && g8.shades === 4 && g8.lanes === 4 && g8.today.opacity === 100 && g8.today.gd === todayIso && g8.today.inside,
          "Zeitplan: Darstellung gemerkt; Tage (4 Wochen ab Montag) mit grauen Wochenenden und roter Linie bei heute",
          JSON.stringify({ remembered, dayFacts, meta: g8.meta, shades: g8.shades, today: g8.today, todayIso }),
        );
        // Strg+D auf dem Rahmen: die Kopie ist ein eigener Zeitplan (Teile bleiben in der Kopie, Original unverändert)
        const ownCount = (fid) => e.evaluate((id) => window.__tb.api.getSceneElements().filter((x) => x.customData && x.customData.tpl === id).length, fid);
        const partsBefore = await ownCount(g8.id);
        await e.evaluate((fid) => window.__tb.api.updateScene({ appState: { selectedElementIds: { [fid]: true }, selectedGroupIds: {}, editingGroupId: null } }), g8.id);
        await sleep(300);
        await e.keyboard.press("Control+d");
        await sleep(900);
        const dup = await e.evaluate((orig) => {
          const api = window.__tb.api;
          const all = api.getSceneElements();
          const copy = all.find((x) => x.type === "frame" && x.id !== orig && x.customData && x.customData.kind === "gantt" && api.getAppState().selectedElementIds[x.id]);
          if (!copy) return null;
          const parts = all.filter((x) => x.customData && x.customData.tpl === copy.id);
          const area = parts.find((x) => x.customData.ga === "area");
          return { parts: parts.length, inFrame: parts.every((x) => x.frameId === copy.id), areaOffset: area ? Math.round(area.x - copy.x) : null };
        }, g8.id);
        const partsAfter = await ownCount(g8.id);
        check(
          !!dup && dup.parts === partsBefore && dup.inFrame && dup.areaOffset === 300 && partsAfter === partsBefore,
          "Lean-Vorlage per Strg+D kopieren: Kopie behält ihre Teile, Original bleibt unverändert (hier Zeitplan)",
          JSON.stringify({ partsBefore, partsAfter, dup }),
        );
      }
      const dmId = await insertLeanVia("DMAIC");
      const dm = await leanInfo(dmId);
      const chevrons = await e.evaluate((fid) => window.__tb.api.getSceneElements().filter((x) => x.frameId === fid && x.type === "line" && x.locked && x.backgroundColor !== "transparent").length, dmId);
      check(
        dm.name === "DMAIC" && chevrons === 5 && dm.cells === 20 && ["D · Define", "M · Measure", "A · Analyze", "I · Improve", "C · Control", "nächste Runde: neue Hypothese – iterativ weiter", "Runden-Protokoll"].every((t) => dm.texts.includes(t)),
        "DMAIC: fünf Phasen als Pfeilkette, Leitfragen, Rückpfeil „nächste Runde“, Runden-Protokoll",
        JSON.stringify({ chevrons, cells: dm.cells, texts: dm.texts.length }),
      );
      // Rahmen größer ziehen: Felder wachsen mit, Kästchen und Tabellen behalten ihre Größe, Rückgängig stellt alles her
      const plsBig = await insertLeanVia("Problemlösungsstory mit N5W-Baum");
      const geo = () =>
        e.evaluate((fid) => {
          const all = window.__tb.api.getSceneElements();
          const f = all.find((x) => x.id === fid);
          const sec = all.filter((x) => x.frameId === fid && x.locked && x.type === "rectangle").sort((a, b) => b.width * b.height - a.width * a.height)[0];
          const root = all.find((x) => x.frameId === fid && x.type === "text" && x.text === "Problem");
          const box = all.find((x) => x.id === root.containerId);
          const cell = all.find((x) => x.frameId === fid && x.customData && x.customData.tb === "table" && x.type === "rectangle");
          return {
            f: [f.x, f.y, f.width, f.height].map(Math.round),
            secW: Math.round(sec.width),
            boxW: Math.round(box.width),
            boxRel: [(box.x - f.x) / f.width, (box.y - f.y) / f.height].map((v) => Math.round(v * 100)),
            cellW: Math.round(cell.width),
            outside: all.filter((x) => x.customData && x.customData.tpl === fid && x.frameId !== fid).length,
          };
        }, plsBig);
      // Post-it per Knopf mitten in den 5×Warum-Bereich: gehört danach zum Rahmen und wandert beim Vergrößern mit
      const noteId = await e.evaluate(async (fid) => {
        const f = window.__tb.api.getSceneElements().find((x) => x.id === fid);
        await window.__tb.insertPostit("#fff3a0", f.x + f.width * 0.75, f.y + f.height * 0.35, "Notiz");
        const p = window.__tb.api.getSceneElements().filter((x) => x.customData && x.customData.tb === "postit").pop();
        window.__tb.api.updateScene({ appState: { selectedElementIds: { [fid]: true }, selectedGroupIds: {}, editingGroupId: null } });
        return p.id;
      }, plsBig);
      await sleep(400);
      const noteAt = () =>
        e.evaluate(([fid, id]) => {
          const all = window.__tb.api.getSceneElements();
          const f = all.find((x) => x.id === fid);
          const n = all.find((x) => x.id === id);
          return { inFrame: n.frameId === fid, rel: [(n.x + n.width / 2 - f.x) / f.width, (n.y + n.height / 2 - f.y) / f.height].map((v) => Math.round(v * 100)), w: Math.round(n.width) };
        }, [plsBig, noteId]);
      const n0 = await noteAt();
      const g0 = await geo();
      const z0 = await e.evaluate(() => window.__tb.api.getAppState().zoom.value);
      const corner = await sceneToClient(e, g0.f[0] + g0.f[2], g0.f[1] + g0.f[3]);
      await e.mouse.move(corner.x + 2, corner.y + 2);
      await e.mouse.down();
      await e.mouse.move(corner.x + 160, corner.y + 40, { steps: 10 });
      await e.mouse.up();
      await sleep(500);
      const g1 = await geo();
      const grow = g1.f[2] / g0.f[2];
      check(
        grow > 1.2 && Math.abs(g1.secW / g0.secW - grow) < 0.05 && Math.abs(g1.boxW / g0.boxW - grow) < 0.05 && Math.abs(g1.cellW / g0.cellW - grow) < 0.08 && Math.abs(g1.boxRel[0] - g0.boxRel[0]) <= 1 && g1.outside === 0,
        "Vorlagen-Rahmen größer ziehen: Felder, Kästchen und Tabellenspalten wachsen mit, nichts ragt heraus",
        JSON.stringify({ z0, g0, g1 }),
      );
      const n1 = await noteAt();
      check(n0.inFrame && n1.inFrame && Math.abs(n1.rel[0] - n0.rel[0]) <= 1 && Math.abs(n1.rel[1] - n0.rel[1]) <= 1 && n1.w === n0.w, "Post-it im Vorlagen-Rahmen gehört dazu und wandert beim Vergrößern anteilig mit", JSON.stringify({ n0, n1 }));
      // nichts ragt heraus, Texte bleiben in ihren Kästchen, Tabelle füllt ihr Feld
      const tidy = await e.evaluate((fid) => {
        const all = window.__tb.api.getSceneElements();
        const byId = new Map(all.map((x) => [x.id, x]));
        const f = byId.get(fid);
        const bounds = (x) => {
          if (x.points) {
            const xs = x.points.map((p) => x.x + p[0]);
            const ys = x.points.map((p) => x.y + p[1]);
            return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
          }
          return [x.x, x.y, x.x + x.width, x.y + x.height];
        };
        const bad = [];
        for (const x of all.filter((y) => y.frameId === fid)) {
          const [a, b, c, d] = bounds(x);
          if (a < f.x - 2 || b < f.y - 2 || c > f.x + f.width + 2 || d > f.y + f.height + 2) bad.push(`raus: ${x.type} ${x.text || ""}`);
          if (x.type === "text" && x.containerId) {
            const k = byId.get(x.containerId);
            if (x.x < k.x - 1 || x.x + x.width > k.x + k.width + 1 || x.y < k.y - 1 || x.y + x.height > k.y + k.height + 1) bad.push(`Text: ${x.text}`);
          }
        }
        const cells = all.filter((x) => x.frameId === fid && x.customData && x.customData.tb === "table" && x.type === "rectangle");
        const slot = cells[0].customData.slot;
        const right = Math.max(...cells.map((c) => c.x + c.width));
        const want = f.x + (slot[0] + slot[2]) * f.width;
        return { bad: bad.slice(0, 5), tableGap: Math.round(want - right) };
      }, plsBig);
      check(tidy.bad.length === 0 && Math.abs(tidy.tableGap) <= 2, "Nach dem Vergrößern: nichts ragt heraus, Texte in ihren Kästchen, Tabelle füllt ihr Feld", JSON.stringify(tidy));
      const barPos = await e.evaluate((fid) => {
        const b = document.querySelector(".selection-bar");
        return b ? { top: Math.round(b.getBoundingClientRect().top), below: b.classList.contains("below") } : null;
      }, plsBig);
      check(!!barPos && !barPos.below, "Kontextleiste eines großen Rahmens bleibt oben", JSON.stringify(barPos));
      await e.keyboard.press("Control+z");
      await sleep(500);
      const g2 = await geo();
      check(g2.f.join() === g0.f.join() && g2.secW === g0.secW && g2.boxW === g0.boxW && g2.cellW === g0.cellW, "Rückgängig nach Größenänderung stellt die Vorlage wieder her", JSON.stringify(g2));
      }

      // Pfeil ins Leere ziehen: Formauswahl statt stur derselben Form
      {
        await blank();
        await e.evaluate(() => window.__tb.api.updateScene({ appState: { scrollX: 30000, scrollY: 30000, zoom: { value: 1 } } }));
        await e.locator(".toolbar").getByRole("button", { name: "Formen" }).click();
        await e.getByRole("menuitem", { name: "Prozess", exact: true }).click();
        await sleep(400);
        const dot = await e.locator(".connect-dot").nth(1).boundingBox();
        await e.mouse.move(dot.x + 12, dot.y + 12);
        await e.mouse.down();
        await e.mouse.move(dot.x + 260, dot.y + 90, { steps: 10 });
        await e.mouse.up();
        await sleep(300);
        const pickItems = await e.locator(".connect-pick .pick-item").count();
        const pickPerson = await e.locator(".connect-pick").getByRole("menuitem", { name: "Mensch" }).count();
        await e.locator(".connect-pick").getByRole("menuitem", { name: "Entscheidung" }).click();
        await sleep(500);
        const picked = await e.evaluate(() => {
          const all = window.__tb.api.getSceneElements();
          const d = all.filter((x) => x.type === "diamond").pop();
          const arrow = d && all.find((x) => x.type === "arrow" && x.endBinding && x.endBinding.elementId === d.id);
          return { diamond: !!d, bound: !!arrow, start: arrow && all.find((x) => x.id === arrow.startBinding?.elementId)?.type };
        });
        check(pickItems === 11 && pickPerson === 1 && picked.diamond && picked.bound && picked.start === "rectangle", "Pfeil ins Leere: Formauswahl (mit Mensch), gewählte Raute wird angelegt und verbunden", JSON.stringify({ pickItems, pickPerson, ...picked }));
        // Escape schließt die Auswahl, ohne etwas anzulegen
        const before = (await scene()).length;
        const d2 = await e.locator(".connect-dot").nth(2).boundingBox();
        await e.mouse.move(d2.x + 12, d2.y + 12);
        await e.mouse.down();
        await e.mouse.move(d2.x + 40, d2.y + 220, { steps: 8 });
        await e.mouse.up();
        await sleep(200);
        await e.keyboard.press("Escape");
        await sleep(300);
        check((await scene()).length === before && !(await e.locator(".connect-pick").count()), "Formauswahl mit Escape schließen legt nichts an");

        // Linien-Optionen: rechtwinklig, gepunktet, dick, Spitzen, umkehren
        const arrowId = await e.evaluate(() => {
          const all = window.__tb.api.getSceneElements();
          const d = all.filter((x) => x.type === "diamond").pop();
          const a = all.find((x) => x.type === "arrow" && x.endBinding && x.endBinding.elementId === d.id);
          window.__tb.api.updateScene({ appState: { selectedElementIds: { [a.id]: true }, selectedGroupIds: {} } });
          window.__tb.api.scrollToContent([a], { fitToViewport: true, viewportZoomFactor: 0.4, animate: false });
          return a.id;
        });
        await sleep(300);
        await e.getByRole("radio", { name: "Rechtwinklig" }).click();
        await e.getByRole("button", { name: "Strichart und Stärke" }).click();
        await e.getByRole("menuitemradio", { name: "Gepunktet" }).click();
        await e.getByRole("menuitemradio", { name: "Dick" }).click();
        await e.keyboard.press("Escape");
        await e.getByRole("button", { name: "Spitze am Anfang" }).click();
        await e.getByRole("menuitemradio", { name: "Punkt" }).click();
        await sleep(200);
        await e.getByRole("button", { name: "Richtung umkehren" }).click();
        await sleep(300);
        const ln = await e.evaluate((id) => {
          const a = window.__tb.api.getSceneElements().find((x) => x.id === id);
          const orth = a.points.every((p, i) => i === 0 || p[0] === a.points[i - 1][0] || p[1] === a.points[i - 1][1]);
          return { style: a.customData.conn.style, orth, n: a.points.length, round: a.roundness, stroke: a.strokeStyle, width: a.strokeWidth, start: a.startArrowhead, end: a.endArrowhead };
        }, arrowId);
        check(
          ln.style === "elbow" && ln.orth && ln.n >= 3 && ln.round === null && ln.stroke === "dotted" && ln.width === 4 && ln.start === "arrow" && ln.end === "circle",
          "Linien-Optionen: rechtwinklig, gepunktet, dick, Spitzen wählen und Richtung umkehren",
          JSON.stringify(ln),
        );
        // Neue Verbindung aus der Raute übernimmt das Aussehen ihrer bisherigen (Linie bleibt Linie, Pfeil bleibt Pfeil)
        const diamondId = await e.evaluate(() => {
          const api = window.__tb.api;
          const d = api.getSceneElements().filter((x) => x.type === "diamond").pop();
          api.updateScene({ appState: { selectedElementIds: { [d.id]: true }, selectedGroupIds: {} } });
          api.scrollToContent([d], { fitToViewport: true, viewportZoomFactor: 0.3, animate: false });
          return d.id;
        });
        await sleep(400);
        const dd = await e.locator(".connect-dot").nth(2).boundingBox();
        await e.mouse.move(dd.x + 12, dd.y + 12);
        await e.mouse.down();
        await e.mouse.move(dd.x + 30, dd.y + 200, { steps: 8 });
        await e.mouse.up();
        await sleep(300);
        await e.locator(".connect-pick").getByRole("menuitem", { name: "Prozess", exact: true }).click();
        await sleep(500);
        const inherited = await e.evaluate(
          ([did, old]) => {
            const a = window.__tb.api.getSceneElements().find((x) => x.type === "arrow" && x.id !== old && x.startBinding && x.startBinding.elementId === did);
            return a ? { style: a.customData.conn.style, stroke: a.strokeStyle, width: a.strokeWidth, start: a.startArrowhead, end: a.endArrowhead } : null;
          },
          [diamondId, arrowId],
        );
        check(
          !!inherited && inherited.style === "elbow" && inherited.stroke === "dotted" && inherited.width === 4 && inherited.start === ln.start && inherited.end === ln.end,
          "Neue Verbindung übernimmt Linienart, Strich und Spitzen der bisherigen Verbindung",
          JSON.stringify(inherited),
        );

        // „Alles anzeigen“ neben dem Zoom
        await e.evaluate(() => window.__tb.api.updateScene({ appState: { scrollX: 99999, scrollY: 99999, zoom: { value: 3 } } }));
        await e.locator(".zoom-fit").click();
        await sleep(600);
        const fit = await e.evaluate(() => {
          const st = window.__tb.api.getAppState();
          const els = window.__tb.api.getSceneElements();
          const x1 = Math.min(...els.map((x) => x.x));
          const y1 = Math.min(...els.map((x) => x.y));
          const x2 = Math.max(...els.map((x) => x.x + x.width));
          const y2 = Math.max(...els.map((x) => x.y + x.height));
          const cx = -st.scrollX + st.width / 2 / st.zoom.value;
          const cy = -st.scrollY + st.height / 2 / st.zoom.value;
          const span = Math.max(x2 - x1, y2 - y1);
          return { zoom: st.zoom.value, off: Math.round((Math.hypot(cx - (x1 + x2) / 2, cy - (y1 + y2) / 2) / span) * 100) };
        });
        check(fit.zoom < 3 && fit.off <= 5, "Knopf „Alles anzeigen“ zoomt auf den ganzen Inhalt (Mitte des Boards in der Bildmitte)", JSON.stringify(fit));

        // Post-it: ein Klick öffnet die Farbauswahl (legt noch nichts an)
        const count0 = (await scene()).length;
        await e.locator(".toolbar").getByRole("button", { name: "Post-it", exact: true }).click();
        const postitMenu = await e.evaluate(() => document.querySelectorAll(".postit-palette .dock-swatch").length);
        await e.keyboard.press("Escape");
        check(postitMenu === 8 && (await scene()).length === count0, "Post-it-Knopf: ein Klick öffnet die Farbauswahl", JSON.stringify({ postitMenu }));

        // Wertstrom-Gerüst in mittlerer Größe
        await blank();
        await e.locator(".toolbar").getByRole("button", { name: "Wertstromanalyse" }).click();
        const vsmCards = await e.locator(".vsm-template-card").count();
        await e.getByRole("menuitem", { name: /Ist-Wertstrom mittel/ }).click();
        await sleep(800);
        const vsmMid = await e.evaluate(() => {
          const els = window.__tb.api.getSceneElements().filter((x) => x.customData && x.customData.tb === "vsm");
          return { proc: els.filter((x) => x.customData.kind === "process" && x.type === "rectangle").length, dlz: els.some((x) => x.type === "text" && x.text.startsWith("DLZ\n7,5 T")) };
        });
        check(vsmCards === 3 && vsmMid.proc >= 4 && vsmMid.dlz, "Wertstrom: Gerüst klein/mittel/groß wählbar, mittel mit 4 Prozessen und passender Zeitlinie", JSON.stringify({ vsmCards, ...vsmMid }));
      }

      check(e.errors.length === 0, "Keine Browser-Fehler beim Formen-und-Text-Board", e.errors.slice(0, 3).join(" | "));
      await e.close();
    }

    // 7i) Geteilte Boards: Freigabe über den Benutzernamen, Zurück führt zu „Mit mir geteilt“
    {
      await a.request.put(`${APP}/api/boards/${boardId}/members`, { data: { principal: "Carla", role: "viewer" }, headers: { Origin: APP } });
      const carla = await newUser(browser, "carla");
      const f = carla.page;
      const sharedList = await (await f.request.get(`${APP}/api/shared`)).json();
      await f.goto(`${APP}/b/${boardId}`);
      await f.waitForSelector(".board-title-room", { timeout: 15000 });
      const place = await f.locator(".board-title-room").innerText();
      await f.locator(".board-title-back").click();
      await f.waitForURL(/\/shared$/, { timeout: 8000 }).catch(() => undefined);
      await f.waitForSelector(".board-card-title", { timeout: 8000 }).catch(() => undefined);
      const cards = await f.locator(".board-card-title").allInnerTexts();
      check(
        sharedList.some((x) => x.id === boardId) && place === "Mit mir geteilt" && f.url().endsWith("/shared") && cards.includes("Workshop Linie 3"),
        "Freigabe per Benutzername erreicht die Person; Zurück führt zu „Mit mir geteilt“ mit dem Board",
        JSON.stringify({ listed: sharedList.length, place, url: f.url().slice(APP.length), cards }),
      );
      // Admin (falls ADMIN_USERS=chef@example.com gesetzt): fremder persönlicher Bereich heißt nicht „Meine Boards“
      const chef = await newUser(browser, "chef");
      const meChef = await (await chef.page.request.get(`${APP}/api/me`)).json();
      if (meChef.isAdmin) {
        const own = await (await a.request.get(`${APP}/api/rooms`)).json();
        const personalRoom = own.find((r) => r.personal);
        const roomView = await (await chef.page.request.get(`${APP}/api/rooms/${personalRoom.id}`)).json();
        const personalBoard = roomView.boards && roomView.boards[0];
        const infoChef = personalBoard ? await (await chef.page.request.get(`${APP}/api/boards/${personalBoard.id}`)).json() : null;
        check(
          roomView.personal === false && /^Boards von /.test(roomView.name) && !!infoChef && infoChef.via === "admin" && infoChef.viaRoom === false,
          "Admin: fremder persönlicher Bereich erscheint als „Boards von …“, nicht als eigene Boards",
          JSON.stringify({ personal: roomView.personal, name: roomView.name, via: infoChef && infoChef.via }),
        );
      } else console.log("     (Admin-Prüfung übersprungen: ADMIN_USERS=chef@example.com nicht gesetzt)");
      await carla.context.close();
      await chef.context.close();

      // Unbestätigte E-Mail: bekommt weder Freigaben noch Admin-Rechte dieser Adresse
      await a.request.put(`${APP}/api/boards/${boardId}/members`, { data: { principal: "dora@example.com", role: "editor" }, headers: { Origin: APP } });
      const fakeDora = await newUser(browser, "fake-dora");
      const fakeShared = await (await fakeDora.page.request.get(`${APP}/api/shared`)).json();
      const fakeBoard = await fakeDora.page.request.get(`${APP}/api/boards/${boardId}`);
      const fakeChef = await newUser(browser, "fake-chef");
      const fakeChefMe = await (await fakeChef.page.request.get(`${APP}/api/me`)).json();
      check(
        !fakeShared.some((x) => x.id === boardId) && fakeBoard.status() === 404 && fakeChefMe.isAdmin === false,
        "Unbestätigte E-Mail-Adresse: keine fremden Freigaben, keine Admin-Rechte",
        JSON.stringify({ shared: fakeShared.length, board: fakeBoard.status(), admin: fakeChefMe.isAdmin }),
      );
      const dora = await newUser(browser, "dora");
      const doraBoard = await dora.page.request.get(`${APP}/api/boards/${boardId}`);
      check(doraBoard.status() === 200, "Die echte Person mit bestätigter Adresse bekommt die Freigabe", String(doraBoard.status()));
      await fakeDora.context.close();
      await fakeChef.context.close();
      await dora.context.close();
    }

    // 7j) Lange Namen (Worst Case): Seitenleiste kürzt, Boardtitel nutzt den Platz, Zoom liegt frei neben der Werkzeugleiste
    {
      const LONG = "Kontinuierlicher Verbesserungsprozess Montage Linie 3 – Früh-/Spätschicht – Werk Süd, Halle 7 (Übergabe Instandhaltung)";
      const created = await (await a.request.post(`${APP}/api/rooms`, { data: { name: LONG, description: "" }, headers: { Origin: APP } })).json();
      const w = await newUser(browser, "anna");
      await w.page.setViewportSize({ width: 1024, height: 700 });
      await w.page.goto(APP);
      await w.page.waitForSelector(".room-link .room-name", { timeout: 10000 }).catch(() => undefined);
      const side = await w.page.evaluate(() => {
        const bar = document.querySelector(".sidebar").getBoundingClientRect();
        const links = [...document.querySelectorAll(".room-link")].map((l) => l.getBoundingClientRect());
        return { inside: links.every((r) => r.right <= bar.right + 1), pageWide: document.documentElement.scrollWidth > window.innerWidth };
      });
      check(side.inside && !side.pageWide, "Lange Raumnamen: Seitenleiste kürzt sauber, Seite wird nicht breiter", JSON.stringify(side));
      await w.context.close();
      // Board mit langem Namen: Titel bekommt Platz, Zoom wird bei 700 px Höhe nicht von der Werkzeugleiste verdeckt
      const longBoard = await (await a.request.post(`${APP}/api/rooms/${created.id}/boards`, { data: { name: LONG.slice(0, 118) }, headers: { Origin: APP } })).json();
      const lp = await a.context().newPage();
      await lp.setViewportSize({ width: 1024, height: 700 });
      await lp.goto(`${APP}/b/${longBoard.id}`);
      await lp.waitForSelector(".board-title-name", { timeout: 15000 });
      await lp.waitForSelector(".zoom-fit", { timeout: 10000 }).catch(() => undefined);
      await sleep(800);
      const lay = await lp.evaluate(() => {
        const t = document.querySelector(".board-title-name").getBoundingClientRect();
        const tb = document.querySelector(".toolbar").getBoundingClientRect();
        const zoom = document.querySelector(".layer-ui__wrapper__footer-left section").getBoundingClientRect();
        const overlap = !(zoom.left >= tb.right || zoom.top >= tb.bottom);
        return { titleW: Math.round(t.width), overlap };
      });
      check(lay.titleW > 300 && !lay.overlap, "Langer Boardname: Titel nutzt den Platz; Zoom liegt bei niedrigem Fenster frei", JSON.stringify(lay));
      // HIG: kleine Knöpfe der Kontextleiste haben eine Trefferfläche von gut 44 px Höhe
      await lp.locator(".toolbar").getByRole("button", { name: "Post-it", exact: true }).click();
      await lp.getByLabel("Post-it Gelb").click();
      await lp.waitForSelector("textarea.excalidraw-wysiwyg");
      await lp.keyboard.type("Ziel");
      await lp.keyboard.press("Escape");
      await sleep(400);
      await lp.evaluate(() => { const api = window.__tb.api; const p = api.getSceneElements().find((x) => x.customData && x.customData.tb === "postit"); api.updateScene({ appState: { selectedElementIds: { [p.id]: true } } }); });
      await sleep(300);
      const hits = await lp.evaluate(() => [...document.querySelectorAll(".selection-bar .bar-btn, .selection-bar .bar-swatch")].filter((e) => e.getBoundingClientRect().width).map((e) => {
        const r = e.getBoundingClientRect(); const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        const at = (y) => { const h = document.elementFromPoint(cx, y); return h === e || (!!h && e.contains(h)); };
        return at(cy - 20) && at(cy + 20);
      }));
      check(hits.length >= 8 && hits.every(Boolean), "Kontextleiste: Farbfelder und Knöpfe mit ≥ 40 px hoher Trefferfläche", JSON.stringify(hits));
      await lp.close();
      await a.request.delete(`${APP}/api/rooms/${created.id}`, { headers: { Origin: APP } });
    }

    // 7c) Aus Excalidraw übernommen: Laserpointer, deutsche Suche, persönliche Bibliothek
    {
      await openBoard(a, boardId);
      await a.locator(".toolbar").getByRole("button", { name: /^Laserpointer/ }).click();
      const laser = await a.evaluate(() => window.__tb.api.getAppState().activeTool.type);
      const firstTools = await a.locator(".toolbar:not(.viewer-toolbar) .tool-btn").evaluateAll((bs) => bs.slice(0, 3).map((b) => (b.getAttribute("aria-label") || "").split(" ")[0]));
      check(laser === "laser" && firstTools.join() === "Auswählen,Laserpointer,Verschieben", "Laserpointer oben zwischen Auswählen und Verschieben (Taste K)", `${laser} ${firstTools.join()}`);
      await a.evaluate(() => window.__tb.api.setActiveTool({ type: "selection" }));
      // Hauptmenü (links oben) liegt vor der Werkzeugleiste
      await a.locator(".main-menu-trigger, .dropdown-menu-button").first().click();
      await a.waitForSelector(".dropdown-menu", { timeout: 5000 });
      const menuOnTop = await a.evaluate(() => {
        const t = document.querySelector(".toolbar").getBoundingClientRect();
        const hit = document.elementFromPoint(t.left + 20, t.top + 30);
        return !!(hit && hit.closest(".dropdown-menu"));
      });
      await a.locator(".main-menu-trigger, .dropdown-menu-button").first().click();
      await a.waitForSelector(".dropdown-menu", { state: "detached", timeout: 5000 }).catch(() => undefined);
      check(menuOnTop, "Hauptmenü verdeckt nicht mehr von der Werkzeugleiste");

      await addPostit(a, "Gelb", "Suchziel Xylophon");
      await a.keyboard.press("Control+f");
      await a.waitForSelector(".search-panel input", { timeout: 5000 });
      const exSidebar = await a.locator(".default-sidebar").count();
      check(exSidebar === 0, "Strg+F öffnet die eigene Suche statt Excalidraws englischer Seitenleiste", String(exSidebar));
      await a.keyboard.type("XYLO");
      await a.waitForSelector(".search-hit", { timeout: 5000 });
      const hitText = await a.locator(".search-hit").first().innerText();
      await a.keyboard.press("Enter");
      await sleep(500);
      const picked = await a.evaluate(() => {
        const api = window.__tb.api;
        const sel = Object.keys(api.getAppState().selectedElementIds);
        const els = api.getSceneElements();
        const text = els.find((e) => e.type === "text" && sel.includes(e.containerId));
        return { n: sel.length, text: text ? text.originalText : "" };
      });
      check(/Post-it/.test(hitText) && picked.n === 1 && picked.text === "Suchziel Xylophon", "Suche: Treffer (groß/klein egal) anspringen und auswählen", JSON.stringify({ hitText, picked }));
      await a.keyboard.press("Escape");
      await a.waitForSelector(".search-panel", { state: "detached", timeout: 3000 });
      check(true, "Suche schließt mit Esc");

      // Leserin Berta (Board wieder nur lesend geteilt): Laserpointer und Suche gehen auch ohne Schreibrecht
      await a.request.put(`${APP}/api/boards/${boardId}/members`, { data: { principal: "berta@example.com", role: "viewer" }, headers: { Origin: APP } });
      await openBoard(d, boardId);
      await d.locator(".viewer-toolbar").getByRole("button", { name: /^Laserpointer/ }).click();
      const vLaser = await d.evaluate(() => window.__tb.api.getAppState().activeTool.type);
      await d.keyboard.press("Control+f");
      await d.waitForSelector(".search-panel input", { timeout: 5000 });
      await d.keyboard.type("xylophon");
      const vHits = await d.locator(".search-hit").count();
      check(vLaser === "laser" && vHits === 1, "Leser: Laserpointer und Suche verfügbar", JSON.stringify({ vLaser, vHits }));
      await a.request.delete(`${APP}/api/boards/${boardId}/members/${encodeURIComponent("berta@example.com")}`, { headers: { Origin: APP } });

      // Ausrichten und Verteilen über die Kontextleiste (Mehrfachauswahl), ein Schritt für Strg+Z
      for (const t of ["Ausr 1", "Ausr 2", "Ausr 3"]) await addPostit(a, "Blau", t);
      const ids = await a.evaluate(() => {
        const api = window.__tb.api;
        const all = api.getSceneElements();
        const notes = ["Ausr 1", "Ausr 2", "Ausr 3"].map((t) => all.find((e) => e.id === all.find((x) => x.type === "text" && x.originalText === t).containerId));
        const pos = [[0, 0], [260, 90], [700, -40]];
        const base = { x: notes[0].x + 2000, y: notes[0].y + 2000 };
        const moved = new Map();
        notes.forEach((n, i) => {
          const dx = base.x + pos[i][0] - n.x, dy = base.y + pos[i][1] - n.y;
          for (const e of all) if (e.id === n.id || e.containerId === n.id) moved.set(e.id, { ...e, x: e.x + dx, y: e.y + dy, version: e.version + 1, versionNonce: e.versionNonce + 1 });
        });
        api.updateScene({ elements: api.getSceneElementsIncludingDeleted().map((e) => moved.get(e.id) || e), captureUpdate: "IMMEDIATELY" });
        const fresh = api.getSceneElements().filter((e) => notes.some((n) => n.id === e.id));
        api.scrollToContent(fresh, { fitToViewport: true, viewportZoomFactor: 0.6, animate: false });
        api.updateScene({ appState: { selectedElementIds: Object.fromEntries(notes.map((n) => [n.id, true])) } });
        return notes.map((n) => n.id);
      });
      await a.locator(".selection-bar").getByRole("button", { name: "Ausrichten" }).click();
      await a.getByRole("menuitem", { name: "Oben ausrichten" }).click();
      await sleep(300);
      await a.getByRole("menuitem", { name: /^Waagrecht verteilen/ }).click();
      await sleep(400);
      const geo = (page) => page.evaluate((list) => {
        const all = window.__tb.api.getSceneElements();
        const n = list.map((id) => all.find((e) => e.id === id)).sort((p, q) => p.x - q.x);
        const label = (id) => all.find((e) => e.containerId === id);
        return { ys: n.map((e) => Math.round(e.y)), gaps: [Math.round(n[1].x - n[0].x - n[0].width), Math.round(n[2].x - n[1].x - n[1].width)], textFollows: n.every((e) => label(e.id).y > e.y && label(e.id).y < e.y + e.height) };
      }, ids);
      const g1 = await geo(a);
      check(new Set(g1.ys).size === 1 && Math.abs(g1.gaps[0] - g1.gaps[1]) <= 1 && g1.textFollows, "Ausrichten: oben bündig, gleich verteilt, Text wandert mit", JSON.stringify(g1));
      // (Esc nicht drücken: Abwählen landet in Excalidraws Verlauf und wäre der erste Rückgängig-Schritt)
      await a.keyboard.press("Control+z");
      await sleep(300);
      const g2 = await geo(a);
      check(new Set(g2.ys).size === 1 && Math.abs(g2.gaps[0] - g2.gaps[1]) > 1, "Ausrichten: Strg+Z nimmt nur den letzten Schritt zurück", JSON.stringify(g2));
      await a.screenshot({ path: `${SHOTS}/04e-ausrichten.png` });

      // Post-it-Vermerk (Datum/Kürzel): nur beim Anlegen wählbar; aus = nichts über die Person gespeichert
      await a.evaluate(() => window.__tb.api.updateScene({ appState: { selectedElementIds: {} } }));
      await a.locator(".toolbar").getByRole("button", { name: "Post-it", exact: true }).click();
      const dateChip = a.getByRole("menuitemcheckbox", { name: "Datum" });
      const kChip = a.getByRole("menuitemcheckbox", { name: "Kürzel" });
      const stampDefaults = [await dateChip.getAttribute("aria-checked"), await kChip.getAttribute("aria-checked")];
      await dateChip.click();
      await kChip.click();
      await a.getByLabel("Eigenes Kürzel (leer = aus dem Namen)").fill("tb");
      const preview = await a.locator(".stamp-sample").innerText();
      await a.screenshot({ path: `${SHOTS}/04f-postit-vermerk.png` });
      await a.getByLabel("Post-it Grün").click();
      await a.waitForSelector("textarea.excalidraw-wysiwyg", { timeout: 5000 });
      await a.keyboard.type("Mit Vermerk");
      await a.keyboard.press("Escape");
      await a.waitForSelector("textarea.excalidraw-wysiwyg", { state: "detached", timeout: 5000 });
      await sleep(300);
      const stampInfo = (page, text) =>
        page.evaluate((t) => {
          const all = window.__tb.api.getSceneElementsIncludingDeleted();
          const label = all.find((e) => e.type === "text" && e.originalText === t && !e.isDeleted);
          const post = label && all.find((e) => e.id === label.containerId);
          if (!post) return null;
          const st = all.find((e) => e.customData && e.customData.stampOf === post.id);
          const i = (id) => all.findIndex((e) => e.id === id);
          return {
            post: post.id,
            data: post.customData,
            stamp: st ? { id: st.id, text: st.text, locked: st.locked, deleted: st.isDeleted, right: Math.round(post.x + post.width - st.x - st.width), bottom: Math.round(post.y + post.height - st.y - st.height), after: i(st.id) - Math.max(i(post.id), i(label.id)) } : null,
          };
        }, text);
      const s1 = await stampInfo(a, "Mit Vermerk");
      check(
        stampDefaults.join() === "false,false" && /^\d\d\.\d\d\.\d\d · TB$/.test(preview) && s1 && s1.data.stamp === preview && s1.stamp && s1.stamp.text === preview && s1.stamp.locked && s1.stamp.right === 10 && s1.stamp.bottom === 10 && s1.stamp.after === 1,
        "Post-it-Vermerk: standardmäßig aus; eingeschaltet steht Datum · Kürzel gesperrt rechts unten",
        JSON.stringify({ stampDefaults, preview, s1 }),
      );
      // Anna sieht den Vermerk live; verschiebt Markus das Post-it, wandert er mit
      await openBoard(b, boardId);
      await b.waitForFunction((id) => window.__tb.api.getSceneElements().some((e) => e.id === id), s1.stamp.id, { timeout: 10000 });
      await a.evaluate((id) => {
        const api = window.__tb.api;
        api.updateScene({ elements: api.getSceneElementsIncludingDeleted().map((e) => (e.id === id ? { ...e, x: e.x + 420, version: e.version + 1, versionNonce: e.versionNonce + 1 } : e)), captureUpdate: "IMMEDIATELY" });
      }, s1.post);
      let s2 = null;
      for (let i = 0; i < 40; i += 1) {
        s2 = await stampInfo(b, "Mit Vermerk");
        if (s2 && s2.stamp && s2.stamp.right === 10) break;
        await sleep(200);
      }
      check(s2 && s2.stamp && s2.stamp.right === 10 && s2.stamp.bottom === 10, "Post-it-Vermerk: bei anderen sichtbar und folgt dem Verschieben", JSON.stringify(s2));
      // Kontextleiste bietet keinen Vermerk zum Nachtragen; ausgeschaltet wird nichts gespeichert
      await a.evaluate((id) => window.__tb.api.updateScene({ appState: { selectedElementIds: { [id]: true } } }), s1.post);
      await a.waitForSelector(".selection-bar", { timeout: 5000 });
      const barText = await a.locator(".selection-bar").innerText();
      await a.evaluate(() => window.__tb.api.updateScene({ appState: { selectedElementIds: {} } }));
      await a.locator(".toolbar").getByRole("button", { name: "Post-it", exact: true }).click();
      await dateChip.click();
      await kChip.click();
      await a.getByLabel("Post-it Grün").click();
      await a.waitForSelector("textarea.excalidraw-wysiwyg", { timeout: 5000 });
      await a.keyboard.type("Ohne Vermerk");
      await a.keyboard.press("Escape");
      await sleep(400);
      const s3 = await stampInfo(a, "Ohne Vermerk");
      check(!/Datum|Kürzel|Vermerk/.test(barText) && s3 && JSON.stringify(s3.data) === '{"tb":"postit"}' && s3.stamp === null, "Post-it-Vermerk: aus = keine Spur der Person; nachträglich nicht einschaltbar", JSON.stringify({ barText, s3 }));

      // Mehr-Menü (⋯): Ebenen, Duplizieren, Löschen – Vermerk bleibt über seinem Post-it, Strg+Z holt alles zurück
      const more = async (name) => {
        await a.evaluate((id) => window.__tb.api.updateScene({ appState: { selectedElementIds: { [id]: true } } }), s1.post);
        await a.locator(".selection-bar").getByRole("button", { name: "Mehr" }).click();
        await a.getByRole("menuitem", { name }).click();
        await sleep(400);
      };
      await more("Ganz nach hinten");
      const back = await a.evaluate((id) => window.__tb.api.getSceneElementsIncludingDeleted().findIndex((e) => e.id === id), s1.post);
      const s4 = await stampInfo(a, "Mit Vermerk");
      await more("Ganz nach vorne");
      const front = await a.evaluate((id) => { const all = window.__tb.api.getSceneElementsIncludingDeleted(); return all.length - 1 - all.findIndex((e) => e.id === id); }, `${s1.post}-stamp`);
      check(back === 0 && s4.stamp.after === 1 && front === 0, "Mehr-Menü: ganz nach hinten/vorne – Vermerk bleibt direkt über dem Post-it", JSON.stringify({ back, after: s4.stamp.after, front }));
      const countStamps = () => a.evaluate(() => window.__tb.api.getSceneElements().filter((e) => e.customData && e.customData.stampOf).length);
      const before = await countStamps();
      await more("Duplizieren");
      const dup = await countStamps();
      await more("Löschen");
      const byPost = (id) =>
        a.evaluate((pid) => {
          const all = window.__tb.api.getSceneElementsIncludingDeleted();
          const post = all.find((e) => e.id === pid);
          const st = all.find((e) => e.id === `${pid}-stamp`);
          return { post: post.isDeleted, stamp: st ? st.isDeleted : "fehlt" };
        }, id);
      const s5 = await byPost(s1.post);
      await a.keyboard.press("Control+z");
      await sleep(500);
      const s6 = await byPost(s1.post);
      check(dup === before + 1 && s5.post === true && s5.stamp === true && s6.post === false && s6.stamp === false, "Mehr-Menü: Duplizieren (Kopie mit eigenem Vermerk), Löschen, Strg+Z", JSON.stringify({ before, dup, s5, s6 }));

      // Stil (Kontextleiste): Deckkraft für eine Mehrfachauswahl samt Beschriftungen, ein Schritt für Strg+Z
      const styleOf = (list) =>
        a.evaluate((l) => {
          const all = window.__tb.api.getSceneElements();
          return l.map((id) => {
            const el = all.find((e) => e.id === id);
            const label = all.find((e) => e.containerId === id);
            const st = all.find((e) => e.id === `${id}-stamp`);
            return { op: el.opacity, label: label ? label.opacity : null, stamp: st ? st.opacity : null, round: el.roundness ? el.roundness.type : null };
          });
        }, list);
      const openStyle = async (list) => {
        await a.evaluate((l) => {
          const api = window.__tb.api;
          api.scrollToContent(api.getSceneElements().filter((x) => l.includes(x.id)), { fitToViewport: true, viewportZoomFactor: 0.5, animate: false });
          api.updateScene({ appState: { selectedElementIds: Object.fromEntries(l.map((id) => [id, true])) } });
        }, list);
        await a.waitForSelector(".selection-bar", { timeout: 5000 });
        await a.locator(".selection-bar").getByRole("button", { name: "Stil" }).click();
        await a.waitForSelector(".style-menu", { timeout: 5000 });
      };
      await openStyle(ids);
      const styleSlider = a.getByRole("slider", { name: "Deckkraft" });
      const op0 = await styleOf(ids);
      await styleSlider.fill("40");
      await sleep(300);
      const op1 = await styleOf(ids);
      const shown = await a.locator(".style-value").innerText();
      // Pfeiltaste im Regler verschiebt nicht die Auswahl
      const xs0 = await a.evaluate((l) => l.map((id) => window.__tb.api.getSceneElements().find((e) => e.id === id).x), ids);
      await styleSlider.press("ArrowRight");
      await sleep(300);
      const xs1 = await a.evaluate((l) => l.map((id) => window.__tb.api.getSceneElements().find((e) => e.id === id).x), ids);
      const op2 = await styleOf(ids);
      await a.keyboard.press("Control+z");
      await sleep(300);
      await a.keyboard.press("Control+z");
      await sleep(400);
      const op3 = await styleOf(ids);
      check(
        op0.every((o) => o.op === 100) && op1.every((o) => o.op === 40 && o.label === 40) && shown === "40 %" && JSON.stringify(xs0) === JSON.stringify(xs1) && op2.every((o) => o.op === 41) && op3.every((o) => o.op === 100 && o.label === 100),
        "Stil: Deckkraft für Mehrfachauswahl samt Text, Pfeiltasten im Regler, Strg+Z je Schritt",
        JSON.stringify({ op0, op1, shown, xs0, xs1, op2, op3 }),
      );
      // Post-it mit Vermerk: Vermerk wird mit durchsichtig; Kanten rund/eckig nur, wo unterstützt
      await a.keyboard.press("Escape");
      await openStyle([s1.post]);
      await styleSlider.fill("30");
      await sleep(300);
      await a.locator(".style-menu").getByRole("button", { name: "Rund" }).click();
      await sleep(300);
      const [pv] = await styleOf([s1.post]);
      await a.locator(".selection-bar").getByRole("button", { name: "Stil" }).click();
      await a.locator(".selection-bar").getByRole("button", { name: "Stil" }).click();
      await a.locator(".style-menu").getByRole("button", { name: "Eckig" }).click();
      await sleep(300);
      const [pe] = await styleOf([s1.post]);
      const ellId = await a.evaluate(() => {
        const api = window.__tb.api;
        const f = api.getSceneElements().find((e) => e.customData && e.customData.tb === "postit");
        const id = "style-ellipse";
        const base = { ...f, id, type: "ellipse", customData: undefined, boundElements: null, x: f.x, y: f.y + 400, opacity: 100, roundness: null, version: 1, versionNonce: 1, groupIds: [], frameId: null };
        api.updateScene({ elements: [...api.getSceneElementsIncludingDeleted(), base], captureUpdate: "IMMEDIATELY" });
        return id;
      });
      await openStyle([ellId]);
      const ellRound = await a.locator(".style-menu").getByRole("button", { name: "Rund" }).count();
      const ellSlider = await styleSlider.count();
      await a.screenshot({ path: `${SHOTS}/04g-stil.png` });
      await a.keyboard.press("Escape");
      check(
        pv.op === 30 && pv.label === 30 && pv.stamp === 30 && pv.round === 3 && pe.round === null && ellRound === 0 && ellSlider === 1,
        "Stil: Post-it samt Vermerk durchsichtig, Kanten rund/eckig; Ellipse ohne Kanten-Umschalter",
        JSON.stringify({ pv, pe, ellRound, ellSlider }),
      );

      // Drucken als Poster (Strg+P): ganzes Board auf A4, drei Seiten nebeneinander; Bereich aufziehen
      await a.evaluate(() => window.__tb.api.updateScene({ appState: { selectedElementIds: {} } }));
      await a.keyboard.press("Control+p");
      await a.waitForSelector(".print-dialog", { timeout: 5000 });
      await a.getByRole("button", { name: "Ganzes Board", exact: true }).click();
      await a.getByLabel("Papierformat").selectOption("A4");
      await a.getByRole("button", { name: "Poster", exact: true }).click();
      await a.getByRole("button", { name: "Mehr Seiten nebeneinander" }).click();
      const posterFacts = await a.locator(".print-facts strong").innerText();
      const planned = Number((posterFacts.match(/= (\d+) Seiten/) || [])[1] || 0);
      await a.getByRole("button", { name: "Bereich aufziehen …" }).click();
      await a.waitForSelector(".region-picker", { timeout: 5000 });
      await a.mouse.move(500, 300);
      await a.mouse.down();
      await a.mouse.move(800, 420, { steps: 6 });
      await a.mouse.move(900, 600, { steps: 6 });
      await a.mouse.up();
      await a.waitForSelector(".print-dialog", { timeout: 5000 });
      const areaLabel = await a.locator(".print-preview figcaption").innerText();
      await a.getByRole("button", { name: "Ganzes Board", exact: true }).click();
      await a.evaluate(() => {
        window.__mbPrintKeep = true;
        window.print = () => {
          window.__printed = (window.__printed || 0) + 1;
        };
      });
      const printedBefore = await a.evaluate(() => window.__printed || 0);
      await a.getByRole("button", { name: "Drucken / als PDF speichern" }).click();
      await a.waitForFunction((n) => (window.__printed || 0) > n, printedBefore, { timeout: 60000 });
      const poster = await a.evaluate(() => ({
        pages: document.querySelectorAll(".mb-print-root .mb-page").length,
        glue: document.querySelectorAll(".mb-print-root .mb-glue").length,
        css: (document.getElementById("mb-print-page") || {}).textContent || "",
        heads: [...document.querySelectorAll(".mb-print-root .mb-page-head")].slice(0, 2).map((h) => h.textContent),
      }));
      await a.evaluate(() => window.__mbPrintCleanup && window.__mbPrintCleanup());
      check(
        /^3 × \d+ = \d+ Seiten A4/.test(posterFacts) && planned >= 3 && poster.pages === planned && poster.glue > 0 && /size: (297mm 210mm|210mm 297mm)/.test(poster.css) && areaLabel === "Aufgezogener Bereich" && /Seite 1\/\d+ · Zeile 1, Spalte 1/.test(poster.heads[0]),
        "Drucken / PDF: Poster über mehrere A4-Seiten mit Klebekante, Bereich aufziehen",
        JSON.stringify({ posterFacts, planned, areaLabel, poster }),
      );

      // Bibliothek: pro Person auf dem Server, nur eigene, Daten werden geprüft
      const item = (id) => ({ id, status: "unpublished", created: Date.now(), elements: [{ id: `${id}-r`, type: "rectangle", x: 0, y: 0, width: 120, height: 80, strokeColor: "#1e1e1e", backgroundColor: "#fff27a", fillStyle: "solid" }] });
      const put = (page, body, origin = APP) => page.request.put(`${APP}/api/library`, { data: body, headers: { Origin: origin } });
      await put(c, { libraryItems: [] });
      const saved = await put(a, { libraryItems: [item("lib-a")] });
      const mine = await (await a.request.get(`${APP}/api/library`)).json();
      const others = await (await c.request.get(`${APP}/api/library`)).json();
      check(saved.status() === 200 && mine.libraryItems.length === 1 && others.libraryItems.length === 0, "Bibliothek: gespeichert pro Person, andere sehen sie nicht", JSON.stringify({ s: saved.status(), mine: mine.libraryItems.length, others: others.libraryItems.length }));
      const bad = await put(a, { libraryItems: [{ id: "x", status: "unpublished", created: 1, elements: [] }] });
      const cross = await put(a, { libraryItems: [] }, "https://evil.example");
      check(bad.status() === 400 && cross.status() === 403, "Bibliothek: ungültige Daten und fremde Herkunft abgewiesen", `${bad.status()}/${cross.status()}`);
      await openBoard(a, boardId);
      await sleep(800);
      await a.evaluate((it) => window.__tb.api.updateLibrary({ libraryItems: [it], merge: true }), item("lib-b"));
      let count = 0;
      for (let i = 0; i < 40 && count !== 2; i += 1) {
        await sleep(250);
        count = (await (await a.request.get(`${APP}/api/library`)).json()).libraryItems.length;
      }
      await openBoard(a, boardId);
      await a.locator(".default-sidebar-trigger").click();
      await a.waitForSelector(".library-unit", { timeout: 5000 }).catch(() => undefined);
      const units = await a.locator(".library-unit").count();
      const browse = (await a.locator(".library-menu-browse-button").isVisible().catch(() => false)) || (await a.locator(".default-sidebar .sidebar-triggers").isVisible().catch(() => false)) || (await a.getByText("Excalidraw Bibliothek").isVisible().catch(() => false));
      check(count === 2 && units >= 2 && !browse, "Bibliothek: Baustein aus dem Board bleibt nach Neuladen; kein Link zu excalidraw.com, keine englische Suche", JSON.stringify({ count, units, browse }));
      await a.screenshot({ path: `${SHOTS}/04d-bibliothek.png` });
      await put(a, { libraryItems: [] });
      await openBoard(a, boardId);
    }

    // 9) Board-Werkzeuge ab 0.6 (eigenes Board, eigene Datei): Import, Rahmen, Bilder, Hintergrund, Timer, Moderation …
    await require("./e2e-tools.cjs")({ browser, APP, SHOTS, FIXTURES, check, sql, sleep, newUser, openBoard, sceneToClient, elementCount, waitForCount, socketFor, roomId, markus: markus, anna, otto, berta, a, b, c, d });
    await openBoard(a, boardId);

    // 8) Übersicht + Abmelden
    await a.screenshot({ path: `${SHOTS}/04c-board-komplett.png` });
    // Zurück zur Übersicht: Vorschaubild des Boards wird gespeichert und angezeigt
    await a.locator(".board-title-back").click();
    await a.waitForSelector(".board-card");
    let thumb = "";
    for (let i = 0; i < 40 && !thumb; i += 1) {
      thumb = sql(`select coalesce(thumbnail_mime, '') from boards where id = '${boardId}'`);
      if (!thumb) await sleep(250);
    }
    check(/^image\/(webp|png)$/.test(thumb), "Vorschaubild des Boards gespeichert", thumb);
    await a.reload();
    await a.waitForSelector(".board-thumb img", { timeout: 8000 }).catch(() => undefined);
    const thumbOk = await a.evaluate(() => {
      const img = document.querySelector(".board-thumb img");
      return Boolean(img && img.complete && img.naturalWidth > 50);
    });
    check(thumbOk, "Übersicht zeigt echtes Vorschaubild");
    await a.screenshot({ path: `${SHOTS}/05-raum-uebersicht.png` });
    // Missbrauchsschutz: API meldet ihr Anfragekontingent pro Benutzer
    const limited = await a.request.get(`${APP}/api/me`);
    check(/q=\d+/.test(limited.headers()["ratelimit-policy"] || ""), "API: Anfragen pro Minute begrenzt (RateLimit-Policy)", limited.headers()["ratelimit-policy"]);
    await a.getByRole("button", { name: "Abmelden" }).click();
    await a.waitForURL((url) => !url.href.startsWith(`${APP}/r/`), { timeout: 10000 });
    const confirmBtn = a.locator('button[type="submit"], button[autofocus]');
    if (!a.url().startsWith(APP) && (await confirmBtn.count())) await confirmBtn.first().click();
    await a.waitForURL((url) => url.href.startsWith(APP), { timeout: 10000 });
    await a.waitForSelector("text=Mit Firmenkonto anmelden", { timeout: 10000 });
    check(true, "Abmelden über Keycloak-Logout-Endpunkt zurück zur Anmeldeseite");
    const me = await a.request.get(`${APP}/api/me`);
    check(me.status() === 401, "Sitzung nach Abmelden beendet");
    // Missbrauchsschutz: Dauerfeuer auf die Anmeldung wird gebremst (ganz am Ende, sperrt diese IP für eine Minute)
    const loginCodes = [];
    for (let i = 0; i < 40; i += 1) loginCodes.push((await a.request.get(`${APP}/auth/login`, { maxRedirects: 0 })).status());
    check(loginCodes.includes(429) && loginCodes[0] !== 429, "Anmeldung: Dauerfeuer wird nach dem Limit mit 429 abgewiesen", loginCodes.join(","));

    for (const [name, page] of [
      ["Markus", a],
      ["Anna", b],
      ["Otto", c],
      ["Berta", d],
    ]) {
      const relevant = page.errors.filter((e) => !/favicon/i.test(e));
      check(relevant.length === 0, `Keine Browser-Fehler bei ${name}`, relevant.slice(0, 5).join(" | "));
    }
  } finally {
    await browser.close();
  }
  console.log(failures === 0 ? "\nALLE TESTS OK" : `\n${failures} TEST(S) FEHLGESCHLAGEN`);
  process.exit(failures === 0 ? 0 : 1);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
