import { CaptureUpdateAction, newElementWith, ROUNDNESS } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { stampIdFor } from "./stamp";

/**
 * Stil der Auswahl: Deckkraft (0–100 %) und Kanten rund/eckig.
 * - Deckkraft wirkt auf alles außer Rahmen – samt Beschriftung und Post-it-Vermerk, sonst bliebe der Text deckend.
 * - Kanten nur für Rechteck, Raute und Post-it; Flussdiagramm-, Tabellen- und Vorlagenteile behalten ihre Form.
 */

type El = ExcalidrawElement;
const tbOf = (el: El) => (el.customData as { tb?: string } | undefined)?.tb;

/** Lässt sich die Kante umschalten? */
export const canRound = (el: El) => (el.type === "rectangle" || el.type === "diamond") && !el.locked && (!tbOf(el) || tbOf(el) === "postit");

/** Excalidraw-Wert für runde Kanten je Form (Rechteck: feste Rundung, Raute: anteilig – wie Excalidraw selbst). */
export const roundnessFor = (el: El, round: boolean): El["roundness"] =>
  round ? { type: el.type === "rectangle" ? ROUNDNESS.ADAPTIVE_RADIUS : ROUNDNESS.PROPORTIONAL_RADIUS } : null;

/** Auf 0–100 begrenzen und runden. */
export const clampOpacity = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : 100);

/** Ausgewählte Elemente, deren Stil sich ändern lässt (ohne Rahmen, ohne gebundene Texte – die kommen über styleTargets dazu). */
function picked(all: readonly El[], ids: readonly string[]): El[] {
  const set = new Set(ids);
  return all.filter((el) => set.has(el.id) && !el.isDeleted && el.type !== "frame" && el.type !== "magicframe" && !(el.type === "text" && el.containerId));
}

/** Ids, die die Deckkraft mitbekommen: Auswahl ohne Rahmen, dazu Beschriftungen und Vermerke. */
export function styleTargets(all: readonly El[], ids: readonly string[]): Set<string> {
  const out = new Set<string>();
  const live = new Set(all.filter((el) => !el.isDeleted).map((el) => el.id));
  for (const el of picked(all, ids)) {
    out.add(el.id);
    for (const b of el.boundElements ?? []) if (b.type === "text" && live.has(b.id)) out.add(b.id);
    if (tbOf(el) === "postit" && live.has(stampIdFor(el.id))) out.add(stampIdFor(el.id));
  }
  return out;
}

export interface StyleState {
  /** gemeinsame Deckkraft der Auswahl, sonst null (gemischt) */
  opacity: number | null;
  /** ob es überhaupt etwas zum Einstellen gibt */
  any: boolean;
  /** mindestens ein Element mit umschaltbarer Kante */
  roundable: boolean;
  /** alle umschaltbaren rund? (null = gemischt) */
  round: boolean | null;
}

export function styleState(all: readonly El[], ids: readonly string[]): StyleState {
  const els = picked(all, ids);
  const ops = new Set(els.map((el) => el.opacity));
  const rr = els.filter(canRound);
  const rounds = new Set(rr.map((el) => el.roundness !== null));
  return {
    opacity: ops.size === 1 ? [...ops][0]! : null,
    any: els.length > 0,
    roundable: rr.length > 0,
    round: rounds.size === 1 ? [...rounds][0]! : null,
  };
}

/** Neue Elementliste mit geänderter Deckkraft (null, wenn sich nichts ändert). */
export function withOpacity(all: readonly El[], ids: readonly string[], value: number): El[] | null {
  const v = clampOpacity(value);
  const targets = styleTargets(all, ids);
  let changed = false;
  const out = all.map((el) => {
    if (!targets.has(el.id) || el.opacity === v) return el;
    changed = true;
    return newElementWith(el, { opacity: v });
  });
  return changed ? out : null;
}

/** Neue Elementliste mit runden bzw. eckigen Kanten (null, wenn sich nichts ändert). */
export function withRoundness(all: readonly El[], ids: readonly string[], round: boolean): El[] | null {
  const set = new Set(picked(all, ids).filter(canRound).map((el) => el.id));
  let changed = false;
  const out = all.map((el) => {
    if (!set.has(el.id) || (el.roundness !== null) === round) return el;
    changed = true;
    return newElementWith(el, { roundness: roundnessFor(el, round) });
  });
  return changed ? out : null;
}

/** Deckkraft der betroffenen Elemente merken (vor dem Ziehen), um daraus genau einen Rückgängig-Schritt zu machen. */
export function opacitySnapshot(all: readonly El[], ids: readonly string[]): Map<string, number> {
  const targets = styleTargets(all, ids);
  return new Map(all.filter((el) => targets.has(el.id)).map((el) => [el.id, el.opacity]));
}

/**
 * Deckkraft setzen. Während des Ziehens (`commit` false) still (NEVER) – kein Rückgängig-Schritt je Pixel.
 * Beim Loslassen (`commit` true) mit dem Stand vor dem Ziehen (`before`): erst still zurück, dann einmal festschreiben.
 * Nicht EVENTUALLY: Excalidraw lässt Elemente mit offenen, nicht festgehaltenen Änderungen bei einem späteren
 * updateScene(IMMEDIATELY) aus (filterUncomittedElements) – Strg+Z hätte dann nichts zurückzunehmen.
 */
export function setOpacity(api: ExcalidrawImperativeAPI, ids: readonly string[], value: number, commit: boolean, before?: Map<string, number>) {
  if (commit && before?.size) {
    const reverted = api.getSceneElementsIncludingDeleted().map((el) => (before.has(el.id) && el.opacity !== before.get(el.id) ? newElementWith(el, { opacity: before.get(el.id)! }) : el));
    api.updateScene({ elements: reverted, captureUpdate: CaptureUpdateAction.NEVER });
  }
  const elements = withOpacity(api.getSceneElementsIncludingDeleted(), ids, value);
  if (elements) api.updateScene({ elements, captureUpdate: commit ? CaptureUpdateAction.IMMEDIATELY : CaptureUpdateAction.NEVER });
}

export function setRoundness(api: ExcalidrawImperativeAPI, ids: readonly string[], round: boolean) {
  const elements = withRoundness(api.getSceneElementsIncludingDeleted(), ids, round);
  if (elements) api.updateScene({ elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
}
