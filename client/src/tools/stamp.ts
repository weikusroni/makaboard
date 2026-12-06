import { convertToExcalidrawElements, FONT_FAMILY, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";

/**
 * Vermerk auf Post-its (Datum und/oder Kürzel), z. B. „05.12.26 · MW“ rechts unten.
 *
 * Datenschutz: Der Vermerk entsteht nur beim Anlegen, wenn die Person es so eingestellt hat. Ist er aus, wird
 * nichts über die Person gespeichert – auch nicht versteckt –, und es gibt keinen Weg, ihn später anzuschalten.
 *
 * Technik: Der Text des Vermerks steht am Post-it (`customData.stamp`). Gezeichnet wird er von einem eigenen,
 * gesperrten Textelement (`customData.stampOf` = Post-it-Id), das `syncStamps` am Post-it hält: Lage, Drehung,
 * Rahmen, Löschen/Wiederherstellen und Ebene. So erscheint er auch in Bild- und PDF-Exporten, lässt sich aber
 * weder anklicken noch bearbeiten.
 */

type El = ExcalidrawElement;

export interface StampPrefs {
  date: boolean;
  initials: boolean;
  /** Kürzel, wie es auf dem Post-it erscheint (leer = aus dem Namen abgeleitet) */
  kuerzel: string;
}

const PREFS_KEY = "makaboard-postit-stamp";
export const STAMP_FONT_SIZE = 14;
export const STAMP_INSET = 10;
export const STAMP_COLOR = "#5f5d57";
const KUERZEL_MAX = 4;

/** Kürzel aus dem Anzeigenamen (oder der E-Mail): „Markus Weber“ → „MW“, „anna@firma.de“ → „AN“. */
export function initialsOf(name: string): string {
  const base = name.includes("@") ? name.split("@")[0]! : name;
  const words = base
    .split(/[\s._-]+/)
    .map((w) => w.replace(/[^\p{L}\p{N}]/gu, ""))
    .filter(Boolean);
  if (!words.length) return "";
  const pick = words.length === 1 ? words[0]!.slice(0, 2) : words[0]![0]! + words[words.length - 1]![0]!;
  return pick.toLocaleUpperCase("de-DE");
}

/** Nur Buchstaben und Ziffern, höchstens vier Zeichen, groß geschrieben. */
export function cleanKuerzel(value: string): string {
  return value
    .replace(/[^\p{L}\p{N}]/gu, "")
    .slice(0, KUERZEL_MAX)
    .toLocaleUpperCase("de-DE");
}

/** Text des Vermerks („05.12.26 · MW“) oder null, wenn nichts eingeschaltet ist. Datum in Ortszeit. */
export function stampText(prefs: StampPrefs, author: string, now: Date = new Date()): string | null {
  const parts: string[] = [];
  if (prefs.date) parts.push(now.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "2-digit" }));
  if (prefs.initials) {
    const k = cleanKuerzel(prefs.kuerzel) || initialsOf(author);
    if (k) parts.push(k);
  }
  return parts.length ? parts.join(" · ") : null;
}

export function loadStampPrefs(): StampPrefs {
  try {
    const raw = JSON.parse(window.localStorage.getItem(PREFS_KEY) ?? "null") as Partial<StampPrefs> | null;
    if (raw && typeof raw === "object") {
      return { date: raw.date === true, initials: raw.initials === true, kuerzel: typeof raw.kuerzel === "string" ? cleanKuerzel(raw.kuerzel) : "" };
    }
  } catch {
    // localStorage nicht verfügbar oder kaputt → Standard: alles aus
  }
  return { date: false, initials: false, kuerzel: "" };
}

export function saveStampPrefs(prefs: StampPrefs) {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify({ ...prefs, kuerzel: cleanKuerzel(prefs.kuerzel) }));
  } catch {
    // egal
  }
}

/** Name der angemeldeten Person für das Kürzel (setzt die Board-Seite). */
let author = "";
export function setStampAuthor(name: string) {
  author = name;
}
export const stampAuthor = () => author;
/** Vermerk für ein Post-it, das jetzt angelegt wird – null, wenn die Person keinen möchte. */
export function currentStamp(now: Date = new Date()): string | null {
  return stampText(loadStampPrefs(), author, now);
}

const dataOf = (el: El | undefined) => (el?.customData ?? {}) as { tb?: string; stamp?: unknown; stampOf?: unknown };
export const isStamp = (el: El | undefined) => typeof dataOf(el).stampOf === "string";
const stampOfPostit = (el: El) => (dataOf(el).tb === "postit" && typeof dataOf(el).stamp === "string" ? (dataOf(el).stamp as string) : null);
/** Feste Id je Post-it: legen zwei Personen gleichzeitig den Vermerk für eine Kopie an, ist es derselbe. */
export const stampIdFor = (postitId: string) => `${postitId}-stamp`;

