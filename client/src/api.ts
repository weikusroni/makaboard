export type Role = "owner" | "editor" | "viewer";
export type OpenToAll = "none" | "viewer" | "editor";

export interface UserColor {
  background: string;
  stroke: string;
}

export interface Me {
  id: string;
  displayName: string;
  email: string | null;
  principal: string;
  isAdmin: boolean;
  color: UserColor;
}

export interface PublicConfig {
  appName: string;
  authMode: "oidc" | "dev";
  maxAttachmentMb: number;
}

export interface RoomSummary {
  id: string;
  name: string;
  personal: boolean;
  description: string;
  openToAll: OpenToAll;
  role: Role;
  boardCount: number;
  lastActivity: string | null;
}

export interface BoardSummary {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  updatedByName: string | null;
  thumbnailAt: string | null;
  canDelete: boolean;
}

export interface RoomDetail {
  id: string;
  name: string;
  personal: boolean;
  description: string;
  openToAll: OpenToAll;
  role: Role;
  boards: BoardSummary[];
}

export interface Member {
  principal: string;
  role: Role;
  displayName: string | null;
  email: string | null;
}

export interface KnownUser {
  principal: string;
  displayName: string;
  email: string | null;
}

export interface BoardInfo {
  id: string;
  name: string;
  roomId: string;
  roomName: string;
  role: Role;
  canDelete: boolean;
  /** false: nur über eine direkte Freigabe erreichbar */
  viaRoom: boolean;
  /** room = über einen eigenen Raum, shared = direkt geteilt, admin = nur über Admin-Rechte */
  via?: "room" | "shared" | "admin";
  personalRoom: boolean;
  canShare: boolean;
}

export type BoardRole = "editor" | "viewer";

export interface BoardMember {
  principal: string;
  role: BoardRole;
  displayName: string | null;
  email: string | null;
}

export interface BoardSharing {
  canManage: boolean;
  myRole: Role;
  room: {
    id: string;
    name: string;
    personal: boolean;
    openToAll: OpenToAll;
    memberCount: number;
    members: { principal: string; role: Role; displayName: string | null }[];
  };
  members: BoardMember[];
}

export interface SharedBoard {
  id: string;
  name: string;
  role: BoardRole;
  updatedAt: string;
  updatedByName: string | null;
  sharedBy: string | null;
  thumbnailAt: string | null;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    credentials: "same-origin",
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const isJson = res.headers.get("content-type")?.includes("application/json");
  const data = isJson ? await res.json().catch(() => null) : null;
  if (!res.ok) {
    throw new ApiError(res.status, (data as { error?: string } | null)?.error ?? `Fehler ${res.status}`);
  }
  return data as T;
}

const enc = encodeURIComponent;

export const api = {
  config: () => request<PublicConfig>("GET", "/api/config"),
  session: () => request<PublicConfig & { user: Me | null }>("GET", "/api/session"),
  me: () => request<Me>("GET", "/api/me"),
  logout: () => request<{ logoutUrl: string }>("POST", "/auth/logout"),
  searchUsers: (q: string) => request<KnownUser[]>("GET", `/api/users?q=${enc(q)}`),

  rooms: () => request<RoomSummary[]>("GET", "/api/rooms"),
  room: (id: string) => request<RoomDetail>("GET", `/api/rooms/${enc(id)}`),
  createRoom: (input: { name: string; description: string; openToAll: OpenToAll }) =>
    request<{ id: string }>("POST", "/api/rooms", input),
  updateRoom: (id: string, input: Partial<{ name: string; description: string; openToAll: OpenToAll }>) =>
    request<{ ok: true }>("PATCH", `/api/rooms/${enc(id)}`, input),
  deleteRoom: (id: string) => request<{ ok: true }>("DELETE", `/api/rooms/${enc(id)}`),

  members: (roomId: string) => request<Member[]>("GET", `/api/rooms/${enc(roomId)}/members`),
  setMember: (roomId: string, principal: string, role: Role) =>
    request<{ ok: true }>("PUT", `/api/rooms/${enc(roomId)}/members`, { principal, role }),
  removeMember: (roomId: string, principal: string) =>
    request<{ ok: true }>("DELETE", `/api/rooms/${enc(roomId)}/members/${enc(principal)}`),

  createBoard: (roomId: string, name: string) => request<{ id: string }>("POST", `/api/rooms/${enc(roomId)}/boards`, { name }),
  library: () => request<{ libraryItems: unknown[] }>("GET", "/api/library"),
  saveLibrary: (libraryItems: readonly unknown[]) => request<{ ok: true; count: number }>("PUT", "/api/library", { libraryItems }),
  board: (id: string) => request<BoardInfo>("GET", `/api/boards/${enc(id)}`),
  renameBoard: (id: string, name: string) => request<{ ok: true }>("PATCH", `/api/boards/${enc(id)}`, { name }),
  deleteBoard: (id: string) => request<{ ok: true }>("DELETE", `/api/boards/${enc(id)}`),
  boardSharing: (boardId: string) => request<BoardSharing>("GET", `/api/boards/${enc(boardId)}/members`),
  shareBoard: (boardId: string, principal: string, role: BoardRole) =>
    request<{ ok: true }>("PUT", `/api/boards/${enc(boardId)}/members`, { principal, role }),
  unshareBoard: (boardId: string, principal: string) =>
    request<{ ok: true }>("DELETE", `/api/boards/${enc(boardId)}/members/${enc(principal)}`),
  sharedBoards: () => request<SharedBoard[]>("GET", "/api/shared"),
};

