import express, { type NextFunction, type Request, type Response } from "express";

import { canEdit, getBoardAccess } from "./access.js";
import { config } from "./config.js";
import { query } from "./db.js";
import { currentUser, handle, HttpError, UUID_RE, uuidParam } from "./http.js";
import { takeUploadBudget, uploadLimitText } from "./limits.js";
import { log } from "./log.js";

/**
 * Dateianhänge (PDF, Word, Excel …) und Vorschaubilder der Boards.
 * Dateien liegen in Postgres (bytea) – ein Backup der Datenbank sichert damit alles.
 */
export const filesRouter = express.Router();

const MIME_BY_EXT: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  docm: "application/vnd.ms-word.document.macroEnabled.12",
  dot: "application/msword",
  dotx: "application/vnd.openxmlformats-officedocument.wordprocessingml.template",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xlsm: "application/vnd.ms-excel.sheet.macroEnabled.12",
  xlsb: "application/vnd.ms-excel.sheet.binary.macroEnabled.12",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  pptm: "application/vnd.ms-powerpoint.presentation.macroEnabled.12",
  odt: "application/vnd.oasis.opendocument.text",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
  odp: "application/vnd.oasis.opendocument.presentation",
  vsd: "application/vnd.visio",
  vsdx: "application/vnd.ms-visio.drawing",
  msg: "application/vnd.ms-outlook",
  eml: "message/rfc822",
  rtf: "application/rtf",
  txt: "text/plain",
  log: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  json: "application/json",
  // HTML (z. B. eine Präsentation als Webseite) – wird nur abgeschottet ausgeliefert, siehe HTML_CSP
  html: "text/html",
  htm: "text/html",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
  tif: "image/tiff",
  tiff: "image/tiff",
  heic: "image/heic",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  zip: "application/zip",
  "7z": "application/x-7z-compressed",
  step: "application/step",
  stp: "application/step",
  stl: "model/stl",
  dxf: "image/vnd.dxf",
  dwg: "image/vnd.dwg",
};

/** Ausführbare oder im Browser aktive Formate werden gar nicht erst angenommen. */
const BLOCKED_EXT = new Set([
  "exe", "msi", "msp", "bat", "cmd", "com", "scr", "pif", "cpl", "msc", "ps1", "psm1", "vbs", "vbe", "js", "jse", "mjs",
  "wsf", "wsh", "hta", "jar", "dll", "sys", "sh", "lnk", "reg", "inf", "app", "xhtml", "shtml", "svg", "svgz",
  "xml", "xsl", "xslt", "php", "asp", "aspx", "jsp",
]);

/**
 * Hochgeladene HTML-Seiten laufen in einer Sandbox ohne eigene Herkunft (kein allow-same-origin): Sie kommen weder
 * an die Sitzung noch an das Board oder die API, dürfen nichts nachladen (connect-src 'none'), keine Formulare
 * abschicken und den MakaBoard-Tab nicht umleiten. Skripte, Stile, Bilder und Schriften von https-Quellen gehen –
 * damit Präsentationen mit Bibliotheken aus einem CDN funktionieren. Gilt auch, wenn jemand die Adresse direkt öffnet.
 */
export const HTML_CSP = [
  "sandbox allow-scripts allow-popups allow-modals allow-downloads",
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval' https: data: blob:",
  "style-src 'unsafe-inline' https: data:",
  "img-src https: data: blob:",
  "font-src https: data:",
  "media-src https: data: blob:",
  "frame-src https:",
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
  "frame-ancestors 'self'",
].join("; ");

/** Diese Typen darf der Browser direkt anzeigen, alles andere wird heruntergeladen. */
const INLINE_TYPES = new Set(["application/pdf", "image/png", "image/jpeg", "image/gif", "image/webp", "video/mp4", "video/webm", "text/plain"]);

const extOf = (name: string) => /\.([a-z0-9]{1,10})$/i.exec(name)?.[1]?.toLowerCase() ?? "";

