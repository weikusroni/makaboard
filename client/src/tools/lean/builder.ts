import { convertToExcalidrawElements, FONT_FAMILY } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";

import { flowSkeletons, FLOW_SHAPES, type FlowKind } from "../flow";
import { randomId } from "../scene";

/**
 * Baukasten für Vorlagen (Lean-Werkzeuge, IT-Architektur): sammelt Baupläne von Feldern, Texten,
 * Linien, Bildern und Flussdiagramm-Formen. Gesperrt = Hintergrund der Vorlage.
 * `data` landet in customData (z. B. Raster-Kennzeichen g/ph, siehe grid.ts).
 */

export type El = ExcalidrawElement;
export type Skeleton = Parameters<typeof convertToExcalidrawElements>[0] extends readonly (infer T)[] | null | undefined ? T : never;
type Data = Record<string, unknown>;

export const INK = "#232427";
export const MUTED = "#6b6f76";
export const LINE = "#b9b6ab";
export const FIELD = "#ffffff";
export const HEAD = "#f3f0e6";
export const PROBLEM = "#ffe3e3";
export const CAUSE = "#fff3bf";
export const CARD = "#fff9db";
export const FONT = FONT_FAMILY.Nunito;
export const BOLD = 101; // Nunito fett (eigene Schriftvariante, siehe textstyle.ts)
export const ACCENT = "#d9480f";
export const ACCENT_SOFT = "#fff4e6";

export type LinkStyle = "branch" | "straight" | "curve" | "elbow";

/** Datei für ein Bild der Vorlage (SVG als data-URL, feste Id: mehrfach eingefügt = eine Datei). */
export interface TemplateFile {
  id: string;
  mimeType: "image/svg+xml";
  dataURL: string;
}

export class Builder {
  readonly skeletons: Skeleton[] = [];
  readonly locked = new Set<string>();
  readonly links: [string, string, LinkStyle, boolean][] = [];
  /** Gruppen (Flussdiagramm-Formen aus mehreren Teilen) */
  readonly groups = new Map<string, string>();
  readonly files = new Map<string, TemplateFile>();

  private add(s: Record<string, unknown>, locked: boolean, data?: Data): string {
    const id = randomId();
    const customData = data || s.customData ? { ...((s.customData as Data | undefined) ?? {}), ...(data ?? {}) } : undefined;
    this.skeletons.push({ id, roughness: 0, ...s, ...(customData ? { customData } : {}) } as Skeleton);
    if (locked) this.locked.add(id);
    return id;
  }

  /** Feld: Fläche mit Rand (gesperrt). */
  field(x: number, y: number, w: number, h: number, opts: { bg?: string; dashed?: boolean; stroke?: string; width?: number; round?: boolean; data?: Data } = {}) {
    return this.add(
      {
        type: "rectangle",
        x,
        y,
        width: w,
        height: h,
        strokeColor: opts.stroke ?? LINE,
        backgroundColor: opts.bg ?? FIELD,
        fillStyle: "solid",
        strokeWidth: opts.width ?? 1,
        strokeStyle: opts.dashed ? "dashed" : "solid",
        roundness: opts.round ? { type: 3 } : null,
      },
      true,
      opts.data,
    );
  }

  /** Gesperrtes Feld mit mittig gesetztem Text (z. B. Spaltenköpfe, Pfeilköpfe). */
  label(
    x: number,
    y: number,
    w: number,
    h: number,
    text: string,
    opts: { bg?: string; stroke?: string; color?: string; size?: number; bold?: boolean; round?: boolean; align?: "left" | "center"; data?: Data } = {},
  ) {
    return this.add(
      {
        type: "rectangle",
        x,
        y,
        width: w,
        height: h,
        strokeColor: opts.stroke ?? "transparent",
        backgroundColor: opts.bg ?? "transparent",
        fillStyle: "solid",
        strokeWidth: 1,
        roundness: opts.round ? { type: 3 } : null,
        label: { text, fontSize: opts.size ?? 16, fontFamily: opts.bold ? BOLD : FONT, strokeColor: opts.color ?? INK, textAlign: opts.align ?? "center" },
      },
      true,
      opts.data,
    );
  }

  /** Geschlossene Fläche aus Punkten (gesperrt), z. B. Chevrons. */
  poly(x: number, y: number, pts: [number, number][], opts: { bg?: string; stroke?: string; width?: number; data?: Data } = {}) {
    const all = [...pts, pts[0]!];
    const xs = all.map(([px]) => px);
    const ys = all.map(([, py]) => py);
    return this.add(
      {
        type: "line",
        x: x + pts[0]![0],
        y: y + pts[0]![1],
        // Maße aus den Punkten – sonst stimmen Auswahlrahmen, Export und Rahmen-Zugehörigkeit nicht
        width: Math.max(...xs) - Math.min(...xs),
        height: Math.max(...ys) - Math.min(...ys),
        points: all.map(([px, py]) => [px - pts[0]![0], py - pts[0]![1]]),
        strokeColor: opts.stroke ?? INK,
        backgroundColor: opts.bg ?? "transparent",
        fillStyle: "solid",
        strokeWidth: opts.width ?? 1,
        roundness: null,
      },
      true,
      opts.data,
    );
  }

