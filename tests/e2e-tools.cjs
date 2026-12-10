/* Endetest-Teil für Board-Werkzeuge ab 0.6 (eigenes Board im Raum „Instandhaltung“).
 * Wird aus tests/e2e.cjs aufgerufen, nutzt dessen Nutzer, Hilfsfunktionen und Zählung der Prüfungen.
 */

/** Excalidraw-Szene, wie excalidraw.com sie speichert: zwei Formen mit Text und ein verbundener Pfeil. */
function sampleScene() {
  const common = { angle: 0, strokeColor: "#1e1e1e", backgroundColor: "#a5d8ff", fillStyle: "solid", strokeWidth: 2, strokeStyle: "solid", roughness: 1, opacity: 100, groupIds: [], frameId: null, seed: 7, version: 4, versionNonce: 9, isDeleted: false, updated: 1, link: null, locked: false, index: "a0" };
  const text = (id, containerId, x, y, value) => ({ ...common, id, type: "text", x, y, width: 60, height: 25, backgroundColor: "transparent", roundness: null, boundElements: null, text: value, originalText: value, fontSize: 20, fontFamily: 5, textAlign: "center", verticalAlign: "middle", containerId, autoResize: true, lineHeight: 1.25 });
  return {
    type: "excalidraw",
    version: 2,
    source: "https://excalidraw.com",
    elements: [
      { ...common, id: "A", type: "rectangle", x: 0, y: 0, width: 180, height: 80, roundness: { type: 3 }, boundElements: [{ type: "text", id: "At" }, { type: "arrow", id: "P" }] },
      text("At", "A", 60, 27, "Start"),
      { ...common, id: "B", type: "diamond", x: 320, y: -20, width: 160, height: 120, roundness: { type: 2 }, boundElements: [{ type: "text", id: "Bt" }, { type: "arrow", id: "P" }] },
      text("Bt", "B", 370, 27, "Prüfen"),
      { ...common, id: "P", type: "arrow", x: 184, y: 40, width: 132, height: 0, backgroundColor: "transparent", roundness: { type: 2 }, boundElements: null, points: [[0, 0], [132, 0]], startBinding: { elementId: "A", focus: 0, gap: 4 }, endBinding: { elementId: "B", focus: 0, gap: 4 }, startArrowhead: null, endArrowhead: "arrow", elbowed: false },
    ],
    appState: { viewBackgroundColor: "#ffffff" },
    files: {},
  };
}

/** Datei per Drag & Drop in die Mitte des Boards fallen lassen. */
async function dropFile(page, name, content, type = "") {
  return page.evaluate(
    ([fileName, body, mime]) => {
      const target = document.querySelector(".board-canvas canvas.interactive") || document.querySelector(".board-canvas");
      const rect = target.getBoundingClientRect();
      const dt = new DataTransfer();
      dt.items.add(new File([body], fileName, { type: mime }));
      const opts = { dataTransfer: dt, clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2, bubbles: true, cancelable: true };
      target.dispatchEvent(new DragEvent("dragenter", opts));
      target.dispatchEvent(new DragEvent("dragover", opts));
      target.dispatchEvent(new DragEvent("drop", opts));
      return true;
    },
    [name, content, type],
  );
}

const selectedIds = (page) => page.evaluate(() => Object.keys(window.__tb.api.getAppState().selectedElementIds).filter((id) => window.__tb.api.getAppState().selectedElementIds[id]));
const clickScene = async (t, page, x, y) => {
  const p = await t.sceneToClient(page, x, y);
  await page.mouse.click(p.x, p.y);
  await t.sleep(250);
};

