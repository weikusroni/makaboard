import { newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";

type El = ExcalidrawElement;

export const isFrameLike = (el: El | null | undefined): boolean => !!el && (el.type === "frame" || el.type === "magicframe");

/**
 * Füllfarbe eines Rahmens. Sie liegt in `customData.fill`, nicht in `backgroundColor`: Excalidraw behandelt
 * gefüllte Formen als „von innen greifbar“ – ein gefüllter Rahmen würde jeden Klick in seine leere Fläche
 * schlucken und Elemente darunter unerreichbar machen. Ältere Boards mit `backgroundColor` werden weiter gelesen.
 */
export function frameFill(el: El | null | undefined): string | null {
  if (!el) return null;
  const cd = el.customData as { fill?: unknown } | undefined;
  if (cd && typeof cd.fill === "string" && cd.fill && cd.fill !== "transparent") return cd.fill;
  return el.backgroundColor && el.backgroundColor !== "transparent" ? el.backgroundColor : null;
}

/** Rahmenfarbe setzen („transparent“ = ohne); die Fläche bleibt für Klicks durchlässig. */
export function withFrameFill(el: El, color: string | null): El {
  const cd = { ...((el.customData as Record<string, unknown> | undefined) ?? {}) };
  if (color && color !== "transparent") cd.fill = color;
  else delete cd.fill;
  return newElementWith(el, { backgroundColor: "transparent", customData: cd });
}

/** Rahmen aus älteren Boards (Farbe in backgroundColor) umstellen. Liefert nur geänderte Elemente. */
export function migrateFrameFills(all: readonly El[]): El[] {
  const out: El[] = [];
  for (const el of all) {
    if (el.isDeleted || !isFrameLike(el) || !el.backgroundColor || el.backgroundColor === "transparent") continue;
    out.push(withFrameFill(el, frameFill(el)));
  }
  return out;
}
