import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useEffect, useMemo, useRef, useState } from "react";

import { IconSearch } from "../components/icons";
import { searchScene, type SearchHit } from "../tools/search";
import { focusBoard } from "./focus";

/**
 * Board-Suche (Strg+F): deutsch, mit Trefferliste. Excalidraws eigene Suche ist in 0.18.1 nur englisch
 * und sitzt versteckt in der Seitenleiste – deshalb fangen wir Strg+F vorher ab.
 */
export function SearchPanel({ api, editable, open, onOpen, onClose }: { api: ExcalidrawImperativeAPI | null; editable: boolean; open: boolean; onOpen: () => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [version, setVersion] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const jumped = useRef(false);

  // Strg+F / Cmd+F öffnet die Suche – auch wenn der Fokus im Board liegt (Excalidraw würde sonst seine Seitenleiste öffnen)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "f") {
        if (api?.getAppState().editingTextElement) return;
        e.preventDefault();
        e.stopPropagation();
        onOpen();
        window.setTimeout(() => input.current?.select(), 0);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [api, onOpen]);

  // Treffer neu berechnen, wenn sich das Board ändert (andere tippen gerade mit)
  useEffect(() => {
    if (!api || !open) return;
    let last: unknown = api.getSceneElements();
    return api.onChange((els) => {
      if (els !== last) {
        last = els;
        setVersion((v) => v + 1);
      }
    });
  }, [api, open]);

  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  const hits = useMemo(() => (api && open ? searchScene(api.getSceneElements(), query) : []), [api, open, query, version]);
  useEffect(() => {
    setActive(0);
    jumped.current = false;
  }, [query]);

  if (!open || !api) return null;

  const jump = (hit: SearchHit | undefined, index: number) => {
    if (!hit) return;
    jumped.current = true;
    setActive(index);
    const el = api.getSceneElements().find((e) => e.id === hit.targetId);
    if (!el) return;
    api.scrollToContent([el], { fitToViewport: true, viewportZoomFactor: 0.35, animate: true, duration: 300 });
    if (editable) api.updateScene({ appState: { selectedElementIds: { [el.id]: true }, selectedGroupIds: {} } });
  };

  const close = () => {
    onClose();
    focusBoard();
  };

  return (
    <div className="search-panel" role="search" aria-label="Auf dem Board suchen">
      <div className="search-field">
        <IconSearch size={18} />
        <input
          ref={input}
          type="search"
          value={query}
          placeholder="Auf dem Board suchen …"
          aria-label="Suchbegriff"
          aria-controls="search-hits"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              close();
            } else if (e.key === "Enter") {
              // Enter: nächster Treffer, Umschalt+Enter: vorheriger (der erste Druck springt zum ersten)
              e.preventDefault();
              if (!hits.length) return;
              const next = !jumped.current ? 0 : (active + (e.shiftKey ? -1 : 1) + hits.length) % hits.length;
              jump(hits[next], next);
            } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              if (!hits.length) return;
              const next = (active + (e.key === "ArrowDown" ? 1 : -1) + hits.length) % hits.length;
              jump(hits[next], next);
            }
          }}
        />
        <button type="button" className="search-close" onClick={close} aria-label="Suche schließen">
          ×
        </button>
      </div>
      {query.trim().length >= 2 && (
        <div className="search-count" aria-live="polite">
          {hits.length === 0 ? "Keine Treffer" : hits.length === 1 ? "1 Treffer" : `${hits.length}${hits.length >= 50 ? "+" : ""} Treffer`}
        </div>
      )}
      {hits.length > 0 && (
        <ul className="search-hits" id="search-hits" role="listbox" aria-label="Treffer">
          {hits.map((h, i) => (
            <li key={h.targetId} role="option" aria-selected={i === active}>
              <button type="button" className={`search-hit${i === active ? " active" : ""}`} onClick={() => jump(h, i)}>
                <span className="search-hit-kind">{h.kind}</span>
                <span className="search-hit-text">{h.snippet}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
