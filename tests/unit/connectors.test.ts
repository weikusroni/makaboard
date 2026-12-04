// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { buildConnector, lookForSide, lookOf, routeOf } from "../../client/src/tools/connectors";

type El = Parameters<typeof routeOf>[0];
const box = (id: string, x: number, y: number, w = 160, h = 160) =>
  ({ id, type: "rectangle", x, y, width: w, height: h, angle: 0, isDeleted: false, locked: false, groupIds: [], boundElements: [], customData: {}, updated: 1, strokeColor: "#000", strokeWidth: 2, strokeStyle: "solid" }) as unknown as El;
const ends = (pts: { x: number; y: number }[]) => ({ last: pts[pts.length - 1]!, prev: pts[pts.length - 2]! });

describe("Verbinder: Andocken", () => {
  it("rechts aus der Form, Ziel darunter: dockt oben an und läuft senkrecht hinein", () => {
    const a = box("a", 0, 0);
    const b = box("b", 150, 300); // unten, leicht rechts – also unterhalb der rechten Seite
    const byId = new Map([a, b].map((e) => [e.id, e]));
    const arrow = buildConnector(byId, "a", "b", { s: [1, 0.5], e: "auto" })!;
    const pts = routeOf(arrow, byId)!;
    const { last, prev } = ends(pts);
    expect(last.y).toBeCloseTo(300 - 4, 0); // obere Kante (mit Abstand)
    expect(Math.abs(prev.x - last.x)).toBeLessThan(1); // letztes Stück senkrecht
  });

  it("Ziel links darunter: kein Andocken an der abgewandten Seite", () => {
    const a = box("a", 300, 0);
    const b = box("b", 150, 320);
    const byId = new Map([a, b].map((e) => [e.id, e]));
    const pts = routeOf(buildConnector(byId, "a", "b", { s: [1, 0.5], e: "auto" })!, byId)!;
    expect(ends(pts).last.y).toBeCloseTo(316, 0); // oben, nicht links
  });

  it("neben einander: dockt an der zugewandten Seite an", () => {
    const a = box("a", 0, 0);
    const b = box("b", 400, 40);
    const byId = new Map([a, b].map((e) => [e.id, e]));
    const pts = routeOf(buildConnector(byId, "a", "b", { s: [1, 0.5], e: "auto" })!, byId)!;
    expect(ends(pts).last.x).toBeCloseTo(396, 0);
  });
});

describe("Verbinder: Stil übernehmen", () => {
  it("übernimmt Linie ohne Spitze und Form der vorhandenen Verbindung", () => {
    const a = box("a", 0, 0);
    const b = box("b", 300, 0);
    const c = box("c", 300, 300);
    const byId = new Map([a, b, c].map((e) => [e.id, e]));
    const line = buildConnector(byId, "a", "b", { s: [1, 0.5], e: [0, 0.5], style: "branch", head: false })!;
    const look = lookOf([a, b, c, line], "b");
    expect(look).toMatchObject({ style: "branch", endArrowhead: null });
    // nach unten weiter: Ast-Stil wird zum Bogen, bleibt aber ohne Spitze
    const down = lookForSide(look, "bottom")!;
    expect(down.style).toBe("curve");
    const next = buildConnector(byId, "b", "c", { s: [0.5, 1], e: "auto", look: down })! as El & { endArrowhead: string | null };
    expect(next.endArrowhead).toBeNull();
  });

  it("ohne vorhandene Verbindung: Standard (Pfeil)", () => {
    const a = box("a", 0, 0);
    expect(lookOf([a], "a")).toBeNull();
  });
});
