import { getSceneVersion, exportToBlob, viewportCoordsToSceneCoords } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useEffect, useRef, useState, type RefObject } from "react";

import { uploadThumbnail } from "../api";
import { FLOW_SHAPES, insertFlowShape, type FlowKind } from "../tools/flow";
import { importSceneFiles } from "../tools/importscene";
import { withoutHidden } from "../tools/moderation";
import { viewportCenter } from "../tools/scene";
import { insertPostit, insertPostitWithText, lastPostitColor } from "../tools/postit";
import { insertVsmSymbol, VSM_SYMBOLS, type VsmKind } from "../tools/vsm";
import { FLOW_DRAG_TYPE, POSTIT_DRAG_TYPE, VSM_DRAG_TYPE } from "./Toolbar";
import { cardAt, cardData, insertFiles, insertLink, type BoardContext, type CardData, type Point } from "./insert";
import { parseHttpUrl } from "./kinds";

const LIBRARY_TYPE = "application/vnd.excalidrawlib+json";

const isWritable = (el: Element | null) =>
  !!el && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el as HTMLElement).isContentEditable);

/**
 * Alles, was über Excalidraw hinausgeht: Dateien/Links/Text ablegen oder einfügen,
 * Karten per Doppelklick (bzw. Klick im Lesemodus) öffnen.
 */
