import { convertToExcalidrawElements, exportToSvg, getCommonBounds } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { boardFontsReady } from "./fonts";
import { frameFill } from "./frames";
import { imageFrameMat, imageFrameOf } from "./imageframe";

/**
 * Drucken und PDF: ein Bereich des Boards als echte Vektorgrafik (Text bleibt Text, beliebig zoombar)
 * über den Druckdialog des Browsers – auf eine Seite eingepasst oder als Poster über mehrere Seiten.
 * „Als PDF speichern“ im Druckdialog ergibt die PDF-Datei; ein Drucker oder Plotter druckt direkt.
 */

export type Paper = "A4" | "A3" | "A2" | "A1" | "A0" | "B2" | "B1";
export const PAPERS: Record<Paper, [number, number]> = {
  A4: [210, 297],
  A3: [297, 420],
  A2: [420, 594],
  A1: [594, 841],
  A0: [841, 1189],
  B2: [500, 707],
  B1: [707, 1000],
};
export type Orientation = "auto" | "portrait" | "landscape";

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PrintOptions {
  paper: Paper;
  orientation: Orientation;
  /** 1 = alles auf eine Seite; mehr = Poster mit so vielen Seiten nebeneinander */
  cols: number;
}

/** Rand, Kopfzeile und Klebekante in Millimetern */
export const MARGIN = 10;
export const HEADER = 7;
export const OVERLAP = 10;
export const MAX_COLS = 8;
export const MAX_PAGES = 64;

export interface Tile {
  r: number;
  c: number;
  /** Ausschnitt des Boards (Szenen-Einheiten), der den Inhaltsbereich dieser Seite füllt */
  box: Box;
}

export interface Layout {
  pageW: number;
  pageH: number;
  landscape: boolean;
  cols: number;
  rows: number;
  /** Millimeter pro Board-Einheit */
  scale: number;
  /** Inhaltsbereich einer Seite in mm */
  contentW: number;
  contentH: number;
  tiles: Tile[];
  /** mehr Seiten nötig als erlaubt – Plan ist auf MAX_PAGES gekürzt */
  capped: boolean;
}

function planFor(region: Box, cols: number, pageW: number, pageH: number): Omit<Layout, "landscape"> {
  const contentW = pageW - 2 * MARGIN;
  const contentH = pageH - 2 * MARGIN - HEADER;
  const w = Math.max(region.w, 1);
  const h = Math.max(region.h, 1);
  if (cols <= 1) {
    const scale = Math.min(contentW / w, contentH / h);
    const bw = contentW / scale;
    const bh = contentH / scale;
    const box = { x: region.x - (bw - w) / 2, y: region.y - (bh - h) / 2, w: bw, h: bh };
    return { pageW, pageH, cols: 1, rows: 1, scale, contentW, contentH, tiles: [{ r: 0, c: 0, box }], capped: false };
  }
  const totalW = cols * contentW - (cols - 1) * OVERLAP;
  const scale = totalW / w;
  const totalH = h * scale;
  const rows = totalH <= contentH ? 1 : Math.ceil((totalH - OVERLAP) / (contentH - OVERLAP));
  const tiles: Tile[] = [];
  let capped = false;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      if (tiles.length >= MAX_PAGES) {
        capped = true;
        break;
      }
      tiles.push({
        r,
        c,
        box: { x: region.x + (c * (contentW - OVERLAP)) / scale, y: region.y + (r * (contentH - OVERLAP)) / scale, w: contentW / scale, h: contentH / scale },
      });
    }
  }
  return { pageW, pageH, cols, rows, scale, contentW, contentH, tiles, capped };
}

/**
 * Seitenplan: Papier, Ausrichtung (automatisch = größerer Maßstab, bei Gleichstand weniger Seiten)
 * und Aufteilung. Rein rechnerisch, ohne Board – deshalb einzeln testbar.
 */
