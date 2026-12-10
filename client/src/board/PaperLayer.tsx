import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useEffect, useRef } from "react";
import { frameFill } from "../tools/frames";
import { imageFrameMat, imageFrameOf } from "../tools/imageframe";

/**
 * Papier unter der (transparenten) Zeichenfläche: Punktraster, das mit Zoom und Verschieben mitläuft,
 * und weiche Schatten unter Post-its, Karten und Videos. Rein optisch – nichts davon wird gespeichert.
 */

const DOT_COLOR = "64, 62, 54";
const BASE_STEP = 24;
/** Form wird weit links gezeichnet, nur der Schatten landet an der richtigen Stelle. */
const OFF = 30000;

type ShadowKind = "postit" | "card" | "node";

/** Hintergrund des Boards: Muster und ob die Farbe dunkel ist (dann helles Raster). */
export interface PaperLook {
  pattern: "dots" | "grid" | "plain";
  dark: boolean;
}

interface View {
  scrollX: number;
  scrollY: number;
  zoom: number;
}

const mod = (a: number, n: number) => ((a % n) + n) % n;

function shadowKind(el: ExcalidrawElement): ShadowKind | null {
  const tb = (el.customData as { tb?: string } | undefined)?.tb;
  if (tb === "postit") return "postit";
  if (tb === "file" || tb === "link" || tb === "video" || tb === "embed") return "card";
  if (tb === "mindmap") return "node";
  return null;
}

/** Eckenradius wie Excalidraw ihn zeichnet (in Szenen-Einheiten). */
function cornerRadius(el: ExcalidrawElement): number {
  const data = el.customData as { r?: number; w?: number } | undefined;
  if (el.type === "image") return data?.r && data.w ? (data.r * el.width) / data.w : 0;
  if (!el.roundness) return 0;
  const x = Math.min(Math.abs(el.width), Math.abs(el.height));
  if (el.roundness.type === 3) {
    const fixed = el.roundness.value ?? 32;
    return x <= fixed / 0.25 ? x * 0.25 : fixed;
  }
  return x * 0.25;
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  if (r > 0.5) ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
  else ctx.rect(x, y, w, h);
}

function setShadow(ctx: CanvasRenderingContext2D, dpr: number, color: string, blur: number, offsetY: number) {
  ctx.shadowColor = color;
  ctx.shadowBlur = blur * dpr;
  ctx.shadowOffsetX = OFF * dpr;
  ctx.shadowOffsetY = offsetY * dpr;
}

function drawShadow(ctx: CanvasRenderingContext2D, dpr: number, kind: ShadowKind, w: number, h: number, r: number, z: number) {
  // Schatten wachsen mit dem Zoom, bleiben beim Herauszoomen aber sichtbar
  const s = Math.max(0.7, Math.min(1.8, z));
  ctx.fillStyle = "#000";
  if (kind === "postit") {
    // Auflagekante
    setShadow(ctx, dpr, "rgba(48, 40, 18, 0.24)", 3 * s, 1.5 * s);
    roundRectPath(ctx, 0, 0, w, h, r);
    ctx.fill();
    // Die untere Hälfte hebt sich leicht – die Ecken werfen mehr Schatten als die Mitte
    setShadow(ctx, dpr, "rgba(48, 40, 18, 0.36)", 14 * s, 9 * s);
    ctx.beginPath();
    ctx.moveTo(w * 0.05, h * 0.5);
    ctx.lineTo(w * 0.95, h * 0.5);
    ctx.lineTo(w * 0.985, h - 1.5 * s);
    ctx.quadraticCurveTo(w * 0.5, h - Math.min(h * 0.1, 22 * s), w * 0.015, h - 1.5 * s);
    ctx.closePath();
    ctx.fill();
    return;
  }
  if (kind === "card") {
    setShadow(ctx, dpr, "rgba(35, 36, 39, 0.12)", 4 * s, 1.5 * s);
    roundRectPath(ctx, 0, 0, w, h, r);
    ctx.fill();
    setShadow(ctx, dpr, "rgba(35, 36, 39, 0.14)", 30 * s, 14 * s);
    roundRectPath(ctx, w * 0.06, h * 0.2, w * 0.88, h * 0.78, r);
    ctx.fill();
    return;
  }
  setShadow(ctx, dpr, "rgba(35, 36, 39, 0.13)", 9 * s, 3 * s);
  roundRectPath(ctx, 0, 0, w, h, r);
  ctx.fill();
}

