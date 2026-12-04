import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";

/**
 * Geometrie für Verbinder: Andockpunkte (Seitenmitten und Ecken) an Formen, ihre Richtung nach außen
 * und geschwungene Kurven, die senkrecht aus der Form herauslaufen – wie in Miro.
 */

export type Pt = { x: number; y: number };
/** Andockpunkt als Anteil der Breite/Höhe (0..1), unabhängig von Größe und Lage der Form. */
export type Fraction = readonly [number, number];

const D = Math.SQRT1_2 / 2; // 45°-Punkt einer Ellipse als Anteil: 0.5 ± cos45°/2

/** Seitenmitten zuerst (oben, rechts, unten, links), dann die Ecken bzw. Zwischenpunkte. */
export function anchorsOf(el: ExcalidrawElement): Fraction[] {
  const sides: Fraction[] = [
    [0.5, 0],
    [1, 0.5],
    [0.5, 1],
    [0, 0.5],
  ];
  if (el.type === "ellipse")
    return [
      ...sides,
      [0.5 + D, 0.5 - D],
      [0.5 + D, 0.5 + D],
      [0.5 - D, 0.5 + D],
      [0.5 - D, 0.5 - D],
    ];
  if (el.type === "diamond")
    return [
      ...sides,
      [0.75, 0.25],
      [0.75, 0.75],
      [0.25, 0.75],
      [0.25, 0.25],
    ];
  return [
    ...sides,
    [1, 0],
    [1, 1],
    [0, 1],
    [0, 0],
  ];
}

const rotate = (p: Pt, c: Pt, angle: number): Pt => {
  if (!angle) return p;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const dx = p.x - c.x;
  const dy = p.y - c.y;
  return { x: c.x + dx * cos - dy * sin, y: c.y + dx * sin + dy * cos };
};

const unit = (x: number, y: number): Pt => {
  const len = Math.hypot(x, y) || 1;
  return { x: x / len, y: y / len };
};

export const centerOf = (el: ExcalidrawElement): Pt => ({ x: el.x + el.width / 2, y: el.y + el.height / 2 });

/** Richtung nach außen am Andockpunkt (ohne Drehung). */
function outward(el: ExcalidrawElement, [fx, fy]: Fraction): Pt {
  const w = Math.max(1, Math.abs(el.width));
  const h = Math.max(1, Math.abs(el.height));
  if (el.type === "ellipse") return unit((fx - 0.5) / w, (fy - 0.5) / h);
  if (el.type === "diamond") {
    const dx = fx - 0.5;
    const dy = fy - 0.5;
    if (Math.abs(dx) < 1e-6) return { x: 0, y: Math.sign(dy) || -1 };
    if (Math.abs(dy) < 1e-6) return { x: Math.sign(dx), y: 0 };
    // Kantenmitte: Normale der Kante zwischen zwei Spitzen
    return unit(Math.sign(dx) * h, Math.sign(dy) * w);
  }
  const ex = Math.abs(fx - 0.5) > 0.499 ? Math.sign(fx - 0.5) : 0;
  const ey = Math.abs(fy - 0.5) > 0.499 ? Math.sign(fy - 0.5) : 0;
  if (!ex && !ey) return unit(fx - 0.5, fy - 0.5);
  return unit(ex, ey);
}

/** Absolute Lage eines Andockpunkts samt Richtung nach außen; gap = Abstand vor der Kante. */
export function anchorPoint(el: ExcalidrawElement, a: Fraction, gap = 0): { p: Pt; n: Pt } {
  const c = centerOf(el);
  const n0 = outward(el, a);
  const local = { x: el.x + a[0] * el.width + n0.x * gap, y: el.y + a[1] * el.height + n0.y * gap };
  const n = el.angle ? rotate({ x: n0.x, y: n0.y }, { x: 0, y: 0 }, el.angle) : n0;
  return { p: rotate(local, c, el.angle), n };
}

/** Seitenmitte, die zum Punkt `toward` zeigt (bei horizontal nur links/rechts – für Mindmaps). */
export function autoAnchor(el: ExcalidrawElement, toward: Pt, horizontal = false): Fraction {
  const c = centerOf(el);
  const local = rotate(toward, c, -el.angle);
  const dx = (local.x - c.x) / Math.max(1, el.width / 2);
  const dy = (local.y - c.y) / Math.max(1, el.height / 2);
  if (horizontal || Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? [1, 0.5] : [0, 0.5];
  return dy >= 0 ? [0.5, 1] : [0.5, 0];
}

/** Nächster Andockpunkt zu p, wenn näher als maxDist (Szeneneinheiten). */
export function nearestAnchor(el: ExcalidrawElement, p: Pt, maxDist: number): Fraction | null {
  let best: Fraction | null = null;
  let bestDist = maxDist;
  for (const a of anchorsOf(el)) {
    const q = anchorPoint(el, a).p;
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d <= bestDist) {
      best = a;
      bestDist = d;
    }
  }
  return best;
}

