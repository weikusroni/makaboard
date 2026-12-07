// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { buildLean, LEAN_ITEMS, leanSync, newLeanMemory } from "../../client/src/tools/lean";

type El = ReturnType<typeof buildLean>["elements"][number];
type Data = { tpl?: string; off?: [number, number]; removed?: string[] };
const data = (el: El) => (el.customData ?? {}) as Data;

/** Ergebnis eines Abgleichs in die Szene übernehmen (wie updateScene). */
function apply(scene: El[], changed: El[]): El[] {
  const byId = new Map(changed.map((e) => [e.id, e]));
  return scene.map((e) => byId.get(e.id) ?? e);
}
const edit = (scene: El[], id: string, p: Partial<El>) => scene.map((e) => (e.id === id ? ({ ...e, ...p } as El) : e));

/** Wie Excalidraws Strg+D: Rahmen samt Inhalt mit neuen Ids, versetzt – customData bleibt (tpl zeigt aufs Original). */
function duplicateFrame(scene: El[], frameId: string, dx: number, dy: number): El[] {
  const k = (id: string) => `${id}-k`;
  return scene
    .filter((e) => !e.isDeleted && (e.id === frameId || e.frameId === frameId))
    .map((e) => {
      const t = e as El & { containerId?: string | null };
      return {
        ...e,
        id: k(e.id),
        x: e.x + dx,
        y: e.y + dy,
        frameId: e.frameId ? k(e.frameId) : null,
        groupIds: e.groupIds.map(k),
        boundElements: e.boundElements ? e.boundElements.map((b) => ({ ...b, id: k(b.id) })) : null,
        ...(t.containerId ? { containerId: k(t.containerId) } : {}),
      } as El;
    });
}

function setup() {
  const { elements, frameId } = buildLean("kata", 0, 0);
  const mem = newLeanMemory();
  const scene = apply(elements, leanSync(elements, mem).elements);
  const frame = scene.find((e) => e.id === frameId)!;
  const locked = scene.filter((e) => e.locked && data(e).tpl === frameId && Array.isArray(data(e).off));
  return { scene, mem, frame, locked };
}

describe("Lean-Vorlagen", () => {
  it("jede Vorlage baut einen Rahmen mit gesperrten Feldern", () => {
    for (const { kind } of LEAN_ITEMS) {
      const { elements, frameId } = buildLean(kind, 0, 0);
      expect(elements.length, kind).toBeGreaterThan(3);
      if (!frameId) continue; // Einzelwerkzeuge (N5W, Ishikawa) kommen ohne Rahmen
      expect(elements.find((e) => e.id === frameId)?.type, kind).toBe("frame");
      expect(elements.some((e) => e.locked && data(e).tpl === frameId), kind).toBe(true);
    }
  });

  it("gesperrte Teile folgen dem verschobenen Rahmen", () => {
    const { scene, mem, frame, locked } = setup();
    expect(locked.length).toBeGreaterThan(0);
    const moved = edit(scene, frame.id, { x: frame.x + 300, y: frame.y - 120 });
    const after = apply(moved, leanSync(moved, mem).elements);
    for (const part of locked) {
      const now = after.find((e) => e.id === part.id)!;
      expect(now.x).toBeCloseTo(part.x + 300);
      expect(now.y).toBeCloseTo(part.y - 120);
    }
  });

  it("Rahmen löschen nimmt die Vorlagenteile mit, Rückgängig holt sie zurück", () => {
    const { scene, mem, frame, locked } = setup();
    const gone = edit(scene, frame.id, { isDeleted: true });
    const afterDelete = apply(gone, leanSync(gone, mem).elements);
    for (const p of locked) expect(afterDelete.find((e) => e.id === p.id)!.isDeleted).toBe(true);
    const back = edit(afterDelete, frame.id, { isDeleted: false });
    const afterUndo = apply(back, leanSync(back, mem).elements);
    for (const p of locked) expect(afterUndo.find((e) => e.id === p.id)!.isDeleted).toBe(false);
  });

  it("einzeln gelöschtes Feld bleibt beim Wiederherstellen weg", () => {
    const { scene, mem, frame, locked } = setup();
    const victim = locked[0]!;
    let s = edit(scene, victim.id, { isDeleted: true });
    s = apply(s, leanSync(s, mem).elements);
    s = edit(s, frame.id, { isDeleted: true });
    s = apply(s, leanSync(s, mem).elements);
    s = edit(s, frame.id, { isDeleted: false });
    s = apply(s, leanSync(s, mem).elements);
    expect(s.find((e) => e.id === victim.id)!.isDeleted).toBe(true);
    expect(s.find((e) => e.id === locked[1]!.id)!.isDeleted).toBe(false);
  });

  it("Rahmen größer ziehen lässt die Felder mitwachsen", () => {
    const { scene, mem, frame, locked } = setup();
    const field = locked.find((e) => e.type === "rectangle")!;
    const bigger = edit(scene, frame.id, { width: frame.width * 1.5, height: frame.height * 1.5 });
    const res = leanSync(bigger, mem, new Set([frame.id]));
    expect(res.scaled).toBe(true);
    const after = apply(bigger, res.elements);
    expect(after.find((e) => e.id === field.id)!.width).toBeCloseTo(field.width * 1.5, 0);
  });

  it("ohne Ziehen (z. B. Größe von einem Kollegen) wird nicht doppelt skaliert", () => {
    const { scene, mem, frame } = setup();
    const bigger = edit(scene, frame.id, { width: frame.width * 1.5 });
    expect(leanSync(bigger, mem).scaled).toBe(false);
  });
});

