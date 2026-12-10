import { CaptureUpdateAction, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

type El = ExcalidrawElement;

/**
 * Rahmen und Schatten für Bilder – damit ein Bild sich vom Papier oder Rahmen abhebt, auch wenn es dieselbe
 * Hintergrundfarbe hat. Gezeichnet wird auf der Papier-Ebene unter dem Board (wie die Schatten der Post-its),
 * gemerkt in `customData.imgFrame`.
 */
export type ImageFrame = "none" | "line" | "mat" | "polaroid" | "shadow" | "lifted";

export const IMAGE_FRAMES: readonly { id: ImageFrame; name: string; hint: string }[] = [
  { id: "none", name: "Ohne", hint: "Ohne Rahmen" },
  { id: "line", name: "Linie", hint: "Feine Linie rundherum" },
  { id: "mat", name: "Passepartout", hint: "Weißer Rand mit feiner Linie" },
  { id: "polaroid", name: "Sofortbild", hint: "Weißer Rand, unten breiter, mit Schatten" },
  { id: "shadow", name: "Schatten", hint: "Weicher Schatten" },
  { id: "lifted", name: "Schwebend", hint: "Deutlicher Schatten, wie abgehoben" },
];

const KNOWN = new Set<string>(IMAGE_FRAMES.map((f) => f.id));

export function imageFrameOf(el: El | null | undefined): ImageFrame | null {
  if (!el || el.type !== "image") return null;
  const v = (el.customData as { imgFrame?: unknown } | undefined)?.imgFrame;
  return typeof v === "string" && KNOWN.has(v) && v !== "none" ? (v as ImageFrame) : null;
}

/** Weißer Rand um das Bild in Szenen-Einheiten (oben, rechts, unten, links) – 0 bei Stilen ohne Rand. */
export function imageFrameMat(style: ImageFrame | null, w: number, h: number): [number, number, number, number] {
  const side = Math.max(4, Math.min(18, Math.min(Math.abs(w), Math.abs(h)) * 0.045));
  if (style === "mat") return [side, side, side, side];
  if (style === "polaroid") return [side, side, side * 3.6, side];
  return [0, 0, 0, 0];
}

/** Stil für alle ausgewählten Bilder setzen – ein Rückgängig-Schritt. */
export function setImageFrame(api: ExcalidrawImperativeAPI, ids: readonly string[], style: ImageFrame) {
  const set = new Set(ids);
  const elements = api.getSceneElementsIncludingDeleted().map((el) => {
    if (!set.has(el.id) || el.type !== "image") return el;
    const cd = { ...((el.customData as Record<string, unknown> | undefined) ?? {}) };
    if (style === "none") delete cd.imgFrame;
    else cd.imgFrame = style;
    return newElementWith(el, { customData: cd });
  });
  api.updateScene({ elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
}

/** Gemeinsamer Stil der Auswahl (null bei gemischt). */
export function commonImageFrame(elements: readonly El[]): ImageFrame | null {
  const styles = new Set(elements.map((el) => imageFrameOf(el) ?? "none"));
  return styles.size === 1 ? ([...styles][0] as ImageFrame) : null;
}
