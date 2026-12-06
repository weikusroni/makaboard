// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { gridOf, insertBand, removeBand } from "../../client/src/tools/grid";
import { buildLean } from "../../client/src/tools/lean";

type El = ReturnType<typeof buildLean>["elements"][number];

/** Kleine Attrappe der Excalidraw-API: hält die Szene und übernimmt updateScene. */
function fakeApi(elements: El[]) {
  let scene = elements;
  return {
    getSceneElementsIncludingDeleted: () => scene,
    getSceneElements: () => scene.filter((e) => !e.isDeleted),
    updateScene: ({ elements: next }: { elements?: El[] }) => {
      if (next) scene = next;
    },
    get scene() {
      return scene.filter((e) => !e.isDeleted);
    },
  };
}

const live = (api: ReturnType<typeof fakeApi>) => api.scene;
const tagged = (els: El[], fid: string, g: string) => els.filter((e) => (e.customData as { g?: string }).g === g && e.frameId === fid);
const numbers = (els: El[], fid: string) =>
  tagged(els, fid, "num")
    .sort((a, b) => a.x - b.x)
    .map((e) => (e as El & { text: string }).text)
    .join(",");

function processMap() {
  const { elements, frameId } = buildLean("processmap", 0, 0);
  const api = fakeApi(elements);
  return { api, fid: frameId!, frame: () => api.scene.find((e) => e.id === frameId)! };
}

describe("Raster-Vorlagen: Spalten und Bahnen", () => {
  it("Prozessmapping hat 8 Schritte und 5 Bahnen", () => {
    const { api, fid } = processMap();
    const g = gridOf(live(api), fid)!;
    expect(g.cols).toHaveLength(8);
    expect(g.lanes).toHaveLength(5);
    expect(numbers(live(api), fid)).toBe("1,2,3,4,5,6,7,8");
  });

  it("Spalte einfügen: neue Spalte mit Kopf, Zellen und Nummer, Rest rückt nach, Rahmen wächst", () => {
    const { api, fid, frame } = processMap();
    const w0 = frame().width;
    const task = () => live(api).find((e) => (e.customData as { tb?: string }).tb === "postit" && e.x > 1000 && e.y > 600)!;
    const x0 = task().x;
    insertBand(api as never, fid, "x", 2);
    const g = gridOf(live(api), fid)!;
    expect(g.cols).toHaveLength(9);
    expect(frame().width).toBe(w0 + 240);
    expect(numbers(live(api), fid)).toBe("1,2,3,4,5,6,7,8,9");
    expect(task().x).toBe(x0 + 240);
    // jede Spalte hat in jeder Bahn eine Zelle
    for (const c of g.cols) for (const l of g.lanes) expect(live(api).some((e) => e.type === "rectangle" && e.locked && Math.abs(e.x - c.start) < 1 && Math.abs(e.y - l.start) < 1), `Zelle ${c.start}/${l.start}`).toBe(true);
  });

  it("Bahn einfügen und entfernen, Spalte entfernen – alles bleibt im Rahmen", () => {
    const { api, fid, frame } = processMap();
    insertBand(api as never, fid, "y", 1);
    expect(gridOf(live(api), fid)!.lanes).toHaveLength(6);
    removeBand(api as never, fid, "x", 7);
    removeBand(api as never, fid, "y", 5);
    const g = gridOf(live(api), fid)!;
    expect(g.cols).toHaveLength(7);
    expect(g.lanes).toHaveLength(5);
    expect(numbers(live(api), fid)).toBe("1,2,3,4,5,6,7");
    const f = frame();
    for (const e of live(api)) {
      if (e.id === fid || e.frameId !== fid || (e as { points?: unknown }).points) continue;
      expect(e.x + e.width, `${e.type} ${(e as { text?: string }).text ?? ""}`).toBeLessThanOrEqual(f.x + f.width + 1);
      expect(e.y + e.height).toBeLessThanOrEqual(f.y + f.height + 1);
    }
  });

  it("Kopfzeile, Hinweis und Legende werden weder kopiert noch gelöscht", () => {
    const { api, fid, frame } = processMap();
    const count = (t: string) => live(api).filter((e) => (e as { text?: string }).text === t).length;
    const fixed = ["Bereich / Supportfunktion", "Zustand", "Legende", "Problem / Verschwendung", "Information / Dokument", "Kennzahlen", "Erkenntnisse und Maßnahmen", "Summe"];
    const before = fixed.map(count);
    expect(before.every((n) => n >= 1)).toBe(true);
    // jede Spalte einmal als Vorbild und einmal entfernt, dazu Bahnen
    for (let i = 0; i <= 8; i++) insertBand(api as never, fid, "x", i);
    for (let i = 0; i < 9; i++) removeBand(api as never, fid, "x", 0);
    insertBand(api as never, fid, "y", 2);
    removeBand(api as never, fid, "y", 0);
    expect(fixed.map(count)).toEqual(before);
    expect(gridOf(live(api), fid)!.cols).toHaveLength(8);
    expect(frame().width).toBe(2400);
    // Legende liegt weiter unter dem Raster und im Rahmen
    const legend = live(api).find((e) => (e as { text?: string }).text === "Legende")!;
    expect(legend.y).toBeGreaterThan(gridOf(live(api), fid)!.bottom);
    expect(legend.y + legend.height).toBeLessThanOrEqual(frame().y + frame().height);
  });

  it.each(["processmap", "osi", "osi-beispiel", "lakehouse"] as const)("%s: bis auf eine Spalte verkleinert bleibt alles im Rahmen", (kind) => {
    const { elements, frameId } = buildLean(kind, 100, 50);
    const api = fakeApi(elements);
    const fid = frameId!;
    while (gridOf(api.scene, fid)!.cols.length > 1) removeBand(api as never, fid, "x", 0);
    const f = api.scene.find((e) => e.id === fid)!;
    for (const e of api.scene) {
      if (e.id === fid || e.frameId !== fid || (e as { points?: unknown }).points || e.angle) continue;
      const label = `${e.type} ${(e as { text?: string }).text ?? ""}`;
      expect(e.x, label).toBeGreaterThanOrEqual(f.x - 1);
      expect(e.x + e.width, label).toBeLessThanOrEqual(f.x + f.width + 1);
      expect(e.y + e.height, label).toBeLessThanOrEqual(f.y + f.height + 1);
    }
  });

  it("die letzte Spalte lässt sich nicht entfernen", () => {
    const { api, fid } = processMap();
    for (let i = 0; i < 10; i++) removeBand(api as never, fid, "x", 0);
    expect(gridOf(live(api), fid)!.cols).toHaveLength(1);
  });

  it("OSI: Spalte am Ende anhängen schiebt TCP/IP-Zuordnung und Empfangs-Streifen nach rechts", () => {
    const { elements, frameId } = buildLean("osi", 0, 0);
    const api = fakeApi(elements);
    const tcp = () => api.scene.find((e) => (e as { text?: string }).text === "TCP/IP-Modell")!;
    const x0 = tcp().x;
    insertBand(api as never, frameId!, "x", 4);
    expect(gridOf(api.scene, frameId!)!.cols).toHaveLength(5);
    expect(tcp().x).toBe(x0 + 380);
    // Kopf- und Fußtexte der Vorlage bleiben einmalig, auch wenn jede Spalte Vorbild war
    const texts = () => api.scene.filter((e) => e.type === "text" && !(e.customData as { g?: string }).g).map((e) => (e as { text?: string }).text);
    const outside = (t: string[]) => t.filter((x) => x === "TCP/IP-Modell" || x?.startsWith("Please Do Not")).length;
    const n0 = outside(texts() as string[]);
    for (let i = 0; i < 5; i++) insertBand(api as never, frameId!, "x", i);
    expect(outside(texts() as string[])).toBe(n0);
  });
});

