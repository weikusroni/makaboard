import { useCallback, useEffect, useState, type FormEvent } from "react";

import { api, ROLE_LABEL, type KnownUser, type Member, type Role } from "../api";
import { useSession } from "../App";
import { Modal } from "./Modal";

const ROLES: Role[] = ["owner", "editor", "viewer"];

export function MembersDialog({ roomId, canManage, onClose, onLeft }: { roomId: string; canManage: boolean; onClose: () => void; onLeft: () => void }) {
  const { me } = useSession();
  const [members, setMembers] = useState<Member[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [principal, setPrincipal] = useState("");
  const [role, setRole] = useState<Role>("editor");
  const [suggestions, setSuggestions] = useState<KnownUser[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setMembers(await api.members(roomId));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [roomId]);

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
      await api.setMember(roomId, value, role);
      setPrincipal("");
    });
  };

  const leave = () => {
    if (!window.confirm("Raum wirklich verlassen?")) return;
    setBusy(true);
    api
      .removeMember(roomId, me.principal)
      .then(() => {
        onClose();
        onLeft();
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : String(err));
        setBusy(false);
      });
  };

  const isMember = members?.some((m) => m.principal === me.principal) ?? false;

  return (
    <Modal title="Mitglieder" onClose={onClose} wide>
      {canManage && (
        <form className="member-add" onSubmit={add}>
          <input
            list="known-users"
            value={principal}
            onChange={(e) => setPrincipal(e.target.value)}
            placeholder="E-Mail oder Benutzername"
            aria-label="E-Mail oder Benutzername"
          />
          <datalist id="known-users">
            {suggestions.map((s) => (
              <option key={s.principal} value={s.principal}>
                {s.displayName}
              </option>
            ))}
          </datalist>
          <select value={role} onChange={(e) => setRole(e.target.value as Role)} aria-label="Rolle">
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </select>
          <button className="btn primary" type="submit" disabled={busy || !principal.trim()}>
            Hinzufügen
          </button>
        </form>
      )}
      {canManage && (
        <p className="hint">Personen können auch eingetragen werden, bevor sie sich das erste Mal angemeldet haben – die E-Mail muss zur Anmeldung passen.</p>
      )}
      {error && <p className="error">{error}</p>}
      {!members ? (
        <p className="muted">Lädt …</p>
      ) : members.length === 0 ? (
        <p className="muted">Noch keine Mitglieder.</p>
      ) : (
        <table className="members">
          <thead>
            <tr>
              <th>Person</th>
              <th>Rolle</th>
              {canManage && <th />}
            </tr>
          </thead>
          <tbody>
            {members.map((m) => (
              <tr key={m.principal}>
                <td>
                  <div>{m.displayName ?? m.principal}</div>
                  {m.displayName && <div className="muted small">{m.principal}</div>}
                  {!m.displayName && <div className="muted small">noch nicht angemeldet</div>}
                </td>
                <td>
                  {canManage ? (
                    <select value={m.role} disabled={busy} onChange={(e) => void run(() => api.setMember(roomId, m.principal, e.target.value as Role))}>
                      {ROLES.map((r) => (
                        <option key={r} value={r}>
                          {ROLE_LABEL[r]}
                        </option>
                      ))}
                    </select>
                  ) : (
                    ROLE_LABEL[m.role]
                  )}
                </td>
                {canManage && (
                  <td className="right">
                    <button
                      className="btn ghost small danger"
                      disabled={busy}
                      onClick={() => {
                        if (window.confirm(`${m.displayName ?? m.principal} aus dem Raum entfernen?`)) {
                          void run(() => api.removeMember(roomId, m.principal));
                        }
                      }}
                    >
                      Entfernen
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {isMember && !canManage && (
        <div className="form-actions">
          <button className="btn ghost danger" onClick={leave} disabled={busy}>
            Raum verlassen
          </button>
        </div>
      )}
    </Modal>
  );
}
