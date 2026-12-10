/** Dateiarten mit Farbe und Beschriftung – gleiche Farbwelt wie die Office-Programme, damit man Karten auf einen Blick erkennt. */
export type FileKind = "pdf" | "word" | "excel" | "powerpoint" | "image" | "video" | "audio" | "text" | "table" | "archive" | "cad" | "mail" | "other";

export interface KindMeta {
  label: string;
  color: string;
  tint: string;
}

export const KIND_META: Record<FileKind, KindMeta> = {
  pdf: { label: "PDF-Dokument", color: "#d0312d", tint: "#fbe9e7" },
  word: { label: "Word-Dokument", color: "#2b5797", tint: "#e7eef8" },
  excel: { label: "Excel-Tabelle", color: "#1e7145", tint: "#e5f3eb" },
  powerpoint: { label: "Präsentation", color: "#c4461f", tint: "#fbece6" },
  image: { label: "Bild", color: "#7448c9", tint: "#efe9fa" },
  video: { label: "Video", color: "#0d7d74", tint: "#e2f4f2" },
  audio: { label: "Audio", color: "#9c3f8f", tint: "#f6e8f4" },
  text: { label: "Textdatei", color: "#4a4b50", tint: "#eeeeec" },
  table: { label: "Tabelle (CSV)", color: "#1e7145", tint: "#e5f3eb" },
  archive: { label: "ZIP-Archiv", color: "#9a6a08", tint: "#f8f0dc" },
  cad: { label: "CAD-Datei", color: "#0b6f8c", tint: "#e1f1f6" },
  mail: { label: "E-Mail", color: "#0d63a6", tint: "#e3effa" },
  other: { label: "Datei", color: "#5b5a55", tint: "#efeeea" },
};

const BY_EXT: Record<string, FileKind> = {
  pdf: "pdf",
  doc: "word", docx: "word", docm: "word", dot: "word", dotx: "word", odt: "word", rtf: "word",
  xls: "excel", xlsx: "excel", xlsm: "excel", xlsb: "excel", ods: "excel",
  csv: "table",
  ppt: "powerpoint", pptx: "powerpoint", pptm: "powerpoint", odp: "powerpoint",
  png: "image", jpg: "image", jpeg: "image", gif: "image", webp: "image", bmp: "image", tif: "image", tiff: "image", heic: "image",
  mp4: "video", webm: "video", mov: "video",
  mp3: "audio", wav: "audio",
  txt: "text", log: "text", md: "text", json: "text",
  zip: "archive", "7z": "archive",
  step: "cad", stp: "cad", stl: "cad", dxf: "cad", dwg: "cad", vsd: "cad", vsdx: "cad",
  msg: "mail", eml: "mail",
};

export const extOf = (name: string) => /\.([a-z0-9]{1,10})$/i.exec(name)?.[1]?.toLowerCase() ?? "";

export function fileKind(name: string): FileKind {
  return BY_EXT[extOf(name)] ?? "other";
}

/** Kurzes Kürzel für das Datei-Symbol, z. B. "PDF", "XLSX". */
export function badgeText(name: string, kind: FileKind): string {
  const ext = extOf(name).toUpperCase();
  if (ext && ext.length <= 4) return ext;
  return kind === "other" ? "DATEI" : KIND_META[kind].label.slice(0, 4).toUpperCase();
}

/** Bilder, die Excalidraw selbst als Bild-Element darstellen kann. */
export const isCanvasImage = (file: File) => /^image\/(png|jpeg|gif|webp|bmp|x-icon|avif)$/.test(file.type);

export type LinkKind = "video" | "web" | FileKind;

const VIDEO_PATTERNS = [
  /^https?:\/\/(?:www\.|m\.)?youtube\.com\/(?:watch\?.*v=|shorts\/|live\/|embed\/)[\w-]{6,}/i,
  /^https?:\/\/youtu\.be\/[\w-]{6,}/i,
  /^https?:\/\/(?:www\.)?youtube-nocookie\.com\/embed\/[\w-]{6,}/i,
  /^https?:\/\/(?:www\.|player\.)?vimeo\.com\/(?:video\/)?\d+/i,
];

export const isVideoUrl = (url: string) => VIDEO_PATTERNS.some((re) => re.test(url.trim()));

export function parseHttpUrl(raw: string): URL | null {
  const text = raw.trim();
  if (!/^https?:\/\/\S+$/i.test(text)) return null;
  try {
    return new URL(text);
  } catch {
    return null;
  }
}

