import { CaptureUpdateAction, reconcileElements } from "@excalidraw/excalidraw";
import type { RemoteExcalidrawElement } from "@excalidraw/excalidraw/data/reconcile";
import type { OrderedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState, BinaryFileData, Collaborator, ExcalidrawImperativeAPI, SocketId } from "@excalidraw/excalidraw/types";
import { useCallback, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";

import { canEdit, type Role, type UserColor } from "../api";
import { DEFAULT_PAPER, type Paper, type SharedTimer, type TimerState, type ViewBox } from "./session";

export interface Peer {
  socketId: string;
  userId: string;
  name: string;
  color: UserColor;
  role?: Role;
  selection?: string[];
  editing?: boolean;
}

/** Excalidraw-Teilnehmer plus unser Merker „schreibt gerade“ */
export type BoardCollaborator = Collaborator & { tbEditing?: boolean };

function toCollaborator(p: Peer, prev?: BoardCollaborator): BoardCollaborator {
  const selection = p.selection ?? (prev?.selectedElementIds ? Object.keys(prev.selectedElementIds) : []);
  return {
    ...prev,
    username: p.name,
    color: p.color,
    socketId: p.socketId as SocketId,
    id: p.userId,
    selectedElementIds: Object.fromEntries(selection.map((id) => [id, true])),
    tbEditing: p.editing ?? prev?.tbEditing ?? false,
  };
}

/** Was ich gerade ausgewählt habe bzw. beschreibe – geht an die anderen. */
function presenceOf(appState: AppState): { selection: string[]; editing: boolean } {
  const editing = appState.editingTextElement;
  if (editing) {
    const containerId = (editing as { containerId?: string | null }).containerId;
    return { selection: [containerId ?? editing.id], editing: true };
  }
  return { selection: Object.keys(appState.selectedElementIds).filter((id) => appState.selectedElementIds[id]), editing: false };
}

interface RemoteFile {
  id: string;
  mimeType: string;
  dataURL: string;
  created: number;
}

interface JoinOk {
  ok: true;
  role: Role;
  elements: OrderedExcalidrawElement[];
  appState: { viewBackgroundColor?: string; paper?: Paper };
  timer?: TimerState | null;
  serverNow?: number;
  files: RemoteFile[];
  peers: Peer[];
  self: { socketId: string; color: UserColor };
}

type JoinResponse = JoinOk | { error: string };

export type CollabStatus = "connecting" | "connected" | "offline";

export interface Notice {
  kind: "info" | "error" | "fatal";
  text: string;
}

const SEND_DELAY_MS = 60;
const POINTER_INTERVAL_MS = 40;

const toFileData = (f: RemoteFile) =>
  ({ id: f.id, mimeType: f.mimeType, dataURL: f.dataURL, created: f.created }) as unknown as BinaryFileData;

export function useBoardCollab(boardId: string, excalidraw: ExcalidrawImperativeAPI | null) {
  const [status, setStatus] = useState<CollabStatus>("connecting");
  const [role, setRole] = useState<Role | null>(null);
  const [peers, setPeers] = useState<Peer[]>([]);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [renamedTo, setRenamedTo] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [paper, setPaperState] = useState<Paper>(DEFAULT_PAPER);
  const [timer, setTimer] = useState<SharedTimer | null>(null);
  /** Letzte Timer-Aktion (für Hinweis/Gong) – `at` macht gleiche Aktionen unterscheidbar */
  const [timerEvent, setTimerEvent] = useState<{ action: string; by: string; at: number } | null>(null);
  const [summon, setSummon] = useState<{ view: ViewBox; name: string; at: number } | null>(null);

  const socketRef = useRef<Socket | null>(null);
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(excalidraw);
  const roleRef = useRef<Role | null>(null);
  const loadedRef = useRef(false);
  /** Excalidraw lädt seine Anfangsszene asynchron – vorher eingespielte Elemente würden überschrieben. */
  const readyRef = useRef(false);
  const pendingScene = useRef<JoinOk | null>(null);
  const syncedVersions = useRef(new Map<string, number>());
  const sentFiles = useRef(new Set<string>());
  const collaborators = useRef(new Map<SocketId, BoardCollaborator>());
  const lastPresence = useRef("");
  const sendTimer = useRef<number | null>(null);
  const lastPointerSent = useRef(0);

  apiRef.current = excalidraw;

  const pushCollaborators = useCallback(() => {
    apiRef.current?.updateScene({ collaborators: new Map(collaborators.current) });
  }, []);

  /** Lokale Änderungen ermitteln und an den Server schicken. */
  const flush = useCallback(() => {
    if (sendTimer.current !== null) {
      window.clearTimeout(sendTimer.current);
      sendTimer.current = null;
    }
    const api = apiRef.current;
    const socket = socketRef.current;
    if (!api || !socket?.connected || !loadedRef.current || !canEdit(roleRef.current)) return;

    const all = api.getSceneElementsIncludingDeleted();
    const changed = all.filter((el) => syncedVersions.current.get(el.id) !== el.version);
    if (changed.length > 0) {
      socket.emit("board:update", { boardId, elements: changed });
      for (const el of changed) syncedVersions.current.set(el.id, el.version);
    }

    const files = api.getFiles();
    const usedFileIds = new Set(
      all.filter((el) => el.type === "image" && !el.isDeleted && "fileId" in el && el.fileId).map((el) => (el as { fileId: string }).fileId),
    );
    const newFiles = Object.values(files).filter((f) => !sentFiles.current.has(f.id) && usedFileIds.has(f.id) && f.dataURL);
    if (newFiles.length > 0) {
      socket.emit("board:files", {
        boardId,
        files: newFiles.map((f) => ({ id: f.id, mimeType: f.mimeType, dataURL: f.dataURL, created: f.created })),
      });
      newFiles.forEach((f) => sentFiles.current.add(f.id));
    }
  }, [boardId]);

  const scheduleSend = useCallback(() => {
    if (sendTimer.current === null) sendTimer.current = window.setTimeout(flush, SEND_DELAY_MS);
  }, [flush]);

  /** Szene vom Server übernehmen und mit lokalem Stand zusammenführen. */
  // Der Hintergrund ist immer das Punktpapier (siehe PaperLayer) – die früher gespeicherte Hintergrundfarbe wird ignoriert.
  const applyRemote = useCallback(
    (elements: OrderedExcalidrawElement[]) => {
      const api = apiRef.current;
      if (!api) return;
      const merged = reconcileElements(api.getSceneElementsIncludingDeleted(), elements as RemoteExcalidrawElement[], api.getAppState());
      api.updateScene({
        elements: merged,
        captureUpdate: CaptureUpdateAction.NEVER,
      });
      const byId = new Map(merged.map((el) => [el.id, el]));
      for (const remote of elements) {
        const local = byId.get(remote.id);
        if (local && local.version === remote.version && local.versionNonce === remote.versionNonce) {
          syncedVersions.current.set(remote.id, remote.version);
        }
      }
    },
    [],
  );

  const applyScene = useCallback(
    (scene: JoinOk) => {
      const api = apiRef.current;
      if (!api || !readyRef.current || api.getAppState().isLoading) {
        pendingScene.current = scene;
        return;
      }
      pendingScene.current = null;
      const firstLoad = !loadedRef.current;
      applyRemote(scene.elements);
      if (scene.files.length > 0) api.addFiles(scene.files.map(toFileData));
      scene.files.forEach((f) => sentFiles.current.add(f.id));
      loadedRef.current = true;
      setLoaded(true);
      if (firstLoad && scene.elements.some((el) => !el.isDeleted)) {
        window.setTimeout(() => api.scrollToContent(undefined, { fitToViewport: true, viewportZoomFactor: 0.9, animate: false }), 0);
      }
      // Offline gemachte Änderungen nach einem Verbindungsabbruch nachsenden.
      scheduleSend();
    },
    [applyRemote, scheduleSend],
  );

  useEffect(() => {
    if (excalidraw && pendingScene.current) applyScene(pendingScene.current);
  }, [excalidraw, applyScene]);

  useEffect(() => {
    const socket = io({ path: "/socket.io", withCredentials: true });
    socketRef.current = socket;

    const join = () => {
      setStatus("connecting");
      socket.emit("board:join", { boardId }, (res: JoinResponse) => {
        if ("error" in res) {
          const text =
            res.error === "forbidden"
              ? "Du hast keinen Zugriff auf dieses Board."
              : res.error === "not_found"
                ? "Dieses Board gibt es nicht (mehr)."
                : "Das Board konnte nicht geladen werden.";
          setNotice({ kind: "fatal", text });
          return;
        }
        roleRef.current = res.role;
        setRole(res.role);
        setPaperState(res.appState?.paper ?? DEFAULT_PAPER);
        setTimer(res.timer ? { state: res.timer, offset: (res.serverNow ?? Date.now()) - Date.now() } : null);
        collaborators.current = new Map(res.peers.map((p) => [p.socketId as SocketId, toCollaborator(p)]));
        lastPresence.current = "";
        setPeers(res.peers);
        pushCollaborators();
        applyScene(res);
        setStatus("connected");
      });
    };

    socket.on("connect", join);
    socket.on("disconnect", () => setStatus("offline"));
    socket.on("connect_error", (err: Error) => {
      setStatus("offline");
      if (err.message === "unauthorized") setNotice({ kind: "fatal", text: "Deine Sitzung ist abgelaufen. Bitte neu anmelden." });
    });

    socket.on("board:update", (payload: { elements: OrderedExcalidrawElement[] }) => {
      if (!loadedRef.current || !payload.elements?.length) return;
      applyRemote(payload.elements);
    });

    socket.on("board:files", (payload: { files: RemoteFile[] }) => {
      const api = apiRef.current;
      if (!api || !payload.files?.length) return;
      api.addFiles(payload.files.map(toFileData));
      payload.files.forEach((f) => sentFiles.current.add(f.id));
    });

    socket.on("board:pointer", (p: { socketId: string; name: string; color: UserColor; pointer: { x: number; y: number; tool: "pointer" | "laser" }; button: "up" | "down" }) => {
      const id = p.socketId as SocketId;
      const prev = collaborators.current.get(id);
      collaborators.current.set(id, { ...prev, username: p.name, color: p.color, socketId: id, pointer: p.pointer, button: p.button });
      pushCollaborators();
    });

    socket.on("peer:joined", (p: Peer) => {
      collaborators.current.set(p.socketId as SocketId, toCollaborator(p));
      setPeers((list) => [...list.filter((x) => x.socketId !== p.socketId), p]);
      pushCollaborators();
    });

    socket.on("board:presence", (p: { socketId: string; selection: string[]; editing: boolean }) => {
      const id = p.socketId as SocketId;
      const prev = collaborators.current.get(id);
      if (!prev) return;
      collaborators.current.set(id, {
        ...prev,
        selectedElementIds: Object.fromEntries((p.selection ?? []).map((elId) => [elId, true])),
        tbEditing: p.editing === true,
      });
      pushCollaborators();
    });

    socket.on("peer:left", (p: { socketId: string }) => {
      collaborators.current.delete(p.socketId as SocketId);
      setPeers((list) => list.filter((x) => x.socketId !== p.socketId));
      pushCollaborators();
    });

    socket.on("board:role", (p: { role: Role }) => {
      roleRef.current = p.role;
      setRole(p.role);
      setNotice({ kind: "info", text: `Deine Rolle wurde geändert: ${p.role === "viewer" ? "nur lesen" : "bearbeiten"}.` });
    });
    socket.on("board:renamed", (p: { name: string }) => setRenamedTo(p.name));
    // Verborgene Rahmen (Präsentation): Inhalt entfernen, den ich nicht (mehr) sehen darf
    socket.on("board:drop", (p: { ids?: unknown }) => {
      const api = apiRef.current;
      if (!api || !loadedRef.current || !Array.isArray(p.ids) || !p.ids.length) return;
      const ids = new Set(p.ids.filter((id): id is string => typeof id === "string"));
      api.updateScene({ elements: api.getSceneElementsIncludingDeleted().filter((el) => !ids.has(el.id)), captureUpdate: CaptureUpdateAction.NEVER });
      for (const id of ids) syncedVersions.current.delete(id);
    });
    socket.on("board:settings", (p: { paper?: Paper }) => {
      if (p.paper) setPaperState(p.paper);
    });
    socket.on("board:timer", (p: { timer: TimerState | null; serverNow: number; action: string; by: string }) => {
      setTimer(p.timer ? { state: p.timer, offset: p.serverNow - Date.now() } : null);
      setTimerEvent({ action: p.action, by: p.by, at: Date.now() });
    });
    socket.on("board:summon", (p: { view: ViewBox; name: string }) => setSummon({ view: p.view, name: p.name, at: Date.now() }));
    socket.on("board:error", (p: { message: string }) => setNotice({ kind: "error", text: p.message }));
    socket.on("board:access-revoked", (p: { message: string }) => setNotice({ kind: "fatal", text: p.message }));
    socket.on("board:deleted", (p: { message: string }) => setNotice({ kind: "fatal", text: p.message }));

    const beforeUnload = () => flush();
    window.addEventListener("beforeunload", beforeUnload);

    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      flush();
      socket.emit("board:leave");
      socket.disconnect();
      socketRef.current = null;
      loadedRef.current = false;
      pendingScene.current = null;
      syncedVersions.current.clear();
      sentFiles.current.clear();
      collaborators.current = new Map();
      setLoaded(false);
    };
  }, [boardId, applyScene, applyRemote, flush, pushCollaborators]);

  // Excalidraw ruft onChange erst nach dem Initialisieren auf – erst dann den Stand vom Server einspielen.
  const onChange = useCallback(
    (_elements: unknown, appState: AppState) => {
      if (!readyRef.current) {
        readyRef.current = true;
        if (pendingScene.current) applyScene(pendingScene.current);
        return;
      }
      if (loadedRef.current && canEdit(roleRef.current)) scheduleSend();
      // Auswahl/Schreiben den anderen zeigen – nur bei Änderung senden
      if (loadedRef.current && appState) {
        const presence = presenceOf(appState);
        const key = `${presence.editing ? 1 : 0}|${presence.selection.join(",")}`;
        if (key !== lastPresence.current) {
          lastPresence.current = key;
          socketRef.current?.emit("board:presence", { boardId, ...presence });
        }
      }
    },
    [scheduleSend, applyScene, boardId],
  );

  /** Hintergrund für alle ändern (Muster, Farbe). */
  const setPaper = useCallback(
    (next: Paper) => {
      setPaperState(next);
      socketRef.current?.emit("board:settings", { boardId, paper: next });
    },
    [boardId],
  );

  /** Timer für alle stellen/anhalten/verlängern/beenden. */
  const timerAction = useCallback(
    (action: "start" | "add" | "pause" | "resume" | "stop", seconds?: number) => {
      socketRef.current?.emit("board:timer", { boardId, action, seconds });
    },
    [boardId],
  );

  /** Alle anderen auf meinen Ausschnitt holen. */
  const summonAll = useCallback(
    (view: ViewBox) => {
      socketRef.current?.emit("board:summon", { boardId, view });
    },
    [boardId],
  );

  /** Emoji-Reaktion an einem Element umschalten (geht auch mit Leserechten). */
  const react = useCallback(
    (elementId: string, emoji: string) => {
      socketRef.current?.emit("board:react", { boardId, elementId, emoji });
    },
    [boardId],
  );

  const onPointerUpdate = useCallback(
    (payload: { pointer: { x: number; y: number; tool: "pointer" | "laser" }; button: "down" | "up" }) => {
      const now = Date.now();
      if (now - lastPointerSent.current < POINTER_INTERVAL_MS) return;
      lastPointerSent.current = now;
      socketRef.current?.volatile.emit("board:pointer", { boardId, pointer: payload.pointer, button: payload.button });
    },
    [boardId],
  );

  return {
    status,
    role,
    peers,
    loaded,
    notice,
    renamedTo,
    dismissNotice: () => setNotice(null),
    onChange,
    onPointerUpdate,
    react,
    paper,
    setPaper,
    timer,
    timerEvent,
    timerAction,
    summon,
    summonAll,
  };
}
