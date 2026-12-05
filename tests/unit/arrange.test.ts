// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { arrangeOffsets, selectionUnits } from "../../client/src/tools/arrange";

type El = Parameters<typeof selectionUnits>[0][number];
const el = (id: string, x: number, y: number, w = 100, h = 50, o: Record<string, unknown> = {}) =>
  ({ id, type: "rectangle", x, y, width: w, height: h, angle: 0, isDeleted: false, groupIds: [], frameId: null, customData: undefined, ...o }) as unknown as El;
const sel = (...ids: string[]) => Object.fromEntries(ids.map((i) => [i, true]));

describe("Ausrichten und Verteilen", () => {
  it("links ausrichten: alle an die linkeste Kante, Beschriftung wandert mit", () => {
    const all = [el("a", 0, 0), el("b", 80, 100), el("t", 90, 110, 50, 20, { type: "text", containerId: "b" })];
    const off = arrangeOffsets(selectionUnits(all, sel("a", "b", "t")), "left");
    expect(off.get("b")).toEqual({ dx: -80, dy: 0 });
    expect(off.get("t")).toEqual({ dx: -80, dy: 0 });
    expect(off.has("a")).toBe(false);
  });

  it("Gruppe (z. B. Tabelle) bewegt sich als Ganzes", () => {
    const all = [el("a", 0, 0), el("g1", 200, 0, 50, 50, { groupIds: ["G"] }), el("g2", 250, 0, 50, 50, { groupIds: ["G"] })];
    const units = selectionUnits(all, sel("a", "g1", "g2"));
    expect(units).toHaveLength(2);
    const off = arrangeOffsets(units, "right");
    expect(off.get("a")).toEqual({ dx: 200, dy: 0 });
    expect(off.has("g1")).toBe(false);
  });

  it("waagrecht verteilen: gleiche Abstände zwischen den Kanten, äußere bleiben stehen", () => {
    const all = [el("a", 0, 0), el("b", 130, 0), el("c", 400, 0)];
    const off = arrangeOffsets(selectionUnits(all, sel("a", "b", "c")), "distH");
    // Spanne 0..500, Breiten 300 → Abstand je 100 → b bei 200
    expect(off.get("b")!.dx).toBeCloseTo(70);
    expect(off.has("a") || off.has("c")).toBe(false);
  });

  it("verteilen erst ab drei, ausrichten ab zwei Einheiten; angedockte Pfeile zählen nicht", () => {
    const arrow = el("p", 0, 0, 10, 10, { type: "arrow", customData: { conn: { s: "a", e: "b" } } });
    const all = [el("a", 0, 0), el("b", 50, 80), arrow];
    const units = selectionUnits(all, sel("a", "b", "p"));
    expect(units.map((u) => u.key)).toEqual(["a", "b"]);
    expect(arrangeOffsets(units, "distV").size).toBe(0);
    expect(arrangeOffsets(units, "top").get("b")).toEqual({ dx: 0, dy: -80 });
  });

  it("Rahmen nimmt Inhalt und Vorlagenteile mit, die nicht einzeln zählen", () => {
    const all = [
      el("f", 0, 0, 300, 300, { type: "frame" }),
      el("in", 10, 10, 50, 50, { frameId: "f" }),
      el("part", 20, 20, 50, 50, { customData: { tpl: "f" } }),
      el("x", 500, 40),
    ];
    const units = selectionUnits(all, sel("f", "in", "x"));
    expect(units).toHaveLength(2);
    const off = arrangeOffsets(units, "top");
    expect(off.get("x")).toEqual({ dx: 0, dy: -40 });
    // Objekt ragt links über den Rahmen hinaus → beim Linksausrichten wandert der ganze Rahmen
    const units2 = selectionUnits([...all.slice(0, 3), el("x", -60, 40)], sel("f", "in", "x"));
    const off2 = arrangeOffsets(units2, "left");
    expect(off2.get("f")).toEqual({ dx: -60, dy: 0 });
    expect(off2.get("in")).toEqual({ dx: -60, dy: 0 });
    expect(off2.get("part")).toEqual({ dx: -60, dy: 0 });
  });
});
