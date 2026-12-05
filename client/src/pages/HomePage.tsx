import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";

import { api, canEdit, OPEN_LABEL, relativeTime, ROLE_LABEL, thumbnailUrl, type RoomDetail, type RoomSummary, type SharedBoard } from "../api";
import { IconPencil, IconPlus, IconSettings, IconTrash, IconUsers } from "../components/icons";
import { MembersDialog } from "../components/MembersDialog";
import { PromptDialog } from "../components/Modal";
import { RoomDialog } from "../components/RoomDialog";
import { TopBar } from "../components/TopBar";

type Dialog =
  | { kind: "newRoom" }
  | { kind: "editRoom" }
  | { kind: "members" }
  | { kind: "newBoard" }
  | { kind: "renameBoard"; boardId: string; name: string }
  | null;

function BoardCard({ id, name, thumbnailAt, meta, actions }: { id: string; name: string; thumbnailAt: string | null; meta: ReactNode; actions?: ReactNode }) {
  return (
    <article className="board-card">
      <Link to={`/b/${id}`} className="board-card-main">
        <div className="board-thumb">
          {thumbnailAt ? <img src={thumbnailUrl(id, thumbnailAt)} alt="" loading="lazy" /> : <span className="board-thumb-empty">Noch keine Vorschau</span>}
        </div>
        <div className="board-card-text">
          <h3 className="board-card-title">{name}</h3>
          <p className="board-card-meta" title={typeof meta === "string" ? meta : undefined}>{meta}</p>
        </div>
      </Link>
      {actions && <div className="board-card-actions">{actions}</div>}
    </article>
  );
}

