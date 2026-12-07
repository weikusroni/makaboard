// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { gridOf, insertBand } from "../../client/src/tools/grid";
import { buildLean, leanSync, newLeanMemory, retimeElements } from "../../client/src/tools/lean";
import {
  axisRange,
  barBox,
  buildAxis,
  dayOf,
  defaultRange,
  ganttOf,
  ganttSync,
  isoOf,
  isoWeek,
  msCenter,
  outsideCount,
  shiftDay,
  unitCount,
  xOfDay,
  type GanttOptions,
} from "../../client/src/tools/lean/gantt";

type El = ReturnType<typeof buildLean>["elements"][number];
type Cd = { tpl?: string; ga?: string; gh?: string; gd?: string; tb?: string; gantt?: { s?: string; e?: string; d?: string; scale?: string; n?: number } };
const cd = (el: El) => (el.customData ?? {}) as Cd;
const D = (iso: string) => dayOf(iso)!;
const TODAY = D("2026-12-07");
const textOf = (el: El) => (el as El & { text: string }).text;

const apply = (scene: El[], changed: El[]) => {
  const byId = new Map(changed.map((e) => [e.id, e]));
  return scene.map((e) => byId.get(e.id) ?? e);
};
const edit = (scene: El[], id: string, p: Record<string, unknown>) => scene.map((e) => (e.id === id ? ({ ...e, ...p } as El) : e));
/** Abgleich wie im Board: so lange, bis sich nichts mehr ändert. */
function settle(scene: El[], today = TODAY): El[] {
  let s = scene;
  for (let i = 0; i < 5; i++) {
    const changed = ganttSync(s, today);
    if (!changed.length) return s;
    s = apply(s, changed);
  }
  throw new Error("Abgleich kommt nicht zur Ruhe");
}

const HALF_YEAR: GanttOptions = { scale: "month", from: "2027-01-01", to: "2027-06-30", rows: 4 };
function setup(opts: GanttOptions = HALF_YEAR, today = TODAY) {
  const { elements, frameId } = buildLean("gantt", 0, 0, [], { gantt: opts, today });
  const scene = elements;
  const frame = () => scene.find((e) => e.id === frameId)!;
  return { scene, fid: frameId!, frame };
}
const geo = (scene: El[], fid: string) => ganttOf(scene, scene.find((e) => e.id === fid)!)!;
const bars = (scene: El[], fid: string) => scene.filter((e) => !e.isDeleted && e.type === "rectangle" && cd(e).tpl === fid && cd(e).gantt?.s).sort((a, b) => a.y - b.y);
const milestones = (scene: El[], fid: string) => scene.filter((e) => !e.isDeleted && e.type === "diamond" && cd(e).tpl === fid && cd(e).gantt?.d);

describe("Zeitplan: Kalender", () => {
  it("Kalenderwochen nach ISO 8601 – auch am Jahreswechsel", () => {
    expect(isoWeek(D("2026-12-28"))).toEqual({ week: 53, year: 2026 });
    expect(isoWeek(D("2027-01-03"))).toEqual({ week: 53, year: 2026 });
    expect(isoWeek(D("2027-01-04"))).toEqual({ week: 1, year: 2027 });
    expect(isoWeek(D("2026-01-01"))).toEqual({ week: 1, year: 2026 });
    expect(isoWeek(D("2021-01-03"))).toEqual({ week: 53, year: 2020 });
    expect(isoWeek(D("2026-12-07"))).toEqual({ week: 50, year: 2026 });
  });

  it("Zeitraum wird auf ganze Einheiten gelegt", () => {
    const w = axisRange("week", "2026-12-09", "2027-01-05")!;
    expect([isoOf(w.start), isoOf(w.end)]).toEqual(["2026-12-07", "2027-01-11"]);
    expect(unitCount("week", w.start, w.end)).toBe(5);
    const m = axisRange("month", "2026-12-15", "2027-02-03")!;
    expect([isoOf(m.start), isoOf(m.end)]).toEqual(["2026-12-01", "2027-03-01"]);
    const q = axisRange("quarter", "2026-11-20", "2027-01-01")!;
    expect([isoOf(q.start), isoOf(q.end), unitCount("quarter", q.start, q.end)]).toEqual(["2026-10-01", "2027-04-01", 2]);
    expect(axisRange("day", "2027-01-05", "2027-01-04")).toBeNull();
    expect(dayOf("2026-02-30")).toBeNull();
    expect(dayOf("07.12.2026")).toBeNull();
  });

  it("Verschieben um Einheiten: Lage im Monat bleibt, am Monatsende gekürzt", () => {
    expect(isoOf(shiftDay("month", D("2027-01-31"), 1))).toBe("2027-02-28");
    expect(isoOf(shiftDay("month", D("2027-02-01"), 1))).toBe("2027-03-01");
    expect(isoOf(shiftDay("month", D("2027-01-15"), -2))).toBe("2026-11-15");
    expect(isoOf(shiftDay("week", D("2026-12-09"), 2))).toBe("2026-12-23");
    expect(isoOf(shiftDay("quarter", D("2026-11-20"), 1))).toBe("2027-02-20");
    expect(isoOf(shiftDay("day", D("2026-12-31"), 1))).toBe("2027-01-01");
  });

  it("Vorschläge für den Zeitraum passen zur Darstellung", () => {
    const span = (scale: "day" | "week" | "month" | "quarter") => {
      const d = defaultRange(scale, TODAY);
      const r = axisRange(scale, d.from, d.to)!;
      return [d.from, unitCount(scale, r.start, r.end)];
    };
    expect(span("day")).toEqual(["2026-12-07", 28]);
    expect(span("week")).toEqual(["2026-12-07", 13]);
    expect(span("month")).toEqual(["2026-12-01", 12]);
    expect(span("quarter")).toEqual(["2026-10-01", 8]);
  });
});