  /** Waagerechte Linie (gesperrt), z. B. Schreiblinie oder Abschnittsstrich. */
  hline(x: number, y: number, w: number, opts: { color?: string; width?: number; dashed?: boolean; data?: Data } = {}) {
    return this.add(
      { type: "line", x, y, width: w, height: 0, points: [[0, 0], [w, 0]], strokeColor: opts.color ?? "#d6d3c9", strokeWidth: opts.width ?? 1, strokeStyle: opts.dashed ? "dashed" : "solid", roundness: null },
      true,
      opts.data,
    );
  }

  /** Senkrechte Linie (gesperrt), z. B. Spaltentrenner. */
  vline(x: number, y: number, h: number, opts: { color?: string; width?: number; dashed?: boolean; data?: Data } = {}) {
    return this.add(
      { type: "line", x, y, width: 0, height: h, points: [[0, 0], [0, h]], strokeColor: opts.color ?? "#d6d3c9", strokeWidth: opts.width ?? 1, strokeStyle: opts.dashed ? "dashed" : "solid", roundness: null },
      true,
      opts.data,
    );
  }

  /** Text; gesperrt = Überschrift/Hilfe, sonst zum Ausfüllen. */
  text(
    x: number,
    y: number,
    value: string,
    opts: { size?: number; color?: string; locked?: boolean; bold?: boolean; wrap?: number; align?: "left" | "center" | "right"; data?: Data } = {},
  ) {
    return this.add(
      {
        type: "text",
        x,
        y,
        text: value,
        fontSize: opts.size ?? 16,
        fontFamily: opts.bold ? BOLD : FONT,
        strokeColor: opts.color ?? INK,
        textAlign: opts.align ?? "left",
        // feste Breite: längere Einträge brechen um, statt unter das Nachbarfeld zu laufen
        ...(opts.wrap ? { customData: { wrapW: opts.wrap } } : {}),
      },
      opts.locked ?? true,
      opts.data,
    );
  }

  /** Senkrechter Text (von unten nach oben zu lesen), mittig um cx/cy – z. B. in schmalen Streifen. */
  vtext(cx: number, cy: number, value: string, opts: { size?: number; color?: string; bold?: boolean } = {}) {
    return this.add(
      { type: "text", x: cx, y: cy, text: value, fontSize: opts.size ?? 16, fontFamily: opts.bold ? BOLD : FONT, strokeColor: opts.color ?? INK, textAlign: "center" },
      true,
      { rot: [cx, cy, -Math.PI / 2] },
    );
  }

  /** Feld mit Überschrift und Hilfstext; gibt die Oberkante des freien Bereichs zurück. */
  section(x: number, y: number, w: number, h: number, title: string, hint?: string, opts: { bg?: string; size?: number } = {}) {
    this.field(x, y, w, h, { bg: opts.bg });
    this.text(x + 20, y + 16, title, { size: opts.size ?? 22 });
    let top = y + 16 + (opts.size ?? 22) * 1.35 + 6;
    if (hint) {
      this.text(x + 20, top, hint, { size: 14, color: MUTED });
      top += hint.split("\n").length * 14 * 1.35 + 10;
    }
    return top;
  }

  /** Kästchen mit Text (frei: verschieben, verbinden, lostippen). */
  box(x: number, y: number, w: number, h: number, label: string, bg = FIELD, size = 16, data?: Data) {
    return this.add(
      {
        type: "rectangle",
        x,
        y,
        width: w,
        height: h,
        strokeColor: INK,
        backgroundColor: bg,
        fillStyle: "solid",
        strokeWidth: 2,
        roundness: { type: 3 },
        label: { text: label, fontSize: size, fontFamily: FONT, strokeColor: INK },
      },
      false,
      data,
    );
  }

  /** Post-it (frei, wie aus dem Post-it-Menü). */
  postit(x: number, y: number, w: number, h: number, color: string, text: string, size = 20) {
    return this.add(
      {
        type: "rectangle",
        x,
        y,
        width: w,
        height: h,
        backgroundColor: color,
        fillStyle: "solid",
        strokeColor: "transparent",
        strokeWidth: 1,
        roundness: null,
        customData: { tb: "postit" },
        label: { text, fontSize: size, fontFamily: FONT_FAMILY.Excalifont, strokeColor: INK, textAlign: "center", verticalAlign: "middle" },
      },
      false,
    );
  }

