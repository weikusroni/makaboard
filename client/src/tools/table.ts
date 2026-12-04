import { CaptureUpdateAction, convertToExcalidrawElements, FONT_FAMILY, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawElement, ExcalidrawTextElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { boardFontsReady } from "./fonts";
import { randomId, viewportCenter } from "./scene";

/**
 * Tabellen: jede Zelle ist ein Rechteck mit gebundenem Text, alle Zellen teilen sich eine Gruppe.
 * customData { tb: "table", r, c } merkt sich die Position. Nach jeder Änderung (Text, Breite) ordnet
 * relayout() die Tabelle neu: gleiche Spaltenbreiten, Zeilenhöhe nach dem längsten Text, kein Spalt.
 */

const PAD = 5; // so viel Rand lässt Excalidraw in Containern
const MIN_H = 40;
const MIN_W = 48;
const DEFAULT_W = 160;
const FONT_SIZE = 16;
const LINE = "#b9b6ab";
const BODY = "#ffffff";
const HEADER = "#f3f0e6";
const INK = "#232427";
/** Platzhalter für leere Zellen: unsichtbar, aber nicht leer – sonst entfernt Excalidraw den Text. */
const EMPTY = "​";
const MAX_ROWS = 60;
const MAX_COLS = 20;

interface CellData {
  tb: "table";
  r: number;
  c: number;
  /** Mindesthöhe der Zeilen unter der Kopfzeile (Vorlagen) */
  minH?: number;
}

type El = ExcalidrawElement;
type Point = { x: number; y: number };

export function isTableCell(el: El | undefined | null): boolean {
  const d = el?.customData as Partial<CellData> | undefined;
  return !!el && !el.isDeleted && el.type === "rectangle" && d?.tb === "table" && typeof d.r === "number" && typeof d.c === "number" && el.groupIds.length > 0;
}

const pos = (el: El) => el.customData as CellData;
export const tableIdOf = (el: El) => el.groupIds[0]!;

/** Zelle zu einem Element (Zelle selbst oder ihr Text). */
export function cellOf(el: El | undefined | null, byId: Map<string, El>): El | null {
  if (!el) return null;
  if (isTableCell(el)) return el;
  if (el.type === "text" && el.containerId) {
    const container = byId.get(el.containerId);
    if (isTableCell(container)) return container!;
  }
  return null;
}

const boundTextOf = (cell: El, byId: Map<string, El>): ExcalidrawTextElement | undefined => {
  const ref = cell.boundElements?.find((b) => b.type === "text");
  const text = ref ? byId.get(ref.id) : undefined;
  return text && !text.isDeleted && text.type === "text" ? (text as ExcalidrawTextElement) : undefined;
};

function cleanText(raw: string): string {
  const stripped = raw.replace(/​/g, "");
  return stripped.length ? stripped : EMPTY;
}

/** Text in Spaltenbreite umbrechen lassen – mit Excalidraws eigener Messung, damit es exakt passt. */
function measure(text: ExcalidrawTextElement | undefined, width: number, original?: string) {
  const [box, label] = convertToExcalidrawElements(
    [
      {
        type: "rectangle",
        x: 0,
        y: 0,
        width,
        height: MIN_H,
        label: {
          text: cleanText(original ?? text?.originalText ?? EMPTY),
          fontSize: text?.fontSize ?? FONT_SIZE,
          fontFamily: text?.fontFamily ?? FONT_FAMILY.Nunito,
          textAlign: text?.textAlign ?? "left",
          verticalAlign: text?.verticalAlign ?? "middle",
          strokeColor: text?.strokeColor ?? INK,
        },
      },
    ],
    { regenerateIds: true },
  );
  const t = label as ExcalidrawTextElement;
  return { height: Math.max(MIN_H, box!.height), label: t };
}

function textPosition(t: ExcalidrawTextElement, x: number, y: number, w: number, h: number) {
  const tx = t.textAlign === "center" ? x + (w - t.width) / 2 : t.textAlign === "right" ? x + w - PAD - t.width : x + PAD;
  const ty = t.verticalAlign === "top" ? y + PAD : t.verticalAlign === "bottom" ? y + h - PAD - t.height : y + (h - t.height) / 2;
  return { x: tx, y: ty };
}

const near = (a: number, b: number) => Math.abs(a - b) < 0.5;

function mostCommon(values: number[]): number {
  if (!values.length) return NaN;
  const counts = new Map<number, number>();
  for (const v of values) counts.set(Math.round(v), (counts.get(Math.round(v)) ?? 0) + 1);
  let best = values[0]!;
  let n = 0;
  for (const [v, c] of counts) if (c > n) [best, n] = [v, c];
  return best;
}

interface Grid {
  id: string;
  cells: El[];
  rows: number;
  cols: number;
  at: Map<string, El>;
}

function gridOf(elements: readonly El[], tableId: string): Grid | null {
  const cells = elements.filter((el) => isTableCell(el) && tableIdOf(el) === tableId);
  if (!cells.length) return null;
  const at = new Map<string, El>();
  let rows = 0;
  let cols = 0;
  for (const cell of cells) {
    const { r, c } = pos(cell);
    if (!at.has(`${r}:${c}`)) at.set(`${r}:${c}`, cell);
    rows = Math.max(rows, r + 1);
    cols = Math.max(cols, c + 1);
  }
  return { id: tableId, cells, rows, cols, at };
}

/** Neue Zelle (Rechteck + Text) im Stil der Tabelle. */
function newCell(ref: El | null, tableId: string, r: number, c: number, x: number, y: number, w: number, text = EMPTY): El[] {
  const els = convertToExcalidrawElements(
    [
      {
        type: "rectangle",
        id: randomId(),
        x,
        y,
        width: w,
        height: MIN_H,
        strokeColor: ref?.strokeColor ?? LINE,
        backgroundColor: r === 0 ? HEADER : BODY,
        fillStyle: "solid",
        strokeWidth: 1,
        roughness: 0,
        roundness: null,
        // weitere Angaben der Tabelle (z. B. Mindesthöhe, Vorlagen-Kennung) übernehmen
        customData: { ...((ref?.customData as Record<string, unknown> | undefined) ?? {}), tb: "table", r, c } satisfies CellData,
        label: { text: cleanText(text), fontSize: FONT_SIZE, fontFamily: FONT_FAMILY.Nunito, textAlign: "left", verticalAlign: "middle", strokeColor: INK },
      },
    ],
    { regenerateIds: false },
  );
  const groupIds = ref ? [...ref.groupIds] : [tableId];
  const frameId = ref?.frameId ?? null;
  return els.map((el) => ({ ...el, groupIds, frameId }) as El);
}

/**
 * Tabelle in Form bringen. Gibt geänderte und neue Elemente zurück (leer = alles passt schon).
 * Spaltenbreite: die zuletzt geänderte Zelle einer Spalte gibt sie vor (z. B. nach dem Ziehen am Rand).
 */
export function layoutTable(elements: readonly El[], tableId: string): El[] {
  const grid = gridOf(elements, tableId);
  if (!grid) return [];
  const byId = new Map(elements.map((el) => [el.id, el]));
  const out = new Map<string, El>();
  const ref = grid.cells[0]!;

  const colW: number[] = [];
  for (let c = 0; c < grid.cols; c++) {
    let latest: El | null = null;
    for (let r = 0; r < grid.rows; r++) {
      const cell = grid.at.get(`${r}:${c}`);
      if (cell && (!latest || (cell.updated ?? 0) > (latest.updated ?? 0))) latest = cell;
    }
    colW[c] = Math.max(MIN_W, Math.round(latest?.width ?? DEFAULT_W));
  }

  // Ursprung: dort, wo die meisten Zellen der ersten Spalte/Zeile stehen
  const x0 = mostCommon(grid.cells.filter((el) => pos(el).c === 0).map((el) => el.x));
  const y0 = mostCommon(grid.cells.filter((el) => pos(el).r === 0).map((el) => el.y));
  const firstX = Number.isFinite(x0) ? x0 : Math.min(...grid.cells.map((el) => el.x));
  const firstY = Number.isFinite(y0) ? y0 : Math.min(...grid.cells.map((el) => el.y));

  // fehlende Zellen ergänzen (z. B. nach „Entf“ auf einer einzelnen Zelle = Inhalt leeren)
  const created: El[] = [];
  for (let r = 0; r < grid.rows; r++) {
    for (let c = 0; c < grid.cols; c++) {
      if (grid.at.has(`${r}:${c}`)) continue;
      const fresh = newCell(ref, tableId, r, c, firstX, firstY, colW[c]!);
      created.push(...fresh);
      grid.at.set(`${r}:${c}`, fresh[0]!);
      for (const el of fresh) byId.set(el.id, el);
    }
  }

  // Texte messen → Zeilenhöhen
  const measured = new Map<string, ReturnType<typeof measure>>();
  // Mindesthöhe für Zeilen unter der Kopfzeile (z. B. Maßnahmen-Tabelle in Vorlagen)
  const minBody = Math.max(MIN_H, ...grid.cells.map((cell) => (cell.customData as CellData).minH ?? 0));
  const rowH: number[] = Array.from({ length: grid.rows }, (_, r) => (r === 0 ? MIN_H : minBody));
  for (const [key, cell] of grid.at) {
    const text = boundTextOf(cell, byId);
    const m = measure(text, colW[pos(cell).c]!);
    measured.set(key, m);
    rowH[pos(cell).r] = Math.max(rowH[pos(cell).r]!, Math.ceil(m.height));
  }

  const colX: number[] = [];
  let x = firstX;
  for (let c = 0; c < grid.cols; c++) {
    colX[c] = x;
    x += colW[c]!;
  }
  const rowY: number[] = [];
  let y = firstY;
  for (let r = 0; r < grid.rows; r++) {
    rowY[r] = y;
    y += rowH[r]!;
  }

  for (const [key, cell] of grid.at) {
    const { r, c } = pos(cell);
    const cx = colX[c]!;
    const cy = rowY[r]!;
    const w = colW[c]!;
    const h = rowH[r]!;
    const bg = cell.backgroundColor === HEADER || cell.backgroundColor === BODY ? (r === 0 ? HEADER : BODY) : cell.backgroundColor;
    let nextCell = cell;
    if (!near(cell.x, cx) || !near(cell.y, cy) || !near(cell.width, w) || !near(cell.height, h) || bg !== cell.backgroundColor || cell.angle !== 0) {
      nextCell = newElementWith(cell, { x: cx, y: cy, width: w, height: h, backgroundColor: bg, angle: 0 as never });
      out.set(cell.id, nextCell);
    }
    const m = measured.get(key)!;
    const text = boundTextOf(cell, byId);
    const p = textPosition(m.label, cx, cy, w, h);
    if (!text) {
      // Text fehlt (Zelle wurde geleert) → unsichtbaren Platzhalter im Tabellenstil anlegen
      const label: El = { ...m.label, id: randomId(), x: p.x, y: p.y, containerId: cell.id, groupIds: [...cell.groupIds], frameId: cell.frameId } as El;
      out.set(label.id, label);
      out.set(cell.id, newElementWith(nextCell, { boundElements: [...(nextCell.boundElements ?? []).filter((b) => b.type !== "text"), { type: "text", id: label.id }] }));
      continue;
    }
    const wanted = cleanText(text.originalText);
    if (text.text !== m.label.text || wanted !== text.originalText || !near(text.x, p.x) || !near(text.y, p.y) || !near(text.width, m.label.width) || !near(text.height, m.label.height)) {
      out.set(text.id, newElementWith(text, { text: m.label.text, originalText: wanted, x: p.x, y: p.y, width: m.label.width, height: m.label.height } as never));
    }
  }
  for (const el of created) if (!out.has(el.id)) out.set(el.id, el);
  return [...out.values()];
}

function apply(api: ExcalidrawImperativeAPI, changed: El[], capture: "now" | "never", appState?: Record<string, unknown>) {
  if (!changed.length && !appState) return;
  const map = new Map(changed.map((el) => [el.id, el]));
  const current = api.getSceneElementsIncludingDeleted();
  const elements = current.map((el) => map.get(el.id) ?? el);
  const known = new Set(current.map((el) => el.id));
  for (const el of changed) if (!known.has(el.id)) elements.push(el);
  api.updateScene({
    elements,
    ...(appState ? { appState: appState as never } : {}),
    captureUpdate: capture === "now" ? CaptureUpdateAction.IMMEDIATELY : CaptureUpdateAction.NEVER,
  });
}

/** Tabelle neu ordnen (nicht im Rückgängig-Verlauf – sie folgt nur dem, was der Nutzer getan hat). */
export function relayout(api: ExcalidrawImperativeAPI, tableId: string): boolean {
  const changed = layoutTable(api.getSceneElementsIncludingDeleted(), tableId);
  apply(api, changed, "never");
  return changed.length > 0;
}

/* ---------- Einfügen ---------- */

let measureCtx: CanvasRenderingContext2D | null = null;
function naturalWidth(text: string): number {
  measureCtx ??= document.createElement("canvas").getContext("2d");
  if (!measureCtx) return text.length * 8.6;
  measureCtx.font = `${FONT_SIZE}px Nunito`;
  return Math.max(...text.split("\n").map((line) => measureCtx!.measureText(line).width), 0);
}

/** Tabellen-Elemente bauen (ohne Einfügen), z. B. für Vorlagen. Erste Zeile = Kopfzeile. */
export function buildTable(data: string[][], x0: number, y0: number, widths: number[], opts: { rowH?: number } = {}): El[] {
  const tableId = randomId();
  let els: El[] = [];
  let x = x0;
  for (let c = 0; c < widths.length; c++) {
    for (let r = 0; r < data.length; r++) els.push(...newCell(null, tableId, r, c, x, y0 + r * MIN_H, widths[c]!, data[r]![c] ?? ""));
    x += widths[c]!;
  }
  if (opts.rowH) els = els.map((el) => (el.type === "rectangle" ? ({ ...el, customData: { ...(el.customData as object), minH: opts.rowH } } as El) : el));
  const map = new Map(layoutTable(els, tableId).map((el) => [el.id, el]));
  return els.map((el) => map.get(el.id) ?? el);
}

/** Tabelle einfügen – leer (3 × 4, Kopfzeile + 3 Zeilen) oder mit Inhalt (z. B. aus Excel kopiert). */
export async function insertTable(api: ExcalidrawImperativeAPI, data?: string[][], at?: Point): Promise<string> {
  await boardFontsReady();
  const rows = data?.length ? data.slice(0, MAX_ROWS) : Array.from({ length: 4 }, () => ["", "", ""]);
  const cols = Math.min(MAX_COLS, Math.max(...rows.map((r) => r.length)));
  const widths = Array.from({ length: cols }, (_, c) =>
    data?.length ? Math.round(Math.min(320, Math.max(110, Math.max(...rows.map((r) => naturalWidth(r[c] ?? ""))) + 2 * PAD + 14))) : DEFAULT_W,
  );
  const tableId = randomId();
  const total = widths.reduce((a, b) => a + b, 0);
  const center = at ?? viewportCenter(api);
  const x0 = Math.round(center.x - total / 2);
  const y0 = Math.round(center.y - (rows.length * MIN_H) / 2);
  const els: El[] = [];
  let x = x0;
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows.length; r++) els.push(...newCell(null, tableId, r, c, x, y0 + r * MIN_H, widths[c]!, rows[r]![c] ?? ""));
    x += widths[c]!;
  }
  const laidOut = layoutTable(els, tableId);
  const map = new Map(laidOut.map((el) => [el.id, el]));
  const final = els.map((el) => map.get(el.id) ?? el);
  apply(api, final, "now", {
    selectedElementIds: Object.fromEntries(final.map((el) => [el.id, true])),
    selectedGroupIds: { [tableId]: true },
    editingGroupId: null,
  });
  return tableId;
}

