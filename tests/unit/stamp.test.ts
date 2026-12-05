// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { shortcutFor } from "../../client/src/tools/actions";
import { cleanKuerzel, initialsOf, isStamp, stampIdFor, stampPlacement, stampText, STAMP_INSET, syncStamps } from "../../client/src/tools/stamp";

type El = Parameters<typeof syncStamps>[0][number];
const base = { angle: 0, isDeleted: false, locked: false, groupIds: [], frameId: null, boundElements: null, version: 1, versionNonce: 1, updated: 1 };
const postit = (id: string, x: number, y: number, stamp?: string, o: Record<string, unknown> = {}) =>
  ({ ...base, id, type: "rectangle", x, y, width: 200, height: 200, customData: stamp ? { tb: "postit", stamp } : { tb: "postit" }, boundElements: [{ type: "text", id: `${id}-t` }], ...o }) as unknown as El;
const label = (id: string, x: number, y: number) => ({ ...base, id: `${id}-t`, type: "text", x: x + 50, y: y + 90, width: 100, height: 20, containerId: id, text: "x", originalText: "x" }) as unknown as El;

describe("Vermerk: Text", () => {
  it("Kürzel aus Name oder E-Mail, bereinigt", () => {
    expect(initialsOf("Markus Weber")).toBe("MW");
    expect(initialsOf("anna.schmidt@firma.de")).toBe("AS");
    expect(initialsOf("otto")).toBe("OT");
    expect(initialsOf("  ")).toBe("");
    expect(cleanKuerzel("m.w-x9z")).toBe("MWX9");
  });

  it("Datum (Ortszeit, TT.MM.JJ) und Kürzel – nur was eingeschaltet ist", () => {
    const d = new Date(2026, 11, 5, 23, 30);
    expect(stampText({ date: true, initials: true, kuerzel: "" }, "Markus Weber", d)).toBe("05.12.26 · MW");
    expect(stampText({ date: false, initials: true, kuerzel: "mwe" }, "Markus Weber", d)).toBe("MWE");
    expect(stampText({ date: true, initials: false, kuerzel: "MW" }, "x", d)).toBe("05.12.26");
    expect(stampText({ date: false, initials: false, kuerzel: "MW" }, "Markus", d)).toBeNull();
  });
});

describe("Vermerk: folgt seinem Post-it", () => {
  const scene = () => {
    const p = postit("p", 0, 0, "05.12.26 · MW");
    return [p, label("p", 0, 0)];
  };

  it("Kopie eines Post-its mit Vermerk bekommt einen eigenen (feste Id), gesperrt, rechts unten", () => {
    const out = syncStamps(scene())!;
    const s = out.find(isStamp)!;
    expect(s.id).toBe(stampIdFor("p"));
    expect(s.locked).toBe(true);
    expect((s as unknown as { text: string }).text).toBe("05.12.26 · MW");
    expect(s.x + s.width).toBeCloseTo(200 - STAMP_INSET, 5);
    expect(s.y + s.height).toBeCloseTo(200 - STAMP_INSET, 5);
    expect(out.map((e) => e.id)).toEqual(["p", "p-t", "p-stamp"]);
    expect(syncStamps(out)).toBeNull(); // nichts mehr zu tun
  });

  it("ohne Vermerk am Post-it entsteht nichts (anonyme Post-its bleiben anonym)", () => {
    expect(syncStamps([postit("q", 0, 0), label("q", 0, 0)])).toBeNull();
  });

  it("wandert mit, wird mit gelöscht und zurückgeholt, bleibt gesperrt", () => {
    let all = syncStamps(scene())!;
    all = all.map((e) => (e.id === "p" ? ({ ...e, x: 300, y: 40 } as El) : e));
    all = syncStamps(all)!;
    const s = () => all.find(isStamp)!;
    expect(s().x + s().width).toBeCloseTo(500 - STAMP_INSET, 5);
    all = all.map((e) => (e.id === "p" ? ({ ...e, isDeleted: true } as El) : e.id === "p-stamp" ? ({ ...e, locked: false } as El) : e));
    all = syncStamps(all)!;
    expect(s().isDeleted).toBe(true);
    all = all.map((e) => (e.id === "p" ? ({ ...e, isDeleted: false } as El) : e));
    all = syncStamps(all)!;
    expect(s().isDeleted).toBe(false);
    expect(s().locked).toBe(true);
  });

  it("liegt nach „Ganz nach vorne“ wieder direkt über seinem Post-it", () => {
    const all = syncStamps(scene())!;
    const other = { ...base, id: "o", type: "rectangle", x: 0, y: 0, width: 50, height: 50 } as unknown as El;
    // Post-it samt Beschriftung ganz nach vorne, Vermerk bleibt zurück
    const moved = [all[2]!, other, all[0]!, all[1]!];
    expect(syncStamps(moved)!.map((e) => e.id)).toEqual(["o", "p", "p-t", "p-stamp"]);
  });

  it("dreht mit und übernimmt den Rahmen", () => {
    const p = postit("r", 0, 0, "MW", { angle: Math.PI / 2, frameId: "F" });
    const out = syncStamps([p, label("r", 0, 0)])!;
    const s = out.find(isStamp)!;
    expect(s.angle).toBeCloseTo(Math.PI / 2, 6);
    expect(s.frameId).toBe("F");
    const at = stampPlacement(p, s.width, s.height);
    // um 90° gedreht: Ecke rechts unten liegt jetzt links unten
    expect(at.x + s.width / 2).toBeLessThan(100);
    expect(at.y + s.height / 2).toBeGreaterThan(100);
  });
});

describe("Excalidraw-Aktionen per Kürzel", () => {
  it("ganz nach vorne/hinten mit Umschalt (Mac zusätzlich Alt), eine Ebene ohne", () => {
    expect(shortcutFor("toFront", false)).toMatchObject({ code: "BracketRight", ctrlKey: true, shiftKey: true });
    expect(shortcutFor("forward", false)).toMatchObject({ code: "BracketRight", ctrlKey: true });
    expect(shortcutFor("forward", false).shiftKey).toBeFalsy();
    expect(shortcutFor("toBack", true)).toMatchObject({ code: "BracketLeft", metaKey: true, altKey: true, shiftKey: true });
    expect(shortcutFor("duplicate", false)).toMatchObject({ key: "d", ctrlKey: true });
    expect(shortcutFor("delete", false)).toEqual({ key: "Delete", code: "Delete" });
  });
});
