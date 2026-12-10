import { describe, expect, it } from "vitest";

import { hiddenIds, usedFileIds, viewerDelta, type VisibleElement } from "../../server/src/visibility";

const el = (id: string, type: string, o: Record<string, unknown> = {}): VisibleElement => ({ id, type, isDeleted: false, ...o });

const scene = (hidden: boolean) => [
  el("F", "frame", { customData: hidden ? { hidden: true } : {} }),
  el("p", "rectangle", { frameId: "F", customData: { tb: "postit" } }),
  el("p-t", "text", { frameId: "F", containerId: "p" }),
  el("img", "image", { frameId: "F", fileId: "file-1" }),
  el("out", "rectangle"),
  el("a", "arrow", { startBinding: { elementId: "out" }, endBinding: { elementId: "p" } }),
  el("a-t", "text", { containerId: "a" }),
  el("free", "image", { fileId: "file-2" }),
];

describe("Verborgene Rahmen", () => {
  it("verbergen Rahmen, Inhalt, Texte und daran hängende Pfeile samt Beschriftung", () => {
    expect([...hiddenIds(scene(true))].sort()).toEqual(["F", "a", "a-t", "img", "p", "p-t"]);
    expect(hiddenIds(scene(false)).size).toBe(0);
  });

  it("gelöschte Rahmen verbergen nichts mehr", () => {
    const s = scene(true);
    s[0] = { ...s[0]!, isDeleted: true };
    expect(hiddenIds(s).size).toBe(0);
  });

  it("schicken Lesern nur Bilder, die sie sehen dürfen", () => {
    const s = scene(true);
    expect([...usedFileIds(s, hiddenIds(s))]).toEqual(["file-2"]);
    expect([...usedFileIds(s, new Set())].sort()).toEqual(["file-1", "file-2"]);
  });

  it("Verbergen: Leser entfernen den Inhalt, bekommen nichts davon", () => {
    const after = hiddenIds(scene(true));
    const { send, drop } = viewerDelta([scene(true)[0]!], new Set(), after, () => undefined);
    expect(send).toEqual([]);
    expect(drop.sort()).toEqual(["F", "a", "a-t", "img", "p", "p-t"]);
  });

  it("Einblenden: Leser bekommen Rahmen und Inhalt im aktuellen Stand", () => {
    const visible = scene(false);
    const byId = new Map(visible.map((e) => [e.id, e]));
    const before = hiddenIds(scene(true));
    const { send, drop } = viewerDelta([visible[0]!], before, new Set(), (id) => byId.get(id));
    expect(send.map((e) => e.id).sort()).toEqual(["F", "a", "a-t", "img", "p", "p-t"]);
    expect(drop).toEqual([]);
  });

  it("in einen verborgenen Rahmen geschobenes Element verschwindet bei Lesern", () => {
    const before = hiddenIds(scene(true));
    const moved = el("out", "rectangle", { frameId: "F" });
    const s = scene(true).map((e) => (e.id === "out" ? moved : e));
    const { send, drop } = viewerDelta([moved], before, hiddenIds(s), () => undefined);
    expect(send).toEqual([]);
    expect(drop).toContain("out");
  });
});
