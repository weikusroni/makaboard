import type { IncomingMessage, Server as HttpServer } from "node:http";

import type { Session, SessionData } from "express-session";
import { Server, type Socket } from "socket.io";

import { canEdit, canModerate, getBoardAccess, type Role } from "./access.js";
import { sessionMiddleware } from "./auth.js";
import { config } from "./config.js";
import { query } from "./db.js";
import { takeUploadBudget, uploadLimitText } from "./limits.js";
import { log } from "./log.js";
import { applyTimer, liveTimer, parsePaper, parseTimerAction, parseView, type Paper, type TimerState } from "./session.js";
import { hiddenIds, isHiddenFrame, usedFileIds, viewerDelta } from "./visibility.js";
import { colorForUser, getUserById, type User } from "./users.js";

/** Minimale Struktur eines Excalidraw-Elements, wie es der Server braucht. */
interface SceneElement {
  id: string;
  type: string;
  version: number;
  versionNonce: number;
  index?: string | null;
  isDeleted?: boolean;
  updated?: number;
  [key: string]: unknown;
}

interface BoardFile {
  id: string;
  mimeType: string;
  dataURL: string;
  created: number;
}

interface BoardState {
  id: string;
  elements: Map<string, SceneElement>;
  appState: { viewBackgroundColor?: string; paper?: Paper };
  /** Laufender Timer (nur im Speicher – nach einem Neustart des Servers ist er weg) */
  timer: TimerState | null;
  /** Verborgene Rahmen (Präsentation) – deren Inhalt bekommen nur Moderierende */
  hiddenFrames: Set<string>;
  fileIds: Set<string>;
  dirty: boolean;
  lastEditor: string | null;
  refs: number;
  saving: Promise<void> | null;
  closed: boolean;
}

interface SocketData {
  user: User;
  color: { background: string; stroke: string };
  boardId?: string;
  roomId?: string;
  role?: Role;
  /** Was die Person gerade ausgewählt hat bzw. ob sie gerade Text schreibt – für die anderen sichtbar */
  selection?: string[];
  editing?: boolean;
}

/** Erlaubte Reaktionen (Standard-Emojis) */
const REACTIONS = ["👍", "❤️", "😂", "😮", "🎉", "👀", "✅", "❓", "👎", "🔥"];
const MAX_REACTORS = 500;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyEvents = Record<string, (...args: any[]) => void>;
type BoardSocket = Socket<AnyEvents, AnyEvents, AnyEvents, SocketData>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DELETED_RETENTION_MS = 24 * 60 * 60 * 1000;
const MAX_ELEMENTS_PER_BOARD = 30_000;
const MAX_ELEMENTS_PER_MESSAGE = 5_000;
const SAVE_INTERVAL_MS = 2_000;

const roomKey = (boardId: string) => `board:${boardId}`;

function isSceneElement(value: unknown): value is SceneElement {
  if (!value || typeof value !== "object") return false;
  const e = value as Record<string, unknown>;
  return (
    typeof e["id"] === "string" &&
    e["id"].length > 0 &&
    e["id"].length <= 200 &&
    typeof e["type"] === "string" &&
    Number.isInteger(e["version"]) &&
    typeof e["versionNonce"] === "number" &&
    Number.isFinite(e["versionNonce"])
  );
}

/** Gleiche Regel wie Excalidraw: höhere Version gewinnt, bei Gleichstand die kleinere versionNonce. */
function accepts(existing: SceneElement | undefined, incoming: SceneElement): boolean {
  if (!existing) return true;
  if (incoming.version > existing.version) return true;
  return incoming.version === existing.version && incoming.versionNonce < existing.versionNonce;
}

function ordered(state: BoardState): SceneElement[] {
  return [...state.elements.values()].sort((a, b) => {
    const ai = typeof a.index === "string" ? a.index : null;
    const bi = typeof b.index === "string" ? b.index : null;
    if (ai === bi) return 0;
    if (ai === null) return 1;
    if (bi === null) return -1;
    return ai < bi ? -1 : 1;
  });
}

