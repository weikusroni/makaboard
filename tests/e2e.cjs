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
  await page.locator(".toolbar").getByLabel("Post-it-Farbe wählen").click();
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

    await a.locator(".toolbar").getByRole("button", { name: "Mindmap aus Gliederung" }).click();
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
    check((await c.locator(".toolbar").count()) === 0, "Otto hat keine Werkzeugleiste");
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
    await sleep(3500);
    const stored = Number(sql(`select count(*) from boards b, jsonb_array_elements(b.elements) e where b.id = '${boardId}' and coalesce((e->>'isDeleted')::boolean, false) = false`));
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
    await a.getByRole("menuitem", { name: "Gerüst Ist-Wertstrom einfügen" }).click();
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
    check((await d.getByText("Nur lesen").isVisible()) && (await d.locator(".toolbar").count()) === 0, "Berta kann nur lesen");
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
    const both = await d.waitForFunction(() => [...document.querySelectorAll(".reaction-pill")].some((p) => /👍\s*2/.test(p.textContent)), null, { timeout: 6000 }).then(() => true).catch(() => false);
    const names = await a.locator(".reaction-pill", { hasText: "👍" }).first().getAttribute("title");
    check(both && /Berta Test/.test(names || "") && /du/.test(names || ""), "Markus reagiert mit – Zähler 2, Namen im Tooltip", names || "");
    await a.screenshot({ path: `${SHOTS}/09-reaktionen.png` });

    // 7g) Rechte live: Berta darf bearbeiten, dann wird die Freigabe entzogen
    await a.request.put(`${APP}/api/boards/${boardId}/members`, { data: { principal: "berta@example.com", role: "editor" }, headers: { Origin: APP } });
    await d.waitForSelector(".toolbar", { timeout: 8000 }).catch(() => undefined);
    check((await d.locator(".toolbar").count()) === 1, "Berta darf nach der Freigabe sofort mitarbeiten");
    await a.request.delete(`${APP}/api/boards/${boardId}/members/${encodeURIComponent("berta@example.com")}`, { headers: { Origin: APP } });
    const kicked = await d.waitForSelector(".overlay .card h2", { timeout: 8000 }).then(() => true).catch(() => false);
    check(kicked, "Freigabe entzogen – Berta verliert den Zugriff sofort");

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
    await a.getByRole("button", { name: "Abmelden" }).click();
    await a.waitForURL((url) => !url.href.startsWith(`${APP}/r/`), { timeout: 10000 });
    const confirmBtn = a.locator('button[type="submit"], button[autofocus]');
    if (!a.url().startsWith(APP) && (await confirmBtn.count())) await confirmBtn.first().click();
    await a.waitForURL((url) => url.href.startsWith(APP), { timeout: 10000 });
    await a.waitForSelector("text=Mit Firmenkonto anmelden", { timeout: 10000 });
    check(true, "Abmelden über Keycloak-Logout-Endpunkt zurück zur Anmeldeseite");
    const me = await a.request.get(`${APP}/api/me`);
    check(me.status() === 401, "Sitzung nach Abmelden beendet");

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