export function drawPaper(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  dpr: number,
  elements: readonly ExcalidrawElement[],
  view: View,
  paper: PaperLook = { pattern: "dots", dark: false },
) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  const z = view.zoom;

  // Punkt- oder Kästchenraster: Abstand verdoppeln, wenn es beim Herauszoomen zu dicht würde
  let sceneStep = BASE_STEP;
  while (sceneStep * z < 13) sceneStep *= 2;
  const step = sceneStep * z;
  const alpha = Math.min(1, 0.55 + (step - 13) / 30) * (paper.dark ? 0.38 : 0.3);
  const ink = paper.dark ? "255, 255, 255" : DOT_COLOR;
  const ox = mod(view.scrollX * z, step);
  const oy = mod(view.scrollY * z, step);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (paper.pattern === "dots") {
    const radius = Math.max(0.85, Math.min(1.5, 1.15 * Math.sqrt(z)));
    ctx.fillStyle = `rgba(${ink}, ${alpha.toFixed(3)})`;
    ctx.beginPath();
    for (let x = ox; x <= width + step; x += step) {
      const px = Math.round(x * dpr) / dpr;
      for (let y = oy; y <= height + step; y += step) {
        const py = Math.round(y * dpr) / dpr;
        ctx.moveTo(px + radius, py);
        ctx.arc(px, py, radius, 0, Math.PI * 2);
      }
    }
    ctx.fill();
  } else if (paper.pattern === "grid") {
    // Kästchen: feine Linien, jede fünfte etwas kräftiger
    const major = step * 5;
    const mx = mod(view.scrollX * z, major);
    const my = mod(view.scrollY * z, major);
    ctx.lineWidth = 1 / dpr;
    ctx.strokeStyle = `rgba(${ink}, ${(alpha * 0.55).toFixed(3)})`;
    ctx.beginPath();
    for (let x = ox; x <= width; x += step) ctx.moveTo(Math.round(x * dpr) / dpr + 0.5 / dpr, 0), ctx.lineTo(Math.round(x * dpr) / dpr + 0.5 / dpr, height);
    for (let y = oy; y <= height; y += step) ctx.moveTo(0, Math.round(y * dpr) / dpr + 0.5 / dpr), ctx.lineTo(width, Math.round(y * dpr) / dpr + 0.5 / dpr);
    ctx.stroke();
    ctx.strokeStyle = `rgba(${ink}, ${(alpha * 0.9).toFixed(3)})`;
    ctx.beginPath();
    for (let x = mx; x <= width; x += major) ctx.moveTo(Math.round(x * dpr) / dpr + 0.5 / dpr, 0), ctx.lineTo(Math.round(x * dpr) / dpr + 0.5 / dpr, height);
    for (let y = my; y <= height; y += major) ctx.moveTo(0, Math.round(y * dpr) / dpr + 0.5 / dpr), ctx.lineTo(width, Math.round(y * dpr) / dpr + 0.5 / dpr);
    ctx.stroke();
  }

  // Rahmen-Füllung: Excalidraw zeichnet Rahmen nur als Umriss – die Farbe liegt hier auf dem Papier
  // (Rundung wie Excalidraws Rahmen: 8 px auf dem Bildschirm)
  const frames = new Map<string, ExcalidrawElement>();
  for (const el of elements) if (el.type === "frame" || el.type === "magicframe") frames.set(el.id, el);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  for (const frame of frames.values()) {
    const fill = frameFill(frame);
    if (frame.isDeleted || !fill) continue;
    const x = (frame.x + view.scrollX) * z;
    const y = (frame.y + view.scrollY) * z;
    const w = frame.width * z;
    const h = frame.height * z;
    if (x > width || y > height || x + w < 0 || y + h < 0) continue;
    ctx.fillStyle = fill;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, 8);
    else ctx.rect(x, y, w, h);
    ctx.fill();
  }

  // Schatten (Elemente in einem Rahmen werden wie in Excalidraw auf den Rahmen beschnitten)
  for (const el of elements) {
    if (el.isDeleted) continue;
    const kind = shadowKind(el);
    if (!kind) continue;
    const x = (el.x + view.scrollX) * z;
    const y = (el.y + view.scrollY) * z;
    const w = Math.abs(el.width) * z;
    const h = Math.abs(el.height) * z;
    const margin = 60 * z + 40;
    if (x > width + margin || y > height + margin || x + w < -margin || y + h < -margin) continue;
    ctx.save();
    const frame = el.frameId ? frames.get(el.frameId) : undefined;
    if (frame) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.beginPath();
      ctx.rect((frame.x + view.scrollX) * z, (frame.y + view.scrollY) * z, frame.width * z, frame.height * z);
      ctx.clip();
    }
    ctx.setTransform(dpr, 0, 0, dpr, -OFF * dpr, 0);
    ctx.translate(x + w / 2, y + h / 2);
    if (el.angle) ctx.rotate(el.angle);
    ctx.translate(-w / 2, -h / 2);
    drawShadow(ctx, dpr, kind, w, h, cornerRadius(el) * z, z);
    ctx.restore();
  }

  // Bilder: Linie, Passepartout, Sofortbild und Schatten – damit sie sich vom Papier abheben
  for (const el of elements) {
    if (el.isDeleted || el.type !== "image") continue;
    const style = imageFrameOf(el);
    if (!style) continue;
    const w = Math.abs(el.width) * z;
    const h = Math.abs(el.height) * z;
    const x = (el.x + view.scrollX) * z;
    const y = (el.y + view.scrollY) * z;
    const margin = 90 * z + 40;
    if (x > width + margin || y > height + margin || x + w < -margin || y + h < -margin) continue;
    ctx.save();
    const frame = el.frameId ? frames.get(el.frameId) : undefined;
    if (frame) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.beginPath();
      ctx.rect((frame.x + view.scrollX) * z, (frame.y + view.scrollY) * z, frame.width * z, frame.height * z);
      ctx.clip();
    }
    const [mt, mr, mb, ml] = imageFrameMat(style, el.width, el.height).map((v) => v * z) as [number, number, number, number];
    const r = cornerRadius(el) * z;
    const s = Math.max(0.7, Math.min(1.8, z));
    const place = (offX: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, offX * dpr, 0);
      ctx.translate(x + w / 2, y + h / 2);
      if (el.angle) ctx.rotate(el.angle);
      ctx.translate(-w / 2, -h / 2);
    };
    if (style === "line") {
      place(0);
      ctx.strokeStyle = "rgba(35, 36, 39, 0.34)";
      ctx.lineWidth = 1;
      roundRectPath(ctx, -0.5, -0.5, w + 1, h + 1, r);
      ctx.stroke();
    } else if (style === "shadow" || style === "lifted") {
      const lifted = style === "lifted";
      place(-OFF);
      ctx.fillStyle = "#000";
      setShadow(ctx, dpr, "rgba(35, 36, 39, 0.18)", (lifted ? 5 : 3) * s, (lifted ? 2 : 1) * s);
      roundRectPath(ctx, 0, 0, w, h, r);
      ctx.fill();
      setShadow(ctx, dpr, `rgba(35, 36, 39, ${lifted ? 0.28 : 0.17})`, (lifted ? 34 : 14) * s, (lifted ? 18 : 5) * s);
      roundRectPath(ctx, w * 0.04, h * 0.08, w * 0.92, h * 0.9, r);
      ctx.fill();
    } else {
      // Weißer Rand (Passepartout, Sofortbild) mit feiner Kante und leichtem Schatten
      place(0);
      const polaroid = style === "polaroid";
      ctx.shadowColor = polaroid ? "rgba(35, 36, 39, 0.24)" : "rgba(35, 36, 39, 0.10)";
      ctx.shadowBlur = (polaroid ? 16 : 4) * s * dpr;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = (polaroid ? 6 : 1) * s * dpr;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(-ml, -mt, w + ml + mr, h + mt + mb);
      ctx.shadowColor = "transparent";
      ctx.strokeStyle = "rgba(35, 36, 39, 0.16)";
      ctx.lineWidth = 1;
      ctx.strokeRect(-ml + 0.5, -mt + 0.5, w + ml + mr - 1, h + mt + mb - 1);
    }
    ctx.restore();
  }
}

