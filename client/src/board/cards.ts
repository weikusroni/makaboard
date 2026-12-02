import { badgeText, KIND_META, type FileKind, type LinkKind } from "./kinds";

/**
 * Karten für Dateien und Links werden als SVG-Bild erzeugt: liegen wie jedes andere Element auf dem Board,
 * sind gestochen scharf beim Zoomen und erscheinen auch im PNG-/SVG-Export.
 * Schrift: Systemschrift – SVG-Bilder können keine Webfonts laden.
 */
const FONT = "'Segoe UI', 'Helvetica Neue', Arial, system-ui, sans-serif";
const INK = "#232427";
const MUTED = "#6d6c67";
const HAIRLINE = "rgba(35,36,39,0.13)";
export const CARD_RADIUS = 14;

export type Preview =
  | { type: "page"; dataUrl: string; width: number; height: number; pages?: number }
  | { type: "doc"; lines: { text: string; heading?: boolean }[]; mono?: boolean }
  | { type: "sheet"; rows: string[][]; sheetName?: string }
  | { type: "slide"; title: string; bullets: string[]; slides?: number };

export interface CardImage {
  svg: string;
  width: number;
  height: number;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

let measureCtx: CanvasRenderingContext2D | null = null;
function textWidth(text: string, size: number, weight = 400): number {
  if (!measureCtx) measureCtx = document.createElement("canvas").getContext("2d");
  if (!measureCtx) return text.length * size * 0.56;
  measureCtx.font = `${weight} ${size}px ${FONT}`;
  return measureCtx.measureText(text).width;
}

function ellipsize(text: string, size: number, weight: number, maxWidth: number): string {
  if (textWidth(text, size, weight) <= maxWidth) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (textWidth(`${text.slice(0, mid).trimEnd()}…`, size, weight) <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return `${text.slice(0, lo).trimEnd()}…`;
}

/** Text in Zeilen umbrechen; die letzte erlaubte Zeile wird bei Bedarf mit … gekürzt. */
export function wrapText(text: string, size: number, weight: number, maxWidth: number, maxLines: number): string[] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return [];
  // Wörter, die allein nicht passen (z. B. lange Dateinamen), in Stücke teilen
  const tokens: string[] = [];
  for (const word of clean.split(" ")) {
    let rest = word;
    while (rest) {
      let n = rest.length;
      while (n > 1 && textWidth(rest.slice(0, n), size, weight) > maxWidth) n--;
      tokens.push(rest.slice(0, n));
      rest = rest.slice(n);
    }
  }
  const lines: string[] = [];
  let current = "";
  let i = 0;
  for (; i < tokens.length; i++) {
    const candidate = current ? `${current} ${tokens[i]}` : tokens[i]!;
    if (textWidth(candidate, size, weight) <= maxWidth) {
      current = candidate;
      continue;
    }
    lines.push(current);
    current = tokens[i]!;
    if (lines.length === maxLines) break;
  }
  if (lines.length < maxLines) {
    lines.push(current);
    return lines;
  }
  lines[maxLines - 1] = ellipsize([lines[maxLines - 1], ...tokens.slice(i)].join(" "), size, weight, maxWidth);
  return lines;
}

const txt = (x: number, y: number, size: number, weight: number, fill: string, content: string, extra = "") =>
  `<text x="${x}" y="${y}" font-family="${FONT}" font-size="${size}" font-weight="${weight}" fill="${fill}"${extra}>${esc(content)}</text>`;

/** Dokument-Symbol mit Eselsohr und Kürzel (z. B. PDF, XLSX). Grundgröße 32 × 40. */
function docIcon(x: number, y: number, scale: number, color: string, label: string): string {
  const fontSize = label.length > 3 ? 7.4 : 8.6;
  return `<g transform="translate(${x} ${y}) scale(${scale})">
    <path d="M0 4.5A4.5 4.5 0 0 1 4.5 0H21l11 11v24.5a4.5 4.5 0 0 1-4.5 4.5h-23A4.5 4.5 0 0 1 0 35.5z" fill="${color}"/>
    <path d="M21 0v6.5a4.5 4.5 0 0 0 4.5 4.5H32z" fill="#ffffff" fill-opacity="0.42"/>
    <text x="16" y="31.5" text-anchor="middle" font-family="${FONT}" font-size="${fontSize}" font-weight="700" letter-spacing="0.3" fill="#ffffff">${esc(label)}</text>
  </g>`;
}

const playGlyph = (cx: number, cy: number, r: number, color: string) =>
  `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${color}"/><path d="M${cx - r * 0.3} ${cy - r * 0.42}v${r * 0.84}l${r * 0.72}-${r * 0.42}z" fill="#fff"/>`;

const globeGlyph = (cx: number, cy: number, r: number, color: string) =>
  `<g fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round">
    <circle cx="${cx}" cy="${cy}" r="${r}"/>
    <ellipse cx="${cx}" cy="${cy}" rx="${r * 0.45}" ry="${r}"/>
    <path d="M${cx - r} ${cy}h${2 * r}M${cx - r * 0.86} ${cy - r * 0.5}h${1.72 * r}M${cx - r * 0.86} ${cy + r * 0.5}h${1.72 * r}"/>
  </g>`;

const linkGlyph = (x: number, y: number, color: string) =>
  `<g transform="translate(${x} ${y})" fill="none" stroke="${color}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
    <path d="M5.2 6.8a2.6 2.6 0 0 0 3.7 0l2-2a2.6 2.6 0 0 0-3.7-3.7l-.6.6"/>
    <path d="M6.8 5.2a2.6 2.6 0 0 0-3.7 0l-2 2a2.6 2.6 0 0 0 3.7 3.7l.6-.6"/>
  </g>`;

function frame(width: number, height: number, inner: string, defs = ""): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>${defs}</defs>
  <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="${CARD_RADIUS}" fill="#ffffff" stroke="${HAIRLINE}"/>
  ${inner}
</svg>`;
}

const PAGE_SHADOW = `<filter id="ps" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="1.2" stdDeviation="1.6" flood-color="#2a2410" flood-opacity="0.2"/></filter>`;

/** Vorschau-Bereich: Papierfläche mit der ersten Seite / Tabelle / Folie. */
function previewArea(p: Preview, x: number, y: number, w: number, h: number, kind: FileKind): { svg: string; defs: string } {
  const clip = `<clipPath id="pc"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="9"/></clipPath>`;
  const bg = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="9" fill="#f1f0eb"/>`;
  let body = "";

