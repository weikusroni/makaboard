import { useMemo, useState, type FormEvent } from "react";

import { Modal } from "../components/Modal";
import {
  axisRange,
  buildAxis,
  dayOf,
  defaultRange,
  MAX_ROWS,
  MAX_UNITS,
  SCALES,
  todayDay,
  unitCount,
  unitName,
  WIDE_UNITS,
  type GanttOptions,
  type GanttScale,
} from "../tools/lean/gantt";

const PREFS_KEY = "makaboard-gantt";

function loadPrefs(): { scale: GanttScale; rows: number } {
  try {
    const raw = JSON.parse(window.localStorage.getItem(PREFS_KEY) ?? "null") as { scale?: string; rows?: number } | null;
    if (raw && SCALES.some((s) => s.scale === raw.scale)) return { scale: raw.scale as GanttScale, rows: Math.max(1, Math.min(MAX_ROWS, Number(raw.rows) || 6)) };
  } catch {
    // egal
  }
  return { scale: "week", rows: 6 };
}

function savePrefs(scale: GanttScale, rows: number) {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify({ scale, rows }));
  } catch {
    // egal
  }
}

/**
 * Zeitplan (Gantt) einfügen oder seine Zeitachse ändern: Darstellung (Tage, Kalenderwochen, Monate, Quartale),
 * Zeitraum von–bis, beim Einfügen die Anzahl Zeilen. Zeigt sofort, wie viele Spalten entstehen.
 */
export function GanttDialog({
  initial,
  outside,
  onSubmit,
  onClose,
}: {
  /** Zeitachse eines bestehenden Zeitplans ändern (ohne: neu einfügen) */
  initial?: { scale: GanttScale; from: string; to: string };
  /** Anzahl Balken/Meilensteine ganz außerhalb eines Zeitraums (nur beim Ändern) */
  outside?: (opts: Omit<GanttOptions, "rows">) => number;
  onSubmit: (opts: GanttOptions) => void;
  onClose: () => void;
}) {
  const change = !!initial;
  const [prefs] = useState(loadPrefs);
  const [scale, setScale] = useState<GanttScale>(initial?.scale ?? prefs.scale);
  const [range, setRange] = useState(() => (initial ? { from: initial.from, to: initial.to } : defaultRange(prefs.scale, todayDay())));
  // selbst eingetragene Daten bleiben beim Wechsel der Darstellung, sonst passt der Vorschlag sich an
  const [touched, setTouched] = useState(change);
  const [rows, setRows] = useState(prefs.rows);

  const pickScale = (next: GanttScale) => {
    setScale(next);
    if (!touched) setRange(defaultRange(next, todayDay()));
  };
  const setDate = (key: "from" | "to", value: string) => {
    setTouched(true);
    setRange((r) => ({ ...r, [key]: value }));
  };

  const info = SCALES.find((s) => s.scale === scale)!;
  const facts = useMemo(() => {
    const r = axisRange(scale, range.from, range.to);
    if (!r) return { n: 0, error: dayOf(range.from) === null || dayOf(range.to) === null ? "Bitte beide Daten eintragen." : "„Bis“ liegt vor „Von“." };
    const n = unitCount(scale, r.start, r.end);
    if (n > MAX_UNITS) return { n, error: `Zu viele Spalten (über ${MAX_UNITS}) – Zeitraum kürzen oder eine größere Einheit wählen.` };
    const axis = buildAxis(scale, r.start, r.end);
    const first = unitName(scale, axis.units[0]!.start);
    const last = unitName(scale, axis.units[n - 1]!.start);
    return { n, first, last, error: null };
  }, [scale, range]);
  const outsideNow = change && !facts.error && outside ? outside({ scale, from: range.from, to: range.to }) : 0;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (facts.error) return;
    if (!change) savePrefs(scale, rows);
    onSubmit({ scale, from: range.from, to: range.to, rows });
  };

  return (
    <Modal
      title={change ? "Zeitachse ändern" : "Zeitplan (Gantt)"}
      subtitle={change ? "Balken und Meilensteine behalten ihre Termine." : "Aufgaben als Balken über der Zeit – Balken rasten nach dem Ziehen in die Spalten ein."}
      onClose={onClose}
      wide
    >
      <form className="gantt-dialog" onSubmit={submit}>
        <div role="group" aria-label="Darstellung">
          <span className="print-label">Darstellung</span>
          <div className="seg">
            {SCALES.map((s) => (
              <button key={s.scale} type="button" className={`seg-btn${s.scale === scale ? " on" : ""}`} aria-pressed={s.scale === scale} onClick={() => pickScale(s.scale)}>
                {s.label}
              </button>
            ))}
          </div>
        </div>

        <div className="gantt-range" role="group" aria-label="Zeitraum">
          <label>
            <span className="print-label">Von</span>
            <input type="date" value={range.from} max="9999-12-31" onChange={(e) => setDate("from", e.target.value)} aria-label="Von" required />
          </label>
          <label>
            <span className="print-label">Bis</span>
            <input type="date" value={range.to} max="9999-12-31" onChange={(e) => setDate("to", e.target.value)} aria-label="Bis" required />
          </label>
        </div>

        {!change && (
          <div role="group" aria-label="Aufgaben">
            <span className="print-label">Aufgaben (Zeilen)</span>
            <div className="print-stepper gantt-rows">
              <button type="button" className="btn small" aria-label="Weniger Zeilen" disabled={rows <= 1} onClick={() => setRows(rows - 1)}>
                −
              </button>
              <span aria-live="polite" className="gantt-rows-value">
                {rows} {rows === 1 ? "Zeile" : "Zeilen"}
              </span>
              <button type="button" className="btn small" aria-label="Mehr Zeilen" disabled={rows >= MAX_ROWS} onClick={() => setRows(rows + 1)}>
                +
              </button>
              <span className="muted small">später mit + / − am Rahmen</span>
            </div>
          </div>
        )}

        <div className="print-facts gantt-facts" aria-live="polite">
          {facts.error ? (
            <span className="warn">{facts.error}</span>
          ) : (
            <>
              <strong>
                {facts.n} {facts.n === 1 ? info.one : info.many}
              </strong>
              <span>
                {facts.first}
                {facts.n > 1 ? ` bis ${facts.last}` : ""}
              </span>
              {facts.n > WIDE_UNITS && <span className="warn">Sehr breit – für den Überblick eignen sich größere Einheiten besser.</span>}
              {outsideNow > 0 && (
                <span className="warn">
                  {outsideNow === 1 ? "1 Balken oder Meilenstein liegt" : `${outsideNow} Balken oder Meilensteine liegen`} ganz außerhalb – sie erscheinen als schmaler Streifen am Rand
                  (Strg+Z macht es rückgängig).
                </span>
              )}
            </>
          )}
        </div>

        <div className="print-actions">
          <button type="button" className="btn ghost" onClick={onClose}>
            Abbrechen
          </button>
          <button type="submit" className="btn primary" disabled={!!facts.error}>
            {change ? "Übernehmen" : "Einfügen"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