class BoardStore {
  private boards = new Map<string, BoardState>();
  private loading = new Map<string, Promise<BoardState | null>>();

  get(id: string) {
    return this.boards.get(id);
  }

  private async load(id: string): Promise<BoardState | null> {
    const { rows } = await query<{ elements: unknown; app_state: unknown }>("select elements, app_state from boards where id = $1", [id]);
    const row = rows[0];
    if (!row) return null;
    const files = await query<{ file_id: string }>("select file_id from board_files where board_id = $1", [id]);
    const elements = new Map<string, SceneElement>();
    if (Array.isArray(row.elements)) {
      for (const el of row.elements) if (isSceneElement(el)) elements.set(el.id, el);
    }
    const appState = row.app_state && typeof row.app_state === "object" ? (row.app_state as BoardState["appState"]) : {};
    if (appState.paper !== undefined && !parsePaper(appState.paper)) delete appState.paper;
    return {
      id,
      elements,
      appState,
      timer: null,
      hiddenFrames: new Set([...elements.values()].filter(isHiddenFrame).map((el) => el.id)),
      fileIds: new Set(files.rows.map((f) => f.file_id)),
      dirty: false,
      lastEditor: null,
      refs: 0,
      saving: null,
      closed: false,
    };
  }

  async acquire(id: string): Promise<BoardState | null> {
    let state = this.boards.get(id);
    if (!state) {
      let pending = this.loading.get(id);
      if (!pending) {
        pending = this.load(id).finally(() => this.loading.delete(id));
        this.loading.set(id, pending);
      }
      const loaded = await pending;
      if (!loaded) return null;
      state = this.boards.get(id) ?? loaded;
      this.boards.set(id, state);
    }
    state.refs += 1;
    return state;
  }

  async release(id: string) {
    const state = this.boards.get(id);
    if (!state) return;
    state.refs = Math.max(0, state.refs - 1);
    if (state.refs === 0) {
      await this.save(state);
      if (state.refs === 0) this.boards.delete(id);
    }
  }

  drop(id: string) {
    const state = this.boards.get(id);
    if (state) {
      state.closed = true;
      state.dirty = false;
    }
    this.boards.delete(id);
  }

  async save(state: BoardState): Promise<void> {
    if (state.saving) await state.saving;
    if (!state.dirty || state.closed) return;
    state.dirty = false;
    const now = Date.now();
    for (const [id, el] of state.elements) {
      if (el.isDeleted && typeof el.updated === "number" && now - el.updated > DELETED_RETENTION_MS) state.elements.delete(id);
    }
    const elements = JSON.stringify(ordered(state));
    const appState = JSON.stringify(state.appState);
    state.saving = query(
      `update boards set elements = $2::jsonb, app_state = $3::jsonb, updated_at = now(),
              updated_by = coalesce($4::uuid, updated_by)
        where id = $1`,
      [state.id, elements, appState, state.lastEditor],
    )
      .then(() => undefined)
      .catch((err: unknown) => {
        state.dirty = true;
        log.error(`Board ${state.id} konnte nicht gespeichert werden`, err);
      })
      .finally(() => {
        state.saving = null;
      });
    await state.saving;
  }

  async saveDirty() {
    await Promise.all([...this.boards.values()].filter((s) => s.dirty).map((s) => this.save(s)));
  }
}

const store = new BoardStore();
let io: Server | null = null;

/** Ids, die Leser/Gäste gerade nicht sehen dürfen (schnell leer, solange kein Rahmen verborgen ist). */
function hiddenOf(state: BoardState): Set<string> {
  return state.hiddenFrames.size ? hiddenIds(state.elements.values()) : new Set();
}

function trackFrame(state: BoardState, el: SceneElement) {
  if (el.type !== "frame") return;
  if (isHiddenFrame(el)) state.hiddenFrames.add(el.id);
  else state.hiddenFrames.delete(el.id);
}

