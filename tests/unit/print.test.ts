// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { HEADER, MARGIN, MAX_PAGES, OVERLAP, planPrint, toPt } from "../../client/src/tools/print";

const region = { x: 100, y: 50, w: 2000, h: 1000 };

describe("Druck: Seitenplan", () => {
  it("eine Seite: breites Board automatisch quer, eingepasst und mittig", () => {
    const l = planPrint(region, { paper: "A3", orientation: "auto", cols: 1 });
    expect(l.landscape).toBe(true);
    expect([l.pageW, l.pageH]).toEqual([420, 297]);
    expect(l.tiles).toHaveLength(1);
    expect(l.contentW).toBe(420 - 2 * MARGIN);
    expect(l.contentH).toBe(297 - 2 * MARGIN - HEADER);
    expect(l.scale).toBeCloseTo(400 / 2000, 6); // Breite begrenzt
    const t = l.tiles[0]!.box;
    expect(t.w * l.scale).toBeCloseTo(l.contentW, 6);
    expect(t.h * l.scale).toBeCloseTo(l.contentH, 6);
    expect(t.x + t.w / 2).toBeCloseTo(region.x + region.w / 2, 6); // mittig
    expect(t.y + t.h / 2).toBeCloseTo(region.y + region.h / 2, 6);
  });

  it("hohe Vorlage automatisch hoch; fest gewählte Ausrichtung gilt", () => {
    expect(planPrint({ x: 0, y: 0, w: 700, h: 1000 }, { paper: "A4", orientation: "auto", cols: 1 }).landscape).toBe(false);
    expect(planPrint(region, { paper: "A4", orientation: "portrait", cols: 1 }).landscape).toBe(false);
  });

  it("Poster: Spalten mit Klebekante, Zeilen nach Bedarf, Kacheln überlappen genau um die Klebekante", () => {
    const l = planPrint(region, { paper: "A4", orientation: "portrait", cols: 3 });
    expect(l.cols).toBe(3);
    const total = 3 * l.contentW - 2 * OVERLAP;
    expect(l.scale).toBeCloseTo(total / region.w, 6);
    const needH = region.h * l.scale;
    expect(l.rows).toBe(Math.ceil((needH - OVERLAP) / (l.contentH - OVERLAP)));
    expect(l.tiles).toHaveLength(3 * l.rows);
    const [a, b] = [l.tiles[0]!.box, l.tiles[1]!.box];
    expect((a.x + a.w - b.x) * l.scale).toBeCloseTo(OVERLAP, 6); // Überlappung in mm
    const last = l.tiles[l.tiles.length - 1]!.box;
    expect((last.x + last.w) * l.scale).toBeGreaterThanOrEqual((region.x + region.w) * l.scale - 1e-6); // alles abgedeckt
    expect((last.y + last.h) * l.scale).toBeGreaterThanOrEqual((region.y + region.h) * l.scale - 1e-6);
  });

  it("begrenzt die Seitenzahl und rechnet Schriftgrößen in Punkt um", () => {
    const tall = planPrint({ x: 0, y: 0, w: 100, h: 100000 }, { paper: "A4", orientation: "portrait", cols: 8 });
    expect(tall.tiles.length).toBe(MAX_PAGES);
    expect(tall.capped).toBe(true);
    expect(toPt(22, 25.4 / 72)).toBeCloseTo(22, 6); // 1 Einheit = 1 pt
  });
});
