import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import { Modal } from "../components/Modal";
import { parseOutline } from "../tools/mindmap";

/** Eine Zeile im Editor: Ebene 0 = Mitte (nur die erste Zeile), 1 = Ast, 2+ = Unterpunkt. */
interface Row {
  id: number;
  text: string;
  level: number;
}

interface Template {
  key: string;
  label: string;
  hint: string;
  root: string;
  /** Äste mit optionalen Unterpunkten */
  branches: [string, string[]?][];
}

const TEMPLATES: Template[] = [
  { key: "leer", label: "Leer", hint: "Nur das Thema – Äste selbst anlegen", root: "Thema", branches: [["", []]] },
  { key: "brainstorming", label: "Ideen sammeln", hint: "Frage in die Mitte, Ideen drumherum", root: "Wie können wir …?", branches: [["Idee"], ["Idee"], ["Idee"], ["Idee"]] },
  {
    key: "projekt",
    label: "Projekt planen",
    hint: "Ziele, Risiken, Maßnahmen, Team",
    root: "Projekt",
    branches: [
      ["Ziele", ["Ziel 1", "Ziel 2"]],
      ["Risiken", ["Risiko 1", "Risiko 2"]],
      ["Maßnahmen", ["Maßnahme 1", "Maßnahme 2"]],
      ["Team", ["Person 1", "Person 2"]],
    ],
  },
  { key: "6m", label: "Ursachen (6 M)", hint: "Mensch, Maschine, Material …", root: "Problem", branches: [["Mensch"], ["Maschine"], ["Material"], ["Methode"], ["Mitwelt"], ["Messung"]] },
  { key: "besprechung", label: "Besprechung", hint: "Themen, Entscheidungen, Aufgaben", root: "Besprechung", branches: [["Themen"], ["Entscheidungen"], ["Aufgaben (Wer/Was/Bis)"], ["Offene Fragen"]] },
  { key: "swot", label: "SWOT", hint: "Stärken, Schwächen, Chancen, Risiken", root: "Vorhaben", branches: [["Stärken"], ["Schwächen"], ["Chancen"], ["Risiken"]] },
];

const COLORS = ["#2f9e44", "#f08c00", "#e03131", "#6741d9", "#0c8599", "#e8590c"];
const FILLS = ["#b2f2bb", "#ffec99", "#ffc9c9", "#d0bfff", "#99e9f2", "#ffd8a8"];

let nextId = 1;
const row = (text: string, level: number): Row => ({ id: nextId++, text, level });

function rowsOf(t: Template): Row[] {
  const out = [row(t.root, 0)];
  for (const [b, kids] of t.branches) {
    out.push(row(b, 1));
    for (const k of kids ?? []) out.push(row(k, 2));
  }
  return out;
}

/** Zeilen → Gliederungstext (zwei Leerzeichen je Ebene); leere Zeilen fallen weg. */
function outlineOf(rows: Row[]): string {
  return rows
    .filter((r) => r.text.trim())
    .map((r) => `${"  ".repeat(r.level)}${r.text.trim()}`)
    .join("\n");
}