export interface Attachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
}

/** Datei hochladen – mit Fortschritt (fetch kann das beim Upload nicht). */
export function uploadAttachment(boardId: string, file: File, onProgress?: (fraction: number) => void): Promise<Attachment> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/boards/${enc(boardId)}/attachments`);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.setRequestHeader("X-File-Name", enc(file.name));
    xhr.responseType = "json";
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(e.loaded / e.total);
    };
    xhr.onload = () => {
      const data = xhr.response as (Attachment & { error?: string }) | null;
      if (xhr.status >= 200 && xhr.status < 300 && data) resolve(data);
      else reject(new ApiError(xhr.status, data?.error ?? `Hochladen fehlgeschlagen (${xhr.status})`));
    };
    xhr.onerror = () => reject(new ApiError(0, "Hochladen fehlgeschlagen – Verbindung unterbrochen"));
    xhr.send(file);
  });
}

export const attachmentUrl = (id: string, boardId: string, download = false) =>
  `/api/attachments/${enc(id)}?board=${enc(boardId)}${download ? "&download=1" : ""}`;

export async function uploadThumbnail(boardId: string, blob: Blob): Promise<void> {
  await fetch(`/api/boards/${enc(boardId)}/thumbnail`, {
    method: "PUT",
    credentials: "same-origin",
    headers: { "Content-Type": blob.type },
    body: blob,
    keepalive: blob.size < 60_000,
  });
}

export const thumbnailUrl = (boardId: string, version: string) => `/api/boards/${enc(boardId)}/thumbnail?v=${enc(version)}`;

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toLocaleString("de-DE", { maximumFractionDigits: 1 })} MB`;
}

export const ROLE_LABEL: Record<Role, string> = {
  owner: "Besitzer",
  editor: "Bearbeiten",
  viewer: "Lesen",
};

export const OPEN_LABEL: Record<OpenToAll, string> = {
  none: "Nur Mitglieder",
  viewer: "Alle Angemeldeten: lesen",
  editor: "Alle Angemeldeten: bearbeiten",
};

export const canEdit = (role: Role | null | undefined) => role === "owner" || role === "editor";

export function loginUrl() {
  const returnTo = window.location.pathname + window.location.search;
  return `/auth/login?returnTo=${enc(returnTo)}`;
}

export function relativeTime(iso: string | null): string {
  if (!iso) return "–";
  const diffSec = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
  const rtf = new Intl.RelativeTimeFormat("de", { numeric: "auto" });
  const abs = Math.abs(diffSec);
  if (abs < 60) return "gerade eben";
  if (abs < 3600) return rtf.format(Math.round(diffSec / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(diffSec / 3600), "hour");
  if (abs < 86400 * 30) return rtf.format(Math.round(diffSec / 86400), "day");
  return new Date(iso).toLocaleDateString("de-DE");
}
