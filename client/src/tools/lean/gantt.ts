import { newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";

import { gridOf, type Band } from "../grid";
import { HEAD, LINE, MUTED, type Builder, type Layout } from "./builder";

/**
 * Zeitplan (Gantt): Aufgaben als Balken über einer Zeitachse in Tagen, Kalenderwochen, Monaten oder Quartalen.
 *
 * Aufbau im Rahmen: Kopf (Projekt, Verantwortlich, Stand) · Zeitachse in zwei bis drei Stufen · je Aufgabe eine
 * Zeile (Bahn, g:"lane" – Zeilen +/− über grid.ts) · Fußzeile mit Hinweis.
 * Teile der Zeitachse tragen customData.ga (werden beim Wechsel der Darstellung neu gebaut), die Rahmendaten
 * customData.gantt = { scale, from, to, n }.
 * Balken (Rechtecke) und Meilensteine (Rauten) tragen ihre Termine in customData.gantt ({ s, e } bzw. { d },
 * JJJJ-MM-TT) – so bleiben sie beim Umschalten genau, und nach dem Ziehen rasten sie in die Zeitachse ein.
 * Tage sind Zahlen (Tage seit 1.1.1970, UTC): keine Zeitzonen, keine Sommerzeit.
 */

type El = ExcalidrawElement;
type Data = Record<string, unknown>;

export type GanttScale = "day" | "week" | "month" | "quarter";

export interface GanttOptions {
  scale: GanttScale;
  /** erster Tag (JJJJ-MM-TT); die Zeitachse beginnt am Anfang seiner Einheit */
  from: string;
  /** letzter Tag (JJJJ-MM-TT, einschließlich); die Zeitachse endet am Ende seiner Einheit */
  to: string;
  /** Anzahl Aufgabenzeilen (nur beim Einfügen) */
  rows: number;
}

/** Am Rahmen gespeichert: Darstellung, erster und letzter Tag der Zeitachse, Anzahl Spalten. */
export interface GanttMeta {
  scale: GanttScale;
  from: string;
  to: string;
  n: number;
}

export const SCALES: { scale: GanttScale; label: string; one: string; many: string }[] = [
  { scale: "day", label: "Tage", one: "Tag", many: "Tage" },
  { scale: "week", label: "Kalenderwochen", one: "Kalenderwoche", many: "Kalenderwochen" },
  { scale: "month", label: "Monate", one: "Monat", many: "Monate" },
  { scale: "quarter", label: "Quartale", one: "Quartal", many: "Quartale" },
];

/** Höchstens so viele Spalten (gut ein Jahr in Tagen) – sonst wird das Board zäh. */
export const MAX_UNITS = 370;
/** Ab so vielen Spalten warnt der Dialog (sehr breit). */
export const WIDE_UNITS = 120;
export const MAX_ROWS = 60;

const LW = 300; // Aufgabenspalte
const HEAD_H = 96;
const AH = 118; // Kopf der Zeitachse – immer gleich hoch, damit ein Wechsel der Darstellung nichts verschiebt
const ROW_H = 56;
const FOOT_H = 64;
const MIN_W = 1180; // so breit braucht der Kopf mindestens
const BASE_COL: Record<GanttScale, number> = { day: 40, week: 64, month: 104, quarter: 150 };
const UNIT_SIZE: Record<GanttScale, number> = { day: 13, week: 14, month: 15, quarter: 15 };

const TIER_BG = "#ebe7da";
const WEEKEND_HEAD = "#e4e0d3";
const WEEKEND = "#f4f2ec";
const GRID_LINE = "#ebe8df";
const ROW_LINE = "#e3dfd4";
const TODAY = "#e03131";
export const BAR = { bg: "#a5d8ff", stroke: "#1971c2" };
export const MILESTONE = { bg: "#ffc9c9", stroke: "#e03131" };
const SAMPLES = [
  { bg: "#b2f2bb", stroke: "#2f9e44" },
  { bg: "#ffec99", stroke: "#f08c00" },
];
const MIN_BAR_W = 6;
const TOL = 0.75;

export const GANTT_HINT =
  "Balken ziehen oder Länge ändern – sie rasten in die Zeitachse ein · neuer Balken: Rechteck in eine Zeile zeichnen oder Balken mit Strg+D kopieren · Raute = Meilenstein · rote Linie = heute · Zeilen +/−: Rahmen anklicken · Zeitachse ändern: Rahmen anklicken";

/* ---------- Kalender ---------- */

const DAY_MS = 86_400_000;
const MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const MON = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
const WD = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const pad2 = (v: number) => String(v).padStart(2, "0");
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const round2 = (v: number) => Math.round(v * 100) / 100;

const fromYmd = (y: number, m: number, d: number) => Date.UTC(y, m, d) / DAY_MS;
function ymd(day: number) {
  const t = new Date(day * DAY_MS);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth(), d: t.getUTCDate(), wd: (t.getUTCDay() + 6) % 7 };
}

/** JJJJ-MM-TT → Tageszahl (oder null bei ungültigem Datum). */
export function dayOf(iso: string | undefined | null): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? "");
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])];
  const day = fromYmd(y, mo, d);
  const back = ymd(day);
  return back.y === y && back.m === mo && back.d === d ? day : null;
}

/** Tageszahl → JJJJ-MM-TT */
export function isoOf(day: number): string {
  const { y, m, d } = ymd(Math.floor(day));
  return `${String(y).padStart(4, "0")}-${pad2(m + 1)}-${pad2(d)}`;
}

/** Tageszahl → TT.MM.JJJJ */
export function deDate(day: number): string {
  const { y, m, d } = ymd(day);
  return `${pad2(d)}.${pad2(m + 1)}.${y}`;
}

