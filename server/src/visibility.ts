/**
 * Verborgene Rahmen (Präsentation): Leser und Gäste bekommen Rahmen mit `customData.hidden` samt Inhalt gar nicht
 * erst zugeschickt – nicht nur ausgeblendet, sonst stünde alles im Browser-Speicher. Reine Funktionen.
 */

export interface VisibleElement {
  id: string;
  type: string;
  isDeleted?: boolean;
  [key: string]: unknown;
}

const dataOf = (el: VisibleElement) => (el["customData"] && typeof el["customData"] === "object" ? (el["customData"] as Record<string, unknown>) : {});

export const isHiddenFrame = (el: VisibleElement) => el.type === "frame" && !el.isDeleted && dataOf(el)["hidden"] === true;

const bindingOf = (b: unknown): string | null =>
  b && typeof b === "object" && typeof (b as Record<string, unknown>)["elementId"] === "string" ? ((b as Record<string, unknown>)["elementId"] as string) : null;

/** Ids, die nur die Moderation sieht: verborgene Rahmen, ihr Inhalt, Texte darin und Pfeile, die daran hängen. */
export function hiddenIds(elements: Iterable<VisibleElement>): Set<string> {
  const all = [...elements];
  const out = new Set(all.filter(isHiddenFrame).map((el) => el.id));
  if (!out.size) return out;
  const frames = new Set(out);
  for (const el of all) if (typeof el["frameId"] === "string" && frames.has(el["frameId"])) out.add(el.id);
  const addTexts = () => {
    for (const el of all) if (typeof el["containerId"] === "string" && out.has(el["containerId"])) out.add(el.id);
  };
  addTexts();
  for (const el of all) {
    if (el.type !== "arrow") continue;
    const s = bindingOf(el["startBinding"]);
    const e = bindingOf(el["endBinding"]);
    if ((s && out.has(s)) || (e && out.has(e))) out.add(el.id);
  }
  // Beschriftungen von Pfeilen, die gerade dazugekommen sind
  addTexts();
  return out;
}

/** Bild-Dateien, die sichtbare Elemente brauchen. */
export function usedFileIds(elements: Iterable<VisibleElement>, hidden: ReadonlySet<string>): Set<string> {
  const out = new Set<string>();
  for (const el of elements) {
    if (el.isDeleted || el.type !== "image" || hidden.has(el.id)) continue;
    if (typeof el["fileId"] === "string") out.add(el["fileId"]);
  }
  return out;
}

/**
 * Was Leser/Gäste nach einer Änderung bekommen: sichtbare geänderte Elemente plus neu eingeblendete,
 * und welche Ids sie entfernen sollen (gerade verborgen oder in einen verborgenen Rahmen geschoben).
 */
export function viewerDelta(
  accepted: readonly VisibleElement[],
  before: ReadonlySet<string>,
  after: ReadonlySet<string>,
  lookup: (id: string) => VisibleElement | undefined,
): { send: VisibleElement[]; drop: string[] } {
  const sent = new Set<string>();
  const send: VisibleElement[] = [];
  for (const el of accepted) {
    if (after.has(el.id) || sent.has(el.id)) continue;
    sent.add(el.id);
    send.push(el);
  }
  for (const id of before) {
    if (after.has(id) || sent.has(id)) continue;
    const el = lookup(id);
    if (!el) continue;
    sent.add(id);
    send.push(el);
  }
  const drop = new Set<string>();
  for (const id of after) if (!before.has(id)) drop.add(id);
  for (const el of accepted) if (after.has(el.id)) drop.add(el.id);
  return { send, drop: [...drop] };
}
