/**
 * Kleine SVG-Vorschauen aus denselben Bauplänen (Skeletten), aus denen MakaBoard Symbole und Formen
 * auf das Board legt – so zeigen Menüs genau das, was beim Klick entsteht.
 */

type Num = number | undefined;

interface SkeletonLike {
  type: string;
  x?: Num;
  y?: Num;
  width?: Num;
  height?: Num;
  points?: readonly (readonly [number, number])[];
  backgroundColor?: string;
  strokeColor?: string;
  strokeStyle?: string;
  strokeWidth?: Num;
  roundness?: { type: number } | null;
  endArrowhead?: string | null;
  text?: string;
  fontSize?: Num;
  textAlign?: string;
  customData?: Record<string, unknown>;
  label?: { text?: string; fontSize?: number };
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const paint = (c: string | undefined, fallback: string) => (!c || c === "transparent" ? fallback : c);

function textBox(sk: SkeletonLike) {
  const size = sk.fontSize ?? 16;
  const lines = (sk.text ?? "").split("\n");
  const w = Math.max(...lines.map((l) => l.length)) * size * 0.56;
  const cx = typeof sk.customData?.cx === "number" ? (sk.customData.cx as number) : null;
  const x = cx !== null ? cx - w / 2 : (sk.x ?? 0);
  return { x, y: sk.y ?? 0, w, h: lines.length * size * 1.25, size, lines };
}

function bounds(items: readonly SkeletonLike[]) {
  let x1 = Infinity;
  let y1 = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;
  const add = (x: number, y: number) => {
    x1 = Math.min(x1, x);
    y1 = Math.min(y1, y);
    x2 = Math.max(x2, x);
    y2 = Math.max(y2, y);
  };
  for (const sk of items) {
    if (sk.type === "text") {
      const t = textBox(sk);
      add(t.x, t.y);
      add(t.x + t.w, t.y + t.h);
    } else if (sk.points) {
      for (const [px, py] of sk.points) add((sk.x ?? 0) + px, (sk.y ?? 0) + py);
    } else {
      add(sk.x ?? 0, sk.y ?? 0);
      add((sk.x ?? 0) + (sk.width ?? 0), (sk.y ?? 0) + (sk.height ?? 0));
    }
  }
  return { x1, y1, x2, y2 };
}

/** SVG-Markup (ohne äußeres <svg>) für die Skelette. */
function body(items: readonly SkeletonLike[], strokePx: number): string {
  const out: string[] = [];
  const sw = `stroke-width="${strokePx}" vector-effect="non-scaling-stroke"`;
  for (const sk of items) {
    const stroke = paint(sk.strokeColor, "none");
    const fill = paint(sk.backgroundColor, "none");
    const dash = sk.strokeStyle === "dashed" ? ` stroke-dasharray="6 5"` : "";
    const x = sk.x ?? 0;
    const y = sk.y ?? 0;
    if (sk.type === "rectangle") {
      const w = sk.width ?? 0;
      const h = sk.height ?? 0;
      const r = sk.roundness?.type === 3 ? Math.min(32, Math.min(w, h) * 0.25) : 0;
      out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${stroke}" ${sw}${dash}/>`);
      if (sk.label?.text) {
        const size = sk.label.fontSize ?? 16;
        const lines = sk.label.text.split("\n");
        const top = y + h / 2 - ((lines.length - 1) * size * 1.25) / 2;
        lines.forEach((line, i) =>
          out.push(`<text x="${x + w / 2}" y="${top + i * size * 1.25}" font-size="${size}" text-anchor="middle" dominant-baseline="central" fill="#3b3d42">${esc(line)}</text>`),
        );
      }
    } else if (sk.type === "ellipse") {
      const w = sk.width ?? 0;
      const h = sk.height ?? 0;
      out.push(`<ellipse cx="${x + w / 2}" cy="${y + h / 2}" rx="${w / 2}" ry="${h / 2}" fill="${fill}" stroke="${stroke}" ${sw}${dash}/>`);
    } else if (sk.type === "diamond") {
      const w = sk.width ?? 0;
      const h = sk.height ?? 0;
      out.push(`<path d="M${x + w / 2},${y}L${x + w},${y + h / 2}L${x + w / 2},${y + h}L${x},${y + h / 2}Z" fill="${fill}" stroke="${stroke}" ${sw}${dash}/>`);
    } else if ((sk.type === "line" || sk.type === "arrow") && sk.points) {
      const pts = sk.points.map(([px, py]) => `${x + px},${y + py}`);
      const closed = sk.type === "line" && fill !== "none";
      out.push(`<path d="M${pts.join("L")}${closed ? "Z" : ""}" fill="${closed ? fill : "none"}" stroke="${stroke === "none" ? "#232427" : stroke}" stroke-linejoin="round" stroke-linecap="round" ${sw}${dash}/>`);
      if (sk.type === "arrow" && sk.endArrowhead && sk.points.length >= 2) {
        const [ax, ay] = sk.points[sk.points.length - 2]!;
        const [bx, by] = sk.points[sk.points.length - 1]!;
        const len = Math.hypot(bx - ax, by - ay) || 1;
        const ux = (bx - ax) / len;
        const uy = (by - ay) / len;
        const s = 11;
        const tip = { x: x + bx, y: y + by };
        const l = { x: tip.x - ux * s - uy * s * 0.6, y: tip.y - uy * s + ux * s * 0.6 };
        const r = { x: tip.x - ux * s + uy * s * 0.6, y: tip.y - uy * s - ux * s * 0.6 };
        out.push(`<path d="M${l.x},${l.y}L${tip.x},${tip.y}L${r.x},${r.y}" fill="none" stroke="${stroke === "none" ? "#232427" : stroke}" stroke-linejoin="round" stroke-linecap="round" ${sw}/>`);
      }
    } else if (sk.type === "text") {
      const t = textBox(sk);
      const anchor = sk.textAlign === "center" ? "middle" : "start";
      const tx = sk.textAlign === "center" ? t.x + t.w / 2 : t.x;
      t.lines.forEach((line, i) =>
        out.push(
          `<text x="${tx}" y="${t.y + t.size * (i * 1.25 + 0.95)}" font-size="${t.size}" text-anchor="${anchor}" fill="${esc(paint(sk.strokeColor, "#3b3d42"))}">${esc(line)}</text>`,
        ),
      );
    }
  }
  return out.join("");
}

/** Vollständiges SVG, auf die Inhalte zugeschnitten (für Menüs und Ziehbilder). */
export function previewSvg(items: readonly unknown[], opts: { pad?: number; stroke?: number } = {}): string {
  const list = items as SkeletonLike[];
  const b = bounds(list);
  const pad = opts.pad ?? 6;
  const w = Math.max(1, b.x2 - b.x1 + pad * 2);
  const h = Math.max(1, b.y2 - b.y1 + pad * 2);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${b.x1 - pad} ${b.y1 - pad} ${w} ${h}" preserveAspectRatio="xMidYMid meet" font-family="Nunito, Archivo, sans-serif">${body(list, opts.stroke ?? 1.4)}</svg>`;
}
