import { CaptureUpdateAction, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

type El = ExcalidrawElement;

const cd = (el: El | null | undefined) => ((el?.customData as Record<string, unknown> | undefined) ?? {}) as Record<string, unknown>;

/** Bereich (Rahmen) von der Moderation gesperrt: Rahmen und Inhalt lassen sich nicht verschieben. */
export const isLockedArea = (el: El | null | undefined): boolean => !!el && el.type === "frame" && el.locked && cd(el).modLock === true;

/** Rahmen für Leser und Gäste verborgen (Präsentation: Schritt für Schritt freigeben). */
export const isHiddenFrame = (el: El | null | undefined): boolean => !!el && el.type === "frame" && !el.isDeleted && cd(el).hidden === true;

/** Inhalt eines Rahmens: Elemente mit frameId, ihre Texte und Pfeile, die an ihnen hängen. */
export function frameContent(all: readonly El[], frameIds: ReadonlySet<string>): El[] {
  const inside = new Set<string>();
  for (const el of all) if (!el.isDeleted && el.frameId && frameIds.has(el.frameId)) inside.add(el.id);
  return all.filter((el) => {
    if (el.isDeleted || frameIds.has(el.id)) return false;
    if (inside.has(el.id)) return true;
    if ("containerId" in el && el.containerId && inside.has(el.containerId)) return true;
    return false;
  });
}

/**
 * Bereich sperren/entsperren: Rahmen samt Inhalt (Excalidraw `locked` – nicht mehr auswählbar, nicht verschiebbar).
 * Gemerkt wird die Sperre am Rahmen (`customData.modLock`), damit nur von der Moderation gesperrte Bereiche
 * die Plakette „Gesperrt“ bekommen – gesperrte Teile von Vorlagen bleiben beim Entsperren gesperrt.
 */
export function lockAreas(api: ExcalidrawImperativeAPI, frameIds: readonly string[], lock: boolean) {
  const all = api.getSceneElementsIncludingDeleted();
  const frames = new Set(frameIds.filter((id) => all.some((el) => el.id === id && el.type === "frame")));
  if (!frames.size) return;
  const content = new Set(frameContent(all, frames).map((el) => el.id));
  const elements = all.map((el) => {
    if (frames.has(el.id)) {
      const data = { ...cd(el) };
      if (lock) data.modLock = true;
      else delete data.modLock;
      return newElementWith(el, { locked: lock, customData: data });
    }
    if (!content.has(el.id)) return el;
    const data = cd(el);
    // Vorlagen-Teile (gesperrt gebaut) nicht anfassen; selbst gesperrte Teile merken
    if (lock) return el.locked ? el : newElementWith(el, { locked: true, customData: { ...data, modLock: true } });
    if (data.modLock !== true) return el;
    const rest = { ...data };
    delete rest.modLock;
    return newElementWith(el, { locked: false, customData: rest });
  });
  api.updateScene({
    elements,
    appState: lock ? ({ selectedElementIds: {}, selectedGroupIds: {} } as never) : undefined,
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
}

/** Rahmen verbergen/einblenden – der Server filtert den Inhalt für Leser und Gäste heraus. */
export function setFramesHidden(api: ExcalidrawImperativeAPI, frameIds: readonly string[], hidden: boolean) {
  const set = new Set(frameIds);
  const elements = api.getSceneElementsIncludingDeleted().map((el) => {
    if (!set.has(el.id) || el.type !== "frame") return el;
    const data = { ...cd(el) };
    if (hidden) data.hidden = true;
    else delete data.hidden;
    return newElementWith(el, { customData: data });
  });
  api.updateScene({ elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
}

/** Ohne verborgene Rahmen und ihren Inhalt (z. B. für das Vorschaubild in der Übersicht). */
export function withoutHidden(all: readonly El[]): El[] {
  const hidden = new Set(all.filter(isHiddenFrame).map((el) => el.id));
  if (!hidden.size) return [...all];
  const content = new Set(frameContent(all, hidden).map((el) => el.id));
  const gone = (id: string | null | undefined) => !!id && (hidden.has(id) || content.has(id));
  return all.filter((el) => {
    if (gone(el.id)) return false;
    if (el.type === "arrow" && "startBinding" in el && (gone(el.startBinding?.elementId) || gone(el.endBinding?.elementId))) return false;
    return true;
  });
}
