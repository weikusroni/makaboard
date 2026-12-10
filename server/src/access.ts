import { query } from "./db.js";
import type { User } from "./users.js";

export type Role = "owner" | "editor" | "viewer";
export type OpenToAll = "none" | "viewer" | "editor";

const RANK: Record<Role, number> = { viewer: 1, editor: 2, owner: 3 };

export function maxRole(...roles: (Role | null | undefined)[]): Role | null {
  let best: Role | null = null;
  for (const role of roles) {
    if (role && (!best || RANK[role] > RANK[best])) best = role;
  }
  return best;
}

export const canEdit = (role: Role | null | undefined) => role === "editor" || role === "owner";
export const isOwner = (role: Role | null | undefined) => role === "owner";
/** Moderation (Timer, „Alle zu mir holen“, Hintergrund, später Sperren/Verbergen): Besitzer und Bearbeiter. */
export const canModerate = (role: Role | null | undefined) => role === "editor" || role === "owner";

export function effectiveRole(user: User, memberRole: Role | null, openToAll: OpenToAll): Role | null {
  return maxRole(memberRole, openToAll === "none" ? null : openToAll, user.isAdmin ? "owner" : null);
}

export async function getRoomRole(user: User, roomId: string): Promise<Role | null> {
  const { rows } = await query<{ open_to_all: OpenToAll; member_role: Role | null }>(
    `select r.open_to_all, m.role as member_role
       from rooms r
       left join room_members m on m.room_id = r.id and m.principal = $2
      where r.id = $1`,
    [roomId, user.principal],
  );
  const row = rows[0];
  if (!row) return null;
  return effectiveRole(user, row.member_role, row.open_to_all);
}

export type BoardRole = "editor" | "viewer";

export interface BoardAccess {
  roomId: string;
  /** Wirksame Rolle: das Höhere aus Raum-Rolle und Freigabe für das einzelne Board */
  role: Role;
  /** Rolle über den Raum (null = nur über eine Board-Freigabe) */
  roomRole: Role | null;
  boardRole: BoardRole | null;
  createdBy: string | null;
  personalRoom: boolean;
  /** Besitzer des persönlichen Bereichs (null bei Team-Räumen) */
  personalOwner: string | null;
  /**
   * Wie die Person das Board erreicht – bestimmt, wo es in ihrer Übersicht steht:
   * room = über einen ihrer Räume, shared = direkt geteilt, admin = nur über Admin-Rechte
   * (fremder persönlicher Bereich, nicht geteilt).
   */
  via: "room" | "shared" | "admin";
}

export async function getBoardAccess(user: User, boardId: string): Promise<BoardAccess | null> {
  const { rows } = await query<{
    room_id: string;
    open_to_all: OpenToAll;
    member_role: Role | null;
    board_role: BoardRole | null;
    created_by: string | null;
    personal: boolean;
    personal_owner: string | null;
  }>(
    `select b.room_id, r.open_to_all, m.role as member_role, bm.role as board_role, b.created_by,
            (r.personal_owner is not null) as personal, r.personal_owner
       from boards b
       join rooms r on r.id = b.room_id
       left join room_members m on m.room_id = r.id and m.principal = $2
       left join board_members bm on bm.board_id = b.id and bm.principal = $2
      where b.id = $1`,
    [boardId, user.principal],
  );
  const row = rows[0];
  if (!row) return null;
  const roomRole = effectiveRole(user, row.member_role, row.open_to_all);
  const role = maxRole(roomRole, row.board_role);
  if (!role) return null;
  // Fremder persönlicher Bereich: taucht in der eigenen Raumliste nie auf (auch nicht für Admins)
  const foreignPersonal = row.personal_owner !== null && row.personal_owner !== user.id && row.member_role === null;
  const via = foreignPersonal ? (row.board_role ? "shared" : "admin") : roomRole !== null ? "room" : "shared";
  return {
    roomId: row.room_id,
    role,
    roomRole,
    boardRole: row.board_role,
    createdBy: row.created_by,
    personalRoom: row.personal,
    personalOwner: row.personal_owner,
    via,
  };
}