/** Heute nach der Uhr dieses Rechners. */
export function todayDay(now = new Date()): number {
  return fromYmd(now.getFullYear(), now.getMonth(), now.getDate());
}

/** Kalenderwoche nach ISO 8601 (wie in Deutschland üblich): Woche beginnt Montag, KW 1 enthält den 4. Januar. */
export function isoWeek(day: number): { week: number; year: number } {
  const thursday = day - ymd(day).wd + 3;
  const year = ymd(thursday).y;
  return { week: Math.floor((thursday - fromYmd(year, 0, 1)) / 7) + 1, year };
}

/** Anfang der Einheit (Tag, Woche ab Montag, Monat, Quartal), in der `day` liegt. */
export function unitStart(scale: GanttScale, day: number): number {
  const p = ymd(day);
  if (scale === "day") return day;
  if (scale === "week") return day - p.wd;
  if (scale === "month") return fromYmd(p.y, p.m, 1);
  return fromYmd(p.y, p.m - (p.m % 3), 1);
}

/** Anfang der Einheit, die `n` Einheiten nach der an `start` beginnenden liegt. */
export function addUnits(scale: GanttScale, start: number, n: number): number {
  if (scale === "day") return start + n;
  if (scale === "week") return start + 7 * n;
  const p = ymd(start);
  return fromYmd(p.y, p.m + (scale === "month" ? n : 3 * n), 1);
}

/** Tag um `n` Einheiten verschieben – die Lage in der Einheit bleibt (am Monatsende gekürzt: 31.1. + 1 Monat = 28.2.). */
export function shiftDay(scale: GanttScale, day: number, n: number): number {
  const u = unitStart(scale, day);
  const target = addUnits(scale, u, n);
  const len = addUnits(scale, target, 1) - target;
  return target + Math.min(day - u, len - 1);
}

/** Zeitachse für einen Zeitraum: Anfang der ersten bis Ende der letzten Einheit (Ende ausschließlich). */
export function axisRange(scale: GanttScale, from: string, to: string): { start: number; end: number } | null {
  const a = dayOf(from);
  const b = dayOf(to);
  if (a === null || b === null || b < a) return null;
  return { start: unitStart(scale, a), end: addUnits(scale, unitStart(scale, b), 1) };
}

/** Anzahl Spalten (zählt höchstens bis `cap`). */
export function unitCount(scale: GanttScale, start: number, end: number, cap = MAX_UNITS + 1): number {
  let n = 0;
  for (let u = start; u < end && n < cap; u = addUnits(scale, u, 1)) n++;
  return n;
}

/** Vorschlag für den Zeitraum ab heute: 4 Wochen in Tagen, 13 KW, 12 Monate, 8 Quartale. */
export function defaultRange(scale: GanttScale, today: number): { from: string; to: string } {
  const counts: Record<GanttScale, number> = { day: 4, week: 13, month: 12, quarter: 8 };
  if (scale === "day") {
    const monday = unitStart("week", today);
    return { from: isoOf(monday), to: isoOf(monday + 7 * counts.day - 1) };
  }
  const start = unitStart(scale, today);
  return { from: isoOf(start), to: isoOf(addUnits(scale, start, counts[scale]) - 1) };
}

/** Kurzbeschreibung einer Einheit für Hinweise, z. B. „KW 50/2026“, „Dezember 2026“, „Q4/2026“. */
export function unitName(scale: GanttScale, day: number): string {
  const p = ymd(day);
  if (scale === "day") return `${WD[p.wd]} ${deDate(day)}`;
  if (scale === "week") {
    const w = isoWeek(day);
    return `KW ${w.week}/${w.year}`;
  }
  if (scale === "month") return `${MONTHS[p.m]} ${p.y}`;
  return `Q${Math.floor(p.m / 3) + 1}/${p.y}`;
}

/* ---------- Zeitachse ---------- */

export interface Unit {
  start: number;
  end: number;
  /** Beschriftungen von lang nach kurz – genommen wird die erste, die in die Spalte passt */
  labels: string[];
  weekend?: boolean;
}

export interface Group {
  from: number;
  to: number;
  labels: string[];
}

export interface Axis {
  scale: GanttScale;
  start: number;
  end: number;
  units: Unit[];
  /** Gruppenzeilen über den Spalten, von oben nach unten */
  tiers: Group[][];
}

function groupBy(units: Unit[], key: (u: Unit) => string, labels: (u: Unit) => string[]): Group[] {
  const out: (Group & { key: string })[] = [];
  units.forEach((u, i) => {
    const k = key(u);
    const last = out[out.length - 1];
    if (last && last.key === k) last.to = i + 1;
    else out.push({ key: k, from: i, to: i + 1, labels: labels(u) });
  });
  return out.map(({ from, to, labels: l }) => ({ from, to, labels: l }));
}

