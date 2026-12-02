import type { Preview } from "./cards";
import { extOf } from "./kinds";

/**
 * Vorschau beim Hochladen erzeugen – komplett im Browser, nichts verlässt den Rechner zusätzlich.
 * PDF: erste Seite per pdf.js. Word/Excel/PowerPoint: Text aus der Office-Datei (ZIP mit XML) lesen.
 */
export async function buildPreview(file: File): Promise<Preview | null> {
  const ext = extOf(file.name);
  try {
    if (ext === "pdf") return await pdfPreview(file);
    if (ext === "docx" || ext === "docm" || ext === "dotx") return await docxPreview(file);
    if (ext === "xlsx" || ext === "xlsm") return await xlsxPreview(file);
    if (ext === "pptx" || ext === "pptm") return await pptxPreview(file);
    if (ext === "csv") return csvPreview(await readTextHead(file));
    if (ext === "txt" || ext === "md" || ext === "log") return textPreview(await readTextHead(file), ext);
  } catch (err) {
    console.warn(`Keine Vorschau für ${file.name}:`, err);
  }
  return null;
}

async function readTextHead(file: File): Promise<string> {
  return file.slice(0, 64 * 1024).text();
}

// ---------- PDF ----------

async function pdfPreview(file: File): Promise<Preview | null> {
  const [pdfjs, worker] = await Promise.all([import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs?url")]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), useSystemFonts: true });
  try {
    const doc = await task.promise;
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(3, 480 / base.width);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport }).promise;
    return { type: "page", dataUrl: canvas.toDataURL("image/jpeg", 0.84), width: base.width, height: base.height, pages: doc.numPages };
  } finally {
    void task.destroy();
  }
}

// ---------- ZIP (Office-Dateien) ----------

interface ZipEntry {
  method: number;
  compressedSize: number;
  localOffset: number;
}

/** Minimaler ZIP-Leser: Inhaltsverzeichnis lesen, einzelne Dateien entpacken (DecompressionStream des Browsers). */
async function openZip(file: File) {
  const buf = await file.arrayBuffer();
  const view = new DataView(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65_557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("Keine gültige Office-Datei");
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder();
  const entries = new Map<string, ZipEntry>();
  for (let i = 0; i < count && p + 46 <= buf.byteLength; i++) {
    if (view.getUint32(p, true) !== 0x02014b50) break;
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const name = decoder.decode(new Uint8Array(buf, p + 46, nameLen));
    entries.set(name, { method: view.getUint16(p + 10, true), compressedSize: view.getUint32(p + 20, true), localOffset: view.getUint32(p + 42, true) });
    p += 46 + nameLen + extraLen + commentLen;
  }

  /** Datei als Text lesen – höchstens maxBytes entpackt (schützt vor riesigen Tabellen und ZIP-Bomben). */
  async function read(name: string, maxBytes = 4 * 1024 * 1024): Promise<string | null> {
    const entry = entries.get(name);
    if (!entry) return null;
    const lo = entry.localOffset;
    const start = lo + 30 + view.getUint16(lo + 26, true) + view.getUint16(lo + 28, true);
    const data = new Uint8Array(buf, start, entry.compressedSize);
    if (entry.method === 0) return decoder.decode(data.subarray(0, maxBytes));
    if (entry.method !== 8) return null;
    const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
    const parts: Uint8Array[] = [];
    let total = 0;
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      parts.push(value);
      total += value.length;
    }
    void reader.cancel().catch(() => undefined);
    const out = new Uint8Array(Math.min(total, maxBytes));
    let offset = 0;
    for (const part of parts) {
      const take = Math.min(part.length, out.length - offset);
      out.set(part.subarray(0, take), offset);
      offset += take;
      if (offset >= out.length) break;
    }
    return new TextDecoder().decode(out);
  }

  return { names: [...entries.keys()], read };
}

const decodeXml = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, "&");