/** Rahmen: leere Fläche ist durchlässig, greifbar nur am Rand oder Titel – auch wenn er später über Elemente gezogen wurde. */
async function framesBehave(t, a) {
  const { check, sleep, sceneToClient, SHOTS } = t;
  await a.evaluate(() => {
    const api = window.__tb.api;
    api.updateScene({ appState: { selectedElementIds: {}, scrollX: -2600, scrollY: 400, zoom: { value: 1 } } });
  });
  await sleep(300);
  // Kasten ablegen (Mitte des Bildschirms), danach einen Rahmen darüber ziehen
  const box = { type: "excalidraw", elements: [{ id: "K", type: "rectangle", x: 0, y: 0, width: 160, height: 80, angle: 0, strokeColor: "#1e1e1e", backgroundColor: "#ffc9c9", fillStyle: "solid", strokeWidth: 2, strokeStyle: "solid", roughness: 1, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: 3, version: 1, versionNonce: 1, isDeleted: false, boundElements: null, updated: 1, link: null, locked: false }], files: {} };
  await dropFile(a, "Kasten.excalidraw", JSON.stringify(box));
  await sleep(500);
  const rect = await a.evaluate(() => {
    const k = window.__tb.api.getSceneElements().filter((e) => e.type === "rectangle" && e.backgroundColor === "#ffc9c9").pop();
    return { id: k.id, x: k.x, y: k.y, w: k.width, h: k.height };
  });
  await a.evaluate(() => window.__tb.api.updateScene({ appState: { selectedElementIds: {} } }));
  const from = await sceneToClient(a, rect.x - 80, rect.y - 80);
  const to = await sceneToClient(a, rect.x + rect.w + 260, rect.y + rect.h + 140);
  await a.locator(".toolbar").getByRole("button", { name: "Rahmen" }).click();
  await a.mouse.move(from.x, from.y);
  await a.mouse.down();
  await a.mouse.move(to.x, to.y, { steps: 8 });
  await a.mouse.up();
  await sleep(400);
  const frame = await a.evaluate((rid) => {
    const all = window.__tb.api.getSceneElements();
    const f = all.filter((e) => e.type === "frame").pop();
    const order = all.map((e) => e.id);
    return { id: f.id, x: f.x, y: f.y, w: f.width, h: f.height, captured: all.find((e) => e.id === rid).frameId === f.id, frameOnTop: order.indexOf(f.id) > order.indexOf(rid) };
  }, rect.id);
  check(frame.captured, "Rahmen über bestehende Elemente gezogen: Kasten gehört zum Rahmen", JSON.stringify(frame));
  await a.evaluate((id) => window.__tb.api.updateScene({ appState: { selectedElementIds: { [id]: true } } }), frame.id);
  await sleep(300);
  await a.locator(".selection-bar").getByLabel("Rahmenfarbe Gelb").click();
  await sleep(300);
  // Weg klicken (außerhalb), dann in die leere Rahmenfläche: der Rahmen darf sich nicht melden
  await clickScene(t, a, frame.x + frame.w + 300, frame.y + frame.h + 300);
  await clickScene(t, a, frame.x + frame.w - 50, frame.y + frame.h - 40);
  const afterEmpty = await selectedIds(a);
  check(afterEmpty.length === 0, "Klick in die leere Fläche eines gefüllten Rahmens wählt ihn nicht aus", JSON.stringify(afterEmpty));
  await clickScene(t, a, rect.x + rect.w / 2, rect.y + rect.h / 2);
  const onBox = await selectedIds(a);
  check(onBox.length === 1 && onBox[0] === rect.id, "Kasten unter einem später gezogenen Rahmen bleibt anklickbar", JSON.stringify({ onBox, frameOnTop: frame.frameOnTop }));
  // Am Rand greifbar
  await clickScene(t, a, frame.x + frame.w / 2, frame.y + frame.h);
  const onEdge = await selectedIds(a);
  check(onEdge.length === 1 && onEdge[0] === frame.id, "Rahmen lässt sich am Rand auswählen", JSON.stringify(onEdge));
  const stored = await a.evaluate((id) => {
    const f = window.__tb.api.getSceneElements().find((e) => e.id === id);
    return { own: f.backgroundColor, fill: f.customData && f.customData.fill };
  }, frame.id);
  check(stored.own === "transparent" && stored.fill === "#fff9db", "Rahmenfarbe wird am Rahmen gemerkt, Fläche bleibt durchlässig", JSON.stringify(stored));
  await a.screenshot({ path: `${SHOTS}/09b-rahmen.png` });
  // Ältere Boards: gefüllter Rahmen (Farbe in backgroundColor) wird beim Öffnen umgestellt
  const legacy = { type: "excalidraw", elements: [{ id: "OLD", type: "frame", name: "Alt", x: 0, y: 0, width: 300, height: 200, angle: 0, strokeColor: "#bbb", backgroundColor: "#e7f5ff", fillStyle: "solid", strokeWidth: 2, strokeStyle: "solid", roughness: 0, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: 4, version: 1, versionNonce: 1, isDeleted: false, boundElements: null, updated: 1, link: null, locked: false }], files: {} };
  await dropFile(a, "Alt.excalidraw", JSON.stringify(legacy));
  const migrated = await a
    .waitForFunction(() => {
      const f = window.__tb.api.getSceneElements().find((e) => e.type === "frame" && e.name === "Alt");
      return f && f.backgroundColor === "transparent" && f.customData && f.customData.fill === "#e7f5ff" ? true : null;
    }, null, { timeout: 5000 })
    .then(() => true)
    .catch(() => false);
  check(migrated, "Gefüllter Rahmen aus älteren Boards wird umgestellt (Farbe bleibt, Fläche wird durchlässig)");
}