describe("SIPOC", () => {
  const setup = () => {
    const { elements, frameId } = buildLean("sipoc", 0, 0);
    const api = fakeApi(elements);
    return { api, fid: frameId!, frame: () => api.scene.find((e) => e.id === frameId)! };
  };
  const heads = (els: El[], fid: string) =>
    els
      .filter((e) => e.type === "text" && e.frameId === fid && (e.customData as { ph?: string }).ph === "Spalte")
      .sort((a, b) => a.x - b.x)
      .map((e) => (e as El & { text: string }).text);

  it("fünf Spalten Lieferant, Eingabe, Prozess, Ergebnis, Kunde; nur Spalten einfügbar", () => {
    const { api, fid } = setup();
    const g = gridOf(live(api), fid)!;
    expect(g.cols).toHaveLength(5);
    expect(g.canCols).toBe(true);
    expect(g.canLanes).toBe(false);
    expect(heads(live(api), fid)).toEqual(["S · Lieferant", "I · Eingabe", "P · Prozess", "O · Ergebnis", "C · Kunde"]);
  });

  it("Spalte + / −: neue Spalte mit Platzhalter, Rahmen wächst und schrumpft, Kunde rückt nach", () => {
    const { api, fid, frame } = setup();
    const w0 = frame().width;
    const kunde = () => live(api).find((e) => (e as El & { text?: string }).text === "C · Kunde")!.x;
    const k0 = kunde();
    expect(insertBand(api as never, fid, "x", 3)).toBe(true);
    expect(gridOf(live(api), fid)!.cols).toHaveLength(6);
    expect(frame().width).toBeCloseTo(w0 + 420);
    expect(kunde()).toBeCloseTo(k0 + 420);
    expect(heads(live(api), fid)).toContain("Spalte");
    // Hinweistexte werden nicht mitkopiert
    expect(live(api).filter((e) => e.frameId === fid && (e as El & { text?: string }).text?.startsWith("Output")).length).toBe(1);
    expect(removeBand(api as never, fid, "x", 3)).toBe(true);
    expect(gridOf(live(api), fid)!.cols).toHaveLength(5);
    expect(frame().width).toBeCloseTo(w0);
    expect(kunde()).toBeCloseTo(k0);
  });
});
