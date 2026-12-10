import { convertToExcalidrawElements, ROUNDNESS } from "@excalidraw/excalidraw";
import type { ExcalidrawElement, FileId } from "@excalidraw/excalidraw/element/types";
import type { BinaryFileData, DataURL, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { formatBytes, uploadAttachment } from "../api";
import { commitElements, randomId, viewportCenter } from "../tools/scene";
import { CARD_RADIUS, fileCard, linkCard, svgDataUrl } from "./cards";
import { fileKind, type FileKind, isCanvasImage, linkKind, type LinkKind, parseHttpUrl, powerBiEmbed, titleFromUrl } from "./kinds";

export interface Point {
  x: number;
  y: number;
}

export interface Toast {
  key: string;
  /** "done" entfernt einen Fortschritts-Hinweis wieder */
  kind: "progress" | "info" | "error" | "done";
  text: string;
  progress?: number;
}

export interface BoardContext {
  api: ExcalidrawImperativeAPI;
  boardId: string;
  maxBytes: number;
  notify: (toast: Toast) => void;
}

export interface FileCardData {
  tb: "file";
  attachmentId: string;
  name: string;
  mimeType: string;
  size: number;
  kind: FileKind;
  w: number;
  r: number;
}

export interface LinkCardData {
  tb: "link";
  url: string;
  title: string;
  kind: LinkKind;
  w: number;
  r: number;
}

export interface VideoData {
  tb: "video";
  url: string;
}

/** Eingebetteter Bericht (Power BI): url = Adresse im Rahmen, source = zum Öffnen im Browser */
export interface EmbedData {
  tb: "embed";
  provider: "powerbi" | "html";
  url: string;
  source: string;
  /** Nur bei hochgeladenen HTML-Seiten */
  attachmentId?: string;
  name?: string;
}

export type CardData = FileCardData | LinkCardData | VideoData | EmbedData;

export function cardData(el: ExcalidrawElement | undefined | null): CardData | null {
  const data = el?.customData as Partial<CardData> | undefined;
  if (!data) return null;
  if (data.tb === "file" && typeof (data as FileCardData).attachmentId === "string") return data as FileCardData;
  if (data.tb === "link" && typeof (data as LinkCardData).url === "string") return data as LinkCardData;
  if (data.tb === "video" && typeof (data as VideoData).url === "string") return data as VideoData;
  if (data.tb === "embed" && typeof (data as EmbedData).url === "string") return data as EmbedData;
  return null;
}

const MAX_IMAGE_SIDE = 1600;
const VIDEO_W = 560;
const VIDEO_H = 315;

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("Datei konnte nicht gelesen werden"));
    reader.readAsDataURL(blob);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Bild konnte nicht gelesen werden"));
    img.src = src;
  });
}

/** Mittelpunkt (at) oder – bei mehreren Dateien – linke Kante (atLeft) */
function addImageElement(
  api: ExcalidrawImperativeAPI,
  file: BinaryFileData,
  at: Point,
  width: number,
  height: number,
  customData?: Record<string, unknown>,
  anchor: "center" | "left" = "center",
) {
  api.addFiles([file]);
  const id = randomId();
  const elements = convertToExcalidrawElements(
    [
      {
        type: "image",
        id,
        fileId: file.id,
        x: anchor === "left" ? at.x : at.x - width / 2,
        y: at.y - height / 2,
        width,
        height,
        status: "saved",
        strokeColor: "transparent",
        backgroundColor: "transparent",
        roundness: null,
        customData,
      },
    ],
    { regenerateIds: false },
  );
  commitElements(api, elements, [id]);
  return id;
}

