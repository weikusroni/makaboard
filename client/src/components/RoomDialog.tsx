import { useState, type FormEvent } from "react";

import { OPEN_LABEL, type OpenToAll } from "../api";
import { Modal } from "./Modal";

export interface RoomFormValues {
  name: string;
  description: string;
  openToAll: OpenToAll;
}

export function RoomDialog({
  title,
  initial,
  submitLabel,
  onSubmit,
  onClose,
}: {
  title: string;
  initial?: RoomFormValues;
  submitLabel: string;
  onSubmit: (values: RoomFormValues) => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [openToAll, setOpenToAll] = useState<OpenToAll>(initial?.openToAll ?? "none");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit({ name: name.trim(), description: description.trim(), openToAll });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  return (
    <Modal title={title} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label>
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoFocus placeholder="z. B. Instandhaltung" />
        </label>
        <label>
          Beschreibung (optional)
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} rows={3} />
        </label>
        <label>
          Wer hat Zugriff?
          <select value={openToAll} onChange={(e) => setOpenToAll(e.target.value as OpenToAll)}>
            {(Object.keys(OPEN_LABEL) as OpenToAll[]).map((key) => (
              <option key={key} value={key}>
                {OPEN_LABEL[key]}
              </option>
            ))}
          </select>
          <span className="hint">Mitglieder mit eigener Rolle verwaltest du nach dem Anlegen unter „Mitglieder“.</span>
        </label>
        {error && <p className="error">{error}</p>}
        <div className="form-actions">
          <button type="button" className="btn ghost" onClick={onClose}>
            Abbrechen
          </button>
          <button type="submit" className="btn primary" disabled={busy || !name.trim()}>
            {submitLabel}
          </button>
        </div>
      </form>
    </Modal>
  );
}