/** Spalten und Gruppenzeilen; Wochen gehören zum Monat/Jahr ihres Donnerstags (wie die KW nach ISO 8601). */
export function buildAxis(scale: GanttScale, start: number, end: number): Axis {
  const units: Unit[] = [];
  for (let u = start; u < end && units.length < MAX_UNITS; u = addUnits(scale, u, 1)) {
    const next = addUnits(scale, u, 1);
    const p = ymd(u);
    if (scale === "day") units.push({ start: u, end: next, labels: [`${WD[p.wd]}\n${p.d}`, `${p.d}`], weekend: p.wd >= 5 });
    else if (scale === "week") {
      const w = isoWeek(u).week;
      units.push({ start: u, end: next, labels: [`KW ${w}\n${pad2(p.d)}.${pad2(p.m + 1)}.`, `KW ${w}`, `${w}`] });
    } else if (scale === "month") units.push({ start: u, end: next, labels: [MONTHS[p.m]!, MON[p.m]!, MON[p.m]!.slice(0, 1)] });
    else units.push({ start: u, end: next, labels: [`Q${p.m / 3 + 1}\n${MON[p.m]}–${MON[p.m + 2]}`, `Q${p.m / 3 + 1}`] });
  }
  const last = units[units.length - 1];
  const axisEnd = last ? last.end : start;
  const thursday = (u: Unit) => ymd(u.start + 3);
  const year = (y: number) => [`${y}`, `’${String(y).slice(2)}`, ""];
  let tiers: Group[][];
  if (scale === "day") {
    tiers = [
      groupBy(units, (u) => `${ymd(u.start).y}-${ymd(u.start).m}`, (u) => {
        const p = ymd(u.start);
        return [`${MONTHS[p.m]} ${p.y}`, `${MON[p.m]} ${p.y}`, MON[p.m]!, ""];
      }),
      groupBy(units, (u) => {
        const w = isoWeek(u.start);
        return `${w.year}-${w.week}`;
      }, (u) => {
        const w = isoWeek(u.start).week;
        return [`KW ${w}`, `${w}`, ""];
      }),
    ];
  } else if (scale === "week") {
    tiers = [
      groupBy(units, (u) => `${thursday(u).y}`, (u) => year(thursday(u).y)),
      groupBy(units, (u) => `${thursday(u).y}-${thursday(u).m}`, (u) => [MONTHS[thursday(u).m]!, MON[thursday(u).m]!, ""]),
    ];
  } else if (scale === "month") {
    tiers = [
      groupBy(units, (u) => `${ymd(u.start).y}`, (u) => year(ymd(u.start).y)),
      groupBy(units, (u) => `${ymd(u.start).y}-${Math.floor(ymd(u.start).m / 3)}`, (u) => {
        const q = Math.floor(ymd(u.start).m / 3) + 1;
        return [`${q}. Quartal`, `Q${q}`, ""];
      }),
    ];
  } else {
    tiers = [groupBy(units, (u) => `${ymd(u.start).y}`, (u) => year(ymd(u.start).y))];
  }
  return { scale, start, end: axisEnd, units, tiers };
}

const axisCache = new Map<string, Axis>();
/** Zeitachse aus den Rahmendaten (zwischengespeichert – der Abgleich läuft bei jeder Änderung). */
export function axisOfMeta(meta: GanttMeta): Axis | null {
  const key = `${meta.scale}|${meta.from}|${meta.to}`;
  const hit = axisCache.get(key);
  if (hit) return hit;
  const range = axisRange(meta.scale, meta.from, meta.to);
  if (!range) return null;
  const axis = buildAxis(meta.scale, range.start, range.end);
  if (axisCache.size > 50) axisCache.clear();
  axisCache.set(key, axis);
  return axis;
}

/** Spaltenbreite: Grundbreite der Einheit, bei wenigen Spalten breiter, damit der Kopf Platz hat. */
export function colWidth(scale: GanttScale, n: number, lw = LW): number {
  return Math.max(BASE_COL[scale], Math.ceil((MIN_W - lw) / Math.max(1, n)));
}

/** x eines (auch gebrochenen) Tages; außerhalb der Zeitachse am Rand. */
export function xOfDay(axis: Axis, x0: number, colW: number, day: number): number {
  const n = axis.units.length;
  if (!n || day <= axis.start) return x0;
  if (day >= axis.end) return x0 + n * colW;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (axis.units[mid]!.start <= day) lo = mid;
    else hi = mid - 1;
  }
  const u = axis.units[lo]!;
  return x0 + (lo + (day - u.start) / (u.end - u.start)) * colW;
}

/** Tag (gebrochen) an der Stelle x. */
export function dayOfX(axis: Axis, x0: number, colW: number, x: number): number {
  const n = axis.units.length;
  const f = (x - x0) / colW;
  if (!n || f <= 0) return axis.start;
  if (f >= n) return axis.end;
  const i = Math.min(n - 1, Math.floor(f));
  const u = axis.units[i]!;
  return u.start + (f - i) * (u.end - u.start);
}

/** Spaltengrenze i (0 … n) als Tag. */
const boundary = (axis: Axis, i: number) => (i >= axis.units.length ? axis.end : axis.units[Math.max(0, i)]!.start);

/** Beschriftung, die passt (grob geschätzte Breite), sonst leer. */
function fit(labels: string[], w: number, size: number, h: number, bold = false): string {
  for (const label of labels) {
    const lines = label.split("\n");
    const tw = Math.max(...lines.map((l) => l.length)) * size * (bold ? 0.62 : 0.56) + 10;
    const th = lines.length * size * 1.25 + 6;
    if (tw <= w && th <= h) return label;
  }
  return "";
}

/* ---------- Vorlage ---------- */

/** Geometrie einer bestehenden Vorlage (relativ zum Rahmen) – zum Neuaufbau der Zeitachse. */
export interface GanttGeo {
  lw: number;
  headH: number;
  ah: number;
  /** Zeilen: Oberkante relativ zum Rahmen, Höhe */
  lanes: [number, number][];
  footH: number;
  /** Texte der Aufgabenzeilen (nur beim Einfügen) */
  labels?: string[];
}

function defaultGeo(rows: number): GanttGeo {
  const n = clamp(Math.round(rows) || 1, 1, MAX_ROWS);
  return { lw: LW, headH: HEAD_H, ah: AH, lanes: Array.from({ length: n }, (_, i) => [HEAD_H + AH + i * ROW_H, ROW_H] as [number, number]), footH: FOOT_H };
}