/**
 * Änderungen an alle im Board verteilen (außer an `except`). Moderierende bekommen alles; Leser und Gäste nur,
 * was sie sehen dürfen – dazu frisch eingeblendete Elemente (mit Bildern) und die Ids, die sie entfernen sollen.
 */
function broadcastUpdate(
  state: BoardState,
  boardId: string,
  accepted: SceneElement[],
  before: ReadonlySet<string>,
  after: ReadonlySet<string>,
  appState?: Record<string, unknown>,
  except?: string,
) {
  const room = io?.sockets.adapter.rooms.get(roomKey(boardId));
  if (!room) return;
  const delta = before.size || after.size ? viewerDelta(accepted, before, after, (id) => state.elements.get(id)) : null;
  const needFiles: BoardSocket[] = [];
  for (const sid of room) {
    if (sid === except) continue;
    const s = io!.sockets.sockets.get(sid) as unknown as BoardSocket | undefined;
    if (!s) continue;
    if (!delta || canModerate(s.data.role)) {
      if (accepted.length || appState) s.emit("board:update", { elements: accepted, appState });
      continue;
    }
    if (delta.send.length || appState) s.emit("board:update", { elements: delta.send, appState });
    if (delta.drop.length) s.emit("board:drop", { ids: delta.drop });
    needFiles.push(s);
  }
  // Eingeblendete Bilder: die Dateien hatten Leser bisher nicht
  const revealed = delta ? delta.send.filter((el) => el.type === "image" && before.has(el.id) && typeof el["fileId"] === "string").map((el) => el["fileId"] as string) : [];
  if (revealed.length && needFiles.length) {
    const wanted = new Set(revealed);
    loadFiles(boardId)
      .then((files) => {
        const list = files.filter((f) => wanted.has(f.id));
        if (list.length) for (const s of needFiles) s.emit("board:files", { files: list });
      })
      .catch((err: unknown) => log.error("Bilder für eingeblendeten Rahmen nicht geladen", err));
  }
}

function reactionsOf(el: SceneElement | undefined): unknown {
  const data = el?.customData;
  return data && typeof data === "object" ? (data as Record<string, unknown>)["reactions"] : undefined;
}

/**
 * Reaktionen ändert nur „board:react“. Schickt ein Client ein Element mit anderem Reaktions-Stand
 * (gleichzeitig verschoben, kopiert, Rückgängig …), gilt der Stand des Servers – neue Elemente starten ohne.
 */
function keepReactions(existing: SceneElement | undefined, el: SceneElement): SceneElement {
  const keep = existing ? reactionsOf(existing) : undefined;
  const sent = reactionsOf(el);
  if (keep === undefined && sent === undefined) return el;
  if (JSON.stringify(keep ?? null) === JSON.stringify(sent ?? null)) return el;
  const customData = { ...((el.customData as Record<string, unknown> | undefined) ?? {}) };
  if (keep === undefined) delete customData["reactions"];
  else customData["reactions"] = keep;
  return { ...el, customData, version: el.version + 1, versionNonce: Math.floor(Math.random() * 2 ** 31) };
}

function peerInfo(socket: { id: string; data: SocketData }) {
  return {
    socketId: socket.id,
    userId: socket.data.user.id,
    name: socket.data.user.displayName,
    color: socket.data.color,
    role: socket.data.role,
    selection: socket.data.selection ?? [],
    editing: socket.data.editing ?? false,
  };
}

async function leaveCurrentBoard(socket: BoardSocket) {
  const boardId = socket.data.boardId;
  if (!boardId) return;
  socket.data.boardId = undefined;
  socket.data.roomId = undefined;
  socket.data.role = undefined;
  socket.data.selection = undefined;
  socket.data.editing = undefined;
  socket.to(roomKey(boardId)).emit("peer:left", { socketId: socket.id });
  await socket.leave(roomKey(boardId));
  await store.release(boardId);
}

