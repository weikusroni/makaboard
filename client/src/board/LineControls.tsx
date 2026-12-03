import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useState, type MouseEvent, type ReactNode } from "react";

import { IconChevronDown } from "../components/icons";
import { lineShapeOf, updateLinear, type Arrowhead, type LineShape } from "../tools/connect";
import { Popover } from "./TextControls";

type El = ExcalidrawElement;
type Linear = El & { startArrowhead: Arrowhead; endArrowhead: Arrowhead };
type Pop = "stroke" | "start" | "end" | null;

const keep = (e: MouseEvent) => e.preventDefault();

/* kleine Strich-Symbole, damit man sieht, was man wählt */
const Svg = ({ children, w = 28 }: { children: ReactNode; w?: number }) => (
  <svg width={w} height="20" viewBox={`0 0 ${w} 20`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);

const SHAPES: { value: LineShape; label: string; icon: ReactNode }[] = [
  { value: "straight", label: "Gerade", icon: <Svg><path d="M4 16 24 4" /></Svg> },
  { value: "curve", label: "Bogen", icon: <Svg><path d="M4 16C8 4 18 4 24 4" /></Svg> },
  { value: "elbow", label: "Rechtwinklig", icon: <Svg><path d="M4 16h10V4h10" /></Svg> },
];

const STROKES: { value: "solid" | "dashed" | "dotted"; label: string; dash?: string }[] = [
  { value: "solid", label: "Durchgezogen" },
  { value: "dashed", label: "Gestrichelt", dash: "6 4" },
  { value: "dotted", label: "Gepunktet", dash: "1 4" },
];

const WIDTHS: { value: number; label: string }[] = [
  { value: 1, label: "Dünn" },
  { value: 2, label: "Mittel" },
  { value: 4, label: "Dick" },
];

const HEADS: { value: Arrowhead; label: string }[] = [
  { value: null, label: "Ohne" },
  { value: "arrow", label: "Pfeil" },
  { value: "triangle", label: "Dreieck" },
  { value: "circle", label: "Punkt" },
  { value: "diamond", label: "Raute" },
  { value: "bar", label: "Balken" },
];

/** Pfeilspitze als Symbol; `flip` zeichnet sie für den Pfeilanfang (zeigt nach links). */
function HeadIcon({ head, flip }: { head: Arrowhead; flip?: boolean }) {
  const t = flip ? "translate(28 0) scale(-1 1)" : undefined;
  return (
    <Svg>
      <g transform={t}>
        <path d="M3 10h19" />
        {head === "arrow" && <path d="M16 5l6 5-6 5" />}
        {head === "triangle" && <path d="M16 5l7 5-7 5z" fill="currentColor" />}
        {head === "circle" && <circle cx="21" cy="10" r="3.5" fill="currentColor" />}
        {head === "diamond" && <path d="M16 10l3.5-4 3.5 4-3.5 4z" fill="currentColor" />}
        {head === "bar" && <path d="M22 4v12" />}
      </g>
    </Svg>
  );
}

/**
 * Linien-Optionen in der Kontextleiste (wie Miro): Form (gerade, Bogen, rechtwinklig), Strichart und Stärke,
 * Spitzen an Anfang und Ende, Richtung umkehren. Wirkt auf alle ausgewählten Pfeile/Linien.
 */
export function LineControls({ api, ids }: { api: ExcalidrawImperativeAPI; ids: string[] }) {
  const [pop, setPop] = useState<Pop>(null);
  const lines = api.getSceneElements().filter((el) => ids.includes(el.id) && (el.type === "arrow" || el.type === "line")) as Linear[];
  const first = lines[0];
  if (!first) return null;
  const shape = lineShapeOf(first);
  const toggle = (which: Pop) => setPop((p) => (p === which ? null : which));
  const apply = (change: Parameters<typeof updateLinear>[2]) => updateLinear(api, lines.map((l) => l.id), change);
  const stroke = (first.strokeStyle ?? "solid") as "solid" | "dashed" | "dotted";
  const width = first.strokeWidth;

  return (
    <div className="bar-line" role="group" aria-label="Linie">
      <div className="bar-seg" role="radiogroup" aria-label="Linienform">
        {SHAPES.map((s) => (
          <button
            key={s.value}
            type="button"
            role="radio"
            aria-checked={shape === s.value}
            aria-label={s.label}
            title={s.label}
            className={`bar-btn bar-icon${shape === s.value ? " on" : ""}`}
            onMouseDown={keep}
            onClick={() => apply(s.value)}
          >
            {s.icon}
          </button>
        ))}
      </div>
      <span className="bar-sep" />
      <span className="bar-anchor">
        <button type="button" className="bar-btn bar-select" title="Strichart und Stärke" aria-label="Strichart und Stärke" aria-haspopup="menu" aria-expanded={pop === "stroke"} onMouseDown={keep} onClick={() => toggle("stroke")}>
          <Svg w={30}>
            <path d="M3 10h24" strokeWidth={Math.min(4, Math.max(1.2, width))} strokeDasharray={STROKES.find((s) => s.value === stroke)?.dash} />
          </Svg>
          <IconChevronDown size={14} />
        </button>
        {pop === "stroke" && (
          <Popover label="Strichart und Stärke" onClose={() => setPop(null)}>
            <div className="bar-pop-title">Strichart</div>
            <div className="bar-pop-row">
              {STROKES.map((s) => (
                <button key={s.value} type="button" role="menuitemradio" aria-checked={stroke === s.value} aria-label={s.label} title={s.label} className={`bar-pop-item icon${stroke === s.value ? " active" : ""}`} onMouseDown={keep} onClick={() => apply({ stroke: s.value })}>
                  <Svg w={34}>
                    <path d="M3 10h28" strokeDasharray={s.dash} />
                  </Svg>
                </button>
              ))}
            </div>
            <div className="bar-pop-title">Stärke</div>
            <div className="bar-pop-row">
              {WIDTHS.map((w) => (
                <button key={w.value} type="button" role="menuitemradio" aria-checked={width === w.value} aria-label={w.label} title={w.label} className={`bar-pop-item icon${width === w.value ? " active" : ""}`} onMouseDown={keep} onClick={() => apply({ width: w.value })}>
                  <Svg w={34}>
                    <path d="M3 10h28" strokeWidth={w.value + 0.5} />
                  </Svg>
                </button>
              ))}
            </div>
          </Popover>
        )}
      </span>
      {(["start", "end"] as const).map((end) => {
        const current = end === "start" ? first.startArrowhead : first.endArrowhead;
        const name = end === "start" ? "Anfang" : "Ende";
        return (
          <span key={end} className="bar-anchor">
            <button type="button" className="bar-btn bar-select" title={`Spitze am ${name}`} aria-label={`Spitze am ${name}`} aria-haspopup="menu" aria-expanded={pop === end} onMouseDown={keep} onClick={() => toggle(end)}>
              <HeadIcon head={current} flip={end === "start"} />
              <IconChevronDown size={14} />
            </button>
            {pop === end && (
              <Popover label={`Spitze am ${name}`} onClose={() => setPop(null)}>
                <div className="bar-pop-title">Spitze am {name}</div>
                <div className="bar-pop-heads">
                  {HEADS.map((h) => (
                    <button
                      key={h.label}
                      type="button"
                      role="menuitemradio"
                      aria-checked={current === h.value}
                      aria-label={h.label}
                      title={h.label}
                      className={`bar-pop-item icon${current === h.value ? " active" : ""}`}
                      onMouseDown={keep}
                      onClick={() => {
                        apply(end === "start" ? { start: h.value } : { end: h.value });
                        setPop(null);
                      }}
                    >
                      <HeadIcon head={h.value} flip={end === "start"} />
                    </button>
                  ))}
                </div>
              </Popover>
            )}
          </span>
        );
      })}
      <button type="button" className="bar-btn bar-icon" title="Richtung umkehren" aria-label="Richtung umkehren" onMouseDown={keep} onClick={() => apply("reverse")}>
        <Svg>
          <path d="M5 7h17M18 3l4 4-4 4M23 13H6M10 9l-4 4 4 4" />
        </Svg>
      </button>
    </div>
  );
}