/** Aus Excel/Sheets kopierte Zellen (Tab-getrennt, Anführungszeichen für Umbrüche) in Zeilen zerlegen. */
export function parseTsv(raw: string): string[][] | null {
  if (!raw.includes("\t")) return null;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let i = 0;
  let quoted = false;
  const text = raw.replace(/\r\n?/g, "\n");
  while (i < text.length) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 2;
        continue;
      }
      if (ch === '"') quoted = false;
      else cell += ch;
      i++;
      continue;
    }
    if (ch === '"' && cell === "") quoted = true;
    else if (ch === "\t") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
    i++;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  const clean = rows.filter((r) => r.some((c) => c.trim() !== ""));
  return clean.length && Math.max(...clean.map((r) => r.length)) >= 2 ? clean.map((r) => r.map((c) => c.trim())) : null;
}

/* ---------- Zeilen und Spalten ---------- */

export interface TableSelection {
  tableId: string;
  /** ausgewählte Einzelzelle, sonst die ganze Tabelle */
  cell: El | null;
}

export function tableSelection(api: ExcalidrawImperativeAPI): TableSelection | null {
  const s = api.getAppState();
  const all = api.getSceneElements();
  const byId = new Map(all.map((el) => [el.id, el]));
  const cells = all.filter((el) => s.selectedElementIds[el.id]).map((el) => cellOf(el, byId));
  if (!cells.length || cells.some((c) => !c)) return null;
  const ids = new Set(cells.map((c) => tableIdOf(c!)));
  if (ids.size !== 1) return null;
  const unique = new Set(cells.map((c) => c!.id));
  return { tableId: [...ids][0]!, cell: unique.size === 1 ? cells[0]! : null };
}

