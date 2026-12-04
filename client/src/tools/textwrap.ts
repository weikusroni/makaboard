/**
 * Texte für Vorlagen von Hand umbrechen: Excalidraw bricht Text mit fester Breite erst beim Bearbeiten um.
 * Vorlagen und Raster (grid.ts) brauchen den Umbruch schon beim Bauen bzw. wenn eine Spalte wegfällt.
 */

/** Schriftnummer (Excalidraw) → CSS-Schriftname zum Messen: 6 = Nunito, 101 = Nunito fett (eigene Schrift) */
const FONT_CSS: Record<number, string> = { 6: "Nunito", 101: "MbNunitoB" };
let measureCtx: CanvasRenderingContext2D | null | undefined;

/** Text so umbrechen, dass keine Zeile breiter als maxW ist (Wörter werden nicht getrennt). */
export function wrapToWidth(text: string, size: number, family: number, maxW: number): string {
  if (measureCtx === undefined) measureCtx = typeof document !== "undefined" ? document.createElement("canvas").getContext("2d") : null;
  const ctx = measureCtx;
  if (!ctx) return text;
  ctx.font = `${size}px ${FONT_CSS[family] ?? "Nunito"}`;
  const fits = (s: string) => ctx.measureText(s).width <= maxW;
  return text
    .split("\n")
    .map((para) => {
      const words = para.split(" ");
      const lines: string[] = [];
      let line = "";
      for (const word of words) {
        const next = line ? `${line} ${word}` : word;
        if (fits(next) || !line) line = next;
        else {
          lines.push(line);
          line = word;
        }
      }
      lines.push(line);
      return lines.join("\n");
    })
    .join("\n");
}

/** Umbrochener Text und Höhe eines Textelements bei neuer Breite. */
export function rewrap(t: { text: string; originalText?: string; fontSize: number; fontFamily: number; lineHeight?: number }, width: number): { text: string; height: number } {
  const text = wrapToWidth(t.originalText ?? t.text, t.fontSize, t.fontFamily, width);
  return { text, height: text.split("\n").length * t.fontSize * (t.lineHeight || 1.25) };
}