/** Bilder: Rahmen- und Schattenstile über die Kontextleiste, gezeichnet auf der Papier-Ebene. */
async function imageFrames(t, a, b) {
  const { check, sleep, sceneToClient, SHOTS } = t;
  await a.evaluate(() => window.__tb.api.updateScene({ appState: { selectedElementIds: {}, scrollX: -5600, scrollY: 400, zoom: { value: 1 } } }));
  await sleep(300);
  // Bild in Papierfarbe (hebt sich ohne Rahmen nicht ab) ablegen
  await a.evaluate(async () => {
    const c = document.createElement("canvas");
    c.width = 240;
    c.height = 160;
    const g = c.getContext("2d");
    g.fillStyle = "#efede8";
    g.fillRect(0, 0, 240, 160);
    g.fillStyle = "#6b8fb3";
    g.fillRect(60, 40, 120, 80);
    const blob = await new Promise((r) => c.toBlob(r, "image/png"));
    const target = document.querySelector(".board-canvas canvas.interactive") || document.querySelector(".board-canvas");
    const rect = target.getBoundingClientRect();
    const dt = new DataTransfer();
    dt.items.add(new File([blob], "Foto.png", { type: "image/png" }));
    const opts = { dataTransfer: dt, clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2, bubbles: true, cancelable: true };
    for (const type of ["dragenter", "dragover", "drop"]) target.dispatchEvent(new DragEvent(type, opts));
  });
  const img = await a
    .waitForFunction(() => {
      const el = window.__tb.api.getSceneElements().filter((e) => e.type === "image").pop();
      return el && el.status !== "pending" ? { id: el.id, x: el.x, y: el.y, w: el.width, h: el.height } : null;
    }, null, { timeout: 10000 })
    .then((h) => h.jsonValue())
    .catch(() => null);
  check(Boolean(img), "Bild für die Bildrahmen eingefügt", JSON.stringify(img));
  if (!img) return;
  await a.evaluate((id) => window.__tb.api.updateScene({ appState: { selectedElementIds: { [id]: true } } }), img.id);
  await sleep(300);
  const buttons = await a.locator('.selection-bar [role="group"][aria-label="Bildrahmen"] button').count();
  check(buttons === 6, "Kontextleiste eines Bildes bietet 6 Bildrahmen (Ohne, Linie, Passepartout, Sofortbild, Schatten, Schwebend)", String(buttons));
  const paperAt = async (sx, sy) => {
    const p = await sceneToClient(a, sx, sy);
    return a.evaluate(([x, y]) => {
      const c = document.querySelector("canvas.paper-layer");
      const r = c.getBoundingClientRect();
      const dpr = c.width / r.width;
      const px = c.getContext("2d").getImageData(Math.round((x - r.left) * dpr), Math.round((y - r.top) * dpr), 1, 1).data;
      return [px[0], px[1], px[2], px[3]];
    }, [p.x, p.y]);
  };
  const bare = await paperAt(img.x + img.w / 2, img.y + img.h + 6);
  await a.locator(".selection-bar").getByLabel("Bildrahmen Passepartout").click();
  await sleep(400);
  const mat = await paperAt(img.x + img.w / 2, img.y + img.h + 3);
  const stored = await a.evaluate((id) => window.__tb.api.getSceneElements().find((e) => e.id === id).customData, img.id);
  check(stored && stored.imgFrame === "mat" && mat[0] === 255 && mat[1] === 255 && mat[2] === 255, "Passepartout: weißer Rand rund ums Bild", JSON.stringify({ stored, mat, bare }));
  await a.locator(".selection-bar").getByLabel("Bildrahmen Schwebend").click();
  await sleep(400);
  const shade = await paperAt(img.x + img.w / 2, img.y + img.h + 14);
  check(shade[3] > 20 && shade[0] < 200, "Schwebend: deutlicher Schatten unter dem Bild", JSON.stringify(shade));
  await a.screenshot({ path: `${SHOTS}/09c-bildrahmen.png` });
  const seen = await b
    .waitForFunction((id) => {
      const el = window.__tb.api.getSceneElements().find((e) => e.id === id);
      return el && el.customData && el.customData.imgFrame === "lifted";
    }, img.id, { timeout: 6000 })
    .then(() => true)
    .catch(() => false);
  check(seen, "Anna sieht den Bildrahmen live");
  await a.locator(".selection-bar").getByLabel("Bildrahmen Ohne").click();
  await sleep(300);
  const none = await a.evaluate((id) => window.__tb.api.getSceneElements().find((e) => e.id === id).customData, img.id);
  check(!none || !none.imgFrame, "„Ohne“ entfernt Rahmen und Schatten", JSON.stringify(none));
}

