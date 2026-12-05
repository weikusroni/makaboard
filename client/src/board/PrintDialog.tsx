import { viewportCoordsToSceneCoords } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useEffect, useMemo, useRef, useState, type WheelEvent as ReactWheelEvent } from "react";
import { createPortal } from "react-dom";

import { Modal } from "../components/Modal";
import { exportFramePdf } from "../tools/pdf";
import {
  buildPages,
  elementsIn,
  exportRegionSvg,
  MAX_COLS,
  OVERLAP,
  PAPERS,
  planPrint,
  printPages,
  regionOf,
  toPt,
  viewRegion,
  type Box,
  type Orientation,
  type Paper,
  type PrintOptions,
} from "../tools/print";
import { focusBoard } from "./focus";

export type PrintTarget = { kind: "board" } | { kind: "selection" } | { kind: "view" } | { kind: "frame"; id: string } | { kind: "area"; box: Box };

const OPTS_KEY = "makaboard-print";
function loadOpts(): PrintOptions {
  try {
    const raw = JSON.parse(window.localStorage.getItem(OPTS_KEY) ?? "null") as Partial<PrintOptions> | null;
    if (raw && raw.paper && raw.paper in PAPERS) {
      return {
        paper: raw.paper,
        orientation: raw.orientation === "portrait" || raw.orientation === "landscape" ? raw.orientation : "auto",
        cols: Math.max(1, Math.min(MAX_COLS, Number(raw.cols) || 1)),
      };
    }
  } catch {
    // egal
  }
  return { paper: "A3", orientation: "auto", cols: 1 };
}

type El = ExcalidrawElement;
const textSize = (el: El) => (el.type === "text" ? (el as unknown as { fontSize: number }).fontSize : null);

/**
 * Drucken / PDF: Bereich wählen (ganzes Board, Auswahl, Ausschnitt, Rahmen, aufgezogener Bereich), Papier,
 * Ausrichtung, eine Seite oder Poster. Ausgabe über den Druckdialog – „Als PDF speichern“ ergibt eine
 * Vektor-PDF, die beim Hineinzoomen scharf bleibt.
 */