/** Rahmendaten und Zeitachse aus den Einstellungen (ungültiger Zeitraum → Vorschlag ab heute). */
export function ganttPlan(opts: GanttOptions, today: number): { meta: GanttMeta; axis: Axis } {
  const range = axisRange(opts.scale, opts.from, opts.to) ?? (() => {
    const d = defaultRange(opts.scale, today);
    return axisRange(opts.scale, d.from, d.to)!;
  })();
  const axis = buildAxis(opts.scale, range.start, range.end);
  return { axis, meta: { scale: opts.scale, from: isoOf(axis.start), to: isoOf(axis.end - 1), n: axis.units.length } };
}

/**
 * Vorlage „Zeitplan“. Mit `geo` (Neuaufbau einer bestehenden Vorlage) ohne Beispielbalken und mit deren Zeilen.
 * `today` setzt die rote Linie.
 */
export function ganttLayout(opts: GanttOptions, today: number, geo?: GanttGeo): Layout {
  const g = geo ?? defaultGeo(opts.rows);
  const { axis, meta } = ganttPlan(opts, today);
  const n = axis.units.length;
  const colW = colWidth(opts.scale, n, g.lw);
  const tw = n * colW;
  const W = g.lw + tw;
  const lastLane = g.lanes[g.lanes.length - 1]!;
  const H = lastLane[0] + lastLane[1] + g.footH;
  return {
    name: "Zeitplan",
    width: W,
    height: H,
    grid: { lanes: true },
    meta: { gantt: meta },
    build: (b, x, y) => {
      head(b, x, y, W, g.headH, today);
      axisParts(b, x, y, g, axis, colW, today);
      g.lanes.forEach(([ly, lh], i) => {
        b.field(x, y + ly, g.lw, lh, { bg: HEAD, data: { g: "lane" } });
        b.text(x + 18, y + ly + lh / 2 - 11, g.labels?.[i] ?? `Aufgabe ${i + 1}`, { size: 18, locked: false, wrap: g.lw - 36, data: { ph: "Aufgabe" } });
      });
      if (!geo) samples(b, x + g.lw, y, g, axis, colW);
      return [];
    },
  };
}

/** Kopf: Titel über der Aufgabenspalte, Projekt, Verantwortlich, Stand (füllt bis zum Rand und wächst mit). */
function head(b: Builder, x: number, y: number, w: number, h: number, today: number) {
  b.field(x, y, LW, h, { bg: HEAD });
  b.text(x + 24, y + h / 2 - 22, "Zeitplan", { size: 34 });
  const fields: [string, number, string][] = [
    ["Projekt", 420, "Projekt eintragen"],
    ["Verantwortlich", 260, "Name"],
    ["Stand", 0, deDate(today)],
  ];
  let fx = x + LW;
  fields.forEach(([label, fw0, placeholder], i) => {
    const last = i === fields.length - 1;
    const fw = last ? Math.max(120, x + w - fx) : fw0;
    b.field(fx, y, fw, h, { bg: HEAD, ...(last ? { data: { gh: "flex" } } : {}) });
    b.text(fx + 16, y + 12, label, { size: 14, color: MUTED });
    b.text(fx + 16, y + 42, placeholder, { size: 20, locked: false, wrap: (last ? 200 : fw) - 32 });
    fx += fw;
  });
}

/** Alles, was zur Zeitachse gehört (ga): Ecke, Gruppen, Spalten, Fläche, Wochenenden, Linien, Zeilen, heute, Fußzeile. */
function axisParts(b: Builder, x: number, y: number, g: GanttGeo, axis: Axis, colW: number, today: number) {
  const n = axis.units.length;
  const x0 = x + g.lw;
  const tw = n * colW;
  const top = y + g.headH;
  const bodyTop = top + g.ah;
  const lastLane = g.lanes[g.lanes.length - 1]!;
  const bodyBottom = y + lastLane[0] + lastLane[1];
  const footBottom = bodyBottom + g.footH;
  const k = g.ah / AH; // Kopf skaliert (Rahmen vergrößert) → Stufen anteilig
  const tierH = (axis.tiers.length === 2 ? 34 : 48) * k;
  const unitH = g.ah - axis.tiers.length * tierH;

  b.field(x, top, g.lw, g.ah, { bg: HEAD, data: { ga: "corner" } });
  b.text(x + 18, top + g.ah / 2 - 12, "Aufgaben", { size: 18, bold: true, data: { ga: "label" } });
  let ty = top;
  for (const tier of axis.tiers) {
    for (const grp of tier) {
      const gx = x0 + grp.from * colW;
      const gw = (grp.to - grp.from) * colW;
      const text = fit(grp.labels, gw, 15, tierH, true);
      if (text) b.label(gx, ty, gw, tierH, text, { bg: TIER_BG, stroke: LINE, bold: true, size: 15, data: { ga: "tier" } });
      else b.field(gx, ty, gw, tierH, { bg: TIER_BG, data: { ga: "tier" } });
    }
    ty += tierH;
  }
  const size = UNIT_SIZE[axis.scale];
  axis.units.forEach((u, i) => {
    const text = fit(u.labels, colW, size, unitH);
    const opts = { bg: u.weekend ? WEEKEND_HEAD : HEAD, data: { ga: "unit" } };
    if (text) b.label(x0 + i * colW, ty, colW, unitH, text, { ...opts, stroke: LINE, size });
    else b.field(x0 + i * colW, ty, colW, unitH, opts);
  });

  // Fläche (Bezug für die Zeitachse: x und Breite), Wochenenden, Linien – bis in die Fußzeile, damit sie mit neuen Zeilen wachsen
  b.field(x0, bodyTop, tw, footBottom - bodyTop, { bg: "#ffffff", stroke: "transparent", data: { ga: "area" } });
  for (let i = 0; i < n; i++) {
    if (!axis.units[i]!.weekend || (i > 0 && axis.units[i - 1]!.weekend)) continue;
    let j = i;
    while (j + 1 < n && axis.units[j + 1]!.weekend) j++;
    b.field(x0 + i * colW, bodyTop, (j - i + 1) * colW, footBottom - bodyTop, { bg: WEEKEND, stroke: "transparent", data: { ga: "shade" } });
  }
  const strong = new Set<number>();
  for (const tier of axis.tiers) for (const grp of tier) if (grp.from > 0) strong.add(grp.from);
  for (let i = 1; i < n; i++) b.vline(x0 + i * colW, bodyTop, footBottom - bodyTop, { color: strong.has(i) ? LINE : GRID_LINE, data: { ga: "line" } });
  for (const [ly, lh] of g.lanes) b.field(x0, y + ly, tw, lh, { bg: "transparent", stroke: ROW_LINE, data: { ga: "row" } });

  const inRange = today >= axis.start && today < axis.end;
  const tx = inRange ? xOfDay(axis, x0, colW, today + 0.5) : x0;
  b.line(tx, bodyTop, 0, footBottom - bodyTop, 2, { color: TODAY, opacity: inRange ? 100 : 0, data: { ga: "today", gd: isoOf(today) } });

  b.field(x, bodyBottom, g.lw + tw, g.footH, { bg: HEAD, data: { ga: "foot" } });
  b.text(x + 20, bodyBottom + 14, GANTT_HINT, { size: 14, color: MUTED, wrap: g.lw + tw - 40, data: { ga: "hint" } });
}