const lerp = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

function bezier(p0: Pt, p1: Pt, p2: Pt, p3: Pt, t: number): Pt {
  const u = 1 - t;
  return {
    x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
    y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
  };
}

/** Biegung eines Pfeils relativ zur Strecke Start→Ende: t = Lage entlang, d = seitlicher Abstand (je Länge). */
export type Bend = readonly [number, number];

/** Biegung aus einem Mittelpunkt bestimmen (z. B. nachdem jemand ihn verschoben hat). */
export function bendOf(p0: Pt, m: Pt, p3: Pt): Bend {
  const dx = p3.x - p0.x;
  const dy = p3.y - p0.y;
  const len2 = dx * dx + dy * dy || 1;
  const t = ((m.x - p0.x) * dx + (m.y - p0.y) * dy) / len2;
  const d = ((m.x - p0.x) * -dy + (m.y - p0.y) * dx) / len2;
  return [Math.round(t * 1000) / 1000, Math.round(d * 1000) / 1000];
}

/** Abtastpunkte einer Kurve: an den Enden dicht, damit Excalidraws Linie dort genau in Richtung der Kurve läuft. */
export const CURVE_SAMPLES = [0, 0.04, 0.12, 0.24, 0.37, 0.5, 0.63, 0.76, 0.88, 0.96, 1] as const;

const dot = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y;

/**
 * Geschwungene Verbindung von p0 nach p3 wie in Miro: verlässt die Startform senkrecht zur Seite (n0) und
 * läuft senkrecht in die Zielform hinein (n3) – nie schräg über die Karte. n0/n3 = null: freies Ende.
 * Mit `bend` (von Hand verschobener Mittelpunkt) läuft die Kurve durch diesen Punkt, die Enden bleiben senkrecht.
 */
export function curvePoints(p0: Pt, n0: Pt | null, p3: Pt, n3: Pt | null, bend?: Bend | null): Pt[] {
  const dx = p3.x - p0.x;
  const dy = p3.y - p0.y;
  const len = Math.hypot(dx, dy);
  if (len < 1) return [p0, p3];
  const ux = dx / len;
  const uy = dy / len;
  const perp = { x: -uy, y: ux };
  if (bend) {
    const m = { x: p0.x + dx * bend[0] + perp.x * bend[1] * len, y: p0.y + dy * bend[0] + perp.y * bend[1] * len };
    const stub = Math.min(28, len * 0.12);
    const out: Pt[] = [p0];
    if (n0) out.push({ x: p0.x + n0.x * stub, y: p0.y + n0.y * stub });
    out.push(m);
    if (n3) out.push({ x: p3.x + n3.x * stub, y: p3.y + n3.y * stub });
    out.push(p3);
    return out;
  }
  const mid = { x: p0.x + dx / 2, y: p0.y + dy / 2 };
  // Gegenüberliegende Seiten genau in einer Flucht: gerade Linie
  if (n0 && n3 && dot(n0, n3) < -0.9 && Math.abs(ux * n0.y - uy * n0.x) < 0.05 && dot(n0, { x: ux, y: uy }) > 0) return [p0, mid, p3];
  // Länge der Griffe: über Eck (Seiten quer zueinander) bis kurz vor die gemeinsame Ecke, sonst nach Abstand
  let k0 = Math.max(24, Math.min(180, len * 0.42));
  let k3 = k0;
  if (n0 && n3) {
    const cross = n0.x * n3.y - n0.y * n3.x;
    if (Math.abs(cross) > 0.5) {
      const a = (dx * n3.y - dy * n3.x) / cross;
      const b = (dx * n0.y - dy * n0.x) / cross;
      if (a > 0 && b > 0) {
        k0 = Math.max(16, a * 0.6);
        k3 = Math.max(16, b * 0.6);
      }
    }
  }
  const c1 = n0 ? { x: p0.x + n0.x * k0, y: p0.y + n0.y * k0 } : lerp(p0, p3, 1 / 3);
  const c2 = n3 ? { x: p3.x + n3.x * k3, y: p3.y + n3.y * k3 } : lerp(p0, p3, 2 / 3);
  return CURVE_SAMPLES.map((t) => (t === 0 ? p0 : t === 1 ? p3 : bezier(p0, c1, c2, p3, t)));
}

