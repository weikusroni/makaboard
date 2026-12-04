import { exportToCanvas } from "@excalidraw/excalidraw";
import type { ExcalidrawFrameLikeElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import { boardFontsReady } from "./fonts";

/** Längste Bildseite in Pixeln (A3 bei gut 250 dpi) – scharf beim Drucken, Datei bleibt handlich. */
const TARGET_PX = 4200;

const slug = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ß/g, "ss")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "Rahmen";

/**
 * Inhalt eines Rahmens (z. B. ausgefüllte Problemlösungs-Story) als PDF herunterladen.
 * Seite: A3, quer oder hoch je nach Rahmen; das Bild wird eingepasst, unten eine Fußzeile.
 */
export async function exportFramePdf(api: ExcalidrawImperativeAPI, frameId: string, boardName?: string): Promise<string | null> {
  const all = api.getSceneElements();
  const frame = all.find((el) => el.id === frameId && el.type === "frame") as ExcalidrawFrameLikeElement | undefined;
  if (!frame) return null;
  await boardFontsReady();
  const canvas = await exportToCanvas({
    elements: all,
    appState: { ...api.getAppState(), exportBackground: true, viewBackgroundColor: "#ffffff", exportWithDarkMode: false },
    files: api.getFiles(),
    exportingFrame: frame,
    exportPadding: 0,
    getDimensions: (w: number, h: number) => {
      const scale = Math.min(4, TARGET_PX / Math.max(w, h));
      return { width: Math.round(w * scale), height: Math.round(h * scale), scale };
    },
  });

  const { jsPDF } = await import("jspdf");
  const landscape = frame.width >= frame.height;
  const pdf = new jsPDF({ orientation: landscape ? "landscape" : "portrait", unit: "mm", format: "a3", compress: true });
  const pw = pdf.internal.pageSize.getWidth();
  const ph = pdf.internal.pageSize.getHeight();
  const margin = 10;
  const footer = 7;
  const scale = Math.min((pw - 2 * margin) / canvas.width, (ph - 2 * margin - footer) / canvas.height);
  const w = canvas.width * scale;
  const h = canvas.height * scale;
  pdf.addImage(canvas.toDataURL("image/jpeg", 0.92), "JPEG", (pw - w) / 2, margin, w, h, undefined, "FAST");

  const name = (frame.name || "Rahmen").trim();
  const date = new Date();
  const dateText = date.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8);
  pdf.setTextColor(110, 108, 103);
  pdf.text([name, boardName, `Stand ${dateText}`, "MakaBoard"].filter(Boolean).join("  ·  "), margin, ph - margin + 2);
  pdf.setProperties({ title: name, subject: boardName ?? "", creator: "MakaBoard" });

  const file = `${slug(name)}-${date.toISOString().slice(0, 10)}.pdf`;
  pdf.save(file);
  return file;
}
