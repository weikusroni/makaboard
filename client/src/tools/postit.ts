import { CaptureUpdateAction, convertToExcalidrawElements, FONT_FAMILY, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { boardFontsReady } from "./fonts";
import { commitElements, randomId, viewportCenter } from "./scene";
import { buildStamp, currentStamp } from "./stamp";

/** Farben angelehnt an echte Haftnotizen; Gelb ist der Klassiker. */
export const POSTIT_COLORS = [
  { name: "Gelb", value: "#fff27a" },
  { name: "Orange", value: "#ffcf8c" },
  { name: "Rosa", value: "#ffc4da" },
  { name: "Lila", value: "#dccbff" },
  { name: "Blau", value: "#bcdcff" },
  { name: "Türkis", value: "#b5eadf" },
  { name: "Grün", value: "#d3ef9f" },
  { name: "Weiß", value: "#fbfaf6" },
] as const;

export const POSTIT_SIZE = 200;
const LAST_COLOR_KEY = "makaboard-postit-color";

export function lastPostitColor(): string {
  try {
    const stored = window.localStorage.getItem(LAST_COLOR_KEY);
    if (stored && POSTIT_COLORS.some((c) => c.value === stored)) return stored;
  } catch {
    // localStorage nicht verfügbar
  }
  return POSTIT_COLORS[0].value;
}

function rememberColor(color: string) {
  try {
    window.localStorage.setItem(LAST_COLOR_KEY, color);
  } catch {
    // egal
  }
}

export const isPostit = (el: ExcalidrawElement) => (el.customData as { tb?: string } | undefined)?.tb === "postit";

let cascade = 0;

/**
 * Post-it anlegen. Ohne Position: Bildschirmmitte (leicht versetzt, damit mehrere nicht exakt übereinander liegen).
 * Danach startet direkt die Texteingabe – einfach lostippen.
 */
export function insertPostit(api: ExcalidrawImperativeAPI, color: string, center?: { x: number; y: number }, text = "") {
  let at = center;
  if (!at) {
    const c = viewportCenter(api);
    cascade = (cascade + 1) % 6;
    at = { x: c.x + cascade * 24, y: c.y + cascade * 24 };
  }
  rememberColor(color);
  const id = randomId();
  // Datum/Kürzel nur, wenn die Person es beim Anlegen so eingestellt hat – sonst wird nichts über sie gespeichert
  const stamp = currentStamp();
  const elements = convertToExcalidrawElements(
    [
      {
        type: "rectangle",
        id,
        x: at.x - POSTIT_SIZE / 2,
        y: at.y - POSTIT_SIZE / 2,
        width: POSTIT_SIZE,
        height: POSTIT_SIZE,
        backgroundColor: color,
        fillStyle: "solid",
        strokeColor: "transparent",
        strokeWidth: 1,
        roughness: 0,
        roundness: null,
        customData: stamp ? { tb: "postit", stamp } : { tb: "postit" },
        label: {
          text,
          fontSize: 22,
          fontFamily: FONT_FAMILY.Excalifont,
          strokeColor: "#232427",
          textAlign: "center",
          verticalAlign: "middle",
        },
      },
    ],
    { regenerateIds: false },
  );
  const postit = elements.find((el) => el.id === id)!;
  commitElements(api, stamp ? [...elements, buildStamp(postit, stamp)] : elements, [id]);
  if (!text) startPostitEditing(api);
  return id;
}

/** Post-it mit fertigem Text (abgelegter Text, Tests): erst wenn die Handschrift geladen ist, sonst bricht der Text falsch um. */
export async function insertPostitWithText(api: ExcalidrawImperativeAPI, color: string, center: { x: number; y: number } | undefined, text: string) {
  await boardFontsReady();
  return insertPostit(api, color, center, text);
}

/**
 * Texteingabe für das gerade angelegte Post-it starten (wie Enter drücken). Für die Dauer der Eingabe
 * gilt die Post-it-Schrift (Handschrift, Graphit); danach wieder die bisherigen Einstellungen.
 */
export function startPostitEditing(api: ExcalidrawImperativeAPI) {
  const s = api.getAppState();
  const previous = {
    currentItemFontFamily: s.currentItemFontFamily,
    currentItemFontSize: s.currentItemFontSize,
    currentItemStrokeColor: s.currentItemStrokeColor,
  };
  api.updateScene({ appState: { currentItemFontFamily: FONT_FAMILY.Excalifont, currentItemFontSize: 22, currentItemStrokeColor: "#232427" } });
  let started = false;
  let restored = false;
  const restore = () => {
    if (restored) return;
    restored = true;
    unsubscribe();
    window.setTimeout(() => api.updateScene({ appState: previous }), 0);
  };
  const unsubscribe = api.onChange((_elements, state) => {
    if (state.editingTextElement) started = true;
    else if (started) restore();
  });
  window.setTimeout(() => {
    const target =
      document.querySelector<HTMLElement>(".board-canvas .excalidraw .excalidraw__canvas.interactive") ?? document.querySelector<HTMLElement>(".board-canvas .excalidraw");
    target?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true }));
  }, 30);
  // Falls die Eingabe nicht startet (z. B. Fokus woanders), Einstellungen trotzdem zurücksetzen
  window.setTimeout(() => {
    if (!started) restore();
  }, 1500);
}

/** Farbe der ausgewählten Post-its ändern. */
export function recolorPostits(api: ExcalidrawImperativeAPI, ids: readonly string[], color: string) {
  const wanted = new Set(ids);
  let changed = false;
  const elements = api.getSceneElementsIncludingDeleted().map((el) => {
    if (!wanted.has(el.id) || !isPostit(el) || el.backgroundColor === color) return el;
    changed = true;
    return newElementWith(el, { backgroundColor: color });
  });
  if (!changed) return;
  rememberColor(color);
  api.updateScene({ elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
}
