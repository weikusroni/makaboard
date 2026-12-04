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