async function loadFiles(boardId: string): Promise<BoardFile[]> {
  const { rows } = await query<{ file_id: string; mime_type: string; data_url: string; created_at: Date }>(
    "select file_id, mime_type, data_url, created_at from board_files where board_id = $1",
    [boardId],
  );
  return rows.map((r) => ({ id: r.file_id, mimeType: r.mime_type, dataURL: r.data_url, created: r.created_at.getTime() }));
}

function onConnection(socket: BoardSocket) {
  const user = socket.data.user;

  socket.on("board:join", async (payload: { boardId?: unknown }, ack: (response: unknown) => void) => {
    const reply = typeof ack === "function" ? ack : () => undefined;
    try {
      const boardId = typeof payload?.boardId === "string" ? payload.boardId : "";
      if (!UUID_RE.test(boardId)) return reply({ error: "not_found" });
      const access = await getBoardAccess(user, boardId);
      if (!access) return reply({ error: "forbidden" });
      await leaveCurrentBoard(socket);
      const state = await store.acquire(boardId);
      if (!state) return reply({ error: "not_found" });
      socket.data.boardId = boardId;
      socket.data.roomId = access.roomId;
      socket.data.role = access.role;
      await socket.join(roomKey(boardId));
      const peers = (await io!.in(roomKey(boardId)).fetchSockets()).filter((s) => s.id !== socket.id).map((s) => peerInfo(s));
      const now = Date.now();
      state.timer = liveTimer(state.timer, now);
      const hidden = canModerate(access.role) ? new Set<string>() : hiddenOf(state);
      const used = hidden.size ? usedFileIds(state.elements.values(), hidden) : null;
      reply({
        ok: true,
        role: access.role,
        elements: hidden.size ? ordered(state).filter((el) => !hidden.has(el.id)) : ordered(state),
        appState: state.appState,
        timer: state.timer,
        serverNow: now,
        files: (await loadFiles(boardId)).filter((f) => !used || used.has(f.id)),
        peers,
        self: { socketId: socket.id, color: socket.data.color },
      });
      socket.to(roomKey(boardId)).emit("peer:joined", peerInfo(socket));
    } catch (err) {
      log.error("board:join fehlgeschlagen", err);
      reply({ error: "server_error" });
    }
  });

  socket.on("board:leave", async () => {
    await leaveCurrentBoard(socket).catch((err: unknown) => log.error("board:leave fehlgeschlagen", err));
  });

  socket.on("board:update", (payload: { boardId?: unknown; elements?: unknown; appState?: { viewBackgroundColor?: unknown } }) => {
    const boardId = socket.data.boardId;
    if (!boardId || payload?.boardId !== boardId) return;
    if (!canEdit(socket.data.role)) {
      socket.emit("board:error", { message: "Du hast für dieses Board nur Leserechte." });
      return;
    }
    const state = store.get(boardId);
    if (!state) return;
    const incoming = Array.isArray(payload.elements) ? payload.elements.slice(0, MAX_ELEMENTS_PER_MESSAGE) : [];
    const accepted: SceneElement[] = [];
    const corrected: SceneElement[] = [];
    const moderator = canModerate(socket.data.role);
    const before = hiddenOf(state);
    for (const el of incoming) {
      if (!isSceneElement(el)) continue;
      const existing = state.elements.get(el.id);
      if (!existing && state.elements.size >= MAX_ELEMENTS_PER_BOARD) continue;
      // Wer verborgene Rahmen nicht sehen darf, darf sie auch nicht ändern
      if (!moderator && before.has(el.id)) continue;
      if (accepts(existing, el)) {
        const next = keepReactions(existing, el);
        if (next !== el) corrected.push(next);
        state.elements.set(next.id, next);
        trackFrame(state, next);
        accepted.push(next);
      }
    }
    let appState: { viewBackgroundColor: string } | undefined;
    const bg = payload.appState?.viewBackgroundColor;
    if (typeof bg === "string" && bg.length <= 64 && bg !== state.appState.viewBackgroundColor) {
      state.appState.viewBackgroundColor = bg;
      appState = { viewBackgroundColor: bg };
    }
    if (accepted.length === 0 && !appState) return;
    state.dirty = true;
    state.lastEditor = user.id;
    broadcastUpdate(state, boardId, accepted, before, hiddenOf(state), appState, socket.id);
    // Korrigierte Elemente auch an den Absender zurück, damit alle denselben Stand haben
    if (corrected.length) socket.emit("board:update", { elements: corrected });
  });

  socket.on("board:files", async (payload: { boardId?: unknown; files?: unknown }) => {
    const boardId = socket.data.boardId;
    if (!boardId || payload?.boardId !== boardId || !canEdit(socket.data.role)) return;
    const state = store.get(boardId);
    if (!state || !Array.isArray(payload.files)) return;
    const maxDataUrl = Math.ceil(config.maxFileBytes * 1.37) + 200;
    const added: BoardFile[] = [];
    for (const raw of payload.files.slice(0, 20)) {
      const f = raw as Partial<BoardFile>;
      if (typeof f?.id !== "string" || f.id.length > 200 || state.fileIds.has(f.id)) continue;
      if (typeof f.mimeType !== "string" || !f.mimeType.startsWith("image/") || f.mimeType.length > 100) continue;
      if (typeof f.dataURL !== "string" || !f.dataURL.startsWith("data:") || f.dataURL.length > maxDataUrl) {
        socket.emit("board:error", { message: `Bild zu groß (max. ${Math.round(config.maxFileBytes / 1024 / 1024)} MB).` });
        continue;
      }
      if (!takeUploadBudget(user.principal, f.dataURL.length)) {
        socket.emit("board:error", { message: uploadLimitText() });
        break;
      }
      try {
        await query(
          "insert into board_files (board_id, file_id, mime_type, data_url) values ($1, $2, $3, $4) on conflict do nothing",
          [boardId, f.id, f.mimeType, f.dataURL],
        );
        state.fileIds.add(f.id);
        added.push({ id: f.id, mimeType: f.mimeType, dataURL: f.dataURL, created: Date.now() });
      } catch (err) {
        log.error("Bild konnte nicht gespeichert werden", err);
      }
    }
    if (added.length) socket.to(roomKey(boardId)).emit("board:files", { files: added });
  });

  socket.on("board:pointer", (payload: { boardId?: unknown; pointer?: { x?: unknown; y?: unknown; tool?: unknown }; button?: unknown }) => {
    const boardId = socket.data.boardId;
    if (!boardId || payload?.boardId !== boardId) return;
    const x = Number(payload.pointer?.x);
    const y = Number(payload.pointer?.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    socket.volatile.to(roomKey(boardId)).emit("board:pointer", {
      socketId: socket.id,
      name: user.displayName,
      color: socket.data.color,
      pointer: { x, y, tool: payload.pointer?.tool === "laser" ? "laser" : "pointer" },
      button: payload.button === "down" ? "down" : "up",
    });
  });

  // Auswahl und Schreib-Status an die anderen weitergeben (Miro-ähnlich: „Anna bearbeitet …“)
  socket.on("board:presence", (payload: { boardId?: unknown; selection?: unknown; editing?: unknown }) => {
    const boardId = socket.data.boardId;
    if (!boardId || payload?.boardId !== boardId) return;
    const selection = Array.isArray(payload.selection)
      ? payload.selection.filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 200).slice(0, 300)
      : [];
    socket.data.selection = selection;
    socket.data.editing = payload.editing === true;
    socket.to(roomKey(boardId)).emit("board:presence", { socketId: socket.id, selection, editing: socket.data.editing });
  });

  // Hintergrund (Muster und Farbe) – gilt für alle, gespeichert mit dem Board
  socket.on("board:settings", (payload: { boardId?: unknown; paper?: unknown }) => {
    const boardId = socket.data.boardId;
    if (!boardId || payload?.boardId !== boardId) return;
    if (!canModerate(socket.data.role)) return void socket.emit("board:error", { message: "Den Hintergrund können nur Bearbeiter ändern." });
    const state = store.get(boardId);
    const paper = parsePaper(payload.paper);
    if (!state || !paper) return;
    state.appState.paper = paper;
    state.dirty = true;
    state.lastEditor = user.id;
    io!.to(roomKey(boardId)).emit("board:settings", { paper });
  });

  // Timer für alle (Brainstorming, Pausen): stellen dürfen Bearbeiter, sehen tun ihn alle
  socket.on("board:timer", (payload: { boardId?: unknown } & Record<string, unknown>) => {
    const boardId = socket.data.boardId;
    if (!boardId || payload?.boardId !== boardId) return;
    if (!canModerate(socket.data.role)) return void socket.emit("board:error", { message: "Den Timer können nur Bearbeiter stellen." });
    const state = store.get(boardId);
    const action = parseTimerAction(payload);
    if (!state || !action) return;
    const now = Date.now();
    state.timer = applyTimer(state.timer, action, now, user.displayName);
    io!.to(roomKey(boardId)).emit("board:timer", { timer: state.timer, serverNow: now, action: action.action, by: user.displayName });
  });

  // „Alle zu mir holen“: die anderen springen auf den Ausschnitt der moderierenden Person
  socket.on("board:summon", (payload: { boardId?: unknown; view?: unknown }) => {
    const boardId = socket.data.boardId;
    if (!boardId || payload?.boardId !== boardId) return;
    if (!canModerate(socket.data.role)) return;
    const view = parseView(payload.view);
    if (!view) return;
    socket.to(roomKey(boardId)).emit("board:summon", { view, name: user.displayName });
  });

  // Emoji-Reaktion umschalten – auch mit Leserechten erlaubt
  socket.on("board:react", (payload: { boardId?: unknown; elementId?: unknown; emoji?: unknown }) => {
    const boardId = socket.data.boardId;
    if (!boardId || payload?.boardId !== boardId || !socket.data.role) return;
    const state = store.get(boardId);
    const elementId = typeof payload.elementId === "string" ? payload.elementId : "";
    const emoji = typeof payload.emoji === "string" ? payload.emoji : "";
    if (!state || !REACTIONS.includes(emoji)) return;
    const el = state.elements.get(elementId);
    if (!el || el.isDeleted) return;
    const hidden = hiddenOf(state);
    if (hidden.has(elementId) && !canModerate(socket.data.role)) return;
    const customData = el.customData && typeof el.customData === "object" ? (el.customData as Record<string, unknown>) : {};
    const reactions: Record<string, { u: string; n: string }[]> = {};
    const existing = customData["reactions"];
    if (existing && typeof existing === "object") {
      for (const [key, list] of Object.entries(existing as Record<string, unknown>)) {
        if (!REACTIONS.includes(key) || !Array.isArray(list)) continue;
        reactions[key] = list.filter((r): r is { u: string; n: string } => !!r && typeof r.u === "string" && typeof r.n === "string").slice(0, MAX_REACTORS);
      }
    }
    const list = reactions[emoji] ?? [];
    const mine = list.findIndex((r) => r.u === user.id);
    if (mine >= 0) list.splice(mine, 1);
    else list.push({ u: user.id, n: user.displayName });
    if (list.length) reactions[emoji] = list;
    else delete reactions[emoji];
    const next: SceneElement = {
      ...el,
      customData: { ...customData, reactions },
      version: el.version + 1,
      versionNonce: Math.floor(Math.random() * 2 ** 31),
      updated: Date.now(),
    };
    state.elements.set(next.id, next);
    state.dirty = true;
    broadcastUpdate(state, boardId, [next], hidden, hidden);
  });

  socket.on("disconnect", () => {
    leaveCurrentBoard(socket).catch((err: unknown) => log.error("Aufräumen nach Verbindungsabbruch fehlgeschlagen", err));
  });
}