  if (p.type === "page") {
    const portrait = p.height / p.width > 1;
    const pw = portrait ? w - 56 : w - 28;
    const ph = (pw * p.height) / p.width;
    const px = x + (w - pw) / 2;
    const py = portrait ? y + 16 : y + Math.max(12, (h - ph) / 2);
    body = `<rect x="${px}" y="${py}" width="${pw}" height="${ph}" fill="#fff" filter="url(#ps)"/>
      <image x="${px}" y="${py}" width="${pw}" height="${ph}" preserveAspectRatio="none" href="${p.dataUrl}" xlink:href="${p.dataUrl}"/>`;
  } else if (p.type === "doc") {
    const pw = w - 56;
    const px = x + 28;
    const py = y + 16;
    const lines: string[] = [];
    let ly = py + 22;
    const textW = pw - 28;
    for (const line of p.lines) {
      const size = line.heading ? 10 : 7.6;
      const weight = line.heading ? 700 : 400;
      const family = p.mono ? "Consolas, 'Courier New', monospace" : FONT;
      const wrapped = wrapText(line.text, size, weight, textW, line.heading ? 2 : 4);
      for (const part of wrapped) {
        if (ly > y + h) break;
        lines.push(`<text x="${px + 14}" y="${ly}" font-family="${family}" font-size="${size}" font-weight="${weight}" fill="${line.heading ? INK : "#45464b"}">${esc(part)}</text>`);
        ly += line.heading ? 13 : 10.5;
      }
      ly += line.heading ? 3 : 4;
      if (ly > y + h) break;
    }
    body = `<rect x="${px}" y="${py}" width="${pw}" height="${pw * 1.414}" fill="#fff" filter="url(#ps)"/>${lines.join("")}`;
  } else if (p.type === "sheet") {
    const meta = KIND_META[kind === "table" ? "table" : "excel"];
    const cols = Math.max(1, Math.min(4, Math.max(...p.rows.map((r) => r.length))));
    const rowH = 19;
    const tx = x + 12;
    const ty = y + 12;
    const tw = w - 24;
    const rows = p.rows.slice(0, Math.floor((h - 40) / rowH));
    const widths = Array.from({ length: cols }, (_, i) => (i === 0 ? tw * (cols === 1 ? 1 : 0.34) : (tw * (cols === 1 ? 0 : 0.66)) / (cols - 1)));
    const parts: string[] = [`<rect x="${tx}" y="${ty}" width="${tw}" height="${rows.length * rowH}" fill="#fff" stroke="#dcdad2"/>`];
    rows.forEach((row, ri) => {
      const ry = ty + ri * rowH;
      if (ri === 0) parts.push(`<rect x="${tx}" y="${ry}" width="${tw}" height="${rowH}" fill="${meta.tint}"/>`);
      if (ri > 0) parts.push(`<path d="M${tx} ${ry}h${tw}" stroke="#e6e4dd"/>`);
      let cx = tx;
      for (let ci = 0; ci < cols; ci++) {
        const cw = widths[ci]!;
        if (ci > 0) parts.push(`<path d="M${cx} ${ry}v${rowH}" stroke="#e6e4dd"/>`);
        const value = row[ci] ?? "";
        const numeric = /^-?[\d.,]+\s?%?€?$/.test(value);
        const weight = ri === 0 ? 700 : 400;
        const shown = ellipsize(value, 8.4, weight, cw - 10);
        parts.push(
          numeric && ri > 0
            ? txt(cx + cw - 5, ry + 13, 8.4, weight, INK, shown, ' text-anchor="end"')
            : txt(cx + 5, ry + 13, 8.4, weight, ri === 0 ? meta.color : INK, shown),
        );
        cx += cw;
      }
    });
    const tabY = ty + rows.length * rowH + 6;
    if (p.sheetName && tabY + 16 < y + h) {
      const label = ellipsize(p.sheetName, 8, 600, 90);
      const tabW = textWidth(label, 8, 600) + 16;
      parts.push(`<rect x="${tx}" y="${tabY}" width="${tabW}" height="15" rx="3" fill="#fff" stroke="#dcdad2"/>`);
      parts.push(`<path d="M${tx + 4} ${tabY + 14.5}h${tabW - 8}" stroke="${meta.color}" stroke-width="2"/>`);
      parts.push(txt(tx + 8, tabY + 10.5, 8, 600, meta.color, label));
    }
    body = parts.join("");
  } else {
    const sw = w - 24;
    const sh = (sw * 9) / 16;
    const sx = x + 12;
    const sy = y + (h - sh) / 2;
    const titleLines = wrapText(p.title || "Folie 1", 12, 700, sw - 24, 2);
    const parts = [`<rect x="${sx}" y="${sy}" width="${sw}" height="${sh}" fill="#fff" filter="url(#ps)"/>`];
    parts.push(`<rect x="${sx}" y="${sy}" width="4" height="${sh}" fill="${KIND_META.powerpoint.color}"/>`);
    let ly = sy + 22;
    for (const t of titleLines) {
      parts.push(txt(sx + 14, ly, 12, 700, INK, t));
      ly += 15;
    }
    ly += 3;
    for (const b of p.bullets.slice(0, 5)) {
      if (ly > sy + sh - 6) break;
      parts.push(`<circle cx="${sx + 16}" cy="${ly - 2.6}" r="1.4" fill="#45464b"/>`);
      parts.push(txt(sx + 22, ly, 7.8, 400, "#45464b", ellipsize(b, 7.8, 400, sw - 40)));
      ly += 11;
    }
    body = parts.join("");
  }
  return { svg: `<g clip-path="url(#pc)">${bg}${body}</g>`, defs: clip + PAGE_SHADOW };
}