export function editingGroupFor(tableId: string) {
  return { editingGroupId: tableId, selectedGroupIds: {} };
}

/** Zeile oder Spalte einfügen bzw. löschen. Bei Einzelzelle relativ dazu, sonst am Ende. */
export function tableCommand(api: ExcalidrawImperativeAPI, sel: TableSelection, cmd: "addRow" | "addCol" | "delRow" | "delCol", atIndex?: number) {
  const all = api.getSceneElementsIncludingDeleted();
  const grid = gridOf(all, sel.tableId);
  if (!grid) return;
  const byId = new Map(all.map((el) => [el.id, el]));
  const ref = sel.cell ?? grid.cells[0]!;
  const changed = new Map<string, El>();
  const put = (el: El) => changed.set(el.id, el);
  const shift = (cell: El, dr: number, dc: number) => put(newElementWith(changed.get(cell.id) ?? cell, { customData: { ...pos(cell), r: pos(cell).r + dr, c: pos(cell).c + dc } }));
  const remove = (cell: El) => {
    put(newElementWith(cell, { isDeleted: true }));
    const text = boundTextOf(cell, byId);
    if (text) put(newElementWith(text, { isDeleted: true }));
  };
  let select: { r: number; c: number } | null = sel.cell ? { ...pos(sel.cell) } : null;

  if (cmd === "addRow") {
    const at = Math.min(grid.rows, Math.max(1, atIndex ?? (sel.cell ? pos(sel.cell).r + 1 : grid.rows)));
    if (grid.rows >= MAX_ROWS) return;
    for (const cell of grid.cells) if (pos(cell).r >= at) shift(cell, 1, 0);
    for (let c = 0; c < grid.cols; c++) {
      const above = grid.at.get(`${at - 1}:${c}`) ?? ref;
      for (const el of newCell(ref, sel.tableId, at, c, above.x, above.y + above.height, above.width)) put(el);
    }
    if (select) select = { r: at, c: select.c };
  } else if (cmd === "addCol") {
    const at = Math.min(grid.cols, Math.max(0, atIndex ?? (sel.cell ? pos(sel.cell).c + 1 : grid.cols)));
    if (grid.cols >= MAX_COLS) return;
    for (const cell of grid.cells) if (pos(cell).c >= at) shift(cell, 0, 1);
    for (let r = 0; r < grid.rows; r++) {
      const left = grid.at.get(`${r}:${at - 1}`);
      const right = grid.at.get(`${r}:${at}`) ?? ref;
      const x = left ? left.x + left.width : right.x;
      for (const el of newCell(ref, sel.tableId, r, at, x, (left ?? right).y, (left ?? right).width)) put(el);
    }
    if (select) select = { r: select.r, c: at };
  } else if (cmd === "delRow") {
    const row = sel.cell ? pos(sel.cell).r : grid.rows - 1;
    if (grid.rows <= 1) {
      grid.cells.forEach(remove);
    } else {
      for (const cell of grid.cells) {
        if (pos(cell).r === row) remove(cell);
        else if (pos(cell).r > row) shift(cell, -1, 0);
      }
    }
    if (select) select = { r: Math.min(row, grid.rows - 2), c: select.c };
  } else {
    const col = sel.cell ? pos(sel.cell).c : grid.cols - 1;
    if (grid.cols <= 1) {
      grid.cells.forEach(remove);
    } else {
      for (const cell of grid.cells) {
        if (pos(cell).c === col) remove(cell);
        else if (pos(cell).c > col) shift(cell, 0, -1);
      }
    }
    if (select) select = { r: select.r, c: Math.min(col, grid.cols - 2) };
  }

  // Layout auf dem neuen Stand berechnen und alles als einen Schritt übernehmen
  const merged = all.map((el) => changed.get(el.id) ?? el);
  for (const el of changed.values()) if (!byId.has(el.id)) merged.push(el);
  for (const el of layoutTable(merged, sel.tableId)) changed.set(el.id, el);
  const finalAll = all.map((el) => changed.get(el.id) ?? el);
  for (const el of changed.values()) if (!byId.has(el.id)) finalAll.push(el);

  let appState: Record<string, unknown> | undefined;
  const target = select ? gridOf(finalAll, sel.tableId)?.at.get(`${select.r}:${select.c}`) : null;
  if (target) appState = { selectedElementIds: { [target.id]: true }, ...editingGroupFor(sel.tableId) };
  apply(api, [...changed.values()], "now", appState);
}

