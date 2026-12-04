/**
 * Minimale Browser-Attrappen für Excalidraw in jsdom: Schriften und Textmessung.
 * Textbreite ≈ 0,55 × Schriftgröße je Zeichen – genug für Layout-Logik, nicht pixelgenau.
 */
if (typeof window !== "undefined") {
  class FakeFontFace {
    family: string;
    status = "loaded";
    constructor(family: string) {
      this.family = family;
    }
    load() {
      return Promise.resolve(this);
    }
  }
  const g = globalThis as Record<string, unknown>;
  g.FontFace ??= FakeFontFace;
  if (!("fonts" in document)) {
    const fonts = new Set<unknown>();
    Object.defineProperty(document, "fonts", {
      value: Object.assign(fonts, { ready: Promise.resolve(), check: () => true, load: () => Promise.resolve([]) }),
    });
  }
  let font = "20px sans-serif";
  const ctx = {
    get font() {
      return font;
    },
    set font(v: string) {
      font = v;
    },
    measureText: (text: string) => {
      const size = Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 20);
      return { width: text.length * size * 0.55, actualBoundingBoxAscent: size * 0.8, actualBoundingBoxDescent: size * 0.2 };
    },
  };
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
}
