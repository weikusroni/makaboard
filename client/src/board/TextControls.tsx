import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { IconAlignCenter, IconAlignLeft, IconAlignRight, IconChevronDown, IconHighlighter } from "../components/icons";
import { applyTextStyle, FONT_SIZES, FONTS, setHighlight, textStateOf, textTargets, type TextPatch } from "../tools/textstyle";

export const TEXT_COLORS = ["#232427", "#868e96", "#e03131", "#f08c00", "#2f9e44", "#1971c2", "#9c36b5", "#ffffff"];
export const HIGHLIGHTS = [
  { value: "#fff3a3", name: "Gelb" },
  { value: "#c3fae8", name: "Mint" },
  { value: "#ffd8e8", name: "Rosa" },
  { value: "#ffe8cc", name: "Orange" },
  { value: "#d0ebff", name: "Blau" },
  { value: "#e5dbff", name: "Lila" },
];

type Pop = "font" | "size" | "color" | "highlight" | null;

const keep = (e: React.MouseEvent) => e.preventDefault();

/** Ausklappliste an der Leiste – schließt bei Klick daneben oder Escape. */
export function Popover({ onClose, children, label }: { onClose: () => void; children: ReactNode; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (!ref.current?.parentElement?.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("mousedown", down, true);
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("mousedown", down, true);
      document.removeEventListener("keydown", key, true);
    };
  }, [onClose]);
  return (
    <div ref={ref} className="bar-pop" role="menu" aria-label={label}>
      {children}
    </div>
  );
}

/**
 * Textformat in der Kontextleiste: Schriftart, Größe, fett/kursiv/unterstrichen, Ausrichtung,
 * Textfarbe und (bei freiem Text) Hervorheben. Wirkt auf den ganzen Text der Auswahl.
 */
