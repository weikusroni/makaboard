// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { frameFill, migrateFrameFills, withFrameFill } from "../../client/src/tools/frames";

type El = Parameters<typeof frameFill>[0] & object;
const base = { angle: 0, isDeleted: false, locked: false, groupIds: [], frameId: null, boundElements: null, version: 1, versionNonce: 1, updated: 1, opacity: 100, roundness: null, x: 0, y: 0, width: 400, height: 300 };
const el = (id: string, type: string, o: Record<string, unknown> = {}) => ({ ...base, id, type, backgroundColor: "transparent", ...o }) as unknown as El;

describe("Rahmenfarbe", () => {
  it("liegt in customData und lässt die Fläche für Klicks durchlässig", () => {
    const f = withFrameFill(el("f", "frame", { customData: { tb: "lean" } }), "#fff9db");
    expect(f.backgroundColor).toBe("transparent");
    expect(f.customData).toEqual({ tb: "lean", fill: "#fff9db" });
    expect(frameFill(f)).toBe("#fff9db");
    expect(f.version).toBeGreaterThan(1);
  });

  it("„Ohne“ entfernt die Farbe", () => {
    const f = withFrameFill(el("f", "frame", { customData: { fill: "#ebfbee" } }), "transparent");
    expect(frameFill(f)).toBeNull();
    expect(f.customData).toEqual({});
  });

  it("liest ältere Boards (Farbe in backgroundColor) weiter", () => {
    expect(frameFill(el("f", "frame", { backgroundColor: "#e7f5ff" }))).toBe("#e7f5ff");
    expect(frameFill(el("f", "frame"))).toBeNull();
  });

  it("stellt nur gefüllte Rahmen um – andere Formen und gelöschte Rahmen bleiben", () => {
    const all = [
      el("old", "frame", { backgroundColor: "#f1f3f5" }),
      el("new", "frame", { customData: { fill: "#fff0f6" } }),
      el("rect", "rectangle", { backgroundColor: "#ffffff" }),
      el("gone", "frame", { backgroundColor: "#ffffff", isDeleted: true }),
    ];
    const out = migrateFrameFills(all);
    expect(out.map((e) => e.id)).toEqual(["old"]);
    expect(out[0]!.backgroundColor).toBe("transparent");
    expect(frameFill(out[0])).toBe("#f1f3f5");
    expect(migrateFrameFills(out)).toEqual([]);
  });
});