/** Beispiel: zwei Balken und ein Meilenstein, damit man sieht, wie es geht. */
function samples(b: Builder, x0: number, y: number, g: GanttGeo, axis: Axis, colW: number) {
  const n = axis.units.length;
  const at = (f: number) => clamp(Math.round(f * n), 0, n);
  const spans: [number, number][] = [
    [0, Math.max(1, at(0.3))],
    [Math.min(n - 1, at(0.2)), Math.max(Math.min(n - 1, at(0.2)) + 1, at(0.55))],
  ];
  spans.forEach(([l, r], i) => {
    const lane = g.lanes[i];
    if (!lane) return;
    const h = Math.round(lane[1] * 0.62);
    const s = boundary(axis, l);
    const e = boundary(axis, r) - 1;
    b.shape("rectangle", x0 + l * colW, y + lane[0] + (lane[1] - h) / 2, (r - l) * colW, h, { ...SAMPLES[i]!, data: { gantt: { s: isoOf(s), e: isoOf(e) } } });
  });
  const lane = g.lanes[2];
  if (!lane) return;
  const u = axis.units[Math.min(n - 1, at(0.62))]!;
  const d = u.start + Math.floor((u.end - u.start) / 2);
  const size = Math.round(lane[1] * 0.5);
  const cx = xOfDay(axis, x0, colW, d + 0.5);
  b.shape("diamond", cx - size / 2, y + lane[0] + (lane[1] - size) / 2, size, size, { ...MILESTONE, data: { gantt: { d: isoOf(d) } } });
}

/* ---------- bestehende Zeitpläne ---------- */

type Cd = { tb?: string; tpl?: string; ga?: string; gh?: string; gd?: string; off?: [number, number]; gantt?: { s?: string; e?: string; d?: string } | GanttMeta };
const cdOf = (el: El) => (el.customData ?? {}) as Cd;

export interface GanttFrame {
  frame: El;
  meta: GanttMeta;
  axis: Axis;
  x0: number;
  colW: number;
  tw: number;
  lanes: Band[];
  area: El;
  corner: El | null;
  foot: El | null;
  today: El | null;
  flex: El | null;
}

export const isGanttFrame = (el: El | undefined | null): boolean =>
  !!el && el.type === "frame" && !el.isDeleted && cdOf(el).tb === "lean" && !!(cdOf(el).gantt as GanttMeta | undefined)?.scale;

/** Zeitachse und Zeilen eines Zeitplan-Rahmens (oder null). */
export function ganttOf(all: readonly El[], frame: El): GanttFrame | null {
  if (!isGanttFrame(frame)) return null;
  const meta = cdOf(frame).gantt as GanttMeta;
  const axis = axisOfMeta(meta);
  if (!axis || !axis.units.length) return null;
  let area: El | null = null;
  let corner: El | null = null;
  let foot: El | null = null;
  let today: El | null = null;
  let flex: El | null = null;
  for (const el of all) {
    if (el.isDeleted) continue;
    const cd = cdOf(el);
    if (cd.tpl !== frame.id) continue;
    if (cd.ga === "area") area = el;
    else if (cd.ga === "corner") corner = el;
    else if (cd.ga === "foot") foot = el;
    else if (cd.ga === "today") today = el;
    else if (cd.gh === "flex") flex = el;
  }
  if (!area) return null;
  const colW = area.width / axis.units.length;
  return { frame, meta, axis, x0: area.x, colW, tw: area.width, lanes: gridOf(all, frame.id)?.lanes ?? [], area, corner, foot, today, flex };
}

/** Lage eines Balkens aus seinen Terminen (Ende einschließlich); ganz außerhalb → schmaler Streifen am Rand. */
export function barBox(g: GanttFrame, s: number, e: number): { x: number; w: number } {
  const x = xOfDay(g.axis, g.x0, g.colW, s);
  const w = Math.max(MIN_BAR_W, xOfDay(g.axis, g.x0, g.colW, e + 1) - x);
  return { x: Math.min(x, g.x0 + g.tw - w), w };
}

