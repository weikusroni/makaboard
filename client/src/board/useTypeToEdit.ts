import { CaptureUpdateAction, viewportCoordsToSceneCoords } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useEffect, type RefObject } from "react";

import { flowData, flowLabelOf, selectedFlowLabel } from "../tools/flow";
import { isPostit, startPostitEditing } from "../tools/postit";
import { isTableCell } from "../tools/table";
import { cardData } from "./insert";

type El = ExcalidrawElement;

const TEXT_TARGETS = new Set(["rectangle", "ellipse", "diamond", "text", "arrow", "frame"]);

const writable = (el: Element | null) =>
  !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || (el as HTMLElement).isContentEditable);

/** Offenes Eingabefeld: Text auf dem Board oder Name eines Rahmens. */
function editorField(): HTMLTextAreaElement | HTMLInputElement | null {
  return (
    document.querySelector<HTMLTextAreaElement>("textarea.excalidraw-wysiwyg") ??
    document.querySelector<HTMLInputElement>('.board-canvas [id*="-frame-name-"] input')
  );
}

function waitUntil(test: () => boolean, then: () => void, frames = 60) {
  if (test()) return then();
  if (frames <= 0) return;
  requestAnimationFrame(() => waitUntil(test, then, frames - 1));
}

/** Text in ein Eingabefeld schreiben (ersetzt den Inhalt) – auch in von React gesteuerte Felder. */
function replaceText(field: HTMLTextAreaElement | HTMLInputElement, text: string) {
  const proto = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(field, text);
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.setSelectionRange(text.length, text.length);
}

function pressEnter() {
  const target =
    document.querySelector<HTMLElement>(".board-canvas .excalidraw .excalidraw__canvas.interactive") ?? document.querySelector<HTMLElement>(".board-canvas .excalidraw");
  target?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true }));
}

const hasText = (el: El) => !!el.boundElements?.some((b) => b.type === "text");

/** Was beschriftet wird, wenn man bei dieser Auswahl lostippt. */
export function typingTarget(api: ExcalidrawImperativeAPI): { el: El; group: string | null } | null {
  const s = api.getAppState();
  const all = api.getSceneElements();
  const selected = all.filter((el) => s.selectedElementIds[el.id] && !(el.type === "text" && el.containerId));
  if (!selected.length || selected.some(isTableCell)) return null;
  const flow = selectedFlowLabel(selected, all);
  if (flow) return { el: flow, group: flow.groupIds[0] ?? null };
  if (selected.length > 1) {
    // Gruppe mit genau einem beschrifteten Feld (z. B. Wertstrom-Prozess)
    const groups = new Set(selected.map((el) => el.groupIds[0] ?? ""));
    if (groups.size !== 1 || groups.has("")) return null;
    const group = [...groups][0]!;
    const containers = selected.filter((el) => (el.type === "rectangle" || el.type === "ellipse" || el.type === "diamond") && hasText(el));
    if (containers.length === 1) return { el: containers[0]!, group };
    return null;
  }
  const el = selected[0]!;
  if (el.locked || cardData(el) || !TEXT_TARGETS.has(el.type)) return null;
  return { el, group: s.editingGroupId ?? null };
}

function inView(el: El, s: AppState): boolean {
  const z = s.zoom.value;
  const x1 = (el.x + s.scrollX) * z;
  const y1 = (el.y + s.scrollY) * z;
  const x2 = x1 + Math.abs(el.width) * z;
  const y2 = y1 + Math.abs(el.height) * z;
  return x2 > 0 && y2 > 0 && x1 < s.width && y1 < s.height;
}