/** Hintergrund, Timer und „Alle zu mir holen“ – live bei allen, Rechte im Server geprüft. */
async function sessionTools(t, boardId, vera) {
  const { SHOTS, check, sleep, sql, socketFor, a, b } = t;
  const c = vera.page;
  check((await a.locator(".room-tools").count()) === 1 && (await c.locator(".room-tools").count()) === 0, "Moderation (Timer, Alle holen, Hintergrund) nur für Bearbeiter, nicht für Leser");

  // --- Hintergrund: Muster und Farbe für alle ---
  await a.locator(".room-tools").getByRole("button", { name: "Hintergrund" }).click();
  await a.locator(".room-pop").getByRole("radio", { name: /Kästchen/ }).click();
  await a.locator(".room-pop").getByRole("radio", { name: "Hintergrund Himmel" }).click();
  await a.keyboard.press("Escape");
  const bgOf = (page) => page.evaluate(() => ({ bg: getComputedStyle(document.querySelector(".board-canvas")).backgroundColor, pattern: document.querySelector("canvas.paper-layer").dataset.pattern }));
  const waitBg = (page) =>
    page.waitForFunction(() => getComputedStyle(document.querySelector(".board-canvas")).backgroundColor === "rgb(232, 241, 251)" && document.querySelector("canvas.paper-layer").dataset.pattern === "grid", null, { timeout: 6000 }).then(() => true).catch(() => false);
  check((await waitBg(a)) && (await waitBg(b)) && (await waitBg(c)), "Hintergrund (Kästchen, Himmel) gilt live für alle – auch für Leserin Vera", JSON.stringify([await bgOf(b), await bgOf(c)]));
  let saved = "";
  for (let i = 0; i < 40 && saved !== "grid,#e8f1fb"; i += 1) {
    saved = sql(`select coalesce(app_state->'paper'->>'pattern','') || ',' || coalesce(app_state->'paper'->>'color','') from boards where id = '${boardId}'`);
    if (saved !== "grid,#e8f1fb") await sleep(250);
  }
  check(saved === "grid,#e8f1fb", "Hintergrund wird mit dem Board gespeichert", saved);
  // Leser dürfen ihn nicht ändern – auch nicht direkt über die Verbindung
  const veraSocket = await socketFor(vera.context);
  const refused = new Promise((resolve) => veraSocket.once("board:error", (p) => resolve(p.message)));
  await new Promise((resolve) => veraSocket.emit("board:join", { boardId }, resolve));
  veraSocket.emit("board:settings", { boardId, paper: { pattern: "plain", color: "#000000" } });
  const msg = await Promise.race([refused, sleep(3000).then(() => "")]);
  await sleep(300);
  check(/Bearbeiter/.test(msg) && (await bgOf(a)).pattern === "grid", "Server lehnt Hintergrund-Änderung eines Lesers ab", msg);
  await a.screenshot({ path: `${SHOTS}/09d-hintergrund.png` });

  // --- Timer: Markus stellt, alle sehen ihn, Anna hält an ---
  await a.locator(".room-tools").getByRole("button", { name: "Timer" }).click();
  await a.locator(".room-pop").getByRole("button", { name: "1 min" }).click();
  const shows = (page, re) => page.waitForFunction((src) => new RegExp(src).test(document.querySelector(".timer-badge")?.textContent || ""), re.source, { timeout: 6000 }).then(() => true).catch(() => false);
  check((await shows(a, /^\D*[01]:[0-5]\d/)) && (await shows(b, /[01]:[0-5]\d/)) && (await shows(c, /[01]:[0-5]\d/)), "Timer läuft bei allen (auch beim Leser)", await c.locator(".timer-badge").textContent().catch(() => ""));
  check((await c.locator(".timer-badge button").count()) === 0 && (await b.locator(".timer-badge button").count()) >= 2, "Leser sieht den Timer ohne Knöpfe, Bearbeiter können ihn steuern");
  await b.locator(".timer-badge").getByRole("button", { name: "Anhalten" }).click();
  check((await shows(a, /Pause/)) && (await shows(c, /Pause/)), "Anna hält den Timer an – alle sehen „Pause“");
  const before = await a.locator(".timer-time").textContent();
  await a.locator(".timer-badge").getByRole("button", { name: "+1 min" }).click();
  check(await shows(c, /2:0\d|1:5\d/), "+1 min verlängert für alle (pausiert bei 1:00 → 2:00)", `${before} → ${await c.locator(".timer-time").textContent()}`);
  // Ablauf mit Gong: 3 Sekunden
  await a.locator(".room-tools").getByRole("button", { name: "Timer" }).click();
  await a.locator(".room-pop").getByLabel("Minuten").fill("0,05");
  await a.locator(".room-pop").getByRole("button", { name: "Starten" }).click();
  const done = await shows(b, /Zeit ist um/);
  const gong = await a.waitForFunction(() => document.querySelector(".timer-badge")?.dataset.gong, null, { timeout: 6000 }).then(() => true).catch(() => false);
  check(done && gong, "Timer läuft ab: „Zeit ist um“ bei allen, Gong ertönt");
  await a.screenshot({ path: `${SHOTS}/09e-timer.png` });
  await a.locator(".timer-badge").getByRole("button", { name: "Timer beenden" }).click();
  const gone = await c.waitForSelector(".timer-badge", { state: "detached", timeout: 5000 }).then(() => true).catch(() => false);
  check(gone, "Timer beenden: verschwindet bei allen");
  veraSocket.emit("board:timer", { boardId, action: "start", seconds: 60 });
  await sleep(700);
  check((await a.locator(".timer-badge").count()) === 0, "Server lehnt Timer eines Lesers ab");

  // --- Alle zu mir holen ---
  await b.evaluate(() => window.__tb.api.updateScene({ appState: { scrollX: 40000, scrollY: -30000, zoom: { value: 2 } } }));
  await c.evaluate(() => window.__tb.api.updateScene({ appState: { scrollX: -9000, scrollY: 9000, zoom: { value: 0.5 } } }));
  await sleep(200);
  await a.locator(".room-tools").getByRole("button", { name: "Alle zu mir holen" }).click();
  const centerOf = (page) =>
    page.evaluate(() => {
      const s = window.__tb.api.getAppState();
      return { x: Math.round(-s.scrollX + s.width / s.zoom.value / 2), y: Math.round(-s.scrollY + s.height / s.zoom.value / 2) };
    });
  await sleep(600);
  const [ma, mb, mc] = [await centerOf(a), await centerOf(b), await centerOf(c)];
  const near = (p, q) => Math.abs(p.x - q.x) < 30 && Math.abs(p.y - q.y) < 30;
  check(near(ma, mb) && near(ma, mc), "„Alle zu mir holen“: Anna und Vera sehen Markus' Ausschnitt", JSON.stringify({ ma, mb, mc }));
  check(/hat alle zu sich geholt/.test((await b.locator(".toasts").textContent().catch(() => "")) || ""), "Hinweis bei den Geholten");
  veraSocket.disconnect();
}