export function setupRealtime(httpServer: HttpServer) {
  io = new Server(httpServer, {
    serveClient: false,
    maxHttpBufferSize: Math.ceil(config.maxFileBytes * 1.4) + 1_000_000,
    pingInterval: 20_000,
    pingTimeout: 20_000,
    allowRequest: (req, callback) => {
      const origin = req.headers.origin;
      callback(null, !origin || config.allowedOrigins.includes(origin));
    },
  });

  io.engine.use(sessionMiddleware);

  io.use(async (socket, next) => {
    try {
      const req = socket.request as IncomingMessage & { session?: Session & Partial<SessionData> };
      const userId = req.session?.userId;
      if (!userId) return next(new Error("unauthorized"));
      const user = await getUserById(userId);
      if (!user) return next(new Error("unauthorized"));
      socket.data.user = user;
      socket.data.color = colorForUser(user.id);
      next();
    } catch (err) {
      next(err instanceof Error ? err : new Error("server_error"));
    }
  });

  io.on("connection", (socket) => onConnection(socket as unknown as BoardSocket));

  const timer = setInterval(() => {
    store.saveDirty().catch((err: unknown) => log.error("Zwischenspeichern fehlgeschlagen", err));
  }, SAVE_INTERVAL_MS);
  timer.unref();
}