export function planPrint(region: Box, opts: PrintOptions): Layout {
  const [short, long] = PAPERS[opts.paper];
  const cols = Math.max(1, Math.min(MAX_COLS, Math.round(opts.cols)));
  const portrait = { ...planFor(region, cols, short, long), landscape: false };
  const landscape = { ...planFor(region, cols, long, short), landscape: true };
  if (opts.orientation === "portrait") return portrait;
  if (opts.orientation === "landscape") return landscape;
  const pages = (l: Layout) => l.tiles.length;
  if (Math.abs(portrait.scale - landscape.scale) / Math.max(portrait.scale, landscape.scale) < 0.01) return pages(landscape) <= pages(portrait) ? landscape : portrait;
  return landscape.scale > portrait.scale ? landscape : portrait;
}

/** Schriftgröße auf Papier in Punkt (1 pt = 0,3528 mm). */
export const toPt = (sceneSize: number, scale: number) => (sceneSize * scale * 72) / 25.4;

type El = ExcalidrawElement;

const boundsOf = (el: El): Box => {
  const [x1, y1, x2, y2] = getCommonBounds([el]);
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
};
const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/** Bereich um Elemente mit etwas Luft (Ganzes Board, Auswahl). */
export function regionOf(elements: readonly El[], pad = 24): Box | null {
  const live = elements.filter((el) => !el.isDeleted);
  if (!live.length) return null;
  const [x1, y1, x2, y2] = getCommonBounds(live);
  return { x: x1 - pad, y: y1 - pad, w: x2 - x1 + 2 * pad, h: y2 - y1 + 2 * pad };
}

/** Sichtbarer Ausschnitt in Board-Koordinaten. */
export function viewRegion(api: ExcalidrawImperativeAPI): Box {
  const s = api.getAppState();
  const z = s.zoom.value;
  return { x: -s.scrollX, y: -s.scrollY, w: s.width / z, h: s.height / z };
}

/** Elemente, die einen Bereich berühren – samt Rahmen ihrer Kinder (für das Beschneiden am Rahmen). */
export function elementsIn(all: readonly El[], box: Box): El[] {
  const live = all.filter((el) => !el.isDeleted);
  const hit = new Set(live.filter((el) => overlaps(boundsOf(el), box)).map((el) => el.id));
  for (const el of live) if (hit.has(el.id) && el.frameId) hit.add(el.frameId);
  return live.filter((el) => hit.has(el.id));
}

const SVG_NS = "http://www.w3.org/2000/svg";
const isPostit = (el: El) => (el.customData as { tb?: string } | undefined)?.tb === "postit";

/**
 * Vektor-SVG genau eines Bereichs. Excalidraw exportiert immer den Umriss aller übergebenen Elemente;
 * zwei unsichtbare Punkte an bekannten Ecken legen deshalb den Ursprung fest, danach schneidet die
 * viewBox den Bereich aus. Ohne eingebettete Schriften – beim Drucken sind sie im Dokument geladen.
 * Ergänzt, was MakaBoard sonst auf das Papier darunter malt: Rahmenfarben und den Rand der Post-its.
 */