/** Präsentieren und Moderieren: Rahmen verbergen/einblenden (serverseitig gefiltert), Bereiche sperren. */
async function hideAndLock(t, boardId, vera) {
  const { APP, SHOTS, check, sleep, openBoard, socketFor, a, b } = t;
  const c = vera.page;
  await a.evaluate(() => window.__tb.api.updateScene({ appState: { selectedElementIds: {}, scrollX: -9600, scrollY: 400, zoom: { value: 1 } } }));
  await sleep(200);
  const common = { angle: 0, strokeColor: "#1e1e1e", backgroundColor: "transparent", fillStyle: "solid", strokeWidth: 2, strokeStyle: "solid", roughness: 1, opacity: 100, groupIds: [], roundness: null, seed: 5, version: 1, versionNonce: 1, isDeleted: false, updated: 1, link: null, locked: false };
  const scene = {
    type: "excalidraw",
    elements: [
      { ...common, id: "FR", type: "frame", name: "Lösung", x: 0, y: 0, width: 420, height: 260, frameId: null, boundElements: null },
      { ...common, id: "PO", type: "rectangle", x: 60, y: 60, width: 200, height: 120, backgroundColor: "#fff3bf", frameId: "FR", boundElements: [{ type: "text", id: "PT" }] },
      { ...common, id: "PT", type: "text", x: 80, y: 105, width: 160, height: 25, frameId: "FR", containerId: "PO", boundElements: null, text: "Geheime Lösung", originalText: "Geheime Lösung", fontSize: 20, fontFamily: 5, textAlign: "center", verticalAlign: "middle", autoResize: true, lineHeight: 1.25 },
    ],
    files: {},
  };
  await dropFile(a, "Loesung.excalidraw", JSON.stringify(scene));
  const ids = await a
    .waitForFunction(() => {
      const els = window.__tb.api.getSceneElements();
      const f = els.find((e) => e.type === "frame" && e.name === "Lösung");
      const txt = els.find((e) => e.type === "text" && e.text === "Geheime Lösung");
      return f && txt ? { frame: f.id, text: txt.id, box: txt.containerId } : null;
    }, null, { timeout: 6000 })
    .then((h) => h.jsonValue());
  const has = (page, id) => page.evaluate((x) => window.__tb.api.getSceneElements().some((e) => e.id === x), id);
  const waitHas = (page, id, want) =>
    page.waitForFunction(([x, w]) => window.__tb.api.getSceneElements().some((e) => e.id === x) === w, [id, want], { timeout: 6000 }).then(() => true).catch(() => false);
  check(await waitHas(c, ids.text, true), "Vera sieht den Rahmen „Lösung“, solange er nicht verborgen ist");

  // Verbergen über die Kontextleiste des Rahmens
  await a.evaluate((id) => window.__tb.api.updateScene({ appState: { selectedElementIds: { [id]: true } } }), ids.frame);
  await sleep(300);
  await a.locator(".selection-bar").getByRole("button", { name: "Verbergen" }).click();
  check((await waitHas(c, ids.text, false)) && !(await has(c, ids.frame)) && !(await has(c, ids.box)), "Verbergen: Rahmen samt Inhalt verschwindet bei Leserin Vera");
  await b.evaluate(() => window.__tb.api.updateScene({ appState: { scrollX: -9600, scrollY: 400, zoom: { value: 1 } } }));
  const badge = await b.waitForSelector(".frame-badge-pill.hidden", { timeout: 5000 }).then(() => true).catch(() => false);
  check((await has(b, ids.text)) && badge, "Anna (Bearbeiterin) sieht den verborgenen Rahmen weiter, mit Plakette „Verborgen“");
  // Auch nach Neuladen und direkt über die Verbindung: der Inhalt kommt bei Lesern gar nicht an
  await openBoard(c, boardId);
  check(!(await has(c, ids.text)), "Verborgener Rahmen bleibt nach Neuladen weg");
  const raw = await socketFor(vera.context);
  const joined = await new Promise((resolve) => raw.emit("board:join", { boardId }, resolve));
  raw.disconnect();
  const leaked = JSON.stringify(joined.elements || []).includes("Geheime Lösung");
  check(joined.ok && !leaked, "Server schickt Lesern verborgene Inhalte nicht mit (auch nicht im Rohformat)");
  // Board als Text (Grundlage für KI-Werkzeuge): gleiche Rechte, verborgene Rahmen nur für Moderierende
  const outlineMarkus = await (await a.request.get(`${APP}/api/boards/${boardId}/outline`)).json();
  const outlineVera = await (await c.request.get(`${APP}/api/boards/${boardId}/outline`)).json();
  const onlyFrame = await (await a.request.get(`${APP}/api/boards/${boardId}/outline?ids=${ids.frame}`)).json();
  check(
    /## Rahmen „Lösung“/.test(outlineMarkus.markdown) && /Geheime Lösung/.test(outlineMarkus.markdown) && !/Geheime Lösung/.test(outlineVera.markdown) && /Geheime Lösung/.test(onlyFrame.markdown) && !/Prüfen/.test(onlyFrame.markdown),
    "Board als Text: Rahmen und Post-its in Leserichtung, Auswahl möglich, Verborgenes nicht für Leser",
    JSON.stringify({ markus: outlineMarkus.items, vera: outlineVera.items, frame: onlyFrame.items }),
  );
  const strangers = await t.newUser(t.browser, "eve2");
  const denied = await strangers.page.request.get(`${APP}/api/boards/${boardId}/outline`);
  check(denied.status() === 404, "Board als Text: ohne Zugriff kein Inhalt", String(denied.status()));
  await strangers.context.close();
  await b.screenshot({ path: `${SHOTS}/09f-verborgen.png` });

  // Einblenden über die Plakette (Anna)
  await b.locator(".frame-badge").getByRole("button", { name: "Rahmen für alle einblenden" }).click();
  check(await waitHas(c, ids.text, true), "Einblenden: Vera sieht Rahmen und Inhalt live");

  // Bereich sperren: Rahmen und Inhalt lassen sich nicht mehr greifen
  await a.evaluate((id) => window.__tb.api.updateScene({ appState: { selectedElementIds: { [id]: true } } }), ids.frame);
  await sleep(300);
  await a.locator(".selection-bar").getByRole("button", { name: "Sperren" }).click();
  const lockedAtAnna = await b
    .waitForFunction(([f, box]) => {
      const els = window.__tb.api.getSceneElements();
      return els.find((e) => e.id === f)?.locked && els.find((e) => e.id === box)?.locked;
    }, [ids.frame, ids.box], { timeout: 6000 })
    .then(() => true)
    .catch(() => false);
  check(lockedAtAnna, "Sperren: Rahmen und Inhalt sind bei allen gesperrt");
  const boxAt = await b.evaluate((id) => {
    const e = window.__tb.api.getSceneElements().find((x) => x.id === id);
    const s = window.__tb.api.getAppState();
    return { x: (e.x + e.width / 2 + s.scrollX) * s.zoom.value + s.offsetLeft, y: (e.y + e.height / 2 + s.scrollY) * s.zoom.value + s.offsetTop };
  }, ids.box);
  await b.mouse.click(boxAt.x, boxAt.y);
  await sleep(250);
  const picked = await b.evaluate(() => Object.keys(window.__tb.api.getAppState().selectedElementIds).length);
  check(picked === 0, "Gesperrtes Post-it lässt sich nicht mehr anklicken/verschieben", String(picked));
  await c.evaluate(() => window.__tb.api.updateScene({ appState: { scrollX: -9600, scrollY: 400, zoom: { value: 1 } } }));
  await sleep(300);
  check((await c.locator(".frame-badge-pill.locked").count()) === 1 && (await c.locator(".frame-badge-pill.locked button").count()) === 0, "Leserin sieht „Gesperrt“, aber keinen Knopf zum Entsperren");
  await a.screenshot({ path: `${SHOTS}/09g-gesperrt.png` });
  await a.locator(".frame-badge").getByRole("button", { name: "Bereich entsperren" }).click();
  const unlocked = await a.waitForFunction((box) => !window.__tb.api.getSceneElements().find((e) => e.id === box)?.locked, ids.box, { timeout: 5000 }).then(() => true).catch(() => false);
  check(unlocked, "Entsperren über die Plakette gibt Rahmen und Inhalt wieder frei");
}

