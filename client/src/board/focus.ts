/**
 * Excalidraw nimmt Tastenkürzel (Strg+Z, Entf, Pfeiltasten …) nur an, wenn das Board selbst den Fokus hat.
 * Nach einem Klick in eigene Leisten, Menüs oder Griffe den Fokus deshalb zurückgeben – Dialoge, die sich
 * danach öffnen, holen ihn sich wieder.
 */
export function focusBoard() {
  const el = document.querySelector<HTMLElement>(".excalidraw.excalidraw-container");
  if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
}
