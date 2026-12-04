import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { IconFitView } from "../components/icons";

/** Ansicht so zoomen, dass alles auf dem Board zu sehen ist (wie Umschalt+1). */
export function fitToContent(api: ExcalidrawImperativeAPI) {
  const elements = api.getSceneElements();
  if (!elements.length) {
    api.updateScene({ appState: { zoom: { value: 1 as never }, scrollX: 0, scrollY: 0 } });
    return;
  }
  api.scrollToContent(elements, { fitToViewport: true, viewportZoomFactor: 0.9, animate: true, duration: 300 });
}

/**
 * Knopf „Alles anzeigen“ direkt neben Zoom und Rückgängig unten links.
 * Er wird in Excalidraws Fußleiste eingehängt, damit er dort sitzt, wo man ihn erwartet.
 */
export function ZoomFit({ api }: { api: ExcalidrawImperativeAPI | null }) {
  const [host, setHost] = useState<Element | null>(null);
  useEffect(() => {
    if (!api) return;
    // Excalidraw baut die Fußleiste gelegentlich neu (z. B. Zen-Modus) – dann neu einhängen
    const find = () => {
      setHost((current) => {
        if (current?.isConnected) return current;
        return document.querySelector(".layer-ui__wrapper__footer-left section");
      });
    };
    find();
    const timer = window.setInterval(find, 1000);
    return () => window.clearInterval(timer);
  }, [api]);
  if (!api || !host) return null;
  return createPortal(
    <button type="button" className="zoom-fit" title="Alles anzeigen (Umschalt+1)" aria-label="Alles anzeigen" onClick={() => fitToContent(api)}>
      <IconFitView size={18} />
      <span>Alles</span>
    </button>,
    host,
  );
}