describe("Zeitplan: Zeitachse", () => {
  it("Tage: Monat, KW, Tag – Wochenenden markiert", () => {
    const a = buildAxis("day", D("2026-12-07"), D("2027-01-04"));
    expect(a.units.length).toBe(28);
    expect(a.units[0]!.labels[0]).toBe("Mo\n7");
    expect(a.units.filter((u) => u.weekend).length).toBe(8);
    expect(a.tiers[0]!.map((g) => [g.labels[0], g.to - g.from])).toEqual([
      ["Dezember 2026", 25],
      ["Januar 2027", 3],
    ]);
    expect(a.tiers[1]!.map((g) => g.labels[0])).toEqual(["KW 50", "KW 51", "KW 52", "KW 53"]);
  });

  it("Kalenderwochen gehören zum Monat ihres Donnerstags", () => {
    const a = buildAxis("week", D("2026-11-30"), D("2027-02-01"));
    expect(a.units[0]!.labels[0]).toBe("KW 49\n30.11.");
    // KW 49 (30.11.–6.12.) hat ihren Donnerstag am 3.12. → Dezember; KW 53 (28.12.–3.1.) → Dezember 2026
    expect(a.tiers[1]!.map((g) => [g.labels[0], g.to - g.from])).toEqual([
      ["Dezember", 5],
      ["Januar", 4],
    ]);
    expect(a.tiers[0]!.map((g) => g.labels[0])).toEqual(["2026", "2027"]);
  });

  it("Monate mit Quartalen, Quartale mit Jahren", () => {
    const m = buildAxis("month", D("2026-11-01"), D("2027-05-01"));
    expect(m.units.map((u) => u.labels[0])).toEqual(["November", "Dezember", "Januar", "Februar", "März", "April"]);
    expect(m.tiers[1]!.map((g) => g.labels[1])).toEqual(["Q4", "Q1", "Q2"]);
    const q = buildAxis("quarter", D("2026-10-01"), D("2027-07-01"));
    expect(q.units.map((u) => u.labels[1])).toEqual(["Q4", "Q1", "Q2"]);
    expect(q.units[0]!.labels[0]).toBe("Q4\nOkt–Dez");
    expect(q.tiers.length).toBe(1);
  });

  it("Tag ↔ Position: Monate unterschiedlich lang, außerhalb am Rand", () => {
    const a = buildAxis("month", D("2027-01-01"), D("2027-04-01"));
    expect(xOfDay(a, 100, 90, D("2027-02-01"))).toBe(190);
    expect(xOfDay(a, 100, 90, D("2027-02-15"))).toBeCloseTo(190 + 90 * (14 / 28));
    expect(xOfDay(a, 100, 90, D("2026-06-01"))).toBe(100);
    expect(xOfDay(a, 100, 90, D("2028-01-01"))).toBe(370);
  });
});