/** Lage der Zeilen- und Spaltengrenzen einer Tabelle (Board-Koordinaten) – für die „+“-Griffe. */
export function tableLines(elements: readonly El[], tableId: string): { left: number; top: number; right: number; bottom: number; rowY: number[]; colX: number[] } | null {
  const grid = gridOf(elements, tableId);
  if (!grid) return null;
  const rowY: number[] = [];
  const colX: number[] = [];
  for (let r = 0; r < grid.rows; r++) {
    const cell = grid.at.get(`${r}:0`) ?? [...grid.at.values()].find((c) => pos(c).r === r);
    if (cell) rowY[r] = cell.y;
    if (r === grid.rows - 1 && cell) rowY[r + 1] = cell.y + cell.height;
  }
  for (let c = 0; c < grid.cols; c++) {
    const cell = grid.at.get(`0:${c}`) ?? [...grid.at.values()].find((x) => pos(x).c === c);
    if (cell) colX[c] = cell.x;
    if (c === grid.cols - 1 && cell) colX[c + 1] = cell.x + cell.width;
  }
  if (rowY.some((v) => v === undefined) || colX.some((v) => v === undefined) || rowY.length !== grid.rows + 1 || colX.length !== grid.cols + 1) return null;
  return { left: colX[0]!, right: colX[grid.cols]!, top: rowY[0]!, bottom: rowY[grid.rows]!, rowY, colX };
}