/** Bild als normales Bild-Element einfügen; große Fotos werden verkleinert, damit das Board flott bleibt. */
async function insertImage(ctx: BoardContext, file: File, at: Point, anchor: "center" | "left"): Promise<number> {
  let dataUrl = await readAsDataUrl(file);
  let mimeType = file.type;
  const img = await loadImage(dataUrl);
  let w = img.naturalWidth || 400;
  let h = img.naturalHeight || 300;
  if (Math.max(w, h) > MAX_IMAGE_SIDE || file.size > 1.5 * 1024 * 1024) {
    const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(w, h));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
    dataUrl = canvas.toDataURL("image/webp", 0.86);
    mimeType = dataUrl.startsWith("data:image/webp") ? "image/webp" : "image/png";
    w = canvas.width;
    h = canvas.height;
  }
  const z = ctx.api.getAppState().zoom.value;
  const maxOnScreen = 560 / z;
  const scale = Math.min(1, maxOnScreen / Math.max(w, h));
  addImageElement(
    ctx.api,
    { id: `tb-${randomId()}` as FileId, mimeType: mimeType as BinaryFileData["mimeType"], dataURL: dataUrl as DataURL, created: Date.now() },
    at,
    w * scale,
    h * scale,
    undefined,
    anchor,
  );
  return w * scale;
}

/** Datei hochladen und als Karte mit Vorschau auf das Board legen. */
async function insertAttachment(ctx: BoardContext, file: File, at: Point, anchor: "center" | "left"): Promise<number> {
  if (file.size > ctx.maxBytes) {
    throw new Error(`Datei zu groß (max. ${Math.round(ctx.maxBytes / 1024 / 1024)} MB)`);
  }
  if (file.size === 0) throw new Error("Datei ist leer");
  const key = `upload-${randomId()}`;
  ctx.notify({ key, kind: "progress", text: `„${file.name}“ wird hochgeladen`, progress: 0 });
  try {
    const previewPromise = import("./previews").then((m) => m.buildPreview(file)).catch(() => null);
    const attachment = await uploadAttachment(ctx.boardId, file, (progress) =>
      ctx.notify({ key, kind: "progress", text: `„${file.name}“ wird hochgeladen`, progress }),
    );
    if (attachment.mimeType === "text/html") {
      // HTML-Seite (z. B. Präsentation): gleich als abgeschottete Seite einbetten statt als Karte
      ctx.notify({ key, kind: "info", text: `„${attachment.name}“ ist als Seite eingebettet – läuft abgeschottet vom Board.` });
      const url = `${window.location.origin}/api/attachments/${attachment.id}?board=${ctx.boardId}&view=1`;
      const data: EmbedData = { tb: "embed", provider: "html", url, source: url, attachmentId: attachment.id, name: attachment.name };
      insertEmbeddable(ctx.api, url, anchor === "center" ? at : { x: at.x + 480, y: at.y }, 960, 600, { ...data });
      return 960;
    }
    ctx.notify({ key, kind: "progress", text: `Vorschau für „${file.name}“ wird erstellt`, progress: 1 });
    const preview = await previewPromise;
    const kind = fileKind(attachment.name);
    const card = fileCard({ name: attachment.name, kind, size: formatBytes(attachment.size), preview });
    const data: FileCardData = {
      tb: "file",
      attachmentId: attachment.id,
      name: attachment.name,
      mimeType: attachment.mimeType,
      size: attachment.size,
      kind,
      w: card.width,
      r: CARD_RADIUS,
    };
    addImageElement(
      ctx.api,
      { id: `tb-${randomId()}` as FileId, mimeType: "image/svg+xml", dataURL: svgDataUrl(card.svg) as DataURL, created: Date.now() },
      at,
      card.width,
      card.height,
      { ...data },
      anchor,
    );
    ctx.notify({ key, kind: "done", text: "" });
    return card.width;
  } catch (err) {
    ctx.notify({ key, kind: "error", text: `„${file.name}“: ${err instanceof Error ? err.message : String(err)}` });
    return 0;
  }
}

/** Dateien einfügen – eine mittig an der Stelle, mehrere nebeneinander in einer Reihe. */
export async function insertFiles(ctx: BoardContext, files: File[], at?: Point) {
  const start = at ?? viewportCenter(ctx.api);
  const GAP = 28;
  const single = files.length === 1;
  let cursorX = single ? start.x : start.x - Math.min(files.length, 4) * 150;
  for (const file of files) {
    const pos = { x: cursorX, y: start.y };
    try {
      const width = isCanvasImage(file) ? await insertImage(ctx, file, pos, single ? "center" : "left") : await insertAttachment(ctx, file, pos, single ? "center" : "left");
      if (width > 0) cursorX += width + GAP;
    } catch (err) {
      ctx.notify({ key: `err-${randomId()}`, kind: "error", text: `„${file.name}“: ${err instanceof Error ? err.message : String(err)}` });
    }
  }
}