describe("Zeitplan: Vorlage", () => {
  it("Rahmen mit Zeitachse, Zeilen, Beispielbalken und Meilenstein", () => {
    const { scene, fid, frame } = setup();
    expect((frame() as El & { name: string }).name).toBe("Zeitplan");
    expect(cd(frame()).gantt).toMatchObject({ scale: "month", from: "2027-01-01", to: "2027-06-30", n: 6 });
    const g = geo(scene, fid);
    expect(g.lanes.length).toBe(4);
    expect(g.colW).toBe(147); // wenige Spalten werden breiter, damit der Kopf passt
    expect(frame().width).toBe(300 + 6 * 147);
    const labels = scene.filter((e) => e.type === "text" && !e.isDeleted).map(textOf);
    for (const t of ["Januar", "Juni", "2027", "1. Quartal", "Aufgabe 1", "Aufgabe 4", "Projekt", "Verantwortlich", "Stand", "07.12.2026"]) expect(labels, t).toContain(t);
    const [b1, b2] = bars(scene, fid);
    expect(cd(b1!).gantt).toEqual({ s: "2027-01-01", e: "2027-02-28" });
    expect(b1!.x).toBe(g.x0);
    expect(b2!.x).toBeCloseTo(barBox(g, D(cd(b2!).gantt!.s!), D(cd(b2!).gantt!.e!)).x);
    expect(milestones(scene, fid).length).toBe(1);
    // Ausgangslage ist eingerastet
    expect(ganttSync(scene, TODAY)).toEqual([]);
  });

  it("rote Linie: nur im Zeitraum sichtbar, an der Tagesmitte", () => {
    const outside = setup();
    const line = outside.scene.find((e) => cd(e).ga === "today")!;
    expect(line.opacity).toBe(0);
    const inside = setup(HALF_YEAR, D("2027-02-14"));
    const g = geo(inside.scene, inside.fid);
    const line2 = inside.scene.find((e) => cd(e).ga === "today")!;
    expect(line2.opacity).toBe(100);
    expect(line2.x).toBeCloseTo(xOfDay(g.axis, g.x0, g.colW, D("2027-02-14") + 0.5));
  });

  it("Tage: Wochenenden grau, 28 Spalten", () => {
    const { scene, fid } = setup({ scale: "day", from: "2026-12-07", to: "2027-01-03", rows: 3 });
    expect(cd(scene.find((e) => e.id === fid)!).gantt).toMatchObject({ n: 28 });
    expect(scene.filter((e) => cd(e).ga === "shade").length).toBe(4);
    expect(scene.filter((e) => cd(e).ga === "unit").length).toBe(28);
  });
});

