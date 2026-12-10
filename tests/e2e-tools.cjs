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
  return { boardId };
};
