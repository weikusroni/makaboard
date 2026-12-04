import { describe, expect, it } from "vitest";

import { anchorPoint, curvePoints, elbowPoints, nearestAnchor, toLinear, type Pt } from "../../client/src/tools/geometry";

const rect = (x: number, y: number, w: number, h: number) =>
  ({ type: "rectangle", x, y, width: w, height: h, angle: 0 }) as never;

const axisAligned = (pts: Pt[]) =>
  pts.slice(1).every((p, i) => Math.abs(p.x - pts[i]!.x) < 0.01 || Math.abs(p.y - pts[i]!.y) < 0.01);

describe("Verbinder-Geometrie", () => {
  it("rechtwinklige Linien bestehen nur aus waagrechten und senkrechten Stücken", () => {
    const cases: [Pt, Pt | null, Pt, Pt | null][] = [
      [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 200, y: 120 }, { x: -1, y: 0 }],
      [{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 150, y: 300 }, { x: 0, y: -1 }],
      [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: -100, y: 80 }, { x: 0, y: -1 }],
      [{ x: 0, y: 0 }, null, { x: 90, y: 40 }, null],
    ];
    for (const [p0, n0, p3, n3] of cases) {
      const pts = elbowPoints(p0, n0, p3, n3);
      expect(pts[0]).toEqual(p0);
      expect(pts.at(-1)).toEqual(p3);
      expect(axisAligned(pts)).toBe(true);
    }
  });

  it("Bögen beginnen und enden genau an den Ankerpunkten", () => {
    const p0 = { x: 10, y: 20 };
    const p3 = { x: 300, y: -40 };
    const pts = curvePoints(p0, { x: 1, y: 0 }, p3, { x: -1, y: 0 });
    expect(pts[0]).toEqual(p0);
    expect(pts.at(-1)).toEqual(p3);
  });

  it("Bögen laufen senkrecht aus der Startseite und senkrecht in die Zielseite", () => {
    const cases: [Pt, Pt, Pt, Pt][] = [
      [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 80, y: 300 }, { x: 0, y: -1 }], // rechts raus, oben rein (Ziel darunter)
      [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: -60, y: 280 }, { x: 0, y: -1 }], // Ziel links darunter
      [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 300, y: 120 }, { x: -1, y: 0 }], // versetzt gegenüber
      [{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 0, y: 200 }, { x: 0, y: -1 }], // genau untereinander
    ];
    for (const [p0, n0, p3, n3] of cases) {
      const pts = curvePoints(p0, n0, p3, n3);
      const first = pts[1]!;
      const last = pts[pts.length - 2]!;
      const dir = (a: Pt, b: Pt) => { const l = Math.hypot(b.x - a.x, b.y - a.y) || 1; return { x: (b.x - a.x) / l, y: (b.y - a.y) / l }; };
      const out = dir(p0, first);
      const inn = dir(p3, last);
      expect(out.x * n0.x + out.y * n0.y, `raus ${JSON.stringify(p3)}`).toBeGreaterThan(0.97);
      expect(inn.x * n3.x + inn.y * n3.y, `rein ${JSON.stringify(p3)}`).toBeGreaterThan(0.97);
    }
  });

  it("von Hand gebogen: Kurve läuft durch den Punkt, Enden bleiben senkrecht", () => {
    const pts = curvePoints({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 300, y: 0 }, { x: -1, y: 0 }, [0.5, 0.3]);
    expect(pts.some((p) => Math.abs(p.x - 150) < 0.5 && Math.abs(p.y - 90) < 0.5)).toBe(true);
    expect(pts[1]!.y).toBeCloseTo(0);
    expect(pts[pts.length - 2]!.y).toBeCloseTo(0);
  });

  it("Ankerpunkt rechts-mittig liegt auf der rechten Kante, mit Abstand davor", () => {
    const { p, n } = anchorPoint(rect(0, 0, 200, 100), [1, 0.5], 8);
    expect(p.x).toBeCloseTo(208);
    expect(p.y).toBeCloseTo(50);
    expect(n.x).toBeGreaterThan(0);
  });

  it("nächster Anker nur innerhalb der Fangweite", () => {
    const r = rect(0, 0, 200, 100);
    expect(nearestAnchor(r, { x: 199, y: 52 }, 20)).toEqual([1, 0.5]);
    expect(nearestAnchor(r, { x: 500, y: 500 }, 20)).toBeNull();
  });

  it("toLinear legt die Punkte relativ zum ersten Punkt ab", () => {
    const l = toLinear([{ x: 50, y: 60 }, { x: 80, y: 100 }]);
    expect(l.x).toBe(50);
    expect(l.y).toBe(60);
    expect(l.points[0]).toEqual([0, 0]);
    expect(l.points[1]).toEqual([30, 40]);
  });
});