/** Mitte eines Meilensteins (Mitte seines Tages). */
export const msCenter = (g: GanttFrame, d: number) => xOfDay(g.axis, g.x0, g.colW, d + 0.5);

/** Geometrie für den Neuaufbau (relativ zum Rahmen). */
export function ganttGeoOf(all: readonly El[], frameId: string): GanttGeo | null {
  const frame = all.find((el) => el.id === frameId);
  const g = frame ? ganttOf(all, frame) : null;
  if (!g || !g.corner || !g.foot || !g.lanes.length) return null;
  return {
    lw: g.x0 - g.frame.x,
    headH: g.corner.y - g.frame.y,
    ah: g.corner.height,
    lanes: g.lanes.map((l) => [l.start - g.frame.y, l.size]),
    footH: g.foot.height,
  };
}

/* ---------- Abgleich: Balken und Meilensteine einrasten, rote Linie ---------- */

interface Item {
  el: El;
  lane: number;
  kind: "bar" | "ms";
  s: number;
  e: number;
  changed: boolean;
}

/**
 * Nach jeder Änderung (nicht während des Ziehens): Balken und Meilensteine in Zeitplan-Rahmen einrasten.
 * - neu (Rechteck/Raute in eine Zeile gezeichnet, aus einem anderen Zeitplan): Kanten auf die Spalten, Termine daraus
 * - verschoben: um ganze Spalten (Termine wandern um Tage/Wochen/Monate/Quartale, Dauer bleibt)
 * - Länge geändert: die gezogene Kante rastet auf eine Spaltengrenze, die andere behält ihren Termin
 * - senkrecht mittig in die Zeile; liegt ein neuer Balken genau auf einem anderen (Strg+D), rutscht er eine Zeile tiefer
 * - die rote Linie wandert auf heute (nur vorwärts – zwei Rechner in verschiedenen Zeitzonen schaukeln sich nicht auf)
 * Ergebnis: geänderte Elemente (Rückgängig bleibt beim eigentlichen Verschieben).
 */
export function ganttSync(all: readonly El[], today: number): El[] {
  const frames = all.filter(isGanttFrame);
  if (!frames.length) return [];
  const patches = new Map<string, Record<string, unknown>>();
  const patch = (el: El, p: Record<string, unknown>) => patches.set(el.id, { ...(patches.get(el.id) ?? {}), ...p });
  const byId = new Map(all.map((el) => [el.id, el]));
  for (const frame of frames) {
    const g = ganttOf(all, frame);
    if (g) syncFrame(g, all, byId, today, patch);
  }
  return [...patches].map(([id, p]) => newElementWith(byId.get(id)!, p as never));
}

