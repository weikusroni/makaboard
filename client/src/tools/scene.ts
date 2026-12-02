import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

/** Zufalls-ID, funktioniert auch ohne HTTPS (crypto.randomUUID braucht einen sicheren Kontext). */
export function randomId(): string {
  const bytes = new Uint8Array(15);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 21);
}

/** Mitte des sichtbaren Bereichs in Szenen-Koordinaten. */
export function viewportCenter(api: ExcalidrawImperativeAPI): { x: number; y: number } {
  const s = api.getAppState();
  return {
    x: s.width / 2 / s.zoom.value - s.scrollX,
    y: s.height / 2 / s.zoom.value - s.scrollY,
  };
}

/** Neue Elemente anhängen (optional bestehende ersetzen) und auswählen. Landet im Rückgängig-Verlauf. */
export function commitElements(
  api: ExcalidrawImperativeAPI,
  added: readonly ExcalidrawElement[],
  select: string[],
  replaced: readonly ExcalidrawElement[] = [],
) {
  const replacements = new Map(replaced.map((el) => [el.id, el]));
  const current = api.getSceneElementsIncludingDeleted().map((el) => replacements.get(el.id) ?? el);
  api.updateScene({
    elements: [...current, ...added],
    appState: { selectedElementIds: Object.fromEntries(select.map((id) => [id, true as const])) },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
}

export function selectedElements(api: ExcalidrawImperativeAPI): ExcalidrawElement[] {
  const ids = api.getAppState().selectedElementIds;
  return api.getSceneElements().filter((el) => ids[el.id]);
}
