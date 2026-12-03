import { useEffect, useRef, useState } from "react";

import { IconChevronDown, IconLink, IconMindmap, IconPaperclip, IconTable, IconValueStream } from "../components/icons";
import { VSM_GROUPS, type VsmKind } from "../tools/vsm";
import { lastPostitColor, POSTIT_COLORS } from "../tools/postit";

export const POSTIT_DRAG_TYPE = "application/x-makaboard-postit";

function PostitStack({ color }: { color: string }) {
  return (
    <span className="postit-stack" aria-hidden="true">
      <span style={{ background: "#bcdcff" }} />
      <span style={{ background: "#ffc4da" }} />
      <span style={{ background: color }} />
    </span>
  );
}

interface DockProps {
  onPostit: (color: string) => void;
  onMindmap: () => void;
  onFiles: (files: File[]) => void;
  onLink: () => void;
  onTable: () => void;
  onVsm: (kind: VsmKind | "template") => void;
}

/** Einfüge-Leiste unten in der Mitte. Post-its lassen sich auch direkt aufs Board ziehen. */
export function Dock({ onPostit, onMindmap, onFiles, onLink, onTable, onVsm }: DockProps) {
  const [color, setColor] = useState(lastPostitColor);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [vsmOpen, setVsmOpen] = useState(false);
  const vsmRef = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!vsmOpen) return;
    const close = (e: PointerEvent) => {
      if (!vsmRef.current?.contains(e.target as Node)) setVsmOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setVsmOpen(false);
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", close, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [vsmOpen]);
  const postitRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!paletteOpen) return;
    const close = (e: PointerEvent) => {
      if (!postitRef.current?.contains(e.target as Node)) setPaletteOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setPaletteOpen(false);
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", close, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [paletteOpen]);

  const insert = (c: string) => {
    setColor(c);
    setPaletteOpen(false);
    onPostit(c);
  };

  return (
    <div className="dock" role="toolbar" aria-label="Einfügen">
      <div className="dock-postit" ref={postitRef}>
        <button
          type="button"
          className="dock-btn"
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData(POSTIT_DRAG_TYPE, color);
            e.dataTransfer.effectAllowed = "copy";
          }}
          onClick={() => insert(color)}
          title="Post-it einfügen – oder direkt aufs Board ziehen"
        >
          <PostitStack color={color} />
          <span className="dock-label">Post-it</span>
        </button>
        <button
          type="button"
          className="dock-more"
          aria-label="Post-it-Farbe wählen"
          aria-expanded={paletteOpen}
          onClick={() => setPaletteOpen((o) => !o)}
        >
          <IconChevronDown size={14} />
        </button>
        {paletteOpen && (
          <div className="dock-palette" role="menu" aria-label="Post-it-Farbe">
            {POSTIT_COLORS.map((c) => (
              <button
                key={c.value}
                type="button"
                role="menuitem"
                className={`dock-swatch${c.value === color ? " active" : ""}`}
                style={{ background: c.value }}
                title={c.name}
                aria-label={`Post-it ${c.name}`}
                onClick={() => insert(c.value)}
              />
            ))}
          </div>
        )}
      </div>
      <span className="dock-sep" aria-hidden="true" />
      <button type="button" className="dock-btn" onClick={onMindmap} title="Mindmap aus einer Gliederung erstellen">
        <IconMindmap size={24} />
        <span className="dock-label">Mindmap</span>
      </button>
      <button type="button" className="dock-btn" onClick={onTable} title="Tabelle einfügen – Doppelklick bearbeitet eine Zelle, Tab springt weiter. Aus Excel kopierte Zellen einfach einfügen.">
        <IconTable size={24} />
        <span className="dock-label">Tabelle</span>
      </button>
      <div className="dock-vsm" ref={vsmRef}>
        <button type="button" className="dock-btn" aria-expanded={vsmOpen} onClick={() => setVsmOpen((o) => !o)} title="Wertstromanalyse: Symbole oder fertiges Gerüst einfügen">
          <IconValueStream size={24} />
          <span className="dock-label">Wertstrom</span>
        </button>
        {vsmOpen && (
          <div className="vsm-palette" role="menu" aria-label="Wertstrom-Symbole">
            <button
              type="button"
              role="menuitem"
              className="vsm-template"
              onClick={() => {
                setVsmOpen(false);
                onVsm("template");
              }}
            >
              Gerüst Ist-Wertstrom einfügen
            </button>
            {VSM_GROUPS.map((g) => (
              <div key={g.title} className="vsm-group">
                <div className="vsm-group-title">{g.title}</div>
                {g.items.map((item) => (
                  <button
                    key={item.kind}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setVsmOpen(false);
                      onVsm(item.kind);
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
      <button type="button" className="dock-btn" onClick={() => fileInput.current?.click()} title="PDF, Word, Excel, Bilder … hochladen (oder aufs Board ziehen)">
        <IconPaperclip size={24} />
        <span className="dock-label">Datei</span>
      </button>
      <button type="button" className="dock-btn" onClick={onLink} title="Link oder YouTube-Video einfügen">
        <IconLink size={24} />
        <span className="dock-label">Link</span>
      </button>
      <input
        ref={fileInput}
        type="file"
        multiple
        hidden
        data-testid="file-input"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length) onFiles(files);
        }}
      />
    </div>
  );
}