function syncFrame(g: GanttFrame, all: readonly El[], byId: Map<string, El>, today: number, patch: (el: El, p: Record<string, unknown>) => void) {
  const { axis, x0, colW, lanes, frame } = g;
  const n = axis.units.length;
  const right = x0 + g.tw;
  const scale = axis.scale;
  const edge = (x: number) => clamp(Math.round((x - x0) / colW), 0, n);
  const items: Item[] = [];

  for (const el of all) {
    if (el.isDeleted || el.locked || el.frameId !== frame.id || el.groupIds.length) continue;
    if (el.type !== "rectangle" && el.type !== "diamond") continue;
    const cd = cdOf(el);
    const dates = cd.gantt as { s?: string; e?: string; d?: string } | undefined;
    // nur Balken/Meilensteine und schlichte Formen – keine Post-its, Tabellen, Flussdiagramm-Formen
    if (!dates && (cd.tb !== undefined || cd.tpl !== undefined)) continue;
    const cx = el.x + el.width / 2;
    const cy = el.y + el.height / 2;
    if (cx < x0 || cx > right) continue;
    const lane = lanes.findIndex((l) => cy >= l.start && cy < l.start + l.size);
    if (lane < 0) continue;
    const own = cd.tpl === frame.id;
    if (el.type === "rectangle") {
      const s0 = own ? dayOf(dates?.s) : null;
      const e0 = own ? dayOf(dates?.e) : null;
      const fromEdges = (): [number, number] => {
        let l = edge(el.x);
        let r = edge(el.x + el.width);
        if (l >= n) l = n - 1;
        if (r <= l) r = l + 1;
        return [boundary(axis, l), boundary(axis, r) - 1];
      };
      let s: number;
      let e: number;
      if (s0 === null || e0 === null || e0 < s0) [s, e] = fromEdges();
      else {
        const ex = barBox(g, s0, e0);
        const dl = Math.abs(el.x - ex.x) > TOL;
        const dr = Math.abs(el.x + el.width - (ex.x + ex.w)) > TOL;
        const inside = e0 >= axis.start && s0 < axis.end;
        if (!dl && !dr) [s, e] = [s0, e0];
        else if (!inside) [s, e] = fromEdges();
        else if (Math.abs(el.width - ex.w) <= TOL) {
          const k = Math.round((el.x - ex.x) / colW);
          s = shiftDay(scale, s0, k);
          e = Math.max(s, shiftDay(scale, e0 + 1, k) - 1);
        } else {
          s = dl ? boundary(axis, Math.min(edge(el.x), n - 1)) : s0;
          let end = dr ? boundary(axis, Math.max(edge(el.x + el.width), 1)) : e0 + 1;
          if (end <= s) end = addUnits(scale, unitStart(scale, s), 1);
          e = end - 1;
        }
      }
      items.push({ el, lane, kind: "bar", s, e, changed: s !== s0 || e !== e0 });
    } else {
      const d0 = own ? dayOf(dates?.d) : null;
      const at = clamp(Math.floor(dayOfX(axis, x0, colW, cx)), axis.start, axis.end - 1);
      let d: number;
      if (d0 === null) d = at;
      else {
        const ex = msCenter(g, d0);
        const inside = d0 >= axis.start && d0 < axis.end;
        if (Math.abs(cx - ex) <= TOL) d = d0;
        else if (!inside) d = at;
        else d = shiftDay(scale, d0, Math.round((cx - ex) / colW));
      }
      items.push({ el, lane, kind: "ms", s: d, e: d, changed: d !== d0 });
    }
  }

  // Neu oder verschoben und genau auf einem anderen (Strg+D kopiert an dieselbe Stelle): eine freie Zeile tiefer
  const moved = (it: Item) => it.changed || Math.abs(it.el.y + it.el.height / 2 - (lanes[it.lane]!.start + lanes[it.lane]!.size / 2)) > TOL;
  for (const it of items) {
    if (!moved(it)) continue;
    const twin = items.some((o) => o !== it && o.kind === it.kind && o.lane === it.lane && o.s === it.s && o.e === it.e && !moved(o));
    if (!twin) continue;
    for (let l = it.lane + 1; l < lanes.length; l++) {
      if (!items.some((o) => o !== it && o.lane === l && o.s <= it.e && it.s <= o.e)) {
        it.lane = l;
        break;
      }
    }
  }

  for (const it of items) {
    const { el } = it;
    const lane = lanes[it.lane]!;
    const cd = cdOf(el);
    const fresh = !(cd.gantt && cd.tpl === frame.id);
    let x: number;
    let w: number;
    let h: number;
    if (it.kind === "bar") {
      ({ x, w } = barBox(g, it.s, it.e));
      h = fresh ? Math.round(lane.size * 0.62) : clamp(el.height, 10, Math.max(10, lane.size - 8));
    } else {
      h = fresh ? Math.round(lane.size * 0.5) : clamp(Math.max(el.width, el.height), 12, Math.max(12, lane.size - 8));
      w = h;
      x = msCenter(g, it.s) - w / 2;
    }
    const y = lane.start + (lane.size - h) / 2;
    const p: Record<string, unknown> = {};
    if (Math.abs(el.x - x) > 0.01) p.x = x;
    if (Math.abs(el.y - y) > 0.01) p.y = y;
    if (Math.abs(el.width - w) > 0.01) p.width = w;
    if (Math.abs(el.height - h) > 0.01) p.height = h;
    const dates = it.kind === "bar" ? { s: isoOf(it.s), e: isoOf(it.e) } : { d: isoOf(it.s) };
    const old = cd.gantt as { s?: string; e?: string; d?: string } | undefined;
    if (fresh || old?.s !== dates.s || old?.e !== dates.e || old?.d !== dates.d) {
      const { gantt: _old, ...rest } = cd;
      p.customData = { ...rest, tpl: frame.id, gantt: dates };
    }
    if (fresh && el.backgroundColor === "transparent") {
      const look = it.kind === "bar" ? BAR : MILESTONE;
      Object.assign(p, { backgroundColor: look.bg, strokeColor: look.stroke, fillStyle: "solid", strokeWidth: 1 });
    }
    if (!Object.keys(p).length) continue;
    patch(el, p);
    // Beschriftung mittig halten
    const label = el.boundElements?.find((b) => b.type === "text");
    const t = label ? byId.get(label.id) : undefined;
    if (t && !t.isDeleted) {
      const tx = x + (w - t.width) / 2;
      const ty = y + (h - t.height) / 2;
      if (Math.abs(t.x - tx) > 0.01 || Math.abs(t.y - ty) > 0.01) patch(t, { x: tx, y: ty });
    }
  }

  // rote Linie: heute
  const line = g.today;
  if (line) {
    const cd = cdOf(line);
    const stored = dayOf(cd.gd);
    if (stored === null || today > stored) {
      const inRange = today >= axis.start && today < axis.end;
      const x = inRange ? xOfDay(axis, x0, colW, today + 0.5) : x0;
      const off = Array.isArray(cd.off) ? cd.off : [0, line.y - frame.y];
      patch(line, { x, opacity: inRange ? 100 : 0, customData: { ...cd, gd: isoOf(today), off: [round2(x - frame.x), off[1]] } });
    }
  }
}

/* ---------- Zeitachse wechseln ---------- */

/** Wie viele Balken/Meilensteine liegen ganz außerhalb eines neuen Zeitraums? (Hinweis im Dialog) */
export function outsideCount(all: readonly El[], frameId: string, opts: Pick<GanttOptions, "scale" | "from" | "to">): number {
  const range = axisRange(opts.scale, opts.from, opts.to);
  if (!range) return 0;
  let count = 0;
  for (const el of all) {
    if (el.isDeleted || cdOf(el).tpl !== frameId) continue;
    const dates = cdOf(el).gantt as { s?: string; e?: string; d?: string } | undefined;
    if (!dates) continue;
    const s = dayOf(dates.s ?? dates.d);
    const e = dayOf(dates.e ?? dates.d);
    if (s === null || e === null) continue;
    if (e < range.start || s >= range.end) count++;
  }
  return count;
}

/**
 * Zeitachse ersetzen: alte Achsenteile (ga) löschen, neue (`fresh`, gebaut mit derselben Geometrie) an ihre Stelle,
 * Rahmen und Kopf in der Breite anpassen, Balken und Meilensteine nach ihren Terminen setzen, übrige Inhalte in der
 * Zeitachse nach dem Datum unter ihrer Mitte verschieben (rechts daneben: um die Breitenänderung).
 */