describe("Zeitplan: einrasten", () => {
  it("verschobener Balken springt um ganze Monate, Dauer bleibt", () => {
    const { scene, fid } = setup();
    const g = geo(scene, fid);
    const b = bars(scene, fid)[0]!;
    const after = settle(edit(scene, b.id, { x: b.x + 1.4 * g.colW, y: b.y + 7 }));
    const now = after.find((e) => e.id === b.id)!;
    expect(cd(now).gantt).toEqual({ s: "2027-02-01", e: "2027-03-31" });
    expect(now.x).toBeCloseTo(g.x0 + g.colW);
    expect(now.width).toBeCloseTo(2 * g.colW);
    expect(now.y).toBeCloseTo(b.y);
  });

  it("Länge ändern: gezogene Kante rastet auf die Spaltengrenze", () => {
    const { scene, fid } = setup();
    const g = geo(scene, fid);
    const b = bars(scene, fid)[0]!;
    const after = settle(edit(scene, b.id, { width: b.width + 0.6 * g.colW }));
    const now = after.find((e) => e.id === b.id)!;
    expect(cd(now).gantt).toEqual({ s: "2027-01-01", e: "2027-03-31" });
    expect(now.width).toBeCloseTo(3 * g.colW);
    // linke Kante ziehen (rechte bleibt)
    const left = settle(edit(after, b.id, { x: now.x + 0.7 * g.colW, width: now.width - 0.7 * g.colW }));
    expect(cd(left.find((e) => e.id === b.id)!).gantt).toEqual({ s: "2027-02-01", e: "2027-03-31" });
  });

  it("Rechteck in eine Zeile gezeichnet wird zum Balken, Raute zum Meilenstein", () => {
    const { scene, fid } = setup();
    const g = geo(scene, fid);
    const lane = g.lanes[3]!;
    const rect = { ...bars(scene, fid)[0]!, id: "neu-rechteck", x: g.x0 + 2.2 * g.colW, y: lane.start + 3, width: 1.7 * g.colW, height: 20, customData: undefined, backgroundColor: "transparent", frameId: fid } as El;
    const dia = { ...milestones(scene, fid)[0]!, id: "neu-raute", x: g.x0 + 4.5 * g.colW - 10, y: lane.start + 2, width: 20, height: 20, customData: undefined, backgroundColor: "transparent", frameId: fid } as El;
    const after = settle([...scene, rect, dia]);
    const r = after.find((e) => e.id === "neu-rechteck")!;
    expect(cd(r).gantt).toEqual({ s: "2027-03-01", e: "2027-04-30" });
    expect(cd(r).tpl).toBe(fid);
    expect(r.backgroundColor).toBe("#a5d8ff");
    expect(r.height).toBe(Math.round(lane.size * 0.62));
    expect(r.y + r.height / 2).toBeCloseTo(lane.start + lane.size / 2);
    const m = after.find((e) => e.id === "neu-raute")!;
    expect(cd(m).gantt?.d).toBe("2027-05-16");
    expect(m.x + m.width / 2).toBeCloseTo(msCenter(g, D("2027-05-16")));
  });

  it("Strg+D: Kopie an derselben Stelle rutscht in die nächste freie Zeile", () => {
    const { scene, fid } = setup();
    const g = geo(scene, fid);
    const b = bars(scene, fid)[0]!;
    const copy = { ...b, id: "kopie", x: b.x + 10, y: b.y + 10 } as El;
    const after = settle([...scene, copy]);
    const c = after.find((e) => e.id === "kopie")!;
    expect(cd(c).gantt).toEqual(cd(b).gantt);
    // Zeile 2 überschneidet sich im Februar (Beispielbalken), Zeile 3 hat nur den Meilenstein im Mai → Zeile 3
    const lane = g.lanes.findIndex((l) => c.y + c.height / 2 >= l.start && c.y + c.height / 2 < l.start + l.size);
    expect(lane).toBe(2);
    expect(c.x).toBeCloseTo(b.x);
  });

  it("Post-its und gesperrte Teile bleiben, wo sie sind", () => {
    const { scene, fid } = setup();
    const g = geo(scene, fid);
    const b = bars(scene, fid)[0]!;
    const postit = { ...b, id: "postit", x: g.x0 + 13, y: g.lanes[3]!.start + 2, customData: { tb: "postit" } } as El;
    const after = settle([...scene, postit]);
    expect(after.find((e) => e.id === "postit")).toEqual(postit);
  });

  it("rote Linie wandert nur vorwärts", () => {
    const { scene } = setup(HALF_YEAR, D("2027-02-14"));
    const line = (s: El[]) => s.find((e) => cd(e).ga === "today")!;
    const later = settle(scene, D("2027-03-01"));
    expect(cd(line(later)).gd).toBe("2027-03-01");
    expect(line(later).x).toBeGreaterThan(line(scene).x);
    const earlier = settle(later, D("2027-02-20"));
    expect(line(earlier)).toEqual(line(later));
  });
});

describe("Zeitplan: Zeitachse ändern", () => {
  it("Monate → Kalenderwochen → Monate: Termine bleiben, Positionen stimmen", () => {
    const { scene, fid } = setup();
    const before = bars(scene, fid).map((b) => ({ id: b.id, x: b.x, w: b.width, dates: cd(b).gantt }));
    const g0 = geo(scene, fid);
    const postit = { ...bars(scene, fid)[0]!, id: "postit", x: xOfDay(g0.axis, g0.x0, g0.colW, D("2027-03-10")) - 50, y: g0.lanes[3]!.start + 4, width: 100, height: 40, customData: { tb: "postit" }, frameId: fid } as El;
    const flex0 = scene.find((e) => cd(e).gh === "flex")!.width;
    const weeks = settle(retimeElements([...scene, postit], fid, { scale: "week", from: "2027-01-01", to: "2027-06-30" }, TODAY)!);
    const g1 = geo(weeks, fid);
    const frame1 = weeks.find((e) => e.id === fid)!;
    expect(cd(frame1).gantt).toMatchObject({ scale: "week", from: "2026-12-28", n: 27 });
    expect(frame1.width).toBeCloseTo(300 + 27 * 64);
    expect(weeks.find((e) => cd(e).gh === "flex")!.width).toBeCloseTo(flex0 + (27 * 64 - 6 * 147));
    expect(g1.lanes.length).toBe(4);
    const live = weeks.filter((e) => !e.isDeleted && cd(e).tpl === fid);
    expect(live.filter((e) => cd(e).ga === "unit").length).toBe(27);
    expect(live.some((e) => e.type === "text" && textOf(e) === "Januar" && e.containerId)).toBe(true); // Monat jetzt als Gruppe
    for (const b of before) {
      const now = weeks.find((e) => e.id === b.id)!;
      expect(cd(now).gantt).toEqual(b.dates);
      const box = barBox(g1, D(b.dates!.s!), D(b.dates!.e!));
      expect(now.x).toBeCloseTo(box.x);
      expect(now.width).toBeCloseTo(box.w);
    }
    // Post-it wandert mit seinem Datum
    const p = weeks.find((e) => e.id === "postit")!;
    expect(p.x + p.width / 2).toBeCloseTo(xOfDay(g1.axis, g1.x0, g1.colW, D("2027-03-10")), 0);
    // zurück zu Monaten: wieder genau wie vorher
    const back = settle(retimeElements(weeks, fid, { scale: "month", from: "2027-01-01", to: "2027-06-30" }, TODAY)!);
    for (const b of before) {
      const now = back.find((e) => e.id === b.id)!;
      expect(now.x).toBeCloseTo(b.x);
      expect(now.width).toBeCloseTo(b.w);
    }
    expect(back.find((e) => e.id === fid)!.width).toBeCloseTo(300 + 6 * 147);
    // Aufgabenspalte und Kopf unverändert, alte Achse gelöscht
    expect(back.filter((e) => !e.isDeleted && cd(e).tpl === fid && cd(e).ga === "unit").length).toBe(6);
  });

  it("Hinweis: Balken ganz außerhalb des neuen Zeitraums", () => {
    const { scene, fid } = setup();
    expect(outsideCount(scene, fid, { scale: "month", from: "2027-01-01", to: "2027-06-30" })).toBe(0);
    // ab April: beide Beispielbalken (Jan–Feb, Feb–Mär) liegen ganz davor, der Meilenstein im Mai nicht
    expect(outsideCount(scene, fid, { scale: "month", from: "2027-04-01", to: "2027-12-31" })).toBe(2);
    expect(outsideCount(scene, fid, { scale: "month", from: "2027-06-01", to: "2027-12-31" })).toBe(3);
  });
});

