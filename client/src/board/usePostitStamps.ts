import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useEffect } from "react";

import { syncStamps } from "../tools/stamp";

/**
 * Hält den Vermerk (Datum/Kürzel) an seinem Post-it. Läuft bei allen Bearbeitern – das Ergebnis ist überall
 * gleich. Nicht im Verlauf (Strg+Z bewegt das Post-it, der Vermerk folgt von selbst).
 */
export function usePostitStamps(api: ExcalidrawImperativeAPI | null, editable: boolean) {
  useEffect(() => {
    if (!api || !editable) return;
    let applying = false;
    const fix = () => {
      if (applying) return;
      const next = syncStamps(api.getSceneElementsIncludingDeleted());
      if (!next) return;
      applying = true;
      try {
        api.updateScene({ elements: next, captureUpdate: CaptureUpdateAction.NEVER });
      } finally {
        applying = false;
      }
    };
    fix();
    return api.onChange(fix);
  }, [api, editable]);
}