/** YouTube/Vimeo als abspielbares Video auf dem Board. */
export function insertVideo(api: ExcalidrawImperativeAPI, url: string, at: Point) {
  return insertEmbeddable(api, url, at, VIDEO_W, VIDEO_H, { tb: "video", url });
}

/** Power-BI-Bericht als Rahmen einbetten – Größe wie ein Berichtsblatt (16:9) plus Seitenleiste unten. */
export function insertPowerBi(api: ExcalidrawImperativeAPI, embed: { embed: string; source: string }, at: Point) {
  const data: EmbedData = { tb: "embed", provider: "powerbi", url: embed.embed, source: embed.source };
  return insertEmbeddable(api, embed.embed, at, 960, 580, { ...data });
}

function insertEmbeddable(api: ExcalidrawImperativeAPI, url: string, at: Point, width: number, height: number, customData: Record<string, unknown>) {
  const id = randomId();
  const [base] = convertToExcalidrawElements(
    [
      {
        type: "rectangle",
        id,
        x: at.x - width / 2,
        y: at.y - height / 2,
        width,
        height,
        strokeColor: "transparent",
        backgroundColor: "transparent",
        strokeWidth: 1,
        roughness: 0,
        roundness: { type: ROUNDNESS.ADAPTIVE_RADIUS, value: 14 },
        customData,
      },
    ],
    { regenerateIds: false },
  );
  const video = { ...base!, type: "embeddable", link: url } as unknown as ExcalidrawElement;
  commitElements(api, [video], [id]);
  return id;
}

/** Link einfügen: Video → eingebettet, sonst Linkkarte. Gibt false zurück, wenn es keine gültige Adresse ist. */
export function insertLink(api: ExcalidrawImperativeAPI, raw: string, title?: string, at?: Point): boolean {
  const powerBi = powerBiEmbed(raw);
  if (powerBi) {
    insertPowerBi(api, powerBi, at ?? viewportCenter(api));
    return true;
  }
  const url = parseHttpUrl(raw);
  if (!url) return false;
  const pos = at ?? viewportCenter(api);
  const kind = linkKind(url);
  if (kind === "video") {
    insertVideo(api, url.href, pos);
    return true;
  }
  const label = title?.trim() || titleFromUrl(url);
  const card = linkCard(label, url, kind);
  const data: LinkCardData = { tb: "link", url: url.href, title: label, kind, w: card.width, r: CARD_RADIUS };
  addImageElement(
    api,
    { id: `tb-${randomId()}` as FileId, mimeType: "image/svg+xml", dataURL: svgDataUrl(card.svg) as DataURL, created: Date.now() },
    pos,
    card.width,
    card.height,
    { ...data },
  );
  return true;
}

function containsPoint(el: ExcalidrawElement, p: Point): boolean {
  const cx = el.x + el.width / 2;
  const cy = el.y + el.height / 2;
  const cos = Math.cos(-el.angle);
  const sin = Math.sin(-el.angle);
  const dx = p.x - cx;
  const dy = p.y - cy;
  const lx = dx * cos - dy * sin;
  const ly = dx * sin + dy * cos;
  return Math.abs(lx) <= Math.abs(el.width) / 2 && Math.abs(ly) <= Math.abs(el.height) / 2;
}

/** Oberste Datei-/Linkkarte an einer Stelle – sofern nichts Deckendes darüberliegt. */
export function cardAt(api: ExcalidrawImperativeAPI, p: Point): ExcalidrawElement | null {
  const elements = api.getSceneElements();
  for (let i = elements.length - 1; i >= 0; i--) {
    const el = elements[i]!;
    if (!containsPoint(el, p)) continue;
    const data = cardData(el);
    if (data && data.tb !== "video" && data.tb !== "embed") return el;
    if (el.type === "frame" || el.type === "magicframe" || el.type === "arrow" || el.type === "line" || el.type === "freedraw") continue;
    if (el.type === "text" && el.containerId) continue;
    if ((el.type === "rectangle" || el.type === "ellipse" || el.type === "diamond") && el.backgroundColor === "transparent") continue;
    return null;
  }
  return null;
}