/** Lage des Vermerks rechts unten im Post-it (bei gedrehten Post-its mitgedreht). */
export function stampPlacement(postit: El, w: number, h: number): { x: number; y: number; angle: number } {
  const cx = postit.x + postit.width / 2;
  const cy = postit.y + postit.height / 2;
  const dx = postit.width / 2 - STAMP_INSET - w / 2;
  const dy = postit.height / 2 - STAMP_INSET - h / 2;
  const a = postit.angle || 0;
  const rx = dx * Math.cos(a) - dy * Math.sin(a);
  const ry = dx * Math.sin(a) + dy * Math.cos(a);
  return { x: cx + rx - w / 2, y: cy + ry - h / 2, angle: a };
}

/** Neues, gesperrtes Textelement für den Vermerk eines Post-its. */
export function buildStamp(postit: El, text: string): El {
  const [el] = convertToExcalidrawElements(
    [
      {
        type: "text",
        id: stampIdFor(postit.id),
        x: postit.x,
        y: postit.y,
        text,
        fontSize: STAMP_FONT_SIZE,
        fontFamily: FONT_FAMILY.Nunito,
        strokeColor: STAMP_COLOR,
        textAlign: "right",
        verticalAlign: "top",
        roughness: 0,
        locked: true,
        customData: { stampOf: postit.id },
      },
    ],
    { regenerateIds: false },
  );
  const at = stampPlacement(postit, el!.width, el!.height);
  return { ...el!, ...at, frameId: postit.frameId ?? null, opacity: postit.opacity ?? 100 } as El;
}

const near = (a: number, b: number) => Math.abs(a - b) < 0.5;

/**
 * Vermerke an ihren Post-its halten. Liefert die neue, vollständige Elementliste oder null, wenn alles passt.
 * - folgt Verschieben, Größe, Drehung, Rahmen; wird mit dem Post-it gelöscht und zurückgeholt
 * - liegt immer direkt über seinem Post-it (samt Beschriftung), auch nach „Ganz nach vorne“
 * - Kopien von Post-its mit Vermerk (Einfügen, Duplizieren) bekommen ihren eigenen Vermerk
 * - bleibt gesperrt, damit niemand ihn auswählt oder ändert
 */
export function syncStamps(all: readonly El[]): El[] | null {
  let any = false;
  for (const el of all) {
    if (isStamp(el) || stampOfPostit(el) !== null) {
      any = true;
      break;
    }
  }
  if (!any) return null;

  const byId = new Map(all.map((el) => [el.id, el]));
  const changed = new Map<string, El>();
  const created: El[] = [];

  for (const s of all) {
    if (!isStamp(s)) continue;
    const p = byId.get(dataOf(s).stampOf as string);
    const text = p && !p.isDeleted ? stampOfPostit(p) : null;
    if (!p || text === null) {
      if (!s.isDeleted) changed.set(s.id, newElementWith(s, { isDeleted: true }));
      continue;
    }
    const at = stampPlacement(p, s.width, s.height);
    const frameId = p.frameId ?? null;
    const opacity = p.opacity ?? 100; // Deckkraft wie das Post-it
    if (s.isDeleted || !s.locked || !near(s.x, at.x) || !near(s.y, at.y) || Math.abs((s.angle || 0) - at.angle) > 1e-6 || (s.frameId ?? null) !== frameId || s.opacity !== opacity) {
      changed.set(s.id, newElementWith(s, { ...at, angle: at.angle as never, frameId, isDeleted: false, locked: true, opacity }));
    }
  }
  for (const p of all) {
    if (p.isDeleted) continue;
    const text = stampOfPostit(p);
    if (text === null || byId.has(stampIdFor(p.id))) continue;
    created.push(buildStamp(p, text));
  }

  // Ebene: jeder lebende Vermerk direkt nach seinem Post-it bzw. dessen Beschriftung
  const merged = [...all.map((el) => changed.get(el.id) ?? el), ...created];
  const index = new Map(merged.map((el, i) => [el.id, i]));
  const liveStamps = merged.filter((el) => isStamp(el) && !el.isDeleted);
  const afterId = new Map<string, El>(); // Id des letzten Post-it-Teils → Vermerk
  let misplaced = false;
  for (const s of liveStamps) {
    const p = byId.get(dataOf(s).stampOf as string)!;
    const label = p.boundElements?.find((b) => b.type === "text");
    const end = label && index.has(label.id) && index.get(label.id)! > index.get(p.id)! ? label.id : p.id;
    afterId.set(end, s);
    if (index.get(s.id) !== index.get(end)! + 1) misplaced = true;
  }
  if (!changed.size && !created.length && !misplaced) return null;
  if (!misplaced) return merged;
  const moving = new Set(liveStamps.map((s) => s.id));
  const out: El[] = [];
  for (const el of merged) {
    if (moving.has(el.id)) continue;
    out.push(el);
    const s = afterId.get(el.id);
    if (s) out.push(s);
  }
  return out;
}