/** Link-Art erkennen: Videos, Office-Dateien auf SharePoint/Netzlaufwerk-Webseiten usw. */
export function linkKind(url: URL): LinkKind {
  if (isVideoUrl(url.href)) return "video";
  const last = decodeURIComponent(url.pathname.split("/").pop() ?? "");
  const kind = fileKind(last);
  if (kind !== "other") return kind;
  const file = url.searchParams.get("file") ?? "";
  if (file) {
    const k = fileKind(file);
    if (k !== "other") return k;
  }
  if (/sharepoint\.com$/i.test(url.hostname) && /\/:([wxpb]):\//.test(url.pathname)) {
    const letter = /\/:([wxpb]):\//.exec(url.pathname)?.[1];
    return letter === "w" ? "word" : letter === "x" ? "excel" : letter === "p" ? "powerpoint" : letter === "b" ? "pdf" : "web";
  }
  return "web";
}

/** Lesbarer Titel aus einer URL (Dateiname oder Domain + Pfad). */
export function titleFromUrl(url: URL): string {
  let last = "";
  try {
    last = decodeURIComponent(url.pathname.split("/").filter(Boolean).pop() ?? "");
  } catch {
    last = url.pathname.split("/").filter(Boolean).pop() ?? "";
  }
  if (last && fileKind(last) !== "other") return last;
  const file = url.searchParams.get("file");
  if (file) return file;
  const host = url.hostname.replace(/^www\./, "");
  const path = url.pathname.replace(/\/+$/, "");
  return path && path.length < 40 ? `${host}${path}` : host;
}

/* ---------- Power BI ---------- */

const POWERBI_HOST = /^(app\.powerbi\.com|app\.fabric\.microsoft\.com|app\.powerbigov\.us|app\.high\.powerbigov\.us|app\.mil\.powerbigov\.us|app\.powerbi\.cn|app\.powerbi\.de)$/i;

/** Ist das eine Power-BI-Adresse, die sich direkt einbetten lässt (sicheres Einbetten oder „Im Web veröffentlichen“)? */
/**
 * Hochgeladene HTML-Seite dieses Servers zum Einbetten (/api/attachments/<id>?…&view=1).
 * Sie läuft abgeschottet: Der Server liefert sie mit einer Sandbox-Richtlinie ohne eigene Herkunft aus.
 */
export function isHtmlAttachmentUrl(link: string, origin = window.location.origin): boolean {
  const url = parseHttpUrl(link);
  return !!url && url.origin === origin && /^\/api\/attachments\/[0-9a-f-]{36}$/i.test(url.pathname) && url.searchParams.get("view") === "1";
}

export function isPowerBiEmbedUrl(link: string): boolean {
  const url = parseHttpUrl(link);
  return !!url && url.protocol === "https:" && POWERBI_HOST.test(url.hostname) && /^\/(reportEmbed|view)\/?$/i.test(url.pathname);
}

/**
 * Power-BI-Bericht: Berichts-Link aus dem Browser, Einbettungs-Link oder kompletter iframe-Code
 * → Adresse zum Einbetten (Anmeldung mit dem eigenen Firmenkonto, Rechte bleiben in Power BI).
 */
export function powerBiEmbed(raw: string): { embed: string; source: string } | null {
  let text = raw.trim();
  const fromIframe = /<iframe[^>]*\ssrc\s*=\s*["']([^"']+)["']/i.exec(text)?.[1];
  if (fromIframe) text = fromIframe.replace(/&amp;/g, "&");
  const url = parseHttpUrl(text);
  if (!url || url.protocol !== "https:" || !POWERBI_HOST.test(url.hostname)) return null;
  const host = /fabric\.microsoft\.com$/i.test(url.hostname) ? "app.powerbi.com" : url.hostname.toLowerCase();
  const path = url.pathname.replace(/\/+$/, "");
  if (/^\/reportEmbed$/i.test(path)) {
    const out = new URL(`https://${host}/reportEmbed${url.search}`);
    if (!out.searchParams.has("autoAuth")) out.searchParams.set("autoAuth", "true");
    return { embed: out.href, source: out.href };
  }
  if (/^\/view$/i.test(path) && url.searchParams.get("r")) {
    const out = `https://${host}/view${url.search}`;
    return { embed: out, source: out };
  }
  const m = /^(?:\/groups\/([^/]+))?(?:\/apps\/([^/]+))?\/reports\/([0-9a-f-]{36})(?:\/([^/]+))?/i.exec(path);
  if (!m) return null;
  const [, group, appId, reportId, page] = m;
  const out = new URL(`https://${host}/reportEmbed`);
  out.searchParams.set("reportId", reportId!);
  if (appId) out.searchParams.set("appId", appId);
  else if (group && group.toLowerCase() !== "me") out.searchParams.set("groupId", group);
  out.searchParams.set("autoAuth", "true");
  const ctid = url.searchParams.get("ctid");
  if (ctid) out.searchParams.set("ctid", ctid);
  if (page) out.searchParams.set("pageName", page);
  return { embed: out.href, source: url.href };
}
