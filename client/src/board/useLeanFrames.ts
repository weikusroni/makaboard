import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useEffect } from "react";

import { leanSync, newLeanMemory } from "../tools/lean";
import { ganttSync, todayDay } from "../tools/lean/gantt";
import { migrateFrameFills } from "../tools/frames";

/**
 * Hält die gesperrten Teile von Lean-Vorlagen an ihrem Rahmen (Verschieben, Löschen, Rückgängig) und lässt
 * Balken und Meilensteine in Zeitplänen einrasten, sobald niemand mehr zieht.
 */
export function useLeanFrames(api: ExcalidrawImperativeAPI | null, editable: boolean) {
  useEffect(() => {
    if (!api || !editable) return;
    let applying = false;
    const mem = newLeanMemory();
    // Rahmen, die beim letzten Aufruf aufgezogen wurden: Der letzte Größenschritt kommt manchmal erst an,
    // wenn isResizing schon false ist – dann einmal nachziehen (still, der Schritt ist schon festgehalten).
    let lastResizing: ReadonlySet<string> = new Set();
    const fix = () => {
      if (applying || (window as unknown as { __noLeanFix?: boolean }).__noLeanFix) return;
      const all = api.getSceneElementsIncludingDeleted();
      const state = api.getAppState();
      // nur wer den Rahmen gerade aufzieht, passt den Inhalt an – alle anderen bekommen das Ergebnis
      const live = state.isResizing ? new Set(Object.keys(state.selectedElementIds)) : null;
      const catchUp = !live && lastResizing.size > 0;
      const resizing = live ?? lastResizing;
      lastResizing = live ?? new Set();
      const busy = Boolean(state.selectedElementsAreBeingDragged || state.isResizing || state.isRotating || state.newElement || state.editingTextElement);
      const { elements: leanFixes, scaled } = leanSync(all, mem, resizing, { busy });
      // Rahmenfarbe älterer Boards aus backgroundColor holen (sonst schluckt der Rahmen Klicks in seine Fläche)
      const fills = busy ? [] : migrateFrameFills(leanFixes.length ? all.map((el) => leanFixes.find((f) => f.id === el.id) ?? el) : all);
      const fixes = fills.length ? [...leanFixes.filter((f) => !fills.some((m) => m.id === f.id)), ...fills] : leanFixes;
      let view: readonly ExcalidrawElement[] = all;
      if (fixes.length) {
        const map = new Map(fixes.map((el) => [el.id, el]));
        view = all.map((el) => map.get(el.id) ?? el);
      }
      // Zeitpläne erst nach dem Loslassen einrasten (sonst springt der Balken unter der Maus)
      const snaps = busy ? [] : ganttSync(view, todayDay());
      if (!fixes.length && !snaps.length) return;
      if (snaps.length) {
        const map = new Map(snaps.map((el) => [el.id, el]));
        view = view.map((el) => map.get(el.id) ?? el);
      }
      applying = true;
      try {
        api.updateScene({ elements: view as ExcalidrawElement[], captureUpdate: scaled && !catchUp ? CaptureUpdateAction.EVENTUALLY : CaptureUpdateAction.NEVER });
      } finally {
        applying = false;
      }
    };
    fix();
    return api.onChange(fix);
  }, [api, editable]);
}
