import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";

/** Ein Treffer der Board-Suche: worauf gesprungen wird und was in der Liste steht. */
export interface SearchHit {
  /** Element, das angesprungen und ausgewählt wird (bei Text in einer Form: die Form). */
  targetId: string;
  kind: "Post-it" | "Tabelle" | "Rahmen" | "Datei" | "Link" | "Form" | "Text";
  /** Textausschnitt rund um den Treffer */
  snippet: string;
}

/** Groß/klein egal, ß = ss, Zeilenumbrüche wie Leerzeichen: „massnahme“ findet „Maßnahme“. */
export function normalize(s: string): string {
  return s.toLocaleLowerCase("de-DE").replace(/ß/g, "ss").replace(/\s+/g, " ");
}

const SNIPPET = 60;

function snippetAround(text: string, at: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= SNIPPET) return flat;
  const start = Math.max(0, Math.min(at - 20, flat.length - SNIPPET));
  return `${start > 0 ? "…" : ""}${flat.slice(start, start + SNIPPET).trim()}${start + SNIPPET < flat.length ? "…" : ""}`;
}

type Data = { tb?: string; name?: string; title?: string; url?: string };

function kindOf(el: ExcalidrawElement | undefined): SearchHit["kind"] {
  const tb = (el?.customData as Data | undefined)?.tb;
  if (tb === "postit") return "Post-it";
  if (tb === "table") return "Tabelle";
  if (el?.type === "frame") return "Rahmen";
  if (el && el.type !== "text") return "Form";
  return "Text";
}

/**
 * Durchsucht Texte, Rahmen-Namen, Datei- und Link-Karten. Reihenfolge: von oben nach unten, links nach rechts
 * (so liest man ein Board). Eine Form mit mehreren Treffern erscheint nur einmal.
 */
export function searchScene(elements: readonly ExcalidrawElement[], query: string, limit = 50): SearchHit[] {
  const q = normalize(query.trim());
  if (q.length < 2) return [];
  const byId = new Map(elements.map((e) => [e.id, e]));
  const found = new Map<string, { hit: SearchHit; el: ExcalidrawElement }>();
  const add = (target: ExcalidrawElement, kind: SearchHit["kind"], text: string) => {
    if (found.has(target.id)) return;
    const at = normalize(text).indexOf(q);
    if (at < 0) return;
    found.set(target.id, { hit: { targetId: target.id, kind, snippet: snippetAround(text, at) }, el: target });
  };

  for (const el of elements) {
    if (el.isDeleted) continue;
    if (typeof (el.customData as { stampOf?: unknown } | undefined)?.stampOf === "string") continue; // Vermerk am Post-it
    const data = el.customData as Data | undefined;
    if (el.type === "text") {
      const container = el.containerId ? byId.get(el.containerId) : undefined;
      const target = container && !container.isDeleted ? container : el;
      add(target, kindOf(target), el.originalText || el.text);
    } else if (el.type === "frame" || el.type === "magicframe") {
      if (el.name) add(el, "Rahmen", el.name);
    } else if (data?.tb === "file" && typeof data.name === "string") {
      add(el, "Datei", data.name);
    } else if (data?.tb === "link") {
      add(el, "Link", [data.title, data.url].filter(Boolean).join(" – "));
    }
  }

  return [...found.values()]
    .sort((a, b) => a.el.y - b.el.y || a.el.x - b.el.x)
    .slice(0, limit)
    .map((f) => f.hit);
}