export function TextControls({ api, ids, highlight = true }: { api: ExcalidrawImperativeAPI; ids: string[]; highlight?: boolean }) {
  const [pop, setPop] = useState<Pop>(null);
  const elements = api.getSceneElements();
  const texts = textTargets(elements, ids);
  if (!texts.length) return null;
  const st = textStateOf(elements, texts);
  const font = st.font;
  const variants = !!font?.variants;
  const apply = (patch: TextPatch) => void applyTextStyle(api, ids, patch);
  const toggle = (which: Pop) => setPop((p) => (p === which ? null : which));
  const nextAlign = st.align === "left" ? "center" : st.align === "center" ? "right" : "left";
  const AlignIcon = st.align === "right" ? IconAlignRight : st.align === "center" ? IconAlignCenter : IconAlignLeft;
  const alignName = { left: "linksbündig", center: "zentriert", right: "rechtsbündig" } as const;

  return (
    <div className="bar-text" role="group" aria-label="Text">
      <span className="bar-anchor">
        <button type="button" className="bar-btn bar-select" title="Schriftart" aria-haspopup="menu" aria-expanded={pop === "font"} onMouseDown={keep} onClick={() => toggle("font")}>
          <span className="bar-font-name" style={{ fontFamily: font ? `"${font.css}"` : undefined }}>
            {font?.label ?? "Schrift"}
          </span>
          <IconChevronDown size={14} />
        </button>
        {pop === "font" && (
          <Popover label="Schriftart" onClose={() => setPop(null)}>
            {FONTS.map((f) => (
              <button
                key={f.key}
                type="button"
                role="menuitemradio"
                aria-checked={font?.key === f.key}
                className={`bar-pop-item${font?.key === f.key ? " active" : ""}`}
                style={{ fontFamily: `"${f.css}"` }}
                onMouseDown={keep}
                onClick={() => {
                  apply({ font: f });
                  setPop(null);
                }}
              >
                {f.label}
              </button>
            ))}
          </Popover>
        )}
      </span>
      <span className="bar-anchor">
        <button type="button" className="bar-btn bar-select narrow" title="Schriftgröße" aria-haspopup="menu" aria-expanded={pop === "size"} onMouseDown={keep} onClick={() => toggle("size")}>
          {st.size ?? "–"}
          <IconChevronDown size={14} />
        </button>
        {pop === "size" && (
          <Popover label="Schriftgröße" onClose={() => setPop(null)}>
            <div className="bar-pop-sizes">
              {FONT_SIZES.map((size) => (
                <button
                  key={size}
                  type="button"
                  role="menuitemradio"
                  aria-checked={st.size === size}
                  className={`bar-pop-item${st.size === size ? " active" : ""}`}
                  onMouseDown={keep}
                  onClick={() => {
                    apply({ size });
                    setPop(null);
                  }}
                >
                  {size}
                </button>
              ))}
            </div>
          </Popover>
        )}
      </span>
      <span className="bar-sep" />
      <button
        type="button"
        className={`bar-btn bar-icon${st.bold ? " on" : ""}`}
        aria-pressed={st.bold}
        disabled={!variants}
        title={variants ? "Fett" : "Fett gibt es für „Standard“ und „Klar“"}
        onMouseDown={keep}
        onClick={() => apply({ bold: !st.bold })}
      >
        <b>B</b>
      </button>
      <button
        type="button"
        className={`bar-btn bar-icon${st.italic ? " on" : ""}`}
        aria-pressed={st.italic}
        disabled={!variants}
        title={variants ? "Kursiv" : "Kursiv gibt es für „Standard“ und „Klar“"}
        onMouseDown={keep}
        onClick={() => apply({ italic: !st.italic })}
      >
        <i>I</i>
      </button>
      <button
        type="button"
        className={`bar-btn bar-icon${st.underline ? " on" : ""}`}
        aria-pressed={st.underline}
        disabled={!variants}
        title={variants ? "Unterstrichen" : "Unterstreichen gibt es für „Standard“ und „Klar“"}
        onMouseDown={keep}
        onClick={() => apply({ underline: !st.underline })}
      >
        <u>U</u>
      </button>
      <button type="button" className="bar-btn bar-icon" title={`Ausrichtung: ${alignName[st.align ?? "left"]} (klicken: ${alignName[nextAlign]})`} onMouseDown={keep} onClick={() => apply({ align: nextAlign })}>
        <AlignIcon size={18} />
      </button>
      <span className="bar-anchor">
        <button type="button" className="bar-btn bar-icon" title="Textfarbe" aria-haspopup="menu" aria-expanded={pop === "color"} onMouseDown={keep} onClick={() => toggle("color")}>
          <span className="bar-textcolor">
            A<span style={{ background: st.color ?? "#232427" }} />
          </span>
        </button>
        {pop === "color" && (
          <Popover label="Textfarbe" onClose={() => setPop(null)}>
            <div className="bar-pop-swatches">
              {TEXT_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`bar-swatch${st.color === c ? " active" : ""}`}
                  style={{ background: c }}
                  aria-label={`Textfarbe ${c}`}
                  aria-pressed={st.color === c}
                  onMouseDown={keep}
                  onClick={() => {
                    apply({ color: c });
                    setPop(null);
                  }}
                />
              ))}
            </div>
          </Popover>
        )}
      </span>
      {highlight && st.canHighlight && (
        <span className="bar-anchor">
          <button type="button" className={`bar-btn bar-icon${st.highlight ? " on" : ""}`} title="Hervorheben" aria-haspopup="menu" aria-expanded={pop === "highlight"} onMouseDown={keep} onClick={() => toggle("highlight")}>
            <span className="bar-textcolor">
              <IconHighlighter size={17} />
              <span style={{ background: st.highlight ?? "transparent" }} />
            </span>
          </button>
          {pop === "highlight" && (
            <Popover label="Hervorheben" onClose={() => setPop(null)}>
              <div className="bar-pop-swatches">
                <button
                  type="button"
                  className={`bar-swatch none${!st.highlight ? " active" : ""}`}
                  aria-label="Ohne Hervorhebung"
                  title="Ohne"
                  onMouseDown={keep}
                  onClick={() => {
                    void setHighlight(api, ids, null);
                    setPop(null);
                  }}
                />
                {HIGHLIGHTS.map((h) => (
                  <button
                    key={h.value}
                    type="button"
                    className={`bar-swatch${st.highlight === h.value ? " active" : ""}`}
                    style={{ background: h.value }}
                    title={h.name}
                    aria-label={`Hervorheben ${h.name}`}
                    onMouseDown={keep}
                    onClick={() => {
                      void setHighlight(api, ids, h.value);
                      setPop(null);
                    }}
                  />
                ))}
              </div>
            </Popover>
          )}
        </span>
      )}
    </div>
  );
}