function cleanFileName(raw: string | undefined): string {
  let name = raw ?? "";
  try {
    name = decodeURIComponent(name);
  } catch {
    // Header war nicht kodiert – so übernehmen
  }
  name = name
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[\\/:*?"<>|]/g, "_")
    .trim();
  if (name.length > 180) {
    const ext = extOf(name);
    name = `${name.slice(0, 170)}${ext ? `.${ext}` : ""}`;
  }
  return name || "Datei";
}

function contentDisposition(kind: "inline" | "attachment", name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

const mb = (bytes: number) => Math.round(bytes / 1024 / 1024);

filesRouter.post(
  "/boards/:boardId/attachments",
  express.raw({ type: "application/octet-stream", limit: config.maxAttachmentBytes }),
  handle(async (req, res) => {
    const u = currentUser(req);
    const boardId = uuidParam(req, "boardId");
    const access = await getBoardAccess(u, boardId);
    if (!access) throw new HttpError(404, "Board nicht gefunden");
    if (!canEdit(access.role)) throw new HttpError(403, "Keine Berechtigung, Dateien hochzuladen");

    const body = req.body as unknown;
    if (!Buffer.isBuffer(body) || body.length === 0) throw new HttpError(400, "Leere Datei");
    const name = cleanFileName(req.get("x-file-name"));
    const ext = extOf(name);
    if (BLOCKED_EXT.has(ext)) throw new HttpError(415, `Dateien vom Typ .${ext} sind aus Sicherheitsgründen nicht erlaubt`);
    const mimeType = MIME_BY_EXT[ext] ?? "application/octet-stream";
    if (!takeUploadBudget(u.principal, body.length)) throw new HttpError(429, uploadLimitText());

    const { rows } = await query<{ id: string; created_at: Date }>(
      `insert into board_attachments (board_id, file_name, mime_type, size_bytes, data, created_by)
       values ($1, $2, $3, $4, $5, $6) returning id, created_at`,
      [boardId, name, mimeType, body.length, body, u.id],
    );
    log.info(`Datei hochgeladen: ${name} (${Math.round(body.length / 1024)} KB) auf Board ${boardId} von ${u.principal}`);
    res.status(201).json({ id: rows[0]!.id, name, mimeType, size: body.length, createdAt: rows[0]!.created_at });
  }),
);

/**
 * Zugriff auf einen Anhang: über das Board, zu dem er gehört – oder über ein anderes Board (?board=…),
 * auf dem eine Karte mit diesem Anhang liegt (Karte wurde zwischen Boards kopiert).
 */
async function mayReadAttachment(req: Request, attachmentBoardId: string, attachmentId: string): Promise<boolean> {
  const u = currentUser(req);
  if (await getBoardAccess(u, attachmentBoardId)) return true;
  const viaBoard = typeof req.query["board"] === "string" ? req.query["board"] : "";
  if (!UUID_RE.test(viaBoard) || viaBoard === attachmentBoardId) return false;
  if (!(await getBoardAccess(u, viaBoard))) return false;
  const { rows } = await query("select 1 from boards where id = $1 and elements @> $2::jsonb", [
    viaBoard,
    JSON.stringify([{ customData: { attachmentId } }]),
  ]);
  return rows.length > 0;
}

filesRouter.get(
  "/attachments/:id",
  handle(async (req, res) => {
    const id = uuidParam(req, "id");
    const { rows } = await query<{ board_id: string; file_name: string; mime_type: string; data: Buffer }>(
      "select board_id, file_name, mime_type, data from board_attachments where id = $1",
      [id],
    );
    const row = rows[0];
    if (!row || !(await mayReadAttachment(req, row.board_id, id))) throw new HttpError(404, "Datei nicht gefunden");

    const html = row.mime_type === "text/html";
    // HTML nur zum Ansehen/Einbetten (?view=1) direkt anzeigen, sonst als Download
    const inline = (INLINE_TYPES.has(row.mime_type) || (html && req.query["view"] !== undefined)) && req.query["download"] === undefined;
    res.setHeader("Content-Type", row.mime_type.startsWith("text/") ? `${row.mime_type}; charset=utf-8` : row.mime_type);
    res.setHeader("Content-Disposition", contentDisposition(inline ? "inline" : "attachment", row.file_name));
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, max-age=86400");
    res.setHeader("Accept-Ranges", "bytes");
    // Der PDF-Betrachter des Browsers braucht eine lockere Richtlinie, alles andere läuft in einer Sandbox.
    res.setHeader(
      "Content-Security-Policy",
      row.mime_type === "application/pdf"
        ? "frame-ancestors 'self'"
        : html
          ? HTML_CSP
          : "default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'; sandbox",
    );

    const data = row.data;
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.get("range") ?? "");
    if (range && (range[1] || range[2])) {
      let start = range[1] ? Number(range[1]) : data.length - Number(range[2]);
      let end = range[1] && range[2] ? Number(range[2]) : data.length - 1;
      start = Math.max(0, start);
      end = Math.min(end, data.length - 1);
      if (start > end) {
        res.status(416).setHeader("Content-Range", `bytes */${data.length}`).end();
        return;
      }
      res.status(206).setHeader("Content-Range", `bytes ${start}-${end}/${data.length}`);
      res.setHeader("Content-Length", String(end - start + 1));
      res.end(data.subarray(start, end + 1));
      return;
    }
    res.setHeader("Content-Length", String(data.length));
    res.end(data);
  }),
);

const THUMB_MAX_BYTES = 2 * 1024 * 1024;

function imageType(buf: Buffer): string | null {
  if (buf.length > 8 && buf[0] === 0x89 && buf.toString("ascii", 1, 4) === "PNG") return "image/png";
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length > 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return null;
}

filesRouter.put(
  "/boards/:boardId/thumbnail",
  express.raw({ type: ["image/png", "image/jpeg", "image/webp"], limit: THUMB_MAX_BYTES }),
  handle(async (req, res) => {
    const u = currentUser(req);
    const boardId = uuidParam(req, "boardId");
    const access = await getBoardAccess(u, boardId);
    if (!access) throw new HttpError(404, "Board nicht gefunden");
    if (!canEdit(access.role)) throw new HttpError(403, "Keine Berechtigung");
    const body = req.body as unknown;
    const type = Buffer.isBuffer(body) ? imageType(body) : null;
    if (!type || !Buffer.isBuffer(body)) throw new HttpError(415, "Vorschaubild muss PNG, JPEG oder WebP sein");
    await query("update boards set thumbnail = $2, thumbnail_mime = $3, thumbnail_at = now() where id = $1", [boardId, body, type]);
    res.json({ ok: true });
  }),
);

filesRouter.get(
  "/boards/:boardId/thumbnail",
  handle(async (req, res) => {
    const u = currentUser(req);
    const boardId = uuidParam(req, "boardId");
    if (!(await getBoardAccess(u, boardId))) throw new HttpError(404, "Board nicht gefunden");
    const { rows } = await query<{ thumbnail: Buffer | null; thumbnail_mime: string | null }>(
      "select thumbnail, thumbnail_mime from boards where id = $1",
      [boardId],
    );
    const row = rows[0];
    if (!row?.thumbnail || !row.thumbnail_mime) throw new HttpError(404, "Kein Vorschaubild");
    res.setHeader("Content-Type", row.thumbnail_mime);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, max-age=300");
    res.end(row.thumbnail);
  }),
);

// Zu große Uploads verständlich melden statt "Interner Fehler".
filesRouter.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
  const e = err as { status?: number; type?: string };
  if (e?.status === 413 || e?.type === "entity.too.large") {
    const limit = req.path.endsWith("/thumbnail") ? THUMB_MAX_BYTES : config.maxAttachmentBytes;
    res.status(413).json({ error: `Datei zu groß (max. ${mb(limit)} MB)` });
    return;
  }
  next(err);
});

/** Anhänge löschen, die seit 14 Tagen auf keinem Board mehr vorkommen. */
export async function cleanupAttachments(): Promise<void> {
  try {
    const { rowCount } = await query(
      `with refs as (
         select distinct e->'customData'->>'attachmentId' as id
           from boards b, jsonb_array_elements(b.elements) e
          where e->'customData' ? 'attachmentId'
       )
       delete from board_attachments a
        where a.created_at < now() - interval '14 days'
          and a.id::text not in (select id from refs where id is not null)`,
    );
    if (rowCount) log.info(`${rowCount} nicht mehr verwendete Dateianhänge gelöscht`);
  } catch (err) {
    log.error("Aufräumen der Dateianhänge fehlgeschlagen", err);
  }
}