/** Rechte der verbundenen Sockets neu prüfen; wer keinen Zugriff mehr hat, fliegt aus dem Board. */
async function recheckSockets(match: (data: SocketData) => boolean) {
  if (!io) return;
  const sockets = (await io.fetchSockets()).filter((s) => match(s.data));
  for (const remote of sockets) {
      const socket = io.sockets.sockets.get(remote.id) as unknown as BoardSocket | undefined;
      if (!socket?.data.boardId) continue;
      const fresh = await getUserById(socket.data.user.id);
      if (!fresh) continue;
      socket.data.user = fresh;
      const access = await getBoardAccess(fresh, socket.data.boardId);
      if (!access) {
        socket.emit("board:access-revoked", { message: "Dein Zugriff auf dieses Board wurde entfernt." });
        await leaveCurrentBoard(socket);
      } else if (access.role !== socket.data.role) {
        const wasModerator = canModerate(socket.data.role);
        socket.data.role = access.role;
        socket.emit("board:role", { role: access.role });
        const state = store.get(socket.data.boardId);
        const hidden = state && wasModerator && !canModerate(access.role) ? hiddenOf(state) : null;
        if (hidden?.size) socket.emit("board:drop", { ids: [...hidden] });
      }
    }
}

export const realtime = {
  /** Aktueller Stand eines gerade geöffneten Boards (sonst null – dann gilt der gespeicherte Stand). */
  snapshot(boardId: string): SceneElement[] | null {
    const state = store.get(boardId);
    return state ? [...state.elements.values()] : null;
  },

  /** Nach Änderungen an Raum-Mitgliedern oder Sichtbarkeit */
  refreshRoomAccess(roomId: string) {
    return recheckSockets((data) => data.roomId === roomId);
  },

  /** Nach Änderungen an den Freigaben eines einzelnen Boards */
  refreshBoardAccess(boardId: string) {
    return recheckSockets((data) => data.boardId === boardId);
  },

  renameBoard(boardId: string, name: string) {
    io?.to(roomKey(boardId)).emit("board:renamed", { name });
  },

  closeBoard(boardId: string, message: string) {
    if (!io) return;
    io.to(roomKey(boardId)).emit("board:deleted", { message });
    for (const socket of io.sockets.sockets.values()) {
      const s = socket as unknown as BoardSocket;
      if (s.data.boardId === boardId) {
        s.data.boardId = undefined;
        s.data.roomId = undefined;
        s.data.role = undefined;
        void s.leave(roomKey(boardId));
      }
    }
    store.drop(boardId);
  },

  async flushAll() {
    await store.saveDirty();
  },
};