/** Kleines Vorschaubild: Mitte und n Äste, links und rechts verteilt. */
function Thumb({ n, kids }: { n: number; kids: number }) {
  const W = 160;
  const H = 100;
  const cx = W / 2;
  const cy = H / 2;
  const right = Math.ceil(n / 2);
  const left = n - right;
  const nodes: { x: number; y: number; i: number; side: 1 | -1 }[] = [];
  const place = (count: number, side: 1 | -1, offset: number) => {
    for (let k = 0; k < count; k++) nodes.push({ x: cx + side * 46, y: count === 1 ? cy : 16 + (k * (H - 32)) / (count - 1), i: offset + k, side });
  };
  place(right, 1, 0);
  place(left, -1, right);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      {nodes.map((p) => (
        <g key={p.i}>
          <path d={`M ${cx + p.side * 18} ${cy} C ${cx + p.side * 32} ${cy}, ${p.x - p.side * 16} ${p.y}, ${p.x - p.side * 12} ${p.y}`} fill="none" stroke={COLORS[p.i % 6]} strokeWidth="2" />
          <rect x={p.x - 12} y={p.y - 6} width="24" height="12" rx="6" fill={FILLS[p.i % 6]} stroke={COLORS[p.i % 6]} strokeWidth="1.5" />
          {Array.from({ length: kids }, (_, k) => (
            <g key={k}>
              <path d={`M ${p.x + p.side * 12} ${p.y} L ${p.x + p.side * 26} ${p.y - 7 + k * 14}`} stroke={COLORS[p.i % 6]} strokeWidth="1.2" />
              <rect x={p.x + p.side * 26 - (p.side < 0 ? 12 : 0)} y={p.y - 10 + k * 14} width="12" height="6" rx="3" fill={FILLS[p.i % 6]} />
            </g>
          ))}
        </g>
      ))}
      <rect x={cx - 20} y={cy - 9} width="40" height="18" rx="9" fill="#a5d8ff" stroke="#1971c2" strokeWidth="1.5" />
    </svg>
  );
}