/** Nachbarzelle für Tab / Pfeiltasten. dir: "next" | "prev" | Richtung. Am Ende mit Tab: neue Zeile. */
export function neighborCell(api: ExcalidrawImperativeAPI, cell: El, dir: "next" | "prev" | "up" | "down" | "left" | "right"): El | null {
  const grid = gridOf(api.getSceneElements(), tableIdOf(cell));
  if (!grid) return null;
  let { r, c } = pos(cell);
  if (dir === "next" || dir === "prev") {
    let idx = r * grid.cols + c + (dir === "next" ? 1 : -1);
    if (idx < 0) return null;
    if (idx >= grid.rows * grid.cols) {
      tableCommand(api, { tableId: grid.id, cell: grid.at.get(`${grid.rows - 1}:${grid.cols - 1}`) ?? cell }, "addRow");
      const after = gridOf(api.getSceneElements(), grid.id);
      return after?.at.get(`${grid.rows}:0`) ?? null;
    }
    r = Math.floor(idx / grid.cols);
    c = idx % grid.cols;
  } else {
    r += dir === "down" ? 1 : dir === "up" ? -1 : 0;
    c += dir === "right" ? 1 : dir === "left" ? -1 : 0;
  }
  return grid.at.get(`${r}:${c}`) ?? null;
}
