// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { buildTable, layoutTable, tableIdOf } from "../../client/src/tools/table";

type El = ReturnType<typeof buildTable>[number];
const cells = (els: El[]) => els.filter((e) => e.type === "rectangle");
const rows = (els: El[]) => [...new Set(cells(els).map((c) => Math.round(c.y)))].sort((a, b) => a - b);

describe("Tabellen", () => {
  const data = [
    ["Was", "Wer", "Bis"],
    ["Ursache prüfen", "Anna", "KW 50"],
  ];

  it("baut ein lückenloses Raster", () => {
    const els = buildTable(data, 100, 200, [160, 100, 80]);
    const rects = cells(els);
    expect(rects).toHaveLength(6);
    expect(els.filter((e) => e.type === "text")).toHaveLength(6);
    const xs = [...new Set(rects.map((c) => c.x))].sort((a, b) => a - b);
    expect(xs).toEqual([100, 260, 360]);
    const ys = rows(els);
    expect(ys).toHaveLength(2);
    const firstRow = rects.find((c) => c.y === ys[0])!;
    expect(ys[1]).toBeCloseTo(ys[0]! + firstRow.height, 0);
  });

  it("Mindesthöhe gilt für die Zeilen unter der Kopfzeile", () => {
    const els = buildTable(data, 0, 0, [120, 120, 120], { rowH: 90 });
    const [head, body] = rows(els);
    for (const c of cells(els).filter((c) => Math.round(c.y) === body)) expect(c.height).toBeGreaterThanOrEqual(90);
    for (const c of cells(els).filter((c) => Math.round(c.y) === head)) expect(c.height).toBeLessThan(90);
  });

  it("längerer Text macht die ganze Zeile höher und schiebt die nächste nach unten", () => {
    const els = buildTable([...data, ["", "", ""]], 0, 0, [120, 120, 120]);
    const tableId = tableIdOf(cells(els)[0]!);
    const before = rows(els);
    const rect = cells(els).find((c) => Math.round(c.y) === before[1] && c.x === 0)!;
    const text = els.find((e) => e.type === "text" && (e as { containerId?: string }).containerId === rect.id)!;
    const long = "Prüfen, ob der Sensor an Station 4 nach dem Werkzeugwechsel neu justiert wurde und ob das Prüfprotokoll vollständig ist";
    const grown = els.map((e) => (e.id === text.id ? ({ ...e, text: long, originalText: long } as El) : e));
    const changed = new Map(layoutTable(grown, tableId).map((e) => [e.id, e]));
    const after = grown.map((e) => changed.get(e.id) ?? e);
    const rowCells = cells(after).filter((c) => Math.round(c.y) === before[1]);
    expect(rowCells).toHaveLength(3);
    const oldH = cells(els).find((c) => Math.round(c.y) === before[1])!.height;
    for (const c of rowCells) expect(c.height).toBeGreaterThan(oldH * 2);
    expect(rows(after)[2]).toBeGreaterThan(before[2]!);
  });
});