describe("Lean-Rahmen: Inhalte, Kästchen, Tabellen", () => {
  function pls() {
    const { elements, frameId } = buildLean("pls-n5w", 0, 0);
    const mem = newLeanMemory();
    let scene = apply(elements, leanSync(elements, mem).elements);
    scene = apply(scene, leanSync(scene, mem).elements);
    return { scene, mem, frame: scene.find((e) => e.id === frameId)!, fid: frameId! };
  }
  const cellsOf = (scene: El[], fid: string) => scene.filter((e) => e.type === "rectangle" && !e.isDeleted && (e.customData as { tb?: string; tpl?: string })?.tb === "table" && (e.customData as { tpl?: string }).tpl === fid);
  const right = (els: El[]) => Math.max(...els.map((e) => e.x + e.width));
  const bottom = (els: El[]) => Math.max(...els.map((e) => e.y + e.height));

  it("ein Post-it, das ganz im Rahmen liegt, wird dem Rahmen zugeordnet", () => {
    const { scene, mem, frame } = pls();
    const note = { ...scene.find((e) => e.type === "rectangle" && !e.locked)!, id: "postit-1", x: frame.x + 300, y: frame.y + 600, width: 120, height: 120, frameId: null, groupIds: [], boundElements: null, customData: { tb: "postit" }, locked: false } as El;
    const outside = { ...note, id: "postit-2", x: frame.x + frame.width - 40 } as El;
    const s = [...scene, note, outside];
    const after = apply(s, leanSync(s, mem).elements);
    expect(after.find((e) => e.id === "postit-1")!.frameId).toBe(frame.id);
    expect(after.find((e) => e.id === "postit-2")!.frameId).toBeNull();
  });

  it("nicht während Ziehen oder Tippen zuordnen", () => {
    const { scene, mem, frame } = pls();
    const note = { ...scene.find((e) => e.type === "rectangle" && !e.locked)!, id: "postit-3", x: frame.x + 300, y: frame.y + 600, frameId: null, groupIds: [], boundElements: null, locked: false } as El;
    const s = [...scene, note];
    expect(leanSync(s, mem, new Set(), { busy: true }).elements.some((e) => e.id === "postit-3")).toBe(false);
  });

  it("Post-it im Rahmen wandert beim Vergrößern mit (bleibt nicht stehen)", () => {
    const { scene, mem, frame } = pls();
    const note = { ...scene.find((e) => e.type === "rectangle" && !e.locked)!, id: "postit-4", x: frame.x + 1500, y: frame.y + 600, width: 120, height: 120, frameId: null, groupIds: [], boundElements: null, customData: { tb: "postit" }, locked: false } as El;
    let s = apply([...scene, note], leanSync([...scene, note], mem).elements);
    s = edit(s, frame.id, { width: frame.width * 1.5 });
    s = apply(s, leanSync(s, mem, new Set([frame.id])).elements);
    const moved = s.find((e) => e.id === "postit-4")!;
    expect(moved.x + moved.width / 2).toBeCloseTo(frame.x + (1500 + 60) * 1.5, 0);
    expect(moved.width).toBe(120);
  });

  it("Kästchen der Vorlage (5×Warum) wachsen mit dem Rahmen, ihr Text bleibt im Kästchen", () => {
    const { scene, mem, frame, fid } = pls();
    const box = scene.find((e) => e.type === "rectangle" && !e.locked && (e.customData as { tpl?: string }).tpl === fid && !(e.customData as { tb?: string }).tb?.startsWith("table") && e.boundElements?.some((b) => b.type === "text"))!;
    let s = edit(scene, frame.id, { width: frame.width * 1.5, height: frame.height * 1.2 });
    s = apply(s, leanSync(s, mem, new Set([frame.id])).elements);
    const grown = s.find((e) => e.id === box.id)!;
    expect(grown.width).toBeCloseTo(box.width * 1.5, 0);
    const label = s.find((e) => e.id === grown.boundElements!.find((b) => b.type === "text")!.id)!;
    expect(label.x).toBeGreaterThanOrEqual(grown.x);
    expect(label.x + label.width).toBeLessThanOrEqual(grown.x + grown.width + 0.5);
  });

  it("Maßnahmen-Tabelle füllt ihr Feld auch nach dem Breiterziehen", () => {
    const { scene, mem, frame, fid } = pls();
    const before = cellsOf(scene, fid);
    const slot = (before[0]!.customData as { slot: number[] }).slot;
    let s = edit(scene, frame.id, { width: frame.width * 1.4 });
    s = apply(s, leanSync(s, mem, new Set([frame.id])).elements);
    const f = s.find((e) => e.id === fid)!;
    const after = cellsOf(s, fid);
    expect(right(after)).toBeCloseTo(f.x + (slot[0]! + slot[2]!) * f.width, 0);
    expect(bottom(after)).toBeLessThanOrEqual(f.y + (slot[1]! + slot[3]!) * f.height + 1);
  });

  it("zusätzliche Zeile: Tabelle bleibt im Feld (Zeilen werden etwas niedriger)", () => {
    const { scene, mem, frame, fid } = pls();
    const cells = cellsOf(scene, fid);
    const slot = (cells[0]!.customData as { slot: number[] }).slot;
    const last = Math.max(...cells.map((c) => (c.customData as { r: number }).r));
    // neue Zeile wie durch „+“: Zellen der letzten Zeile kopieren, eine Zeile tiefer
    const extra = cells
      .filter((c) => (c.customData as { r: number }).r === last)
      .map((c, i) => ({ ...c, id: `new-${i}`, y: c.y + c.height, boundElements: null, customData: { ...(c.customData as object), r: last + 1 } }) as El);
    let s = [...scene, ...extra];
    s = apply(s, leanSync(s, mem).elements);
    const after = cellsOf(s, fid);
    expect(after.length).toBe(cells.length + extra.length);
    expect(bottom(after)).toBeLessThanOrEqual(frame.y + (slot[1]! + slot[3]!) * frame.height + 1);
  });

  it("Kopie eines Vorlagen-Rahmens (Strg+D) behält ihre Teile – das Original bleibt unverändert", () => {
    const { elements, frameId } = buildLean("sipoc", 0, 0);
    const mem = newLeanMemory();
    const scene = apply(elements, leanSync(elements, mem).elements);
    const copies = duplicateFrame(scene, frameId!, 60, 40);
    const next = [...scene, ...copies];
    const after = apply(next, leanSync(next, mem).elements);
    const copyId = `${frameId}-k`;
    for (const c of copies) {
      if (c.id === copyId) continue;
      const now = after.find((e) => e.id === c.id)!;
      expect(data(now).tpl, c.type).toBe(copyId);
      expect(now.frameId).toBe(copyId);
      expect([now.x, now.y]).toEqual([c.x, c.y]);
    }
    for (const e of scene) expect(after.find((x) => x.id === e.id)).toEqual(e);
    expect(leanSync(after, mem).elements).toEqual([]);
  });

  it("Abgleich ist stabil: zweiter Durchlauf ändert nichts", () => {
    const { scene, mem, frame } = pls();
    let s = edit(scene, frame.id, { width: frame.width * 1.3, height: frame.height * 0.9 });
    s = apply(s, leanSync(s, mem, new Set([frame.id])).elements);
    s = apply(s, leanSync(s, mem).elements);
    expect(leanSync(s, mem).elements).toHaveLength(0);
  });
});