export function useBoardInteractions({
  wrapperRef,
  api,
  context,
  editable,
  lastPointer,
  onOpenCard,
}: {
  wrapperRef: RefObject<HTMLDivElement | null>;
  api: ExcalidrawImperativeAPI | null;
  context: BoardContext | null;
  editable: boolean;
  lastPointer: RefObject<Point | null>;
  onOpenCard: (data: CardData) => void;
}) {
  const [dragActive, setDragActive] = useState(false);
  const openRef = useRef(onOpenCard);
  openRef.current = onOpenCard;

  useEffect(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper || !api) return;
    const sceneAt = (e: { clientX: number; clientY: number }): Point =>
      viewportCoordsToSceneCoords({ clientX: e.clientX, clientY: e.clientY }, api.getAppState());
    const open = (el: ExcalidrawElement | null) => {
      const data = cardData(el);
      if (!data) return false;
      openRef.current(data);
      return true;
    };

    // Doppelklick auf eine Karte öffnet sie (statt Bild-Zuschnitt)
    const onDblClick = (e: MouseEvent) => {
      if (!(e.target instanceof HTMLCanvasElement)) return;
      if (open(cardAt(api, sceneAt(e)))) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    // Im Lesemodus genügt ein Klick
    let down: { x: number; y: number; t: number } | null = null;
    const onPointerDown = (e: PointerEvent) => {
      down = { x: e.clientX, y: e.clientY, t: performance.now() };
    };
    const onPointerUp = (e: PointerEvent) => {
      if (editable || !down || !(e.target instanceof HTMLCanvasElement)) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      if (moved < 5 && performance.now() - down.t < 600) open(cardAt(api, sceneAt(e)));
      down = null;
    };

    // Enter auf einer ausgewählten Karte öffnet sie (statt Bild-Zuschnitt)
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (!wrapper.contains(document.activeElement) || isWritable(document.activeElement)) return;
      const s = api.getAppState();
      if (s.editingTextElement || s.croppingElementId) return;
      const selected = api.getSceneElements().filter((el) => s.selectedElementIds[el.id]);
      if (selected.length === 1 && cardData(selected[0]) && cardData(selected[0])!.tb !== "video" && cardData(selected[0])!.tb !== "embed" && open(selected[0]!)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    wrapper.addEventListener("dblclick", onDblClick, true);
    wrapper.addEventListener("pointerdown", onPointerDown, true);
    wrapper.addEventListener("pointerup", onPointerUp, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      wrapper.removeEventListener("dblclick", onDblClick, true);
      wrapper.removeEventListener("pointerdown", onPointerDown, true);
      wrapper.removeEventListener("pointerup", onPointerUp, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [wrapperRef, api, editable]);

  useEffect(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper || !api || !context || !editable) return;
    const sceneAt = (e: { clientX: number; clientY: number }): Point =>
      viewportCoordsToSceneCoords({ clientX: e.clientX, clientY: e.clientY }, api.getAppState());
    let depth = 0;

    const accepts = (dt: DataTransfer | null) => {
      if (!dt) return false;
      const types = Array.from(dt.types);
      if (types.includes(LIBRARY_TYPE)) return false;
      return (
        types.includes("Files") ||
        types.includes(POSTIT_DRAG_TYPE) ||
        types.includes(FLOW_DRAG_TYPE) ||
        types.includes(VSM_DRAG_TYPE) ||
        types.includes("text/uri-list") ||
        types.includes("text/plain")
      );
    };
    const stop = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
    };

    const onDragEnter = (e: DragEvent) => {
      if (!accepts(e.dataTransfer)) return;
      depth++;
      if (Array.from(e.dataTransfer?.types ?? []).includes("Files")) setDragActive(true);
    };
    const onDragLeave = (e: DragEvent) => {
      if (!accepts(e.dataTransfer)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragActive(false);
    };
    const onDragOver = (e: DragEvent) => {
      if (!accepts(e.dataTransfer)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    };
    const onDrop = (e: DragEvent) => {
      depth = 0;
      setDragActive(false);
      const dt = e.dataTransfer;
      if (!dt || !accepts(dt)) return;
      const point = sceneAt(e);
      if (dt.types.includes(POSTIT_DRAG_TYPE)) {
        stop(e);
        insertPostit(api, dt.getData(POSTIT_DRAG_TYPE) || lastPostitColor(), point);
        return;
      }
      // Form oder Wertstrom-Symbol aus der Werkzeugleiste: dort ablegen, wo losgelassen wurde
      if (dt.types.includes(FLOW_DRAG_TYPE)) {
        stop(e);
        const kind = dt.getData(FLOW_DRAG_TYPE) as FlowKind;
        if (kind in FLOW_SHAPES) insertFlowShape(api, kind, point);
        return;
      }
      if (dt.types.includes(VSM_DRAG_TYPE)) {
        stop(e);
        const kind = dt.getData(VSM_DRAG_TYPE) as VsmKind;
        if (kind in VSM_SYMBOLS) void insertVsmSymbol(api, kind, point);
        return;
      }
      const files = Array.from(dt.files ?? []);
      if (files.length) {
        stop(e);
        // Excalidraw-Dateien (.excalidraw) werden als Elemente eingefügt, alles andere als Datei-Karte
        void importSceneFiles(api, files, point).then((rest) => (rest.length ? insertFiles(context, rest, point) : undefined));
        return;
      }
      const uri = (dt.getData("text/uri-list") || dt.getData("text/plain")).split(/\r?\n/).find((l) => l && !l.startsWith("#")) ?? "";
      if (parseHttpUrl(uri)) {
        stop(e);
        insertLink(api, uri, undefined, point);
        return;
      }
      const text = dt.getData("text/plain").trim();
      if (text) {
        stop(e);
        void insertPostitWithText(api, lastPostitColor(), point, text.slice(0, 600));
      }
    };

    // Dateien aus dem Explorer einfügen (Strg+V); Bilder übernimmt Excalidraw selbst
    const onPaste = (e: ClipboardEvent) => {
      const active = document.activeElement;
      if (isWritable(active) || !(wrapper.contains(active) || active === document.body)) return;
      if (api.getAppState().editingTextElement) return;
      const files = Array.from(e.clipboardData?.files ?? []);
      if (!files.length || files.every((f) => /^image\//.test(f.type))) return;
      stop(e);
      const at = lastPointer.current ?? undefined;
      void importSceneFiles(api, files, at ?? viewportCenter(api)).then((rest) => (rest.length ? insertFiles(context, rest, at) : undefined));
    };

    wrapper.addEventListener("dragenter", onDragEnter, true);
    wrapper.addEventListener("dragleave", onDragLeave, true);
    wrapper.addEventListener("dragover", onDragOver, true);
    wrapper.addEventListener("drop", onDrop, true);
    window.addEventListener("paste", onPaste, true);
    return () => {
      wrapper.removeEventListener("dragenter", onDragEnter, true);
      wrapper.removeEventListener("dragleave", onDragLeave, true);
      wrapper.removeEventListener("dragover", onDragOver, true);
      wrapper.removeEventListener("drop", onDrop, true);
      window.removeEventListener("paste", onPaste, true);
      setDragActive(false);
    };
  }, [wrapperRef, api, context, editable, lastPointer]);

  return { dragActive };
}

/** Vorschaubild für die Board-Übersicht: einige Sekunden nach der letzten Änderung hochladen. */
export function useThumbnailUpload(api: ExcalidrawImperativeAPI | null, boardId: string, enabled: boolean, revoked = false) {
  // Zugriff entzogen oder Board gelöscht: nichts mehr hochladen (auch nicht beim Aufräumen)
  const revokedRef = useRef(revoked);
  revokedRef.current = revoked;
  useEffect(() => {
    if (!api || !enabled) return;
    let timer = 0;
    let uploaded = -1;
    let busy = false;
    let disposed = false;
    const snapshot = { elements: api.getSceneElements(), files: api.getFiles() };

    const upload = async () => {
      timer = 0;
      const { elements, files } = snapshot;
      const version = getSceneVersion(elements);
      if (busy || revokedRef.current || version === uploaded || elements.length === 0) return;
      busy = true;
      try {
        const blob = await exportToBlob({
          // Verborgene Rahmen gehören nicht ins Vorschaubild – das sehen auch Leser in der Übersicht
          elements: withoutHidden(elements),
          files,
          appState: { exportBackground: false, viewBackgroundColor: "transparent", exportWithDarkMode: false },
          mimeType: "image/webp",
          quality: 0.82,
          maxWidthOrHeight: 720,
          exportPadding: 32,
        });
        await uploadThumbnail(boardId, blob);
        uploaded = version;
      } catch (err) {
        console.warn("Vorschaubild konnte nicht gespeichert werden", err);
      } finally {
        busy = false;
      }
    };

    let firstPending = 0;
    const unsubscribe = api.onChange(() => {
      snapshot.elements = api.getSceneElements();
      snapshot.files = api.getFiles();
      if (getSceneVersion(snapshot.elements) === uploaded || disposed) return;
      // 4 s nach der letzten Änderung – bei Dauerbetrieb spätestens alle 15 s
      const now = Date.now();
      if (!timer) firstPending = now;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void upload(), now - firstPending > 15_000 ? 0 : 4000);
    });
    const onHide = () => {
      if (document.visibilityState !== "hidden" || !timer) return;
      window.clearTimeout(timer);
      void upload();
    };
    document.addEventListener("visibilitychange", onHide);

    return () => {
      disposed = true;
      unsubscribe();
      document.removeEventListener("visibilitychange", onHide);
      if (timer) {
        window.clearTimeout(timer);
        void upload();
      }
    };
  }, [api, boardId, enabled]);
}