export function PrintDialog({ api, boardName, frameId, onClose }: { api: ExcalidrawImperativeAPI; boardName: string; frameId?: string; onClose: () => void }) {
  const [selected] = useState(() => Object.keys(api.getAppState().selectedElementIds));
  const [view] = useState(() => viewRegion(api));
  const [target, setTarget] = useState<PrintTarget>(() => (frameId ? { kind: "frame", id: frameId } : selected.length ? { kind: "selection" } : { kind: "board" }));
  const [opts, setOpts] = useState<PrintOptions>(loadOpts);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const preview = useRef<HTMLDivElement>(null);

  const all = api.getSceneElements();
  const frame = frameId ? all.find((el) => el.id === frameId) : undefined;

  const region = useMemo<Box | null>(() => {
    const els = api.getSceneElements();
    switch (target.kind) {
      case "board":
        return regionOf(els, 24);
      case "selection": {
        const ids = new Set(selected);
        // Beschriftungen und Rahmeninhalt gehören dazu
        return regionOf(els.filter((el) => ids.has(el.id) || (el.type === "text" && el.containerId && ids.has(el.containerId)) || (el.frameId && ids.has(el.frameId))), 16);
      }
      case "view":
        return view;
      case "frame": {
        const f = els.find((el) => el.id === target.id);
        // oben Platz für den Rahmennamen
        return f ? { x: f.x - 12, y: f.y - 40, w: f.width + 24, h: f.height + 52 } : null;
      }
      case "area":
        return target.box;
    }
  }, [api, target, selected, view]);

  const layout = useMemo(() => (region ? planPrint(region, opts) : null), [region, opts]);
  const inside = useMemo(() => (region ? elementsIn(api.getSceneElements(), region) : []), [api, region]);
  const fonts = useMemo(() => {
    const sizes = inside.map(textSize).filter((n): n is number => n !== null);
    const postit = inside.find((el) => el.type === "text" && el.containerId && inside.some((p) => p.id === el.containerId && (p.customData as { tb?: string } | undefined)?.tb === "postit"));
    return { min: sizes.length ? Math.min(...sizes) : null, postit: postit ? textSize(postit) : null };
  }, [inside]);

  useEffect(() => {
    try {
      window.localStorage.setItem(OPTS_KEY, JSON.stringify(opts));
    } catch {
      // egal
    }
  }, [opts]);

  // Vorschau: dieselbe Vektorgrafik wie beim Drucken, verkleinert
  useEffect(() => {
    const box = preview.current;
    if (!box || !region || picking) return;
    let stale = false;
    box.replaceChildren();
    exportRegionSvg(api, region, inside)
      .then((svg) => {
        if (stale) return;
        svg.removeAttribute("width");
        svg.removeAttribute("height");
        svg.classList.add("print-preview-svg");
        box.replaceChildren(svg);
      })
      .catch(() => undefined);
    return () => {
      stale = true;
    };
  }, [api, region, inside, picking]);

  if (picking) {
    return (
      <RegionPicker
        api={api}
        onPick={(box) => {
          setTarget({ kind: "area", box });
          setPicking(false);
        }}
        onCancel={() => setPicking(false)}
      />
    );
  }

  const label =
    target.kind === "board"
      ? "Ganzes Board"
      : target.kind === "selection"
        ? `Auswahl (${selected.length} ${selected.length === 1 ? "Objekt" : "Objekte"})`
        : target.kind === "view"
          ? "Sichtbarer Ausschnitt"
          : target.kind === "frame"
            ? `Rahmen „${(frame && "name" in frame && frame.name) || "Rahmen"}“`
            : "Aufgezogener Bereich";

  const minPt = layout && fonts.min !== null ? toPt(fonts.min, layout.scale) : null;
  const postitPt = layout && fonts.postit !== null ? toPt(fonts.postit, layout.scale) : null;
  const fmt = (n: number) => n.toLocaleString("de-DE", { maximumFractionDigits: n < 10 ? 1 : 0 });
  const pages = layout?.tiles.length ?? 0;

  const doPrint = async () => {
    if (!layout || !region) return;
    setError(null);
    setBusy("Seiten werden vorbereitet …");
    try {
      const sheets = await buildPages(api, layout, { boardName: boardName || "Board", regionLabel: label });
      setBusy("Druckdialog ist offen …");
      await printPages(sheets, layout);
      onClose();
      focusBoard();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Drucken fehlgeschlagen");
    } finally {
      setBusy(null);
    }
  };

  const doImagePdf = async () => {
    if (target.kind !== "frame") return;
    setBusy("Bild-PDF wird erstellt …");
    try {
      await exportFramePdf(api, target.id, boardName);
    } finally {
      setBusy(null);
    }
  };

  const choice = (on: boolean, text: string, pick: () => void, disabled = false) => (
    <button type="button" className={`seg-btn${on ? " on" : ""}`} aria-pressed={on} disabled={disabled} onClick={pick}>
      {text}
    </button>
  );

  return (
    <Modal title="Drucken / PDF" subtitle="Text und Formen bleiben gestochen scharf. Im Druckdialog „Als PDF speichern“ wählen – oder direkt drucken." onClose={onClose} wide>
      <div className="print-dialog">
        <div className="print-row" role="group" aria-label="Bereich">
          <span className="print-label">Bereich</span>
          <div className="seg">
            {choice(target.kind === "board", "Ganzes Board", () => setTarget({ kind: "board" }))}
            {choice(target.kind === "selection", "Auswahl", () => setTarget({ kind: "selection" }), !selected.length)}
            {choice(target.kind === "view", "Ausschnitt", () => setTarget({ kind: "view" }))}
            {frameId && choice(target.kind === "frame", "Rahmen", () => setTarget({ kind: "frame", id: frameId }))}
            {choice(target.kind === "area", "Bereich aufziehen …", () => setPicking(true))}
          </div>
        </div>

        <div className="print-body">
          <figure className="print-preview">
            <div className="print-preview-box" style={region ? { aspectRatio: `${region.w} / ${region.h}` } : undefined}>
              <div ref={preview} className="print-preview-art" />
              {layout && layout.tiles.length > 1 && region && (
                <svg className="print-preview-grid" viewBox={`0 0 ${region.w} ${region.h}`} preserveAspectRatio="none" aria-hidden="true">
                  {layout.tiles
                    .filter((t) => t.c > 0 && t.r === 0)
                    .map((t) => (
                      <line key={`c${t.c}`} x1={t.box.x - region.x} x2={t.box.x - region.x} y1={0} y2={region.h} />
                    ))}
                  {layout.tiles
                    .filter((t) => t.r > 0 && t.c === 0)
                    .map((t) => (
                      <line key={`r${t.r}`} y1={t.box.y - region.y} y2={t.box.y - region.y} x1={0} x2={region.w} />
                    ))}
                </svg>
              )}
              {!region && <p className="muted small print-empty">Hier ist nichts zu drucken.</p>}
            </div>
            <figcaption className="muted small">{label}</figcaption>
          </figure>

          <div className="print-settings">
            <label className="print-field">
              <span className="print-label">Papier</span>
              <select value={opts.paper} onChange={(e) => setOpts({ ...opts, paper: e.target.value as Paper })} aria-label="Papierformat">
                {(Object.keys(PAPERS) as Paper[]).map((p) => (
                  <option key={p} value={p}>
                    {p} ({PAPERS[p][0]} × {PAPERS[p][1]} mm)
                  </option>
                ))}
              </select>
            </label>

            <div className="print-field" role="group" aria-label="Ausrichtung">
              <span className="print-label">Ausrichtung</span>
              <div className="seg">
                {(
                  [
                    ["auto", "Automatisch"],
                    ["portrait", "Hoch"],
                    ["landscape", "Quer"],
                  ] as [Orientation, string][]
                ).map(([o, t]) => choice(opts.orientation === o, t, () => setOpts({ ...opts, orientation: o })))}
              </div>
            </div>

            <div className="print-field" role="group" aria-label="Seiten">
              <span className="print-label">Seiten</span>
              <div className="seg">
                {choice(opts.cols === 1, "Eine Seite", () => setOpts({ ...opts, cols: 1 }))}
                {choice(opts.cols > 1, "Poster", () => setOpts({ ...opts, cols: Math.max(2, opts.cols) }))}
              </div>
              {opts.cols > 1 && (
                <div className="print-stepper">
                  <button type="button" className="btn small" aria-label="Weniger Seiten nebeneinander" disabled={opts.cols <= 2} onClick={() => setOpts({ ...opts, cols: opts.cols - 1 })}>
                    −
                  </button>
                  <span aria-live="polite">{opts.cols} nebeneinander</span>
                  <button type="button" className="btn small" aria-label="Mehr Seiten nebeneinander" disabled={opts.cols >= MAX_COLS} onClick={() => setOpts({ ...opts, cols: opts.cols + 1 })}>
                    +
                  </button>
                </div>
              )}
            </div>

            {layout && (
              <div className="print-facts" aria-live="polite">
                <strong>
                  {pages === 1 ? "1 Seite" : `${layout.cols} × ${layout.rows} = ${pages} Seiten`} {opts.paper} {layout.landscape ? "quer" : "hoch"}
                </strong>
                {pages > 1 && <span>{OVERLAP} mm Klebekante, gestrichelt markiert</span>}
                {postitPt !== null && <span>Post-it-Schrift ca. {fmt(postitPt)} pt</span>}
                {minPt !== null && <span className={minPt < 5 ? "warn" : undefined}>Kleinste Schrift ca. {fmt(minPt)} pt{minPt < 5 ? " – sehr klein: größeres Papier oder Poster wählen" : ""}</span>}
                {layout.capped && <span className="warn">Mehr als 64 Seiten – nur die ersten 64 werden gedruckt.</span>}
              </div>
            )}
          </div>
        </div>

        {error && <p className="error">{error}</p>}
        <div className="print-actions">
          <button type="button" className="btn ghost" onClick={onClose}>
            Abbrechen
          </button>
          {target.kind === "frame" && opts.cols === 1 && (
            <button type="button" className="btn" disabled={!!busy} onClick={() => void doImagePdf()} title="Sofort-Download als Bild in einer PDF (A3) – ohne Druckdialog">
              Bild-PDF herunterladen
            </button>
          )}
          <button type="button" className="btn primary" disabled={!layout || !!busy} onClick={() => void doPrint()}>
            {busy ?? "Drucken / als PDF speichern"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Bereich mit der Maus aufziehen. Mausrad zoomt und verschiebt weiter das Board. Esc bricht ab. */
function RegionPicker({ api, onPick, onCancel }: { api: ExcalidrawImperativeAPI; onPick: (box: Box) => void; onCancel: () => void }) {
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      onCancel();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onCancel]);

  const forwardWheel = (e: ReactWheelEvent) => {
    const canvas = document.querySelector<HTMLElement>(".board-canvas .excalidraw .excalidraw__canvas.interactive");
    canvas?.dispatchEvent(new WheelEvent("wheel", { deltaX: e.deltaX, deltaY: e.deltaY, deltaMode: e.deltaMode, ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey, clientX: e.clientX, clientY: e.clientY, bubbles: true, cancelable: true }));
  };

  const rect = drag && { left: Math.min(drag.x0, drag.x1), top: Math.min(drag.y0, drag.y1), width: Math.abs(drag.x1 - drag.x0), height: Math.abs(drag.y1 - drag.y0) };
  return createPortal(
    <div
      className="region-picker"
      role="application"
      aria-label="Druckbereich aufziehen"
      onPointerDown={(e) => {
        (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
        setDrag({ x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY });
      }}
      onPointerMove={(e) => drag && setDrag({ ...drag, x1: e.clientX, y1: e.clientY })}
      onPointerUp={(e) => {
        if (!drag) return;
        const d = { ...drag, x1: e.clientX, y1: e.clientY };
        setDrag(null);
        if (Math.abs(d.x1 - d.x0) < 8 || Math.abs(d.y1 - d.y0) < 8) return;
        const s = api.getAppState();
        const a = viewportCoordsToSceneCoords({ clientX: Math.min(d.x0, d.x1), clientY: Math.min(d.y0, d.y1) }, s);
        const b = viewportCoordsToSceneCoords({ clientX: Math.max(d.x0, d.x1), clientY: Math.max(d.y0, d.y1) }, s);
        onPick({ x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y });
      }}
      onWheel={forwardWheel}
    >
      <div className="region-hint">Druckbereich aufziehen · Mausrad zoomt · Esc bricht ab</div>
      {rect && <div className="region-rect" style={rect} />}
    </div>,
    document.body,
  );
}