/** HTML-Seite hochladen: wird als abgeschottete Seite eingebettet (Sandbox ohne eigene Herkunft). */
async function htmlEmbed(t, a, b) {
  const { APP, SHOTS, check, sleep } = t;
  await a.evaluate(() => window.__tb.api.updateScene({ appState: { selectedElementIds: {}, scrollX: -13000, scrollY: 600, zoom: { value: 0.8 } } }));
  await sleep(200);
  const page = `<!doctype html><html><head><title>Folien</title></head><body style="font:24px sans-serif"><h1>Folie 1</h1><p id="probe">?</p><script>
    const r = [];
    try { r.push(parent.document.title ? "parent-lesbar" : "parent-leer"); } catch (e) { r.push("parent-gesperrt"); }
    try { r.push(document.cookie ? "cookie-lesbar" : "cookie-leer"); } catch (e) { r.push("cookie-gesperrt"); }
    try { localStorage.setItem("x", "1"); r.push("speicher-offen"); } catch (e) { r.push("speicher-gesperrt"); }
    document.getElementById("probe").textContent = r.join(",");
  </script></body></html>`;
  await dropFile(a, "Praesentation.html", page, "text/html");
  const embed = await a
    .waitForFunction(() => {
      const el = window.__tb.api.getSceneElements().find((e) => e.type === "embeddable" && e.customData && e.customData.provider === "html");
      return el ? { id: el.id, link: el.link } : null;
    }, null, { timeout: 10000 })
    .then((h) => h.jsonValue())
    .catch(() => null);
  check(Boolean(embed && /\/api\/attachments\/[0-9a-f-]{36}\?board=.*&view=1$/.test(embed.link)), "HTML-Datei wird als Seite eingebettet (keine Karte, kein Sicherheits-Fehler mehr)", embed && embed.link);
  if (!embed) return;
  const shown = await a.request.get(embed.link);
  const csp = shown.headers()["content-security-policy"] || "";
  check(
    shown.ok() && /^sandbox /.test(csp) && !/allow-same-origin/.test(csp) && /connect-src 'none'/.test(csp) && /frame-ancestors 'self'/.test(csp) && /inline/.test(shown.headers()["content-disposition"] || ""),
    "HTML wird abgeschottet ausgeliefert (Sandbox ohne eigene Herkunft, kein Nachladen, nur in MakaBoard einbettbar)",
    csp,
  );
  const plain = await a.request.get(embed.link.replace("&view=1", ""));
  check(/attachment/.test(plain.headers()["content-disposition"] || ""), "Ohne ?view=1 wird HTML nur heruntergeladen");
  // Die Seite läuft, kommt aber weder an das Board noch an Sitzung oder Speicher
  let probe = "";
  for (let i = 0; i < 40 && !/gesperrt|lesbar|offen/.test(probe); i += 1) {
    const frame = a.frames().find((f) => f.url().includes("/api/attachments/") && f.url().includes("view=1"));
    probe = frame ? await frame.textContent("#probe").catch(() => "") : "";
    if (!/gesperrt|lesbar|offen/.test(probe)) await sleep(250);
  }
  check(probe === "parent-gesperrt,cookie-gesperrt,speicher-gesperrt", "Eingebettete HTML-Seite: Skripte laufen, Zugriff auf Board, Cookies und Speicher gesperrt", probe);
  await a.screenshot({ path: `${SHOTS}/09h-html.png` });
  const atAnna = await b.waitForFunction((id) => window.__tb.api.getSceneElements().some((e) => e.id === id), embed.id, { timeout: 6000 }).then(() => true).catch(() => false);
  check(atAnna, "Anna sieht die eingebettete Seite live");
}