/** Alle Textstücke eines XML-Abschnitts (w:t, a:t, t …) zusammensetzen. */
function textRuns(xml: string, tag: string): string {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([^<]*)</${tag}>`, "g");
  let out = "";
  for (const m of xml.matchAll(re)) out += m[1];
  return decodeXml(out);
}

async function docxPreview(file: File): Promise<Preview | null> {
  const zip = await openZip(file);
  const xml = await zip.read("word/document.xml", 2 * 1024 * 1024);
  if (!xml) return null;
  const lines: { text: string; heading?: boolean }[] = [];
  for (const m of xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)) {
    const para = m[0];
    const text = textRuns(para, "w:t").trim();
    if (!text) continue;
    const style = /<w:pStyle w:val="([^"]+)"/.exec(para)?.[1] ?? "";
    // Deutsche Word-Vorlagen nennen die Formatvorlage intern "berschrift1" (ohne Ü)
    lines.push({ text, heading: /^(heading|berschrift|überschrift|title|titel|subtitle|untertitel)/i.test(style) });
    if (lines.length >= 24) break;
  }
  return lines.length ? { type: "doc", lines } : null;
}

async function pptxPreview(file: File): Promise<Preview | null> {
  const zip = await openZip(file);
  const slides = zip.names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
  const xml = await zip.read("ppt/slides/slide1.xml", 1024 * 1024);
  if (!xml) return null;
  const paragraphs: string[] = [];
  let title = "";
  for (const sp of xml.matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)) {
    const shape = sp[0];
    const isTitle = /<p:ph[^>]*type="(title|ctrTitle)"/.test(shape);
    const paras = [...shape.matchAll(/<a:p>[\s\S]*?<\/a:p>/g)].map((p) => textRuns(p[0], "a:t").trim()).filter(Boolean);
    if (isTitle && !title) title = paras.join(" ");
    else paragraphs.push(...paras);
  }
  if (!title) title = paragraphs.shift() ?? "";
  if (!title && paragraphs.length === 0) return null;
  return { type: "slide", title, bullets: paragraphs.slice(0, 6), slides: slides.length || undefined };
}

function columnIndex(ref: string): number {
  const letters = /^[A-Z]+/.exec(ref)?.[0] ?? "A";
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function formatCell(value: string): string {
  if (/^-?\d+\.\d{4,}$/.test(value)) {
    const n = Number(value);
    if (Number.isFinite(n)) return n.toLocaleString("de-DE", { maximumFractionDigits: 2 });
  }
  if (/^-?\d+(\.\d+)?$/.test(value)) {
    const n = Number(value);
    if (Number.isFinite(n)) return n.toLocaleString("de-DE", { maximumFractionDigits: 2 });
  }
  return value;
}

async function xlsxPreview(file: File): Promise<Preview | null> {
  const zip = await openZip(file);
  const workbook = (await zip.read("xl/workbook.xml", 512 * 1024)) ?? "";
  const rels = (await zip.read("xl/_rels/workbook.xml.rels", 512 * 1024)) ?? "";
  const firstSheet = /<sheet\s[^>]*name="([^"]*)"[^>]*r:id="([^"]+)"/.exec(workbook);
  const sheetName = firstSheet ? decodeXml(firstSheet[1]!) : undefined;
  let target = "xl/worksheets/sheet1.xml";
  if (firstSheet) {
    const rel = new RegExp(`<Relationship[^>]*Id="${firstSheet[2]}"[^>]*Target="([^"]+)"`).exec(rels) ?? new RegExp(`<Relationship[^>]*Target="([^"]+)"[^>]*Id="${firstSheet[2]}"`).exec(rels);
    if (rel) target = rel[1]!.startsWith("/") ? rel[1]!.slice(1) : `xl/${rel[1]!.replace(/^\.\//, "")}`;
  }
  const sheet = await zip.read(target, 2 * 1024 * 1024);
  if (!sheet) return null;

  const rows: string[][] = [];
  const neededShared = new Set<number>();
  const raw: { col: number; type: string; value: string }[][] = [];
  for (const rm of sheet.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells: { col: number; type: string; value: string }[] = [];
    for (const cm of rm[1]!.matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1]!;
      const body = cm[2] ?? "";
      const ref = /r="([A-Z]+\d+)"/.exec(attrs)?.[1] ?? "";
      const type = /t="([^"]+)"/.exec(attrs)?.[1] ?? "n";
      const value = type === "inlineStr" ? textRuns(body, "t") : decodeXml(/<v>([^<]*)<\/v>/.exec(body)?.[1] ?? "");
      if (type === "s" && value !== "") neededShared.add(Number(value));
      cells.push({ col: ref ? columnIndex(ref) : cells.length, type, value });
    }
    if (cells.some((c) => c.value !== "")) raw.push(cells);
    if (raw.length >= 9) break;
  }
  if (raw.length === 0) return null;

  const shared: string[] = [];
  if (neededShared.size > 0) {
    const sst = (await zip.read("xl/sharedStrings.xml", 4 * 1024 * 1024)) ?? "";
    const max = Math.max(...neededShared);
    let i = 0;
    for (const sm of sst.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
      if (i > max) break;
      shared[i++] = textRuns(sm[1]!, "t");
    }
  }

  const minCol = Math.min(...raw.flat().filter((c) => c.value !== "").map((c) => c.col));
  for (const cells of raw) {
    const row: string[] = [];
    for (const c of cells) {
      const col = c.col - minCol;
      if (col < 0 || col > 5) continue;
      const v = c.type === "s" ? (shared[Number(c.value)] ?? "") : c.type === "b" ? (c.value === "1" ? "WAHR" : "FALSCH") : c.type === "str" || c.type === "inlineStr" ? c.value : formatCell(c.value);
      row[col] = v;
    }
    rows.push(Array.from({ length: row.length }, (_, k) => row[k] ?? ""));
  }
  return { type: "sheet", rows, sheetName };
}

function csvPreview(text: string): Preview | null {
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 9);
  if (!lines.length) return null;
  const sep = [";", ",", "\t"].reduce((best, s) => (lines[0]!.split(s).length > lines[0]!.split(best).length ? s : best), ";");
  const rows = lines.map((l) => l.split(sep).map((c) => c.trim().replace(/^"(.*)"$/, "$1")));
  return { type: "sheet", rows };
}

function textPreview(text: string, ext: string): Preview | null {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim())
    .slice(0, 24)
    .map((l) => (ext === "md" && /^#{1,3}\s/.test(l) ? { text: l.replace(/^#+\s*/, ""), heading: true } : { text: l }));
  return lines.length ? { type: "doc", lines, mono: ext === "log" } : null;
}
