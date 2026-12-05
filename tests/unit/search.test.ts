import { describe, expect, it } from "vitest";

import { librarySchema } from "../../server/src/api";
import { searchScene } from "../../client/src/tools/search";

type El = Parameters<typeof searchScene>[0][number];
const el = (o: Record<string, unknown>) => ({ isDeleted: false, x: 0, y: 0, customData: undefined, ...o }) as unknown as El;

describe("Board-Suche", () => {
  const scene = [
    el({ id: "p1", type: "rectangle", y: 100, customData: { tb: "postit" } }),
    el({ id: "t1", type: "text", y: 100, containerId: "p1", text: "Maßnahme\nprüfen", originalText: "Maßnahme prüfen" }),
    el({ id: "t2", type: "text", y: 10, text: "Massnahmen-Plan", originalText: "Massnahmen-Plan" }),
    el({ id: "f1", type: "frame", y: 500, name: "Problemlösungs-Story" }),
    el({ id: "d1", type: "rectangle", y: 300, customData: { tb: "file", name: "Prüfbericht.pdf", attachmentId: "a" } }),
    el({ id: "gone", type: "text", y: 0, text: "Maßnahme alt", originalText: "Maßnahme alt", isDeleted: true }),
  ];

  it("findet ß/ss und Groß-/Kleinschreibung, springt auf den Container, sortiert von oben", () => {
    const hits = searchScene(scene, "MASSNAHME");
    expect(hits.map((h) => h.targetId)).toEqual(["t2", "p1"]);
    expect(hits[1]!.kind).toBe("Post-it");
  });

  it("findet Rahmen-Namen und Dateinamen, ignoriert Gelöschtes und zu kurze Begriffe", () => {
    expect(searchScene(scene, "story").map((h) => h.kind)).toEqual(["Rahmen"]);
    expect(searchScene(scene, "prüf").map((h) => h.targetId)).toEqual(["p1", "d1"]);
    expect(searchScene(scene, "alt")).toEqual([]);
    expect(searchScene(scene, "m")).toEqual([]);
  });

  it("kürzt lange Texte auf einen Ausschnitt um den Treffer", () => {
    const long = "a ".repeat(80) + "Ziel " + "b ".repeat(80);
    const [hit] = searchScene([el({ id: "x", type: "text", text: long, originalText: long })], "ziel");
    expect(hit!.snippet.length).toBeLessThanOrEqual(62);
    expect(hit!.snippet).toContain("Ziel");
  });
});

describe("Bibliothek: Prüfung der gespeicherten Daten", () => {
  const item = { id: "i1", status: "unpublished", created: 1, elements: [{ id: "e", type: "rectangle" }] };
  it("nimmt gültige Bausteine an", () => {
    expect(librarySchema.safeParse({ libraryItems: [item] }).success).toBe(true);
  });
  it("lehnt leere oder falsch geformte Bausteine und zu viele ab", () => {
    expect(librarySchema.safeParse({ libraryItems: [{ ...item, elements: [] }] }).success).toBe(false);
    expect(librarySchema.safeParse({ libraryItems: [{ ...item, status: "x" }] }).success).toBe(false);
    expect(librarySchema.safeParse({ libraryItems: "x" }).success).toBe(false);
    expect(librarySchema.safeParse({ libraryItems: Array.from({ length: 501 }, (_, i) => ({ ...item, id: `i${i}` })) }).success).toBe(false);
  });
});