export interface FileCardInput {
  name: string;
  kind: FileKind;
  size: string;
  preview: Preview | null;
}

function metaLabel(input: FileCardInput): string {
  const p = input.preview;
  if (p?.type === "page" && p.pages) return p.pages === 1 ? "PDF, 1 Seite" : `PDF, ${p.pages} Seiten`;
  if (p?.type === "slide" && p.slides) return p.slides === 1 ? "1 Folie" : `${p.slides} Folien`;
  return KIND_META[input.kind].label;
}

/** Dateikarte – mit Vorschau groß (264 × 330), ohne Vorschau kompakt (312 × 88). */
export function fileCard(input: FileCardInput): CardImage {
  const meta = KIND_META[input.kind];
  const badge = badgeText(input.name, input.kind);

  if (input.preview) {
    const W = 264;
    const H = 334;
    const area = previewArea(input.preview, 10, 10, W - 20, 212, input.kind);
    const nameLines = wrapText(input.name, 14, 600, W - 60 - 16, 2);
    const nameSvg = nameLines.map((l, i) => txt(60, 252 + i * 18, 14, 600, INK, l)).join("");
    const inner = `${area.svg}
      ${docIcon(16, 238, 0.95, meta.color, badge)}
      ${nameSvg}
      ${txt(16, H - 18, 12, 400, MUTED, metaLabel(input))}
      ${txt(W - 16, H - 18, 12, 400, MUTED, input.size, ' text-anchor="end"')}`;
    return { svg: frame(W, H, inner, area.defs), width: W, height: H };
  }

  const W = 312;
  const nameLines = wrapText(input.name, 14, 600, W - 72 - 16, 2);
  const H = nameLines.length > 1 ? 104 : 88;
  const icon =
    input.kind === "video" || input.kind === "audio"
      ? `<rect x="16" y="${(H - 44) / 2}" width="40" height="44" rx="10" fill="${meta.tint}"/>${playGlyph(36, H / 2, 12, meta.color)}`
      : docIcon(18, (H - 44) / 2, 1.1, meta.color, badge);
  const nameY = nameLines.length > 1 ? 36 : 40;
  const inner = `${icon}
    ${nameLines.map((l, i) => txt(72, nameY + i * 18, 14, 600, INK, l)).join("")}
    ${txt(72, H - 22, 12, 400, MUTED, metaLabel(input))}
    ${txt(W - 16, H - 22, 12, 400, MUTED, input.size, ' text-anchor="end"')}`;
  return { svg: frame(W, H, inner), width: W, height: H };
}

