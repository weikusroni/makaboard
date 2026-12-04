import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useEffect } from "react";

import { leanSync, newLeanMemory } from "../tools/lean";

/** Hält die gesperrten Teile von Lean-Vorlagen an ihrem Rahmen (Verschieben, Löschen, Rückgängig). */
export function useLeanFrames(api: ExcalidrawImperativeAPI | null, editable: boolean) {
  useEffect(() => {
    if (!api || !editable) return;
    let applying = false;
    const mem = newLeanMemory();
    const fix = () => {
      if (applying || (window as unknown as { __noLeanFix?: boolean }).__noLeanFix) return;
      const all = api.getSceneElementsIncludingDeleted();
      const state = api.getAppState();
      // nur wer den Rahmen gerade aufzieht, passt den Inhalt an – alle anderen bekommen das Ergebnis
      const resizing = new Set(state.isResizing ? Object.keys(state.selectedElementIds) : []);
      const busy = Boolean(state.selectedElementsAreBeingDragged || state.isResizing || state.isRotating || state.newElement || state.editingTextElement);
      const { elements: fixes, scaled } = leanSync(all, mem, resizing, { busy });
      if (!fixes.length) return;
      const map = new Map(fixes.map((el) => [el.id, el]));
      applying = true;
      try {
        api.updateScene({ elements: all.map((el) => map.get(el.id) ?? el), captureUpdate: scaled ? CaptureUpdateAction.EVENTUALLY : CaptureUpdateAction.NEVER });
      } finally {
        applying = false;
      }
    };
    fix();
    return api.onChange(fix);
  }, [api, editable]);
}