export function HomePage() {
  const { roomId } = useParams();
  const { pathname } = useLocation();
  const sharedView = pathname === "/shared";
  const navigate = useNavigate();
  const [shared, setShared] = useState<SharedBoard[] | null>(null);
  const [rooms, setRooms] = useState<RoomSummary[] | null>(null);
  const [room, setRoom] = useState<RoomDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);

  const loadRooms = useCallback(async () => {
    try {
      setRooms(await api.rooms());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const loadRoom = useCallback(async (id: string) => {
    try {
      setRoom(await api.room(id));
      setError(null);
    } catch (err) {
      setRoom(null);
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const loadShared = useCallback(async () => {
    try {
      setShared(await api.sharedBoards());
    } catch {
      setShared([]);
    }
  }, []);

  // Bei jedem Wechsel der Ansicht neu laden – sonst fehlen frisch geteilte Boards, bis man die Seite neu lädt
  useEffect(() => {
    void loadRooms();
    void loadShared();
  }, [loadRooms, loadShared, pathname]);

  useEffect(() => {
    if (roomId) void loadRoom(roomId);
    else setRoom(null);
  }, [roomId, loadRoom]);

  // Ohne ausgewählten Raum den ersten öffnen.
  useEffect(() => {
    if (!roomId && !sharedView && rooms && rooms.length > 0) navigate(`/r/${rooms[0]!.id}`, { replace: true });
  }, [roomId, sharedView, rooms, navigate]);

  const personal = rooms?.find((r) => r.personal) ?? null;
  const teamRooms = rooms?.filter((r) => !r.personal) ?? null;

  const refresh = async () => {
    await loadRooms();
    if (roomId) await loadRoom(roomId);
  };

  const deleteRoom = async () => {
    if (!room) return;
    const typed = window.prompt(`Raum „${room.name}“ mit allen ${room.boards.length} Boards endgültig löschen?\nZum Bestätigen den Raumnamen eingeben:`);
    if (typed === null) return;
    if (typed.trim() !== room.name) {
      window.alert("Name stimmt nicht überein – nichts gelöscht.");
      return;
    }
    try {
      await api.deleteRoom(room.id);
      setRoom(null);
      await loadRooms();
      navigate("/", { replace: true });
    } catch (err) {
      window.alert(err instanceof Error ? err.message : String(err));
    }
  };

  const deleteBoard = async (id: string, name: string) => {
    if (!window.confirm(`Board „${name}“ endgültig löschen? Das kann nicht rückgängig gemacht werden.`)) return;
    try {
      await api.deleteBoard(id);
      await refresh();
    } catch (err) {
      window.alert(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="app app-home">
      <TopBar />
      <div className="home">
        <aside className="sidebar">
          <nav className="room-list own" aria-label="Eigene Boards">
            {personal && (
              <Link to={`/r/${personal.id}`} className={`room-link${personal.id === roomId ? " active" : ""}`} aria-current={personal.id === roomId ? "page" : undefined}>
                <span className="room-name">Meine Boards</span>
                <span className="room-count" title={`${personal.boardCount} Boards`}>
                  {personal.boardCount}
                </span>
              </Link>
            )}
            <Link to="/shared" className={`room-link${sharedView ? " active" : ""}`} aria-current={sharedView ? "page" : undefined}>
              <span className="room-name">Mit mir geteilt</span>
              <span className="room-count" title={`${shared?.length ?? 0} Boards`}>
                {shared?.length ?? ""}
              </span>
            </Link>
          </nav>
          <div className="sidebar-head">
            <h2>Räume</h2>
          </div>
          {!teamRooms ? (
            <p className="muted pad">Lädt …</p>
          ) : teamRooms.length === 0 ? (
            <p className="muted pad small">Noch keine Team-Räume. Ein Raum bündelt Boards für ein Team.</p>
          ) : (
            <nav className="room-list" aria-label="Räume">
              {teamRooms.map((r) => (
                <Link key={r.id} to={`/r/${r.id}`} className={`room-link${r.id === roomId ? " active" : ""}`} aria-current={r.id === roomId ? "page" : undefined} title={r.name}>
                  <span className="room-name">{r.name}</span>
                  <span className="room-count" title={`${r.boardCount} Boards`}>
                    {r.boardCount}
                  </span>
                </Link>
              ))}
            </nav>
          )}
          <button className="btn ghost small new-room" onClick={() => setDialog({ kind: "newRoom" })}>
            <IconPlus size={16} /> Neuer Raum
          </button>
        </aside>

        <main className="room">
          {error && <p className="error pad">{error}</p>}
          {sharedView ? (
            <>
              <div className="room-head">
                <div className="room-head-text">
                  <h1>Mit mir geteilt</h1>
                  <p className="room-desc">Boards, die andere direkt mit dir geteilt haben.</p>
                </div>
              </div>
              {!shared ? (
                <p className="muted pad">Lädt …</p>
              ) : shared.length === 0 ? (
                <div className="empty">
                  <div className="empty-note" aria-hidden="true">
                    Noch leer
                  </div>
                  <p>Sobald dir jemand ein Board freigibt, steht es hier.</p>
                </div>
              ) : (
                <div className="board-grid">
                  {shared.map((b) => (
                    <BoardCard
                      key={b.id}
                      id={b.id}
                      name={b.name}
                      thumbnailAt={b.thumbnailAt}
                      meta={
                        <>
                          {b.sharedBy ? `Von ${b.sharedBy}` : "Geteilt"}, {ROLE_LABEL[b.role]}
                          <br />
                          Geändert {relativeTime(b.updatedAt)}
                        </>
                      }
                    />
                  ))}
                </div>
              )}
            </>
          ) : room ? (
            <>
              <div className="room-head">
                <div className="room-head-text">
                  <h1>{room.personal ? "Meine Boards" : room.name}</h1>
                  {room.personal ? (
                    <p className="room-desc">Nur für dich. Mit „Teilen“ im Board lädst du gezielt andere ein.</p>
                  ) : (
                    <>
                      {room.description && <p className="room-desc">{room.description}</p>}
                      <p className="room-meta">
                        <span className="chip">Deine Rolle: {ROLE_LABEL[room.role]}</span>
                        <span className="chip">{OPEN_LABEL[room.openToAll]}</span>
                      </p>
                    </>
                  )}
                </div>
                <div className="room-actions">
                  {!room.personal && (
                    <button className="btn" onClick={() => setDialog({ kind: "members" })}>
                      <IconUsers size={17} /> Mitglieder
                    </button>
                  )}
                  {room.role === "owner" && !room.personal && (
                    <>
                      <button className="btn" onClick={() => setDialog({ kind: "editRoom" })}>
                        <IconSettings size={17} /> Einstellungen
                      </button>
                      <button className="btn ghost danger" onClick={() => void deleteRoom()}>
                        <IconTrash size={17} /> Löschen
                      </button>
                    </>
                  )}
                  {canEdit(room.role) && (
                    <button className="btn primary" onClick={() => setDialog({ kind: "newBoard" })}>
                      <IconPlus size={17} /> Neues Board
                    </button>
                  )}
                </div>
              </div>

              {room.boards.length === 0 ? (
                <div className="empty">
                  <div className="empty-note" aria-hidden="true">
                    Erstes Board?
                  </div>
                  <p>{room.personal ? "Hier liegen deine eigenen Boards." : "In diesem Raum gibt es noch kein Board."}</p>
                  {canEdit(room.role) && (
                    <button className="btn primary" onClick={() => setDialog({ kind: "newBoard" })}>
                      Erstes Board anlegen
                    </button>
                  )}
                </div>
              ) : (
                <div className="board-grid">
                  {room.boards.map((b) => (
                    <BoardCard
                      key={b.id}
                      id={b.id}
                      name={b.name}
                      thumbnailAt={b.thumbnailAt}
                      meta={`Geändert ${relativeTime(b.updatedAt)}${b.updatedByName ? ` von ${b.updatedByName}` : ""}`}
                      actions={
                        canEdit(room.role) ? (
                          <>
                            <button className="icon-btn" title="Umbenennen" aria-label={`${b.name} umbenennen`} onClick={() => setDialog({ kind: "renameBoard", boardId: b.id, name: b.name })}>
                              <IconPencil size={16} />
                            </button>
                            {b.canDelete && (
                              <button className="icon-btn danger" title="Löschen" aria-label={`${b.name} löschen`} onClick={() => void deleteBoard(b.id, b.name)}>
                                <IconTrash size={16} />
                              </button>
                            )}
                          </>
                        ) : undefined
                      }
                    />
                  ))}
                </div>
              )}
            </>
          ) : rooms && rooms.length === 0 ? (
            <div className="empty">
              <div className="empty-note" aria-hidden="true">
                Willkommen!
              </div>
              <h1 className="visually-hidden">Willkommen!</h1>
              <p>Lege einen Raum für dein Team an, z. B. „Instandhaltung“ oder „Projekt Linie 3“.</p>
              <button className="btn primary" onClick={() => setDialog({ kind: "newRoom" })}>
                Ersten Raum anlegen
              </button>
            </div>
          ) : null}
        </main>
      </div>

      {dialog?.kind === "newRoom" && (
        <RoomDialog
          title="Neuer Raum"
          submitLabel="Anlegen"
          onClose={() => setDialog(null)}
          onSubmit={async (values) => {
            const { id } = await api.createRoom(values);
            await loadRooms();
            navigate(`/r/${id}`);
          }}
        />
      )}
      {dialog?.kind === "editRoom" && room && (
        <RoomDialog
          title="Raum-Einstellungen"
          submitLabel="Speichern"
          initial={{ name: room.name, description: room.description, openToAll: room.openToAll }}
          onClose={() => setDialog(null)}
          onSubmit={async (values) => {
            await api.updateRoom(room.id, values);
            await refresh();
          }}
        />
      )}
      {dialog?.kind === "members" && room && (
        <MembersDialog
          roomId={room.id}
          canManage={room.role === "owner"}
          onClose={() => setDialog(null)}
          onLeft={() => {
            void loadRooms();
            navigate("/", { replace: true });
          }}
        />
      )}
      {dialog?.kind === "newBoard" && room && (
        <PromptDialog
          title="Neues Board"
          label="Name des Boards"
          submitLabel="Anlegen"
          onClose={() => setDialog(null)}
          onSubmit={async (name) => {
            const { id } = await api.createBoard(room.id, name);
            navigate(`/b/${id}`);
          }}
        />
      )}
      {dialog?.kind === "renameBoard" && (
        <PromptDialog
          title="Board umbenennen"
          label="Neuer Name"
          initial={dialog.name}
          onClose={() => setDialog(null)}
          onSubmit={async (name) => {
            await api.renameBoard(dialog.boardId, name);
            await refresh();
          }}
        />
      )}
    </div>
  );
}