export function replaceAxis(all: readonly El[], frameId: string, fresh: readonly El[], meta: GanttMeta): El[] | null {
  const frame = all.find((el) => el.id === frameId);
  const old = frame ? ganttOf(all, frame) : null;
  if (!frame || !old) return null;
  const tmpArea = fresh.find((el) => cdOf(el).ga === "area");
  const axis = axisOfMeta(meta);
  if (!tmpArea || !axis) return null;
  const tmpFrameId = cdOf(tmpArea).tpl;
  const gaIds = new Set(fresh.filter((el) => cdOf(el).ga).map((el) => el.id));
  const added = fresh
    .filter((el) => gaIds.has(el.id) || (el.type === "text" && el.containerId && gaIds.has(el.containerId)))
    .map((el) => ({ ...el, frameId: frame.id, customData: { ...cdOf(el), tpl: frame.id } }) as El);
  if (!tmpFrameId || !added.length) return null;
  const dW = tmpArea.width - old.tw;
  const next: GanttFrame = { ...old, meta, axis, colW: tmpArea.width / meta.n, tw: tmpArea.width };

  const patches = new Map<string, Record<string, unknown>>();
  const patch = (el: El, p: Record<string, unknown>) => patches.set(el.id, { ...(patches.get(el.id) ?? {}), ...p });
  // alte Zeitachse weg (ohne tpl: der Abgleich führt sie nicht als „einzeln gelöscht“, Rückgängig holt alles zurück)
  const gone = new Set<string>();
  for (const el of all) {
    if (el.isDeleted || cdOf(el).tpl !== frame.id || !cdOf(el).ga) continue;
    gone.add(el.id);
    for (const b of el.boundElements ?? []) if (b.type === "text") gone.add(b.id);
  }
  for (const id of gone) {
    const el = all.find((e) => e.id === id)!;
    const { tpl: _tpl, ...rest } = cdOf(el);
    patch(el, { isDeleted: true, customData: rest });
  }
  if (old.flex) patch(old.flex, { width: Math.max(120, old.flex.width + dW) });
  patch(frame, {
    width: frame.width + dW,
    customData: { ...cdOf(frame), gantt: meta, size: [round2(frame.width + dW), round2(frame.height)] },
  });

  // Inhalte neu setzen: Einheiten (äußerste Gruppe oder Element; Beschriftungen folgen ihrem Container)
  const byId = new Map(all.map((el) => [el.id, el]));
  const axisTop = old.corner ? old.corner.y : old.lanes[0]?.start ?? frame.y;
  const units = new Map<string, El[]>();
  for (const el of all) {
    if (el.isDeleted || el.id === frame.id || gone.has(el.id)) continue;
    if (el.frameId !== frame.id && cdOf(el).tpl !== frame.id) continue;
    if (el.type === "text" && el.containerId) continue;
    if (el.locked && cdOf(el).tpl === frame.id) continue; // Vorlage: Kopf und Aufgabenspalte bleiben
    if ((el.customData as { conn?: unknown } | undefined)?.conn) continue; // Verbinder werden neu gezogen
    const key = el.groupIds.length ? `g:${el.groupIds[el.groupIds.length - 1]}` : el.id;
    units.set(key, [...(units.get(key) ?? []), el]);
  }
  const move = (el: El, dx: number, p: Record<string, unknown> = {}) => {
    patch(el, { x: el.x + dx, ...p });
    for (const b of el.boundElements ?? []) {
      const t = b.type === "text" ? byId.get(b.id) : undefined;
      if (!t || t.isDeleted) continue;
      const w = (p.width as number | undefined) ?? el.width;
      patch(t, { x: el.x + dx + (w - t.width) / 2 });
    }
  };
  for (const members of units.values()) {
    const one = members.length === 1 ? members[0]! : null;
    const dates = one ? (cdOf(one).gantt as { s?: string; e?: string; d?: string } | undefined) : undefined;
    if (one && one.type === "rectangle" && dates?.s && dates.e && cdOf(one).tpl === frame.id) {
      const s = dayOf(dates.s);
      const e = dayOf(dates.e);
      if (s !== null && e !== null) {
        const box = barBox(next, s, e);
        move(one, box.x - one.x, { width: box.w });
        continue;
      }
    }
    if (one && one.type === "diamond" && dates?.d && cdOf(one).tpl === frame.id) {
      const d = dayOf(dates.d);
      if (d !== null) {
        move(one, msCenter(next, d) - one.width / 2 - one.x);
        continue;
      }
    }
    const x0 = Math.min(...members.map((m) => m.x));
    const x1 = Math.max(...members.map((m) => m.x + m.width));
    const cy = (Math.min(...members.map((m) => m.y)) + Math.max(...members.map((m) => m.y + m.height))) / 2;
    const cx = (x0 + x1) / 2;
    if (cy < axisTop || cx < old.x0) continue; // Kopf und Aufgabenspalte
    const dx = cx > old.x0 + old.tw ? dW : xOfDay(axis, next.x0, next.colW, dayOfX(old.axis, old.x0, old.colW, cx)) - cx;
    if (Math.abs(dx) > 0.01) for (const m of members) move(m, dx);
  }

  const firstOld = all.findIndex((el) => gone.has(el.id));
  const updated = all.map((el) => (patches.has(el.id) ? newElementWith(el, patches.get(el.id) as never) : el));
  const at = firstOld < 0 ? updated.length : firstOld;
  return [...updated.slice(0, at), ...added, ...updated.slice(at)];
}
