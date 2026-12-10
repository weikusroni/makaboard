// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { parseSceneJson, prepareImport } from "../../client/src/tools/importscene";

type El = Parameters<typeof prepareImport>[0][number];
const base = { angle: 0, isDeleted: false, locked: false, groupIds: [] as string[], frameId: null, boundElements: null, version: 3, versionNonce: 1, updated: 1, opacity: 100, roundness: null, strokeColor: "#1e1e1e", backgroundColor: "transparent", fillStyle: "solid", strokeWidth: 2, strokeStyle: "solid", roughness: 1, seed: 1, link: null };
const el = (id: string, type: string, o: Record<string, unknown> = {}) => ({ ...base, id, type, x: 0, y: 0, width: 100, height: 60, ...o }) as unknown as El;

const scene = () => [
  el("f", "frame", { x: -20, y: -20, width: 440, height: 200, name: "Ablauf" }),
  el("a", "rectangle", { frameId: "f", groupIds: ["g1"], boundElements: [{ type: "text", id: "a-t" }, { type: "arrow", id: "p" }] }),
  el("a-t", "text", { frameId: "f", groupIds: ["g1"], containerId: "a", text: "Start", originalText: "Start", fontSize: 20, fontFamily: 5, textAlign: "center", verticalAlign: "middle", lineHeight: 1.25, autoResize: true }),
  el("b", "diamond", { x: 300, frameId: "f", boundElements: [{ type: "arrow", id: "p" }], customData: { tpl: "f", note: "x" } }),
  el("p", "arrow", { x: 100, y: 30, width: 200, height: 0, frameId: "f", points: [[0, 0], [200, 0]], startBinding: { elementId: "a", focus: 0, gap: 4 }, endBinding: { elementId: "b", focus: 0, gap: 4 }, startArrowhead: null, endArrowhead: "arrow", elbowed: false }),
  el("q", "arrow", { x: 400, y: 30, points: [[0, 0], [50, 0]], startBinding: { elementId: "b", focus: 0, gap: 4 }, endBinding: { elementId: "missing", focus: 0, gap: 4 }, startArrowhead: null, endArrowhead: "arrow", elbowed: false }),
];

describe("parseSceneJson", () => {
  it("erkennt .excalidraw-Dateien und kopierten Excalidraw-Code", () => {
    const json = JSON.stringify({ type: "excalidraw", version: 2, elements: scene(), files: {} });
    expect(parseSceneJson(json)?.elements).toHaveLength(6);
    const clip = JSON.stringify({ type: "excalidraw/clipboard", elements: scene().slice(1, 3) });
    expect(parseSceneJson(clip)?.elements).toHaveLength(2);
  });

  it("lehnt andere JSON-Dateien, kaputten Text und leere Szenen ab", () => {
    expect(parseSceneJson('{"type":"other","elements":[]}')).toBeNull();
    expect(parseSceneJson('{"name":"package","version":"1.0.0"}')).toBeNull();
    expect(parseSceneJson("kein json")).toBeNull();
    expect(parseSceneJson('{"type":"excalidraw","elements":"x"}')).toBeNull();
    expect(parseSceneJson(JSON.stringify({ type: "excalidraw", elements: [{ ...scene()[1], isDeleted: true }] }))).toBeNull();
  });

  it("übernimmt nur eingebettete Bilder als Dateien", () => {
    const files = {
      img: { id: "img", mimeType: "image/png", dataURL: "data:image/png;base64,AAAA", created: 1 },
      html: { id: "html", mimeType: "text/html", dataURL: "data:text/html;base64,PHNjcmlwdD4=", created: 1 },
      remote: { id: "remote", mimeType: "image/png", dataURL: "https://example.com/x.png", created: 1 },
    };
    const parsed = parseSceneJson(JSON.stringify({ type: "excalidraw", elements: scene(), files }));
    expect(parsed?.files.map((f) => f.id)).toEqual(["img"]);
  });
});

describe("prepareImport", () => {
  it("vergibt neue Ids und schreibt alle Verweise um", () => {
    const out = prepareImport(scene(), { x: 1000, y: 1000 });
    const byOld = (i: number) => out[i]!;
    const ids = out.map((e) => e.id);
    expect(new Set(ids).size).toBe(out.length);
    for (const old of ["f", "a", "a-t", "b", "p", "q"]) expect(ids).not.toContain(old);
    const [frame, rect, text, diamond, arrow, loose] = [byOld(0), byOld(1), byOld(2), byOld(3), byOld(4), byOld(5)] as Record<string, any>[];
    expect(text.containerId).toBe(rect.id);
    expect(rect.boundElements.map((b: { id: string }) => b.id).sort()).toEqual([text.id, arrow.id].sort());
    expect(arrow.startBinding.elementId).toBe(rect.id);
    expect(arrow.endBinding.elementId).toBe(diamond.id);
    for (const e of [rect, text, diamond, arrow]) expect(e.frameId).toBe(frame.id);
    expect(diamond.customData).toEqual({ tpl: frame.id, note: "x" });
    // Verweis auf ein Element, das nicht mitkommt, fällt weg
    expect(loose.endBinding).toBeNull();
    expect(loose.startBinding.elementId).toBe(diamond.id);
  });

  it("gibt Gruppen neue Ids, die zusammengehörige Teile behalten dieselbe", () => {
    const out = prepareImport(scene(), { x: 0, y: 0 }) as Record<string, any>[];
    expect(out[1]!.groupIds[0]).toBe(out[2]!.groupIds[0]);
    expect(out[1]!.groupIds[0]).not.toBe("g1");
  });

  it("legt die Mitte des Eingefügten auf den Zielpunkt und lässt die Reihenfolge neu vergeben", () => {
    const out = prepareImport(scene(), { x: 1000, y: 500 });
    const xs = out.map((e) => e.x), ys = out.map((e) => e.y);
    const minX = Math.min(...xs), minY = Math.min(...ys);
    const maxX = Math.max(...out.map((e) => e.x + e.width)), maxY = Math.max(...out.map((e) => e.y + e.height));
    expect(Math.abs((minX + maxX) / 2 - 1000)).toBeLessThanOrEqual(1);
    expect(Math.abs((minY + maxY) / 2 - 500)).toBeLessThanOrEqual(1);
    expect(out.every((e) => e.index === null && e.version === 1)).toBe(true);
  });
});
