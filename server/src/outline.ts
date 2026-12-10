/**
 * Board als strukturierter Text (Markdown) – Grundlage für KI-Werkzeuge (Zusammenfassen, Infomail, MCP für OpenWebUI).
 * Reine Funktion: liest Elemente, liefert Rahmen als Abschnitte in Leserichtung, Post-its, Texte, beschriftete Formen
 * und Verbindungen. Verborgene Rahmen gehören nicht hinein, wenn die Person sie nicht sehen darf (vorher filtern).
 */

export interface OutlineElement {
  id: string;
  type: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  isDeleted?: boolean;
  [key: string]: unknown;
}

const MAX_CHARS = 60_000;

const POSTIT_COLORS: Record<string, string> = {
  "#fff3a0": "gelb",
  "#fff3bf": "gelb",
  "#ffe8a3": "orange",
  "#ffd8a8": "orange",
  "#ffc9c9": "rot",
  "#fcc2d7": "rosa",
  "#d3f9d8": "grün",
  "#c3fae8": "mint",
  "#d0ebff": "blau",
  "#e5dbff": "lila",
};

const data = (el: OutlineElement) => (el["customData"] && typeof el["customData"] === "object" ? (el["customData"] as Record<string, unknown>) : {});
const str = (v: unknown) => (typeof v === "string" ? v : "");
const clean = (t: string) => t.replace(/[​‌‍﻿]/g, "").replace(/\s+/g, " ").trim();

const SHAPES: Record<string, string> = { rectangle: "Form", ellipse: "Ellipse", diamond: "Raute", frame: "Rahmen" };

export interface OutlineOptions {
  boardName?: string;
  /** Nur diese Elemente (z. B. die Auswahl); Rahmen bringen ihren Inhalt mit */
  only?: ReadonlySet<string>;
}

export function boardOutline(all: readonly OutlineElement[], opts: OutlineOptions = {}): { markdown: string; items: number } {
  const live = all.filter((el) => !el.isDeleted);
  const byId = new Map(live.map((el) => [el.id, el]));
  // Beschriftungen: Text im Container
  const labelOf = new Map<string, string>();
  for (const el of live) {
    if (el.type !== "text") continue;
    const container = str(el["containerId"]);
    const text = clean(str(el["originalText"]) || str(el["text"]));
    if (container && text) labelOf.set(container, labelOf.has(container) ? `${labelOf.get(container)} ${text}` : text);
  }
  let pick = (_el: OutlineElement) => true;
  if (opts.only && opts.only.size) {
    const keep = new Set(opts.only);
    for (const el of live) if (typeof el["frameId"] === "string" && keep.has(el["frameId"])) keep.add(el.id);
    pick = (el) => keep.has(el.id) || (typeof el["containerId"] === "string" && keep.has(el["containerId"] as string));
  }

  const frames = live.filter((el) => el.type === "frame" && pick(el));
  const frameIds = new Set(frames.map((f) => f.id));
  const describe = (el: OutlineElement): string | null => {
    const cd = data(el);
    if (el.type === "text") {
      if (str(el["containerId"])) return null;
      if (cd["stampOf"]) return null;
      const t = clean(str(el["originalText"]) || str(el["text"]));
      return t ? `Text: „${t}“` : null;
    }
    if (el.type === "arrow" || el.type === "line" || el.type === "frame") return null;
    const label = labelOf.get(el.id) ?? "";
    if (cd["tb"] === "postit") {
      const color = POSTIT_COLORS[str(el["backgroundColor"]).toLowerCase()];
      return label ? `Post-it${color ? ` (${color})` : ""}: „${label}“` : null;
    }
    if (cd["tb"] === "file") return `Datei: ${str(cd["name"])}`;
    if (cd["tb"] === "link") return `Link: ${str(cd["title"]) || str(cd["url"])}`;
    if (cd["tb"] === "video") return `Video: ${str(cd["url"])}`;
    if (el.type === "image") return "Bild";
    if (!label) return null;
    if (cd["tb"] === "table") return `Tabellenzelle: „${label}“`;
    if (cd["tb"] === "mindmap") return `Mindmap-Knoten: „${label}“`;
    const kind = typeof cd["kind"] === "string" && cd["tb"] === "flow" ? `Flussdiagramm (${cd["kind"]})` : (SHAPES[el.type] ?? el.type);
    return `${kind}: „${label}“`;
  };
  const order = (a: OutlineElement, b: OutlineElement) => {
    const ay = Math.round((a.y ?? 0) / 40);
    const by = Math.round((b.y ?? 0) / 40);
    return ay !== by ? ay - by : (a.x ?? 0) - (b.x ?? 0);
  };
  const nameOf = (el: OutlineElement | undefined) => {
    if (!el) return "?";
    return labelOf.get(el.id) ?? (clean(str(el["text"])) || (SHAPES[el.type] ?? el.type));
  };
  const linkOf = (el: OutlineElement) => {
    const s = el["startBinding"] as { elementId?: unknown } | null | undefined;
    const e = el["endBinding"] as { elementId?: unknown } | null | undefined;
    const from = typeof s?.elementId === "string" ? byId.get(s.elementId) : undefined;
    const to = typeof e?.elementId === "string" ? byId.get(e.elementId) : undefined;
    if (!from || !to) return null;
    const label = labelOf.get(el.id);
    return `„${nameOf(from)}“ → „${nameOf(to)}“${label ? ` (${label})` : ""}`;
  };

  const lines: string[] = [`# Board${opts.boardName ? ` „${opts.boardName}“` : ""}`];
  let items = 0;
  const section = (title: string, members: OutlineElement[]) => {
    const entries = members.sort(order).map(describe).filter((t): t is string => !!t);
    const links = members.filter((el) => el.type === "arrow").map(linkOf).filter((t): t is string => !!t);
    if (!entries.length && !links.length) return;
    lines.push("", `## ${title}`);
    for (const e of entries) lines.push(`- ${e}`);
    if (links.length) {
      lines.push("- Verbindungen:");
      for (const l of links) lines.push(`  - ${l}`);
    }
    items += entries.length + links.length;
  };
  for (const f of [...frames].sort(order)) {
    const cd = data(f);
    const kind = cd["tb"] === "lean" && typeof cd["kind"] === "string" ? ` (Lean-Vorlage: ${cd["kind"]})` : "";
    const name = clean(str(f["name"])) || "Rahmen";
    section(`Rahmen „${name}“${kind}`, live.filter((el) => el["frameId"] === f.id && pick(el)));
  }
  section(
    frames.length ? "Außerhalb von Rahmen" : "Inhalt",
    live.filter((el) => !(typeof el["frameId"] === "string" && frameIds.has(el["frameId"] as string)) && el.type !== "frame" && pick(el)),
  );
  let markdown = lines.join("\n");
  if (markdown.length > MAX_CHARS) markdown = `${markdown.slice(0, MAX_CHARS)}\n… (gekürzt)`;
  return { markdown, items };
}