describe("Lean-Vorlagen: Bauplan", () => {
  const bounds = (e: El) => {
    const pts = (e as { points?: [number, number][] }).points;
    if (!pts && e.angle) {
      const cx = e.x + e.width / 2;
      const cy = e.y + e.height / 2;
      const c = Math.abs(Math.cos(e.angle));
      const s = Math.abs(Math.sin(e.angle));
      const hw = (e.width * c + e.height * s) / 2;
      const hh = (e.width * s + e.height * c) / 2;
      return [cx - hw, cy - hh, cx + hw, cy + hh];
    }
    if (!pts) return [e.x, e.y, e.x + e.width, e.y + e.height];
    const xs = pts.map(([px]) => e.x + px);
    const ys = pts.map(([, py]) => e.y + py);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  };
  it.each(LEAN_ITEMS.filter((i) => !["n5w", "ishikawa"].includes(i.kind)).map((i) => i.kind))("%s: alles liegt im Rahmen, Linienmaße stimmen", (kind) => {
    const { elements, frameId } = buildLean(kind, 100, 50);
    const f = elements.find((e) => e.id === frameId)!;
    for (const e of elements) {
      if (e.id === frameId) continue;
      const [x0, y0, x1, y1] = bounds(e);
      expect([x0 >= f.x - 1, y0 >= f.y - 1, x1 <= f.x + f.width + 1, y1 <= f.y + f.height + 1], `${e.type} ${(e as { text?: string }).text ?? ""}`).toEqual([true, true, true, true]);
      if ((e as { points?: unknown }).points) {
        expect(Math.abs(e.width - (x1 - x0)), `${kind} ${e.type} Breite`).toBeLessThan(2);
        expect(Math.abs(e.height - (y1 - y0)), `${kind} ${e.type} Höhe`).toBeLessThan(2);
      }
    }
  });
});