/** Linkkarte für Webseiten, SharePoint-Dateien usw. (YouTube & Vimeo werden als Video eingebettet). */
export function linkCard(title: string, url: URL, kind: LinkKind): CardImage {
  const W = 344;
  const titleLines = wrapText(title, 14, 600, W - 88 - 18, 2);
  const H = titleLines.length > 1 ? 104 : 92;
  const isFile = kind !== "web" && kind !== "video";
  const meta = isFile ? KIND_META[kind as FileKind] : { color: "#2f49d1", tint: "#e6eafb", label: "Webseite" };
  const iconY = (H - 56) / 2;
  const icon = isFile
    ? `<rect x="16" y="${iconY}" width="56" height="56" rx="12" fill="${meta.tint}"/>${docIcon(28, iconY + 7, 1, meta.color, badgeText(title, kind as FileKind))}`
    : `<rect x="16" y="${iconY}" width="56" height="56" rx="12" fill="${meta.tint}"/>${globeGlyph(44, iconY + 28, 13, meta.color)}`;
  const host = url.hostname.replace(/^www\./, "");
  const titleY = titleLines.length > 1 ? 37 : 42;
  const inner = `${icon}
    ${titleLines.map((l, i) => txt(88, titleY + i * 18, 14, 600, INK, l)).join("")}
    ${linkGlyph(88, H - 32, MUTED)}
    ${txt(106, H - 22, 12, 400, MUTED, ellipsize(host + (isFile ? "" : url.pathname.replace(/\/$/, "")), 12, 400, W - 106 - 18))}`;
  return { svg: frame(W, H, inner), width: W, height: H };
}

export function svgDataUrl(svg: string): string {
  const bytes = new TextEncoder().encode(svg);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return `data:image/svg+xml;base64,${btoa(binary)}`;
}