export async function exportRegionSvg(api: ExcalidrawImperativeAPI, box: Box, inside: readonly El[]): Promise<SVGSVGElement> {
  const ext = regionOf(inside, 0);
  const ux1 = Math.floor(Math.min(box.x, ext?.x ?? box.x) - 200);
  const uy1 = Math.floor(Math.min(box.y, ext?.y ?? box.y) - 200);
  const ux2 = Math.ceil(Math.max(box.x + box.w, ext ? ext.x + ext.w : box.x + box.w) + 200);
  const uy2 = Math.ceil(Math.max(box.y + box.h, ext ? ext.y + ext.h : box.y + box.h) + 200);
  const markers = convertToExcalidrawElements([
    { type: "rectangle", x: ux1, y: uy1, width: 1, height: 1, strokeColor: "transparent", backgroundColor: "transparent", roughness: 0 },
    { type: "rectangle", x: ux2 - 1, y: uy2 - 1, width: 1, height: 1, strokeColor: "transparent", backgroundColor: "transparent", roughness: 0 },
  ]);
  const svg = await exportToSvg({
    elements: [...markers, ...inside] as never,
    appState: { ...api.getAppState(), exportBackground: false, exportWithDarkMode: false, exportEmbedScene: false, viewBackgroundColor: "#ffffff" },
    files: api.getFiles(),
    exportPadding: 0,
    skipInliningFonts: true,
  });
  svg.setAttribute("viewBox", `${box.x - ux1} ${box.y - uy1} ${box.w} ${box.h}`);
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");

  // Fehlende Schriften (z. B. die alte „Helvetica“) nicht als Serifenschrift drucken
  for (const t of svg.querySelectorAll("text")) {
    const ff = t.getAttribute("font-family") ?? "";
    if (/\b(sans-serif|serif|monospace|cursive)\b/.test(ff)) continue;
    const first = ff.split(",")[0]!.trim();
    const extra = first === "Helvetica" ? "Liberation Sans, Arial, sans-serif" : first === "Cascadia" ? "Consolas, monospace" : "sans-serif";
    t.setAttribute("font-family", ff ? `${ff}, ${extra}` : extra);
  }

  // Unterlage: Rahmenfarben und ein feiner Rand um Post-its (weiße Post-its verschwinden sonst auf weißem Papier)
  const under = document.createElementNS(SVG_NS, "g");
  under.setAttribute("class", "mb-print-under");
  for (const el of inside) {
    if (el.type === "frame" && frameFill(el)) {
      const r = document.createElementNS(SVG_NS, "rect");
      r.setAttribute("x", String(el.x - ux1));
      r.setAttribute("y", String(el.y - uy1));
      r.setAttribute("width", String(el.width));
      r.setAttribute("height", String(el.height));
      r.setAttribute("fill", frameFill(el)!);
      under.appendChild(r);
    } else if (isPostit(el)) {
      const r = document.createElementNS(SVG_NS, "rect");
      r.setAttribute("x", String(el.x - ux1 - 1));
      r.setAttribute("y", String(el.y - uy1 - 1));
      r.setAttribute("width", String(el.width + 2));
      r.setAttribute("height", String(el.height + 2));
      r.setAttribute("fill", "#cfcdc4");
      if (el.angle) r.setAttribute("transform", `rotate(${(el.angle * 180) / Math.PI} ${el.x - ux1 + el.width / 2} ${el.y - uy1 + el.height / 2})`);
      under.appendChild(r);
    } else if (imageFrameOf(el) === "line" || imageFrameOf(el) === "mat" || imageFrameOf(el) === "polaroid") {
      // Bildrahmen: Linie bzw. weißer Rand (Schatten werden wie bei Post-its nicht gedruckt)
      const [mt, mr, mb, ml] = imageFrameMat(imageFrameOf(el), el.width, el.height);
      const line = imageFrameOf(el) === "line";
      const r = document.createElementNS(SVG_NS, "rect");
      r.setAttribute("x", String(el.x - ux1 - ml - (line ? 0.5 : 0)));
      r.setAttribute("y", String(el.y - uy1 - mt - (line ? 0.5 : 0)));
      r.setAttribute("width", String(el.width + ml + mr + (line ? 1 : 0)));
      r.setAttribute("height", String(el.height + mt + mb + (line ? 1 : 0)));
      r.setAttribute("fill", line ? "none" : "#ffffff");
      r.setAttribute("stroke", line ? "#8d8f94" : "#d4d4d4");
      r.setAttribute("stroke-width", "1");
      if (el.angle) r.setAttribute("transform", `rotate(${(el.angle * 180) / Math.PI} ${el.x - ux1 + el.width / 2} ${el.y - uy1 + el.height / 2})`);
      if (line) svg.appendChild(r);
      else under.appendChild(r);
    }
  }
  const first = [...svg.children].find((c) => !["metadata", "defs", "style"].includes(c.tagName.toLowerCase()));
  svg.insertBefore(under, first ?? null);
  return svg;
}