export function MindmapDialog({ onInsert, onClose }: { onInsert: (text: string) => void; onClose: () => void }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [paste, setPaste] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputs = useRef(new Map<number, HTMLInputElement>());
  const [focusId, setFocusId] = useState<number | null>(null);

  useEffect(() => {
    if (focusId == null) return;
    const el = inputs.current.get(focusId);
    if (el) {
      el.focus();
      el.select();
    }
    setFocusId(null);
  }, [focusId, rows]);

  const insert = (text: string) => {
    if (!parseOutline(text)) {
      setError("Bitte mindestens das Thema in der Mitte ausfüllen.");
      return;
    }
    onInsert(text);
    onClose();
  };

  const update = (id: number, patch: Partial<Row>) => setRows((rs) => rs!.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const onKey = (e: KeyboardEvent<HTMLInputElement>, idx: number) => {
    const rs = rows!;
    const r = rs[idx]!;
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      insert(outlineOf(rs));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const fresh = row("", Math.max(1, r.level === 0 ? 1 : r.level));
      setRows([...rs.slice(0, idx + 1), fresh, ...rs.slice(idx + 1)]);
      setFocusId(fresh.id);
    } else if (e.key === "Tab" && idx > 0) {
      e.preventDefault();
      const prev = rs[idx - 1]!;
      const level = e.shiftKey ? Math.max(1, r.level - 1) : Math.min(prev.level + 1, r.level + 1);
      update(r.id, { level });
    } else if (e.key === "Backspace" && r.text === "" && idx > 0) {
      e.preventDefault();
      setRows(rs.filter((x) => x.id !== r.id));
      setFocusId(rs[idx - 1]!.id);
    } else if (e.key === "ArrowUp" && idx > 0) {
      e.preventDefault();
      setFocusId(rs[idx - 1]!.id);
    } else if (e.key === "ArrowDown" && idx < rs.length - 1) {
      e.preventDefault();
      setFocusId(rs[idx + 1]!.id);
    }
  };

  // Schritt 1: Auswahl
  if (!rows && paste == null) {
    return (
      <Modal title="Mindmap erstellen" subtitle="Womit möchtest du starten? Alles lässt sich danach auf dem Board erweitern." onClose={onClose} wide>
        <div className="mm-grid" role="menu" aria-label="Mindmap-Vorlagen">
          {TEMPLATES.map((t) => (
            <button
              key={t.key}
              type="button"
              role="menuitem"
              className="lean-item"
              onClick={() => {
                const rs = rowsOf(t);
                setRows(rs);
                setFocusId(rs[0]!.id);
              }}
            >
              <span className="lean-thumb mm-thumb">
                <Thumb n={t.key === "leer" ? 0 : t.branches.length} kids={t.branches.some(([, k]) => k?.length) ? 2 : 0} />
              </span>
              <span className="lean-label">{t.label}</span>
              <span className="lean-hint">{t.hint}</span>
            </button>
          ))}
        </div>
        <p className="hint mm-paste-hint">
          Du hast schon eine Liste (z. B. aus Word oder E-Mail)?{" "}
          <button type="button" className="link-btn" onClick={() => setPaste("")}>
            Gliederung einfügen
          </button>
        </p>
      </Modal>
    );
  }

  // Alternativ: Gliederung als Text
  if (paste != null) {
    return (
      <Modal title="Mindmap aus Gliederung" subtitle="Eine Zeile pro Punkt. Einrücken (Tab oder Leerzeichen) macht einen Unterpunkt." onClose={onClose} wide>
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            insert(paste);
          }}
        >
          <label>
            Gliederung
            <textarea className="mono" rows={12} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={"Thema\n  Ast\n    Unterpunkt"} autoFocus />
          </label>
          {error && <p className="error">{error}</p>}
          <div className="form-actions">
            <button type="button" className="btn ghost" onClick={() => setPaste(null)}>
              Zurück
            </button>
            <button type="submit" className="btn primary">
              Einfügen
            </button>
          </div>
        </form>
      </Modal>
    );
  }

  // Schritt 2: vorausfüllen
  let branch = -1;
  return (
    <Modal title="Mindmap vorbereiten" subtitle="Punkte ausfüllen oder gleich einfügen – leere Zeilen werden weggelassen." onClose={onClose} wide>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          insert(outlineOf(rows!));
        }}
      >
        <ul className="mm-editor" aria-label="Gliederung der Mindmap">
          {rows!.map((r, idx) => {
            if (r.level === 1) branch += 1;
            const color = r.level === 0 ? "#1971c2" : COLORS[Math.max(0, branch) % 6];
            return (
              <li key={r.id} className={`mm-row level-${Math.min(r.level, 3)}`} style={{ paddingLeft: r.level === 0 ? 0 : 8 + (r.level - 1) * 28 }}>
                <span className="mm-dot" style={{ background: r.level <= 1 ? color : "transparent", borderColor: color }} aria-hidden="true" />
                <input
                  ref={(el) => {
                    if (el) inputs.current.set(r.id, el);
                    else inputs.current.delete(r.id);
                  }}
                  value={r.text}
                  placeholder={r.level === 0 ? "Thema in der Mitte" : r.level === 1 ? "Ast" : "Unterpunkt"}
                  aria-label={r.level === 0 ? "Thema in der Mitte" : r.level === 1 ? "Ast" : "Unterpunkt"}
                  onChange={(e) => update(r.id, { text: e.target.value })}
                  onKeyDown={(e) => onKey(e, idx)}
                />
                {idx > 0 && (
                  <button
                    type="button"
                    className="icon-btn mm-remove"
                    aria-label="Zeile entfernen"
                    title="Entfernen"
                    onClick={() => setRows((rs) => rs!.filter((x) => x.id !== r.id))}
                  >
                    ×
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        <div className="mm-tools">
          <button
            type="button"
            className="btn ghost small"
            onClick={() => {
              const fresh = row("", 1);
              setRows((rs) => [...rs!, fresh]);
              setFocusId(fresh.id);
            }}
          >
            + Ast
          </button>
          <span className="hint">
            <kbd>Enter</kbd> neue Zeile · <kbd>Tab</kbd> einrücken · <kbd>⇧</kbd>+<kbd>Tab</kbd> ausrücken · <kbd>Strg</kbd>+<kbd>Enter</kbd> einfügen
          </span>
        </div>
        {error && <p className="error">{error}</p>}
        <div className="form-actions">
          <button type="button" className="btn ghost" onClick={() => setRows(null)}>
            Zurück
          </button>
          <button type="submit" className="btn primary">
            Einfügen
          </button>
        </div>
      </form>
    </Modal>
  );
}
