// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { stampIdFor, syncStamps } from "../../client/src/tools/stamp";
import { canRound, clampOpacity, opacitySnapshot, roundnessFor, styleState, styleTargets, withOpacity, withRoundness } from "../../client/src/tools/style";

type El = Parameters<typeof withOpacity>[0][number];
const base = { angle: 0, isDeleted: false, locked: false, groupIds: [], frameId: null, boundElements: null, version: 1, versionNonce: 1, updated: 1, opacity: 100, roundness: null };
const el = (id: string, type: string, o: Record<string, unknown> = {}) => ({ ...base, id, type, x: 0, y: 0, width: 100, height: 100, ...o }) as unknown as El;

function scene() {
  return [
    el("r", "rectangle", { boundElements: [{ type: "text", id: "r-t" }] }),
    el("r-t", "text", { containerId: "r", text: "x", originalText: "x" }),
    el("d", "diamond"),
    el("e", "ellipse"),
    el("p", "rectangle", { customData: { tb: "postit", stamp: "05.12.26 · MW" }, boundElements: [{ type: "text", id: "p-t" }] }),
    el("p-t", "text", { containerId: "p", text: "y", originalText: "y" }),
    el(stampIdFor("p"), "text", { locked: true, customData: { stampOf: "p" }, text: "05.12.26 · MW" }),
    el("f", "frame"),
    el("flow", "rectangle", { customData: { tb: "flow", kind: "process" } }),
    el("cell", "rectangle", { customData: { tb: "table" } }),
    el("tpl", "rectangle", { locked: true }),
  ];
}
const by = (all: El[], id: string) => all.find((e) => e.id === id)!;

describe("Stil: Deckkraft", () => {
  it("auf 0–100 begrenzt und gerundet", () => {
    expect(clampOpacity(-5)).toBe(0);
    expect(clampOpacity(42.6)).toBe(43);
    expect(clampOpacity(250)).toBe(100);
    expect(clampOpacity(Number.NaN)).toBe(100);
  });

  it("Beschriftung und Post-it-Vermerk gehen mit, Rahmen nicht", () => {
    const t = styleTargets(scene(), ["r", "p", "f"]);
    expect([...t].sort()).toEqual(["p", "p-stamp", "p-t", "r", "r-t"].sort());
  });

  it("Mehrfachauswahl bekommt einen Wert, unveränderte Elemente bleiben dieselben Objekte", () => {
    const all = scene();
    const out = withOpacity(all, ["r", "d", "f"], 40)!;
    expect(by(out, "r").opacity).toBe(40);
    expect(by(out, "r-t").opacity).toBe(40);
    expect(by(out, "d").opacity).toBe(40);
    expect(by(out, "f").opacity).toBe(100);
    expect(by(out, "e")).toBe(by(all, "e"));
    expect(withOpacity(out, ["r", "d"], 40)).toBeNull();
  });

  it("Stand vor dem Ziehen umfasst Beschriftung und Vermerk (für einen Rückgängig-Schritt)", () => {
    const snap = opacitySnapshot(withOpacity(scene(), ["p"], 70)!, ["p", "f"]);
    expect([...snap.entries()].sort()).toEqual([["p", 70], ["p-stamp", 70], ["p-t", 70]]);
  });

  it("Zustand: gemeinsamer Wert oder gemischt (null); nur Rahmen = nichts einzustellen", () => {
    const out = withOpacity(scene(), ["r"], 30)!;
    expect(styleState(out, ["r"]).opacity).toBe(30);
    expect(styleState(out, ["r", "d"]).opacity).toBeNull();
    expect(styleState(out, ["f"]).any).toBe(false);
  });

  it("Vermerk folgt der Deckkraft seines Post-its (auch nach Abgleich)", () => {
    const all = scene().map((e) => (e.id === "p" ? ({ ...e, opacity: 25 } as El) : e));
    const synced = syncStamps(all)!;
    expect(by(synced, stampIdFor("p")).opacity).toBe(25);
  });
});

describe("Stil: Kanten", () => {
  it("nur Rechteck, Raute und Post-it – keine Flussdiagramm-, Tabellen- oder gesperrten Vorlagenteile", () => {
    const all = scene();
    expect(["r", "d", "p"].every((id) => canRound(by(all, id)))).toBe(true);
    expect(["e", "f", "flow", "cell", "tpl", "r-t"].some((id) => canRound(by(all, id)))).toBe(false);
  });

  it("Excalidraw-Werte: Rechteck feste Rundung (3), Raute anteilig (2), eckig = null", () => {
    const all = scene();
    expect(roundnessFor(by(all, "r"), true)).toEqual({ type: 3 });
    expect(roundnessFor(by(all, "d"), true)).toEqual({ type: 2 });
    expect(roundnessFor(by(all, "r"), false)).toBeNull();
  });

  it("umschalten wirkt nur auf unterstützte Formen; Umschalter fehlt, wo nichts passt", () => {
    const all = scene();
    const out = withRoundness(all, ["r", "d", "p", "e", "flow"], true)!;
    expect(by(out, "r").roundness).toEqual({ type: 3 });
    expect(by(out, "d").roundness).toEqual({ type: 2 });
    expect(by(out, "p").roundness).toEqual({ type: 3 });
    expect(by(out, "e").roundness).toBeNull();
    expect(by(out, "flow").roundness).toBeNull();
    expect(styleState(out, ["r", "d"]).round).toBe(true);
    expect(styleState(all, ["e", "flow"]).roundable).toBe(false);
    const back = withRoundness(out, ["r"], false)!;
    expect(by(back, "r").roundness).toBeNull();
    expect(styleState(back, ["r", "d"]).round).toBeNull();
    expect(withRoundness(back, ["r"], false)).toBeNull();
  });
});