module.exports = async function boardTools(t) {
  const { APP, SHOTS, check, openBoard, elementCount, waitForCount, roomId, a, b } = t;
  const created = await a.request.post(`${APP}/api/rooms/${roomId}/boards`, { data: { name: "Moderation und Werkzeuge" }, headers: { Origin: APP } });
  const { id: boardId } = await created.json();
  check(created.status() === 201 && Boolean(boardId), "Neues Board für die Board-Werkzeuge", boardId);
  await openBoard(a, boardId);
  await openBoard(b, boardId);

  // --- .excalidraw-Datei ablegen: wird zu echten Elementen, nicht zur Datei-Karte ---
  const before = await elementCount(a);
  await dropFile(a, "Ablauf.excalidraw", JSON.stringify(sampleScene()));
  check((await waitForCount(a, before + 5)) === before + 5, ".excalidraw-Datei per Ablegen: 2 Formen, 2 Texte, 1 Pfeil eingefügt", `${await elementCount(a)} Elemente`);
  const imported = await a.evaluate(() => {
    const els = window.__tb.api.getSceneElements();
    const ids = new Set(els.map((e) => e.id));
    const arrow = els.find((e) => e.type === "arrow");
    const texts = els.filter((e) => e.type === "text" && e.containerId && ids.has(e.containerId)).map((e) => e.text).sort();
    const selected = Object.keys(window.__tb.api.getAppState().selectedElementIds).length;
    return {
      bound: Boolean(arrow && ids.has(arrow.startBinding && arrow.startBinding.elementId) && ids.has(arrow.endBinding && arrow.endBinding.elementId)),
      texts,
      newIds: !["A", "B", "P", "At", "Bt"].some((id) => ids.has(id)),
      selected,
    };
  });
  check(imported.bound && imported.texts.join(",") === "Prüfen,Start" && imported.newIds, "Import: Pfeil hängt an beiden Formen, Texte stehen in den Formen, neue Ids", JSON.stringify(imported));
  check(imported.selected >= 3, "Import: Eingefügtes ist ausgewählt (gleich verschiebbar)", String(imported.selected));
  check((await waitForCount(b, before + 5)) === before + 5, "Anna sieht die importierten Elemente live");
  await a.screenshot({ path: `${SHOTS}/09a-import-excalidraw.png` });

  await framesBehave(t, a);
  await imageFrames(t, a, b);
  await htmlEmbed(t, a, b);
  // Eigene Leserin für dieses Board (Otto ist im Haupttest inzwischen Bearbeiter)
  const vera = await t.newUser(t.browser, "vera");
  const shared = await a.request.put(`${APP}/api/boards/${boardId}/members`, { data: { principal: "vera@example.com", role: "viewer" }, headers: { Origin: APP } });
  check(shared.ok(), "Board für Vera (nur lesen) freigegeben", String(shared.status()));
  await openBoard(vera.page, boardId);
  await sessionTools(t, boardId, vera);
  await hideAndLock(t, boardId, vera);
  const errors = vera.page.errors.filter((e) => !/favicon/i.test(e));
  check(errors.length === 0, "Keine Browser-Fehler bei Vera", errors.slice(0, 3).join(" | "));
  await vera.context.close();
  return { boardId };
};
