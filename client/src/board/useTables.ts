import { CaptureUpdateAction, viewportCoordsToSceneCoords } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useEffect, type RefObject } from "react";

import type { BoardCollaborator } from "../collab/useBoardCollab";
import { cellOf, editingGroupFor, isTableCell, neighborCell, relayout, tableIdOf, tableSelection } from "../tools/table";

type El = ExcalidrawElement;

function waitUntil(test: () => boolean, then: () => void, frames = 40) {
  if (test()) return then();
  if (frames <= 0) return;
  requestAnimationFrame(() => waitUntil(test, then, frames - 1));
}

const containerOf = (el: unknown) => (el as { containerId?: string | null }).containerId ?? "";

const editor = () => document.querySelector<HTMLTextAreaElement>("textarea.excalidraw-wysiwyg");

/** Zelle auswählen (innerhalb der Tabellengruppe) und Texteingabe starten – optional mit erstem Zeichen. */
export function editCell(api: ExcalidrawImperativeAPI, cell: El, initial?: string) {
  api.updateScene({
    appState: { selectedElementIds: { [cell.id]: true }, ...editingGroupFor(tableIdOf(cell)) } as never,
    captureUpdate: CaptureUpdateAction.NEVER,
  });
  window.setTimeout(() => {
    const target =
      document.querySelector<HTMLElement>(".board-canvas .excalidraw .excalidraw__canvas.interactive") ?? document.querySelector<HTMLElement>(".board-canvas .excalidraw");
    target?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true }));
    if (initial === undefined) return;
    waitUntil(
      () => !!editor(),
      () => {
        const ta = editor()!;
        ta.value = initial;
        ta.dispatchEvent(new Event("input", { bubbles: true }));
        ta.setSelectionRange(initial.length, initial.length);
      },
    );
  }, 30);
}

function selectCell(api: ExcalidrawImperativeAPI, cell: El) {
  api.updateScene({
    appState: { selectedElementIds: { [cell.id]: true }, ...editingGroupFor(tableIdOf(cell)) } as never,
    captureUpdate: CaptureUpdateAction.NEVER,
  });
}

function signature(all: readonly El[], tableId: string): string {
  const byId = new Map(all.map((el) => [el.id, el]));
  return all
    .filter((el) => isTableCell(el) && tableIdOf(el) === tableId)
    .map((cell) => {
      const textId = cell.boundElements?.find((b) => b.type === "text")?.id;
      return `${cell.id}:${cell.version}:${textId ? (byId.get(textId)?.version ?? "-") : "-"}`;
    })
    .sort()
    .join("|");
}

const writable = (el: Element | null) => !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || (el as HTMLElement).isContentEditable);

const ARROWS: Record<string, "up" | "down" | "left" | "right"> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };

/**
 * Tabellen wie in Miro bedienen: Doppelklick bearbeitet die Zelle, Tab springt weiter (am Ende neue Zeile),
 * Pfeiltasten wechseln die Zelle, Lostippen ersetzt den Inhalt. Nach Änderungen wird die Tabelle neu geordnet.
 */