/** Beschriftung eines Elements bearbeiten (wie Enter) – optional mit Text, der den bisherigen ersetzt. */
export function editLabel(api: ExcalidrawImperativeAPI, el: El, group: string | null, replaceWith?: () => string | null) {
  api.updateScene({
    appState: { selectedElementIds: { [el.id]: true }, selectedGroupIds: {}, editingGroupId: group } as never,
    captureUpdate: CaptureUpdateAction.NEVER,
  });
  // Leeres Post-it: Handschrift wie beim Anlegen
  if (isPostit(el) && !hasText(el)) startPostitEditing(api);
  else window.setTimeout(pressEnter, 0);
  if (!replaceWith) return;
  waitUntil(
    () => !!editorField(),
    () => {
      const text = replaceWith();
      const field = editorField();
      if (field && text !== null) replaceText(field, text);
    },
  );
}

/**
 * Lostippen wie in Miro: Ist ein Post-it, eine Form, ein Text, Pfeil oder Rahmen ausgewählt, beginnt die
 * erste Taste die Beschriftung (der bisherige Text wird ersetzt – Enter oder Doppelklick hängt an).
 * Ohne diese Weiche würde Excalidraw die Buchstaben als Werkzeug-Kürzel verstehen.
 * Nur wenn das Element sichtbar ist – sonst würde man unbemerkt Text überschreiben.
 * Doppelklick auf eine Flussdiagramm-Form bearbeitet direkt ihren Text.
 */
export function useTypeToEdit(api: ExcalidrawImperativeAPI | null, wrapperRef: RefObject<HTMLDivElement | null>, editable: boolean) {
  useEffect(() => {
    const wrapper = wrapperRef.current;
    if (!api || !wrapper || !editable) return;
    // Tasten, die kommen, bevor das Eingabefeld offen ist
    let typing: { buffer: string; then: "Escape" | null } | null = null;

    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.isTrusted) return;
      // Bis unser Text im Feld steht, sammeln – sonst überschreibt er schneller getippte Zeichen
      if (typing) {
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) typing.buffer += e.key;
        else if (e.key === "Backspace") typing.buffer = typing.buffer.slice(0, -1);
        else if (e.key === "Enter" && e.shiftKey) typing.buffer += "\n";
        else if (e.key === "Escape") typing.then = "Escape";
        else return;
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1 || e.key === " ") return;
      const active = document.activeElement;
      if (writable(active) || !(active === document.body || wrapper.contains(active))) return;
      const s = api.getAppState();
      if (
        s.viewModeEnabled ||
        s.editingTextElement ||
        s.newElement ||
        s.multiElement ||
        s.editingLinearElement ||
        s.editingFrame ||
        s.openDialog ||
        s.contextMenu ||
        s.activeTool.type !== "selection"
      )
        return;
      const target = typingTarget(api);
      if (!target || !inView(target.el, s)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      typing = { buffer: e.key, then: null };
      const pending = typing;
      editLabel(api, target.el, target.group, () => {
        typing = null;
        window.setTimeout(() => {
          if (pending.then === "Escape") editorField()?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
        }, 0);
        return pending.buffer;
      });
      window.setTimeout(() => {
        if (typing === pending) typing = null;
      }, 1500);
    };

    const onDblClick = (e: MouseEvent) => {
      if (!(e.target instanceof HTMLCanvasElement)) return;
      const s = api.getAppState();
      if (s.viewModeEnabled || s.editingTextElement) return;
      const p = viewportCoordsToSceneCoords({ clientX: e.clientX, clientY: e.clientY }, s);
      const all = api.getSceneElements();
      for (let i = all.length - 1; i >= 0; i--) {
        const el = all[i]!;
        if (el.type === "text" && el.containerId) continue;
        if (p.x < el.x || p.x > el.x + el.width || p.y < el.y || p.y > el.y + el.height) continue;
        if (!flowData(el)) return;
        const label = flowLabelOf(el, all);
        if (!label || label.locked) return;
        e.preventDefault();
        e.stopPropagation();
        editLabel(api, label, label.groupIds[0] ?? null);
        return;
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    wrapper.addEventListener("dblclick", onDblClick, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      wrapper.removeEventListener("dblclick", onDblClick, true);
    };
  }, [api, wrapperRef, editable]);
}
