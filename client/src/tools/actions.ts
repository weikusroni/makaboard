/**
 * Excalidraws eigene Aktionen (Ebenen, Duplizieren, Link, Löschen) über ihre Tastenkürzel auslösen.
 * Die Bibliothek gibt ihre Aktionen nicht nach außen; die Kürzel sind stabil und liefern genau das
 * Verhalten von Excalidraw – samt Gruppen, Rahmen, Beschriftungen und einem Schritt für Strg+Z.
 */
export type BoardAction = "toFront" | "forward" | "backward" | "toBack" | "duplicate" | "link" | "delete";

const isMac = () => /Mac|iPod|iPhone|iPad/.test(navigator.platform);

/**
 * Kürzel wie in Excalidraw 0.18. Auf dem Mac zusätzlich Umschalt bei „ganz nach vorne/hinten“:
 * Cmd+Alt+] passt dort sonst auch zu „eine Ebene nach vorne“, und Excalidraw bricht bei zwei Treffern ab.
 */
export function shortcutFor(action: BoardAction, mac = isMac()): KeyboardEventInit {
  const mod: KeyboardEventInit = mac ? { metaKey: true } : { ctrlKey: true };
  switch (action) {
    case "toFront":
      return { key: "]", code: "BracketRight", ...mod, shiftKey: true, ...(mac ? { altKey: true } : {}) };
    case "forward":
      return { key: "]", code: "BracketRight", ...mod };
    case "backward":
      return { key: "[", code: "BracketLeft", ...mod };
    case "toBack":
      return { key: "[", code: "BracketLeft", ...mod, shiftKey: true, ...(mac ? { altKey: true } : {}) };
    case "duplicate":
      return { key: "d", code: "KeyD", ...mod };
    case "link":
      return { key: "k", code: "KeyK", ...mod };
    case "delete":
      return { key: "Delete", code: "Delete" };
  }
}

/** Aktion auf die aktuelle Auswahl anwenden. true, wenn Excalidraw sie ausgeführt hat. */
export function runBoardAction(action: BoardAction): boolean {
  const target =
    document.querySelector<HTMLElement>(".board-canvas .excalidraw .excalidraw__canvas.interactive") ?? document.querySelector<HTMLElement>(".board-canvas .excalidraw");
  if (!target) return false;
  const event = new KeyboardEvent("keydown", { ...shortcutFor(action), bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event.defaultPrevented;
}