  line(x: number, y: number, dx: number, dy: number, width = 2, opts: { color?: string; dashed?: boolean; opacity?: number; data?: Data } = {}) {
    return this.add(
      {
        type: "line",
        x,
        y,
        width: Math.abs(dx),
        height: Math.abs(dy),
        points: [[0, 0], [dx, dy]],
        strokeColor: opts.color ?? INK,
        strokeWidth: width,
        strokeStyle: opts.dashed ? "dashed" : "solid",
        roundness: null,
        ...(opts.opacity !== undefined ? { opacity: opts.opacity } : {}),
      },
      true,
      opts.data,
    );
  }

  /** Freie Form ohne Beschriftung (z. B. Balken und Meilensteine im Zeitplan): verschieben, Länge ändern, beschriften. */
  shape(type: "rectangle" | "diamond", x: number, y: number, w: number, h: number, opts: { bg: string; stroke: string; width?: number; data?: Data }) {
    return this.add(
      {
        type,
        x,
        y,
        width: w,
        height: h,
        strokeColor: opts.stroke,
        backgroundColor: opts.bg,
        fillStyle: "solid",
        strokeWidth: opts.width ?? 1,
        roundness: { type: 3 },
      },
      false,
      opts.data,
    );
  }

  /** Gesperrter Pfeil entlang von Punkten (relativ zu x/y). */
  arrow(x: number, y: number, pts: [number, number][], opts: { color?: string; width?: number; head?: "triangle" | "arrow"; start?: "triangle" | "arrow" | null; data?: Data } = {}) {
    const xs = pts.map(([px]) => px);
    const ys = pts.map(([, py]) => py);
    return this.add(
      {
        type: "arrow",
        x,
        y,
        width: Math.max(...xs) - Math.min(...xs),
        height: Math.max(...ys) - Math.min(...ys),
        points: pts,
        strokeColor: opts.color ?? INK,
        strokeWidth: opts.width ?? 3,
        roundness: null,
        startArrowhead: opts.start ?? null,
        endArrowhead: opts.head ?? "triangle",
      },
      true,
      opts.data,
    );
  }

  /** Bild (gesperrt), z. B. ein Symbol – svg wird als Datei mit fester Id abgelegt. */
  image(x: number, y: number, w: number, h: number, fileId: string, svg: string, data?: Data) {
    if (!this.files.has(fileId)) this.files.set(fileId, { id: fileId, mimeType: "image/svg+xml", dataURL: `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}` });
    return this.add({ type: "image", x, y, width: w, height: h, fileId, status: "saved", scale: [1, 1] }, true, data);
  }

  /** Flussdiagramm-Form (frei beweglich, wie aus dem Formen-Menü). Gibt die Id des Textfelds zurück. */
  /** Flussdiagramm-Form mit Beschriftung (in Vorlagen mit Nunito statt Handschrift: font 6, size) */
  flow(kind: FlowKind, x: number, y: number, text: string, opts: { w?: number; h?: number; fill?: string; font?: number; size?: number } = {}) {
    const def = FLOW_SHAPES[kind];
    const parts = flowSkeletons(kind, x, y, { w: opts.w ?? def.w, h: opts.h ?? def.h, fill: opts.fill, text, fontFamily: opts.font, fontSize: opts.size });
    const group = def.native ? null : randomId();
    let labelId = "";
    for (const part of parts) {
      const id = this.add(part as unknown as Record<string, unknown>, false);
      if (group) this.groups.set(id, group);
      const role = ((part as { customData?: { part?: string } }).customData ?? {}).part;
      if (def.native || role === "label") labelId = id;
    }
    return labelId;
  }

  link(from: string, to: string, style: LinkStyle = "branch", head?: boolean) {
    this.links.push([from, to, style, head ?? style !== "branch"]);
  }
}

/* ---------- gemeinsame Teile der Vorlagen ---------- */

export interface Layout {
  name: string;
  width: number;
  height: number;
  /** Raster: Spalten bzw. Bahnen lassen sich einfügen/entfernen (siehe grid.ts) */
  grid?: { cols?: boolean; lanes?: boolean };
  /** Zusätzliche Angaben am Rahmen (customData), z. B. die Zeitachse eines Zeitplans */
  meta?: Record<string, unknown>;
  build: (b: Builder, x: number, y: number) => El[];
}

/**
 * Kopfzeile mit Titel und Eintragsfeldern. Mit `width` wird das letzte Feld bis zum Rand gezogen.
 */
export function header(b: Builder, x: number, y: number, title: string, fields: [string, number, string][], h = 110, width?: number) {
  const titleW = 560;
  b.field(x, y, titleW, h, { bg: HEAD });
  b.text(x + 24, y + 26, title, { size: 34 });
  let fx = x + titleW;
  fields.forEach(([label, fw0, placeholder], i) => {
    const last = i === fields.length - 1;
    const fw = last && width ? x + width - fx : fw0;
    b.field(fx, y, fw, h, { bg: HEAD });
    b.text(fx + 16, y + 14, label, { size: 14, color: MUTED });
    b.text(fx + 16, y + 48, placeholder, { size: 20, locked: false, wrap: fw - 32 });
    fx += fw;
  });
}