export function PaperLayer({ api, paper }: { api: ExcalidrawImperativeAPI | null; paper?: PaperLook }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const look = useRef<PaperLook | undefined>(paper);
  const redraw = useRef<() => void>(() => undefined);
  useEffect(() => {
    look.current = paper;
    redraw.current();
  }, [paper?.pattern, paper?.dark]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let frame = 0;
    const draw = () => {
      frame = 0;
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(1, Math.round(rect.width * dpr));
      const h = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const state: Pick<AppState, "scrollX" | "scrollY" | "zoom"> | null = api ? api.getAppState() : null;
      const started = performance.now();
      drawPaper(ctx, rect.width, rect.height, dpr, api ? api.getSceneElements() : [], {
        scrollX: state?.scrollX ?? 0,
        scrollY: state?.scrollY ?? 0,
        zoom: state?.zoom.value ?? 1,
      }, look.current);
      // Messwert für Tests/Diagnose: Dauer des letzten Zeichnens in ms
      canvas.dataset.drawMs = (performance.now() - started).toFixed(2);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(draw);
    };
    redraw.current = schedule;
    const resize = new ResizeObserver(schedule);
    resize.observe(canvas);
    const unsubscribe = api?.onChange(schedule);
    schedule();
    return () => {
      resize.disconnect();
      unsubscribe?.();
      cancelAnimationFrame(frame);
    };
  }, [api]);

  return <canvas ref={ref} className="paper-layer" aria-hidden="true" data-pattern={paper?.pattern ?? "dots"} />;
}
