import { CaptureUpdateAction, getCommonBounds, restoreElements } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { BinaryFileData, DataURL, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

type El = ExcalidrawElement;

/** Größte Szenendatei, die eingelesen wird (Text). */
export const MAX_SCENE_BYTES = 20 * 1024 * 1024;

export interface SceneData {
  elements: El[];
  files: BinaryFileData[];
}

const SCENE_TYPES = new Set(["excalidraw", "excalidraw/clipboard"]);

/**
 * Erkennt eine Excalidraw-Szene (Inhalt einer .excalidraw-Datei oder kopierter Excalidraw-Code).
 * Gelöschte Elemente fallen weg; Dateien nur als eingebettete Bilder (data:image/…).
 */
export function parseSceneJson(text: string): SceneData | null {
  if (text.length > MAX_SCENE_BYTES || !/^\s*\{/.test(text)) return null;
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!data || typeof data !== "object") return null;
  const d = data as { type?: unknown; elements?: unknown; files?: unknown };
  if (!SCENE_TYPES.has(String(d.type)) || !Array.isArray(d.elements)) return null;
  const elements = (d.elements as unknown[]).filter(
    (e): e is El => !!e && typeof e === "object" && typeof (e as El).type === "string" && typeof (e as El).id === "string" && !(e as El).isDeleted,
  );
  const files =
    d.files && typeof d.files === "object"
      ? Object.values(d.files as Record<string, unknown>).filter(
          (f): f is BinaryFileData =>
            !!f &&
            typeof f === "object" &&
            typeof (f as BinaryFileData).id === "string" &&
            typeof (f as BinaryFileData).dataURL === "string" &&
            /^data:image\/(png|jpe?g|gif|webp|svg\+xml|bmp|x-icon);/i.test((f as BinaryFileData).dataURL),
        )
      : [];
  return elements.length ? { elements, files } : null;
}

const newId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().replace(/-/g, "").slice(0, 21) : Math.random().toString(36).slice(2, 14) + Date.now().toString(36);

/** Kunden-Daten tief durchgehen und Verweise auf alte Ids umschreiben (z. B. Vorlagen-Teile `tpl`). */
function remapDeep(value: unknown, ids: Map<string, string>): unknown {
  if (typeof value === "string") return ids.get(value) ?? value;
  if (Array.isArray(value)) return value.map((v) => remapDeep(v, ids));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, remapDeep(v, ids)]));
  }
  return value;
}

/**
 * Szene für das Einfügen vorbereiten: auf den Stand von Excalidraw 0.18 bringen, neue Ids (auch Gruppen),
 * Verweise (Text im Container, Pfeilbindungen, Rahmen, Kunden-Daten) umschreiben und so verschieben,
 * dass die Mitte auf `at` liegt. Ergebnis enthält keine Reihenfolge-Indizes – Excalidraw vergibt sie neu.
 */
export function prepareImport(elements: readonly El[], at: { x: number; y: number }): El[] {
  const restored = restoreElements(elements as El[], null, { repairBindings: true, refreshDimensions: false }).filter((el) => !el.isDeleted);
  if (!restored.length) return [];
  const ids = new Map<string, string>();
  const groups = new Map<string, string>();
  for (const el of restored) ids.set(el.id, newId());
  for (const el of restored) for (const g of el.groupIds) if (!groups.has(g)) groups.set(g, newId());
  const [minX, minY, maxX, maxY] = getCommonBounds(restored);
  const dx = Math.round(at.x - (minX + maxX) / 2);
  const dy = Math.round(at.y - (minY + maxY) / 2);
  const remap = (id: string | null | undefined) => (id ? (ids.get(id) ?? null) : null);
  return restored.map((el) => {
    const out: Record<string, unknown> = {
      ...el,
      id: ids.get(el.id)!,
      x: el.x + dx,
      y: el.y + dy,
      groupIds: el.groupIds.map((g) => groups.get(g)!),
      frameId: remap(el.frameId),
      boundElements: el.boundElements?.filter((b) => ids.has(b.id)).map((b) => ({ ...b, id: ids.get(b.id)! })) ?? null,
      index: null,
      version: 1,
      versionNonce: Math.floor(Math.random() * 2 ** 31),
      updated: Date.now(),
    };
    if ("containerId" in el) out.containerId = remap(el.containerId);
    if ("startBinding" in el && el.startBinding) out.startBinding = ids.has(el.startBinding.elementId) ? { ...el.startBinding, elementId: ids.get(el.startBinding.elementId)! } : null;
    if ("endBinding" in el && el.endBinding) out.endBinding = ids.has(el.endBinding.elementId) ? { ...el.endBinding, elementId: ids.get(el.endBinding.elementId)! } : null;
    if (el.customData) out.customData = remapDeep(el.customData, ids);
    return out as unknown as El;
  });
}

/** Szene ins Board einfügen (ein Rückgängig-Schritt) und auswählen. Gibt die Zahl der Elemente zurück. */
export function insertScene(api: ExcalidrawImperativeAPI, scene: SceneData, at: { x: number; y: number }): number {
  const imported = prepareImport(scene.elements, at);
  if (!imported.length) return 0;
  const used = new Set(imported.flatMap((el) => (el.type === "image" && "fileId" in el && el.fileId ? [el.fileId] : [])));
  const files = scene.files.filter((f) => used.has(f.id));
  if (files.length) api.addFiles(files.map((f) => ({ ...f, dataURL: f.dataURL as DataURL, created: f.created || Date.now() })));
  const select = imported.filter((el) => !(el.type === "text" && "containerId" in el && el.containerId) && !el.locked).map((el) => el.id);
  api.updateScene({
    elements: [...api.getSceneElementsIncludingDeleted(), ...imported],
    appState: { selectedElementIds: Object.fromEntries(select.map((id) => [id, true])), selectedGroupIds: {}, editingGroupId: null } as never,
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  // Nur heranzoomen/verschieben, wenn das Eingefügte nicht ganz zu sehen ist
  const s = api.getAppState();
  const [minX, minY, maxX, maxY] = getCommonBounds(imported);
  const z = s.zoom.value;
  const vx = -s.scrollX, vy = -s.scrollY, vw = s.width / z, vh = s.height / z;
  if (minX < vx || minY < vy || maxX > vx + vw || maxY > vy + vh) {
    api.scrollToContent(imported, { fitToViewport: true, viewportZoomFactor: 0.9, animate: true, duration: 300 });
  }
  return imported.length;
}

const looksLikeScene = (f: File) => /\.(excalidraw|json)$/i.test(f.name) || /json/i.test(f.type);

/**
 * Abgelegte oder eingefügte Dateien: Excalidraw-Szenen werden als Elemente eingefügt,
 * alles andere wird zurückgegeben (wird wie bisher als Datei-Karte hochgeladen).
 */
export async function importSceneFiles(api: ExcalidrawImperativeAPI, files: File[], at: { x: number; y: number }): Promise<File[]> {
  const rest: File[] = [];
  let offset = 0;
  for (const file of files) {
    if (!looksLikeScene(file) || file.size > MAX_SCENE_BYTES) {
      rest.push(file);
      continue;
    }
    const scene = parseSceneJson(await file.text());
    if (!scene) {
      rest.push(file);
      continue;
    }
    insertScene(api, scene, { x: at.x + offset, y: at.y + offset });
    offset += 40;
  }
  return rest;
}
