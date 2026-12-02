import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import { api, OPEN_LABEL, ROLE_LABEL, type BoardRole, type BoardSharing, type KnownUser } from "../api";
import { useSession } from "../App";
import { IconCopy } from "../components/icons";
import { Modal } from "../components/Modal";
import { copyText } from "./dialogs";

const BOARD_ROLES: BoardRole[] = ["editor", "viewer"];

/**
 * Board teilen: einzelne Personen mit „Bearbeiten“ oder „Lesen“ einladen – unabhängig vom Raum.
 * Wer im Raum Mitglied ist, behält seine Raum-Rechte; es gilt jeweils das höhere Recht.
 */
export function ShareDialog({
  boardId,
  boardName,
  onManageRoom,
  onLeft,
  onClose,
}: {
  boardId: string;
  boardName: string;
  onManageRoom: (() => void) | null;
  onLeft: () => void;
  onClose: () => void;
}) {
  const { me } = useSession();
  const [data, setData] = useState<BoardSharing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [principal, setPrincipal] = useState("");
  const [role, setRole] = useState<BoardRole>("editor");
  const [suggestions, setSuggestions] = useState<KnownUser[]>([]);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const linkInput = useRef<HTMLInputElement>(null);
  const link = `${window.location.origin}/b/${boardId}`;

  const load = useCallback(async () => {
    try {
      setData(await api.boardSharing(boardId));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [boardId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const term = principal.trim();
    if (term.length < 2) {
      setSuggestions([]);
      return;
    }
    const t = window.setTimeout(() => {
      api
        .searchUsers(term)
        .then(setSuggestions)
        .catch(() => setSuggestions([]));
    }, 200);
    return () => window.clearTimeout(t);
  }, [principal]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const add = (e: FormEvent) => {
    e.preventDefault();
    const value = principal.trim().toLowerCase();
    if (!value) return;
    void run(async () => {
      await api.shareBoard(boardId, value, role);
      setPrincipal("");
    });
  };

  const remove = (who: string, name: string) => {
    const self = who === me.principal;
    if (!window.confirm(self ? `Deinen Zugriff auf „${boardName}“ entfernen?` : `${name} den Zugriff auf dieses Board entziehen?`)) return;
    if (!self) {
      void run(() => api.unshareBoard(boardId, who));
      return;
    }
    setBusy(true);
    api
      .unshareBoard(boardId, who)
      .then(() => {
        onClose();
        onLeft();
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : String(err));
        setBusy(false);
      });
  };

  const canManage = data?.canManage ?? false;
  const room = data?.room;

  return (
    <Modal title={`„${boardName}“ teilen`} onClose={onClose} wide>
      {canManage && (
        <form className="member-add" onSubmit={add}>
          <input
            list="share-users"
            value={principal}
            onChange={(e) => setPrincipal(e.target.value)}
            placeholder="E-Mail oder Name"
            aria-label="Person einladen: E-Mail oder Name"
            autoFocus
          />
          <datalist id="share-users">
            {suggestions.map((s) => (
              <option key={s.principal} value={s.principal}>
                {s.displayName}
              </option>
            ))}
          </datalist>
          <select value={role} onChange={(e) => setRole(e.target.value as BoardRole)} aria-label="Recht">
            {BOARD_ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </select>
          <button className="btn primary" type="submit" disabled={busy || !principal.trim()}>
            Einladen
          </button>
        </form>
      )}
      {canManage && <p className="hint">Eingeladene finden das Board unter „Mit mir geteilt“. Die E-Mail muss zu ihrer Anmeldung passen.</p>}
      {error && <p className="error">{error}</p>}

      <h3 className="share-head">Zugriff</h3>
      {!data ? (
        <p className="muted">Lädt …</p>
      ) : (
        <ul className="share-list">
          {data.members.map((m) => {
            const self = m.principal === me.principal;
            const name = self ? `${m.displayName ?? me.displayName} (du)` : (m.displayName ?? m.principal);
            return (
              <li key={m.principal}>
                <div className="share-who">
                  <div>{name}</div>
                  <div className="muted small">{m.displayName ? (m.email ?? m.principal) : "noch nicht angemeldet"}</div>
                </div>
                {canManage && !self ? (
                  <select value={m.role} disabled={busy} aria-label={`Recht für ${name}`} onChange={(e) => void run(() => api.shareBoard(boardId, m.principal, e.target.value as BoardRole))}>
                    {BOARD_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABEL[r]}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="chip">{ROLE_LABEL[m.role]}</span>
                )}
                {(canManage || self) && (
                  <button className="btn ghost small danger" disabled={busy} onClick={() => remove(m.principal, name)}>
                    {self ? "Verlassen" : "Entfernen"}
                  </button>
                )}
              </li>
            );
          })}
          {room && (
            <li className="share-room">
              <div className="share-who">
                {room.personal ? (
                  <>
                    <div>Dein persönlicher Bereich</div>
                    <div className="muted small">Außer dir sehen das Board nur die Personen oben.</div>
                  </>
                ) : (
                  <>
                    <div>Raum „{room.name}“</div>
                    <div className="muted small">
                      {room.memberCount === 1 ? "1 Mitglied" : `${room.memberCount} Mitglieder`} mit ihren Raum-Rechten
                      {room.openToAll !== "none" ? `; ${OPEN_LABEL[room.openToAll]}` : ""}
                    </div>
                  </>
                )}
              </div>
              {onManageRoom && !room.personal && (
                <button type="button" className="btn ghost small" onClick={onManageRoom}>
                  Raum-Mitglieder
                </button>
              )}
            </li>
          )}
        </ul>
      )}

      <label className="share-link">
        Link zum Board
        <div className="copy-row">
          <input ref={linkInput} value={link} readOnly onFocus={(e) => e.currentTarget.select()} />
          <button
            type="button"
            className="btn"
            onClick={() => {
              setCopied(copyText(link, linkInput.current));
              window.setTimeout(() => setCopied(false), 2400);
            }}
          >
            <IconCopy size={16} /> {copied ? "Kopiert" : "Kopieren"}
          </button>
        </div>
        <span className="muted small">Öffnen können ihn nur Personen mit Zugriff.</span>
      </label>
      <div className="form-actions">
        <button type="button" className="btn primary" onClick={onClose}>
          Fertig
        </button>
      </div>
    </Modal>
  );
}
