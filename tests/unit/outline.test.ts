import { describe, expect, it } from "vitest";

import { boardOutline, type OutlineElement } from "../../server/src/outline";

const el = (id: string, type: string, o: Record<string, unknown> = {}): OutlineElement => ({ id, type, x: 0, y: 0, width: 100, height: 60, isDeleted: false, ...o });

const scene = (): OutlineElement[] => [
  el("F", "frame", { name: "Problemlösungsstory", x: 0, y: 0, customData: { tb: "lean", kind: "pls" } }),
  el("p1", "rectangle", { frameId: "F", x: 20, y: 200, backgroundColor: "#fff3a0", customData: { tb: "postit" } }),
  el("p1t", "text", { frameId: "F", containerId: "p1", text: "Rüstwagen fehlt", originalText: "Rüstwagen fehlt" }),
  el("p2", "rectangle", { frameId: "F", x: 20, y: 40, backgroundColor: "#ffc9c9", customData: { tb: "postit" } }),
  el("p2t", "text", { frameId: "F", containerId: "p2", text: "Stillstand Linie 3", originalText: "Stillstand Linie 3" }),
  el("a", "arrow", { frameId: "F", startBinding: { elementId: "p2" }, endBinding: { elementId: "p1" } }),
  el("t", "text", { x: 900, y: 0, text: "Notiz am Rand", originalText: "Notiz am Rand" }),
  el("d", "diamond", { x: 900, y: 100 }),
  el("dt", "text", { containerId: "d", text: "OK?", originalText: "OK?" }),
  el("gone", "rectangle", { isDeleted: true, customData: { tb: "postit" } }),
  el("stamp", "text", { x: 30, y: 30, text: "05.12.26 · MW", customData: { stampOf: "p2" } }),
];

describe("Board als Text", () => {
  it("gliedert nach Rahmen in Leserichtung, mit Post-it-Farben und Verbindungen", () => {
    const { markdown, items } = boardOutline(scene(), { boardName: "Workshop" });
    expect(markdown).toContain("# Board „Workshop“");
    expect(markdown).toContain("## Rahmen „Problemlösungsstory“ (Lean-Vorlage: pls)");
    // oben vor unten
    expect(markdown.indexOf("Stillstand Linie 3")).toBeLessThan(markdown.indexOf("Rüstwagen fehlt"));
    expect(markdown).toContain("- Post-it (rot): „Stillstand Linie 3“");
    expect(markdown).toContain("„Stillstand Linie 3“ → „Rüstwagen fehlt“");
    expect(markdown).toContain("## Außerhalb von Rahmen");
    expect(markdown).toContain("- Text: „Notiz am Rand“");
    expect(markdown).toContain("- Raute: „OK?“");
    expect(markdown).not.toContain("05.12.26");
    expect(items).toBe(5);
  });

  it("beschränkt sich auf die Auswahl – ein Rahmen bringt seinen Inhalt mit", () => {
    const { markdown } = boardOutline(scene(), { only: new Set(["F"]) });
    expect(markdown).toContain("Rüstwagen fehlt");
    expect(markdown).not.toContain("Notiz am Rand");
    const single = boardOutline(scene(), { only: new Set(["d"]) }).markdown;
    expect(single).toContain("OK?");
    expect(single).not.toContain("Rüstwagen");
  });

  it("leeres Board ergibt nur die Überschrift", () => {
    expect(boardOutline([]).markdown).toBe("# Board");
  });
});