/**
 * Rechtwinklige Verbindung (wie in Miro „Winkel“): kurzes gerades Stück aus der Form heraus,
 * dann waagerecht/senkrecht bis zum Ziel. n0/n3 = Austritts-/Eintrittsrichtung (null = aus der Lage erraten).
 */
export function elbowPoints(p0: Pt, n0: Pt | null, p3: Pt, n3: Pt | null): Pt[] {
  const dx = p3.x - p0.x;
  const dy = p3.y - p0.y;
  const guess = (d: Pt | null, vx: number, vy: number): Pt => d ?? (Math.abs(vx) >= Math.abs(vy) ? { x: Math.sign(vx) || 1, y: 0 } : { x: 0, y: Math.sign(vy) || 1 });
  const a0 = guess(n0, dx, dy);
  const a3 = guess(n3, -dx, -dy);
  const stub = 24;
  const a = { x: p0.x + a0.x * stub, y: p0.y + a0.y * stub };
  const b = { x: p3.x + a3.x * stub, y: p3.y + a3.y * stub };
  const h0 = Math.abs(a0.x) > Math.abs(a0.y);
  const h3 = Math.abs(a3.x) > Math.abs(a3.y);
  let mid: Pt[];
  if (h0 && h3) {
    // beide waagerecht: in der Mitte senkrecht wechseln (zeigen sie in dieselbe Richtung, außen herum)
    const facing = a0.x * a3.x < 0 && (b.x - a.x) * a0.x > 0;
    const mx = facing ? (a.x + b.x) / 2 : a0.x > 0 ? Math.max(a.x, b.x) : Math.min(a.x, b.x);
    mid = [{ x: mx, y: a.y }, { x: mx, y: b.y }];
  } else if (!h0 && !h3) {
    const facing = a0.y * a3.y < 0 && (b.y - a.y) * a0.y > 0;
    const my = facing ? (a.y + b.y) / 2 : a0.y > 0 ? Math.max(a.y, b.y) : Math.min(a.y, b.y);
    mid = [{ x: a.x, y: my }, { x: b.x, y: my }];
  } else if (h0) {
    mid = [{ x: b.x, y: a.y }];
  } else {
    mid = [{ x: a.x, y: b.y }];
  }
  const pts = [p0, a, ...mid, b, p3];
  // doppelte und gerade durchlaufende Punkte entfernen
  const out: Pt[] = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.x - p.x) < 0.5 && Math.abs(last.y - p.y) < 0.5) continue;
    const prev = out[out.length - 2];
    if (prev && last && ((Math.abs(prev.x - last.x) < 0.5 && Math.abs(last.x - p.x) < 0.5) || (Math.abs(prev.y - last.y) < 0.5 && Math.abs(last.y - p.y) < 0.5))) out.pop();
    out.push(p);
  }
  return out;
}

/** Geschwungene Mindmap-Verbindung: waagerecht aus dem Elternknoten, waagerecht in den Kindknoten. */
export function branchPoints(p0: Pt, p3: Pt): Pt[] {
  const dx = p3.x - p0.x;
  const side = Math.sign(dx) || 1;
  const pull = Math.max(16, Math.abs(dx) * 0.55);
  const h1 = { x: p0.x + side * pull, y: p0.y };
  const h2 = { x: p3.x - side * pull, y: p3.y };
  // Dicht genug abgetastet, damit Excalidraws Kurve der Bézierkurve folgt und an den Enden waagerecht ansetzt
  return [0, 0.05, 0.2, 0.35, 0.5, 0.65, 0.8, 0.95, 1].map((t) => (t === 0 ? p0 : t === 1 ? p3 : bezier(p0, h1, h2, p3, t)));
}

/** Punkte → Excalidraw-Darstellung (x/y = erster Punkt, Punkte relativ, Breite/Höhe = Umriss). */
export function toLinear(points: Pt[]) {
  const first = points[0]!;
  const rel = points.map((p) => [p.x - first.x, p.y - first.y] as [number, number]);
  const xs = rel.map((p) => p[0]);
  const ys = rel.map((p) => p[1]);
  return {
    x: first.x,
    y: first.y,
    points: rel,
    width: Math.max(...xs) - Math.min(...xs),
    height: Math.max(...ys) - Math.min(...ys),
  };
}

export { lerp };