export function useTables(api: ExcalidrawImperativeAPI | null, wrapperRef: RefObject<HTMLDivElement | null>, editable: boolean) {
  useEffect(() => {
    const wrapper = wrapperRef.current;
    if (!api || !wrapper || !editable) return;
    const pending = new Set<string>();
    const lastSig = new Map<string, string>();
    let frame = 0;

    const check = () => {
      frame = 0;
      const s = api.getAppState();
      if (s.selectedElementsAreBeingDragged || s.isResizing || s.isRotating || s.newElement || s.multiElement) return;
      const all = api.getSceneElements();
      const byId = new Map(all.map((el) => [el.id, el]));
      if (s.editingTextElement) {
        // Während des Schreibens nichts verschieben – danach ordnen
        const cell = cellOf(s.editingTextElement, byId) ?? cellOf(byId.get(containerOf(s.editingTextElement)), byId);
        if (cell) pending.add(tableIdOf(cell));
        return;
      }
      const tables = new Set(pending);
      pending.clear();
      for (const el of all) {
        if (!s.selectedElementIds[el.id]) continue;
        const cell = cellOf(el, byId);
        if (cell) tables.add(tableIdOf(cell));
      }
      if (s.editingGroupId) tables.add(s.editingGroupId);
      if (!tables.size) return;
      // Schreibt jemand anderes gerade in der Tabelle, ordnet dessen Browser sie danach selbst
      const busy = new Set<string>();
      for (const c of s.collaborators.values()) {
        if (!(c as BoardCollaborator).tbEditing || !c.selectedElementIds) continue;
        for (const id of Object.keys(c.selectedElementIds)) {
          const cell = cellOf(byId.get(id), byId);
          if (cell) busy.add(tableIdOf(cell));
        }
      }
      for (const id of tables) {
        if (busy.has(id)) continue;
        const sig = signature(all, id);
        if (lastSig.get(id) === sig) continue;
        relayout(api, id);
        lastSig.set(id, signature(api.getSceneElements(), id));
      }
    };
    const unsubscribe = api.onChange(() => {
      if (!frame) frame = requestAnimationFrame(check);
    });

    const onDblClick = (e: MouseEvent) => {
      if (!(e.target instanceof HTMLCanvasElement)) return;
      const p = viewportCoordsToSceneCoords({ clientX: e.clientX, clientY: e.clientY }, api.getAppState());
      const all = api.getSceneElements();
      const byId = new Map(all.map((el) => [el.id, el]));
      for (let i = all.length - 1; i >= 0; i--) {
        const el = all[i]!;
        if (el.type === "frame" || el.type === "magicframe" || el.type === "arrow" || el.type === "line" || el.type === "freedraw") continue;
        if (p.x < el.x || p.x > el.x + el.width || p.y < el.y || p.y > el.y + el.height) continue;
        const cell = cellOf(el, byId);
        if (cell) {
          e.preventDefault();
          e.stopPropagation();
          editCell(api, cell);
        }
        return;
      }
    };

    // Schreiben beenden und zur nächsten/vorigen Zelle springen (Tab / Umschalt+Tab)
    const moveFromEditing = (cell: El, dir: "next" | "prev") => {
      editor()?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
      waitUntil(
        () => !api.getAppState().editingTextElement,
        () => {
          relayout(api, tableIdOf(cell));
          const fresh = api.getSceneElements().find((el) => el.id === cell.id) ?? cell;
          const next = neighborCell(api, fresh, dir);
          editCell(api, next ?? fresh);
        },
      );
    };

    // Bis das Eingabefeld offen ist, kommen weitere Tasten hier an – sammeln statt verlieren
    let typing: { cell: El; buffer: string; then: "Escape" | "next" | "prev" | null } | null = null;
    const startTyping = (cell: El, first: string) => {
      typing = { cell, buffer: first, then: null };
      editCell(api, cell);
      waitUntil(
        () => !!editor(),
        () => {
          const ta = editor();
          const pendingTyping = typing;
          typing = null;
          if (!ta || !pendingTyping) return;
          ta.value = pendingTyping.buffer;
          ta.dispatchEvent(new Event("input", { bubbles: true }));
          ta.setSelectionRange(pendingTyping.buffer.length, pendingTyping.buffer.length);
          if (pendingTyping.then === "Escape") ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
          else if (pendingTyping.then) moveFromEditing(pendingTyping.cell, pendingTyping.then);
        },
        60,
      );
      window.setTimeout(() => (typing = null), 1500);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.isTrusted) return; // eigene Enter/Escape-Ereignisse durchlassen
      if (typing && !editor()) {
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && !typing.then) typing.buffer += e.key;
        else if (e.key === "Escape") typing.then = "Escape";
        else if (e.key === "Tab") typing.then = e.shiftKey ? "prev" : "next";
        else return;
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const s = api.getAppState();
      const byId = new Map(api.getSceneElements().map((el) => [el.id, el]));
      if (s.editingTextElement) {
        if (e.key !== "Tab") return;
        const cell = cellOf(byId.get(containerOf(s.editingTextElement)), byId);
        if (!cell) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        moveFromEditing(cell, e.shiftKey ? "prev" : "next");
        return;
      }
      if (writable(document.activeElement) || !wrapper.contains(document.activeElement ?? document.body)) {
        if (document.activeElement !== document.body) return;
      }
      const sel = tableSelection(api);
      if (!sel?.cell) return;
      const arrow = ARROWS[e.key];
      if (arrow || e.key === "Tab") {
        e.preventDefault();
        e.stopImmediatePropagation();
        const next = neighborCell(api, sel.cell, arrow ?? (e.shiftKey ? "prev" : "next"));
        if (next) selectCell(api, next);
        return;
      }
      if (e.key === "F2") {
        e.preventDefault();
        editCell(api, sel.cell);
        return;
      }
      // Lostippen ersetzt den Inhalt (wie in Excel); Leertaste bleibt zum Verschieben der Ansicht
      if (e.key.length === 1 && e.key !== " ") {
        e.preventDefault();
        e.stopImmediatePropagation();
        startTyping(sel.cell, e.key);
      }
    };

    wrapper.addEventListener("dblclick", onDblClick, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      unsubscribe();
      cancelAnimationFrame(frame);
      wrapper.removeEventListener("dblclick", onDblClick, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [api, wrapperRef, editable]);
}