describe("Zeitplan: kopieren", () => {
  it("Strg+D auf dem Rahmen: die Kopie ist ein eigener Zeitplan, nichts springt", () => {
    const { scene, fid } = setup();
    const k = (id: string) => `${id}-k`;
    const copies = scene
      .filter((e) => e.id === fid || e.frameId === fid)
      .map((e) => {
        const t = e as El & { containerId?: string | null };
        return {
          ...e,
          id: k(e.id),
          x: e.x + 30,
          y: e.y + 2000,
          frameId: e.frameId ? k(e.frameId) : null,
          boundElements: e.boundElements ? e.boundElements.map((b) => ({ ...b, id: k(b.id) })) : null,
          ...(t.containerId ? { containerId: k(t.containerId) } : {}),
        } as El;
      });
    const mem = newLeanMemory();
    let next = [...scene, ...copies];
    next = apply(next, leanSync(next, mem).elements);
    next = settle(next);
    const g = geo(next, k(fid));
    expect(g.lanes.length).toBe(4);
    for (const c of copies) {
      const now = next.find((e) => e.id === c.id)!;
      expect([now.x, now.y], `${c.type} ${cd(c).ga ?? ""}`).toEqual([c.x, c.y]);
    }
    expect(bars(next, k(fid)).map((b) => cd(b).gantt)).toEqual(bars(scene, fid).map((b) => cd(b).gantt));
    expect(bars(next, fid).length).toBe(2);
  });
});

describe("Zeitplan: Zeilen", () => {
  it("neue Zeile unten: Linien und Fläche wachsen mit, Fußzeile rückt nach", () => {
    const { scene, fid } = setup();
    let current = scene;
    const api = {
      getSceneElementsIncludingDeleted: () => current,
      getSceneElements: () => current.filter((e) => !e.isDeleted),
      updateScene: ({ elements }: { elements?: El[] }) => {
        if (elements) current = elements;
      },
    };
    const before = gridOf(current, fid)!;
    const foot0 = current.find((e) => cd(e).ga === "foot")!;
    expect(insertBand(api as never, fid, "y", before.lanes.length)).toBe(true);
    const after = gridOf(current, fid)!;
    expect(after.lanes.length).toBe(5);
    const foot1 = current.find((e) => cd(e).ga === "foot")!;
    expect(foot1.y).toBeCloseTo(foot0.y + 56);
    const area = current.find((e) => cd(e).ga === "area")!;
    expect(area.y + area.height).toBeCloseTo(foot1.y + foot1.height);
    for (const line of current.filter((e) => cd(e).ga === "line")) expect(line.y + line.height).toBeCloseTo(foot1.y + foot1.height);
    expect(current.filter((e) => !e.isDeleted && e.type === "text" && textOf(e) === "Aufgabe").length).toBe(1);
    // nichts zu korrigieren: Balken bleiben eingerastet
    expect(ganttSync(current, TODAY)).toEqual([]);
  });
});