export interface PrintMeta {
  boardName: string;
  regionLabel: string;
  now?: Date;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

/** Druckseiten bauen (eine Section je Seite, Größe in mm). */
export async function buildPages(api: ExcalidrawImperativeAPI, layout: Layout, meta: PrintMeta): Promise<HTMLElement[]> {
  const all = api.getSceneElements();
  const now = meta.now ?? new Date();
  const stamp = now.toLocaleString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const total = layout.tiles.length;
  const pages: HTMLElement[] = [];
  for (const [i, t] of layout.tiles.entries()) {
    const page = document.createElement("section");
    page.className = "mb-page";
    page.style.width = `${layout.pageW}mm`;
    page.style.height = `${layout.pageH}mm`;
    const where = total > 1 ? ` · Zeile ${t.r + 1}, Spalte ${t.c + 1}` : "";
    page.innerHTML =
      `<header class="mb-page-head" style="left:${MARGIN}mm;right:${MARGIN}mm;top:${MARGIN - 2}mm">` +
      `<span>${esc(meta.boardName)} · ${esc(meta.regionLabel)}</span>` +
      `<span>Stand ${esc(stamp)} · Seite ${i + 1}/${total}${where} · MakaBoard</span></header>`;
    const content = document.createElement("div");
    content.className = "mb-page-content";
    content.style.left = `${MARGIN}mm`;
    content.style.top = `${MARGIN + HEADER}mm`;
    content.style.width = `${layout.contentW}mm`;
    content.style.height = `${layout.contentH}mm`;
    const svg = await exportRegionSvg(api, t.box, elementsIn(all, t.box));
    svg.setAttribute("width", `${layout.contentW}mm`);
    svg.setAttribute("height", `${layout.contentH}mm`);
    content.appendChild(svg);
    // Klebekante: ab dieser Linie überlappt die nächste Seite
    if (total > 1 && t.c < layout.cols - 1) content.insertAdjacentHTML("beforeend", `<i class="mb-glue v" style="left:${layout.contentW - OVERLAP}mm"></i>`);
    if (total > 1 && t.r < layout.rows - 1) content.insertAdjacentHTML("beforeend", `<i class="mb-glue h" style="top:${layout.contentH - OVERLAP}mm"></i>`);
    page.appendChild(content);
    pages.push(page);
  }
  return pages;
}

/** Schriften und Bilder der Seiten laden, bevor der Druckdialog sie rendert. */
async function settle(root: HTMLElement) {
  await boardFontsReady();
  const loads: Promise<unknown>[] = [];
  const seen = new Set<string>();
  for (const t of root.querySelectorAll("text")) {
    const family = (t.getAttribute("font-family") ?? "").split(",")[0]!.trim().replace(/["']/g, "");
    const key = `${family}|${t.textContent?.slice(0, 40)}`;
    if (!family || seen.has(key)) continue;
    seen.add(key);
    loads.push(document.fonts.load(`16px "${family}"`, t.textContent || "A").catch(() => undefined));
  }
  for (const img of root.querySelectorAll("image")) {
    const href = img.getAttribute("href") || img.getAttributeNS("http://www.w3.org/1999/xlink", "href");
    if (!href) continue;
    const pre = new Image();
    pre.src = href;
    loads.push(pre.decode().catch(() => undefined));
  }
  await Promise.all(loads);
  await document.fonts.ready;
}

let cleanupLast: (() => void) | null = null;

/** Seiten in den Druckdialog geben. Danach wird alles wieder entfernt. */
export async function printPages(pages: HTMLElement[], layout: Layout): Promise<void> {
  cleanupLast?.();
  const root = document.createElement("div");
  root.className = "mb-print-root";
  for (const p of pages) root.appendChild(p);
  const style = document.createElement("style");
  style.id = "mb-print-page";
  style.textContent = `@page { size: ${layout.pageW}mm ${layout.pageH}mm; margin: 0; }`;
  document.head.appendChild(style);
  document.body.appendChild(root);
  await settle(root);
  const cleanup = () => {
    root.remove();
    style.remove();
    window.removeEventListener("afterprint", cleanup);
    if (cleanupLast === cleanup) cleanupLast = null;
  };
  cleanupLast = cleanup;
  const w = window as unknown as { __mbPrintKeep?: boolean; __mbPrintCleanup?: () => void };
  if (w.__mbPrintKeep) {
    // Endetest: Seiten stehen lassen, um daraus eine echte PDF zu erzeugen
    w.__mbPrintCleanup = cleanup;
    window.print();
    return;
  }
  window.addEventListener("afterprint", cleanup);
  window.print();
}
