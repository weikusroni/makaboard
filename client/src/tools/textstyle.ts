import { CaptureUpdateAction, convertToExcalidrawElements, FONT_FAMILY, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawElement, ExcalidrawTextElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import arimoB from "../fonts/mb-arimo-b.woff?url";
import arimoBI from "../fonts/mb-arimo-bi.woff?url";
import arimoBIU from "../fonts/mb-arimo-biu.woff?url";
import arimoBU from "../fonts/mb-arimo-bu.woff?url";
import arimoI from "../fonts/mb-arimo-i.woff?url";
import arimoIU from "../fonts/mb-arimo-iu.woff?url";
import arimoU from "../fonts/mb-arimo-u.woff?url";
import nunitoB from "../fonts/mb-nunito-b.woff?url";
import nunitoBI from "../fonts/mb-nunito-bi.woff?url";
import nunitoBIU from "../fonts/mb-nunito-biu.woff?url";
import nunitoBU from "../fonts/mb-nunito-bu.woff?url";
import nunitoI from "../fonts/mb-nunito-i.woff?url";
import nunitoIU from "../fonts/mb-nunito-iu.woff?url";
import nunitoU from "../fonts/mb-nunito-u.woff?url";
import { withRoutes } from "./connectors";

/**
 * Textformat: Schriftart, Größe, fett/kursiv/unterstrichen, Ausrichtung, Farbe, Hervorheben.
 *
 * Excalidraw kennt pro Textelement genau eine Schrift. Fett, kursiv und unterstrichen sind deshalb eigene
 * Schriftschnitte (scripts/make-font-variants.py), die MakaBoard bei Excalidraw anmeldet. Sie gelten für das
 * ganze Textelement – einzelne Wörter lassen sich nicht auszeichnen.
 */

type El = ExcalidrawElement;
type Variant = "b" | "i" | "bi" | "u" | "bu" | "iu" | "biu";

export interface FontChoice {
  key: string;
  label: string;
  /** Schriftname für die Vorschau im Menü */
  css: string;
  base: number;
  lineHeight: number;
  variants?: Record<Variant, number>;
}

const EXTRA: [id: number, name: string, url: string][] = [
  [101, "MbNunitoB", nunitoB],
  [102, "MbNunitoI", nunitoI],
  [103, "MbNunitoBI", nunitoBI],
  [104, "MbNunitoU", nunitoU],
  [105, "MbNunitoBU", nunitoBU],
  [106, "MbNunitoIU", nunitoIU],
  [107, "MbNunitoBIU", nunitoBIU],
  [111, "MbArimoB", arimoB],
  [112, "MbArimoI", arimoI],
  [113, "MbArimoBI", arimoBI],
  [114, "MbArimoU", arimoU],
  [115, "MbArimoBU", arimoBU],
  [116, "MbArimoIU", arimoIU],
  [117, "MbArimoBIU", arimoBIU],
];

export const FONTS: FontChoice[] = [
  { key: "standard", label: "Standard", css: "Nunito", base: FONT_FAMILY.Nunito, lineHeight: 1.35, variants: { b: 101, i: 102, bi: 103, u: 104, bu: 105, iu: 106, biu: 107 } },
  { key: "klar", label: "Klar", css: "Liberation Sans", base: FONT_FAMILY["Liberation Sans"], lineHeight: 1.15, variants: { b: 111, i: 112, bi: 113, u: 114, bu: 115, iu: 116, biu: 117 } },
  { key: "hand", label: "Handschrift", css: "Excalifont", base: FONT_FAMILY.Excalifont, lineHeight: 1.25 },
  { key: "plakativ", label: "Plakativ", css: "Lilita One", base: FONT_FAMILY["Lilita One"], lineHeight: 1.15 },
  { key: "locker", label: "Locker", css: "Comic Shanns", base: FONT_FAMILY["Comic Shanns"], lineHeight: 1.25 },
  { key: "code", label: "Code", css: "Cascadia", base: FONT_FAMILY.Cascadia, lineHeight: 1.2 },
];

export const FONT_SIZES = [12, 14, 16, 20, 24, 28, 36, 48, 64, 80, 120];

/**
 * Schnitte bei Excalidraw anmelden (Nummer ↔ Name) und im Browser bekannt machen. Geladen wird eine Datei
 * erst, wenn Text sie braucht. Die Maße entsprechen Excalidraws Ersatzwerten, damit Zeichenfläche und
 * Eingabefeld gleich setzen.
 */
let registered = false;
export function registerFontVariants() {
  if (registered || typeof document === "undefined") return;
  registered = true;
  const families = FONT_FAMILY as unknown as Record<string, number>;
  for (const [id, name, url] of EXTRA) {
    families[name] = id;
    try {
      const face = new FontFace(name, `url(${url}) format("woff")`, { ascentOverride: "88.6%", descentOverride: "37.4%", lineGapOverride: "0%", display: "swap" });
      document.fonts.add(face);
    } catch {
      // ältere Browser ohne Overrides: Text erscheint dann etwas versetzt
    }
  }
}
registerFontVariants();

const byId = new Map<number, { font: FontChoice; b: boolean; i: boolean; u: boolean }>();
for (const font of FONTS) {
  byId.set(font.base, { font, b: false, i: false, u: false });
  for (const [v, id] of Object.entries(font.variants ?? {})) byId.set(id, { font, b: v.includes("b"), i: v.includes("i"), u: v.includes("u") });
}

export function fontInfo(fontFamily: number) {
  return byId.get(fontFamily) ?? { font: FONTS.find((f) => f.base === fontFamily) ?? FONTS[0]!, b: false, i: false, u: false };
}

export function fontIdFor(font: FontChoice, b: boolean, i: boolean, u: boolean): number {
  const key = `${b ? "b" : ""}${i ? "i" : ""}${u ? "u" : ""}` as Variant | "";
  if (!key) return font.base;
  return font.variants?.[key] ?? font.base;
}

/** CSS-Schriftname einer Excalidraw-Schriftnummer (für das Laden vor dem Messen). */
function cssFamily(id: number): string {
  for (const [name, value] of Object.entries(FONT_FAMILY as unknown as Record<string, number>)) if (value === id) return `"${name}"`;
  return "Nunito";
}

async function ensureFonts(ids: Iterable<number>, sample: string) {
  try {
    await Promise.all([...new Set(ids)].map((id) => document.fonts.load(`20px ${cssFamily(id)}`, sample || "Aa")));
  } catch {
    // ohne Schrift wird mit Ersatzschrift gemessen – höchstens anderer Umbruch
  }
}

/* ---------- Auswahl → Textelemente ---------- */

const isText = (el: El | undefined): el is ExcalidrawTextElement => !!el && !el.isDeleted && el.type === "text";

/** Alle Texte der Auswahl: freie Texte und die Beschriftungen ausgewählter Formen, Post-its, Pfeile. */
export function textTargets(elements: readonly El[], ids: readonly string[]): ExcalidrawTextElement[] {
  const map = new Map(elements.filter((el) => !el.isDeleted).map((el) => [el.id, el]));
  const out = new Map<string, ExcalidrawTextElement>();
  for (const id of ids) {
    const el = map.get(id);
    if (!el) continue;
    if (isText(el)) out.set(el.id, el);
    const bound = el.boundElements?.find((b) => b.type === "text");
    const text = bound ? map.get(bound.id) : undefined;
    if (isText(text)) out.set(text.id, text);
  }
  return [...out.values()];
}

export interface TextState {
  font: FontChoice | null;
  size: number | null;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  align: "left" | "center" | "right" | null;
  color: string | null;
  highlight: string | null;
  /** Hervorheben ist möglich (nur freie Texte bzw. bereits hervorgehobene) */
  canHighlight: boolean;
}

const same = <T>(values: T[]): T | null => (values.length && values.every((v) => v === values[0]) ? values[0]! : null);

export function textStateOf(elements: readonly El[], texts: readonly ExcalidrawTextElement[]): TextState {
  const infos = texts.map((t) => fontInfo(t.fontFamily));
  const map = new Map(elements.map((el) => [el.id, el]));
  const highlightOf = (t: ExcalidrawTextElement) => {
    const c = t.containerId ? map.get(t.containerId) : undefined;
    return c && isHighlight(c) ? c.backgroundColor : null;
  };
  return {
    font: same(infos.map((i) => i.font)),
    size: same(texts.map((t) => t.fontSize)),
    bold: infos.length > 0 && infos.every((i) => i.b),
    italic: infos.length > 0 && infos.every((i) => i.i),
    underline: infos.length > 0 && infos.every((i) => i.u),
    align: same(texts.map((t) => t.textAlign as "left" | "center" | "right")),
    color: same(texts.map((t) => t.strokeColor)),
    highlight: same(texts.map(highlightOf)),
    canHighlight: texts.length > 0 && texts.every((t) => !t.containerId || highlightOf(t) !== null),
  };
}

/* ---------- Ändern ---------- */

export interface TextPatch {
  font?: FontChoice;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  size?: number;
  align?: "left" | "center" | "right";
  color?: string;
}

type Measured = { text: string; width: number; height: number; x: number; y: number };

/** Text mit Excalidraws eigener Messung setzen (wie beim Anlegen eines beschrifteten Elements). */
function measureIn(container: El, t: ExcalidrawTextElement, props: { fontSize: number; fontFamily: number; textAlign: string; lineHeight: number; strokeColor: string }) {
  const type = container.type === "ellipse" || container.type === "diamond" ? container.type : "rectangle";
  const [box, label] = convertToExcalidrawElements(
    [
      {
        type,
        x: container.x,
        y: container.y,
        width: container.width,
        height: container.height,
        label: { text: t.originalText || " ", fontSize: props.fontSize, fontFamily: props.fontFamily, textAlign: props.textAlign, verticalAlign: t.verticalAlign, lineHeight: props.lineHeight, strokeColor: props.strokeColor },
      } as never,
    ],
    { regenerateIds: true },
  );
  const l = label as ExcalidrawTextElement;
  return { box: box!, label: { text: l.text, width: l.width, height: l.height, x: l.x, y: l.y } as Measured };
}

function measureFree(t: ExcalidrawTextElement, props: { fontSize: number; fontFamily: number; textAlign: string; lineHeight: number }): Measured {
  if (t.autoResize === false) {
    // feste Breite: wie in einem Rahmen dieser Breite umbrechen
    const probe = { ...t, x: t.x - 5, y: t.y - 5, width: t.width + 10, height: t.height + 10, type: "rectangle" } as unknown as El;
    const { label } = measureIn(probe, t, { ...props, strokeColor: t.strokeColor });
    return { ...label, width: t.width, x: t.x, y: t.y };
  }
  const [m] = convertToExcalidrawElements(
    [{ type: "text", x: t.x, y: t.y, text: t.originalText || " ", fontSize: props.fontSize, fontFamily: props.fontFamily, lineHeight: props.lineHeight, textAlign: props.textAlign } as never],
    { regenerateIds: true },
  );
  const x = props.textAlign === "center" ? t.x + t.width / 2 - m!.width / 2 : props.textAlign === "right" ? t.x + t.width - m!.width : t.x;
  return { text: (m as ExcalidrawTextElement).text, width: m!.width, height: m!.height, x, y: t.y };
}

/** Format auf alle Texte der Auswahl anwenden. Formen wachsen mit, angedockte Pfeile ziehen nach. */
export async function applyTextStyle(api: ExcalidrawImperativeAPI, ids: readonly string[], patch: TextPatch) {
  const before = api.getSceneElementsIncludingDeleted();
  const targets = textTargets(before, ids);
  if (!targets.length) return;
  const plan = targets.map((t) => {
    const info = fontInfo(t.fontFamily);
    const font = patch.font ?? info.font;
    const fontFamily = fontIdFor(font, patch.bold ?? info.b, patch.italic ?? info.i, patch.underline ?? info.u);
    return {
      t,
      props: {
        fontFamily,
        fontSize: patch.size ?? t.fontSize,
        textAlign: patch.align ?? t.textAlign,
        strokeColor: patch.color ?? t.strokeColor,
        lineHeight: fontFamily === t.fontFamily ? t.lineHeight : font.lineHeight,
      },
    };
  });
  await ensureFonts(
    plan.map((p) => p.props.fontFamily),
    targets.map((t) => t.originalText).join(""),
  );
  // Während des Ladens kann sich etwas geändert haben – mit dem aktuellen Stand weiterarbeiten
  const all = api.getSceneElementsIncludingDeleted();
  const map = new Map(all.map((el) => [el.id, el]));
  const updates = new Map<string, El>();
  for (const { t: stale, props } of plan) {
    const t = map.get(stale.id);
    if (!isText(t)) continue;
    const container = t.containerId ? (updates.get(t.containerId) ?? map.get(t.containerId)) : undefined;
    if (container && container.type !== "arrow") {
      const { box, label } = measureIn(container, t, props);
      updates.set(t.id, newElementWith(t, { ...props, ...label } as never));
      if (box.width > container.width + 0.5 || box.height > container.height + 0.5) {
        updates.set(container.id, newElementWith(container, { width: Math.max(container.width, box.width), height: Math.max(container.height, box.height) }));
      }
    } else {
      const m = measureFree(t, props);
      if (container) {
        // Pfeilbeschriftung: um die bisherige Mitte
        const cx = t.x + t.width / 2;
        const cy = t.y + t.height / 2;
        updates.set(t.id, newElementWith(t, { ...props, text: m.text, width: m.width, height: m.height, x: cx - m.width / 2, y: cy - m.height / 2 } as never));
      } else updates.set(t.id, newElementWith(t, { ...props, ...m } as never));
    }
  }
  api.updateScene({ elements: withRoutes(all.map((el) => updates.get(el.id) ?? el)), captureUpdate: CaptureUpdateAction.IMMEDIATELY });
}

/* ---------- Hervorheben (farbiger Hintergrund hinter freiem Text) ---------- */

export const isHighlight = (el: El | undefined | null) => (el?.customData as { tb?: string } | undefined)?.tb === "highlight";

export async function setHighlight(api: ExcalidrawImperativeAPI, ids: readonly string[], color: string | null) {
  const all = api.getSceneElementsIncludingDeleted();
  const map = new Map(all.map((el) => [el.id, el]));
  const updates = new Map<string, El>();
  const added: El[] = [];
  const select: string[] = [];
  for (const t of textTargets(all, ids)) {
    const container = t.containerId ? map.get(t.containerId) : undefined;
    if (container && isHighlight(container)) {
      if (color) {
        updates.set(container.id, newElementWith(container, { backgroundColor: color }));
        select.push(container.id);
      } else {
        // Hervorhebung entfernen: Text wird wieder frei
        updates.set(container.id, newElementWith(container, { isDeleted: true, boundElements: [] }));
        updates.set(t.id, newElementWith(t, { containerId: null }));
        select.push(t.id);
      }
      continue;
    }
    if (container || !color) continue;
    const pad = { x: 8, y: 4 };
    const [box, label] = convertToExcalidrawElements(
      [
        {
          type: "rectangle",
          x: t.x - pad.x,
          y: t.y - pad.y,
          width: t.width + pad.x * 2,
          height: t.height + pad.y * 2,
          backgroundColor: color,
          fillStyle: "solid",
          strokeColor: "transparent",
          strokeWidth: 1,
          roughness: 0,
          roundness: { type: 3 },
          customData: { tb: "highlight" },
          label: { text: t.originalText, fontSize: t.fontSize, fontFamily: t.fontFamily, textAlign: t.textAlign, verticalAlign: "middle", lineHeight: t.lineHeight, strokeColor: t.strokeColor },
        } as never,
      ],
      { regenerateIds: true },
    );
    const l = label as ExcalidrawTextElement;
    const rect = { ...box!, boundElements: [{ type: "text" as const, id: t.id }], groupIds: t.groupIds, frameId: t.frameId } as El;
    updates.set(t.id, newElementWith(t, { containerId: rect.id, x: l.x, y: l.y, width: l.width, height: l.height, text: l.text, verticalAlign: "middle", autoResize: true } as never));
    added.push(rect);
    select.push(rect.id);
  }
  if (!updates.size && !added.length) return;
  // Hintergrund gehört unter den Text: direkt vor dem Text einsortieren
  const next: El[] = [];
  for (const el of all) {
    const rect = added.find((r) => (r.boundElements ?? []).some((b) => b.id === el.id));
    if (rect) next.push(rect);
    next.push(updates.get(el.id) ?? el);
  }
  api.updateScene({
    elements: next,
    appState: { selectedElementIds: Object.fromEntries(select.map((id) => [id, true])) } as never,
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
}
