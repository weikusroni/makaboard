import express from "express";
import { z } from "zod";

import { canEdit, canModerate, getBoardAccess, getRoomRole, isOwner, type Role } from "./access.js";
import { config } from "./config.js";
import { pool, query } from "./db.js";
import { filesRouter } from "./files.js";
import { currentUser as user, handle, HttpError, parse, uuidParam } from "./http.js";
import { boardOutline, type OutlineElement } from "./outline.js";
import { realtime } from "./realtime.js";
import { hiddenIds } from "./visibility.js";
import { canonicalPrincipal, colorForUser, searchUsers, type User } from "./users.js";

const roleSchema = z.enum(["owner", "editor", "viewer"]);
const openSchema = z.enum(["none", "viewer", "editor"]);
const nameSchema = z.string().trim().min(1, "Name fehlt").max(120, "Name zu lang (max. 120 Zeichen)");

const roomCreateSchema = z.object({
  name: nameSchema,
  description: z.string().trim().max(500).optional().default(""),
  openToAll: openSchema.optional().default("none"),
});
const roomPatchSchema = z.object({
  name: nameSchema.optional(),
  description: z.string().trim().max(500).optional(),
  openToAll: openSchema.optional(),
});
const memberSchema = z.object({
  principal: z.string().trim().toLowerCase().min(1, "E-Mail oder Benutzername fehlt").max(200),
  role: roleSchema,
});
const boardMemberSchema = z.object({
  principal: z.string().trim().toLowerCase().min(1, "E-Mail oder Benutzername fehlt").max(200),
  role: z.enum(["editor", "viewer"]),
});
const boardCreateSchema = z.object({ name: nameSchema });
const boardPatchSchema = z.object({ name: nameSchema });

async function requireRoomRole(u: User, roomId: string, check: (role: Role | null) => boolean, message: string): Promise<Role> {
  const role = await getRoomRole(u, roomId);
  if (!role) throw new HttpError(404, "Raum nicht gefunden");
  if (!check(role)) throw new HttpError(403, message);
  return role;
}

export const apiRouter = express.Router();

/** Jede Person bekommt beim ersten Besuch einen privaten Raum „Meine Boards“. */
async function ensurePersonalRoom(u: User) {
  await query(
    `insert into rooms (name, description, open_to_all, created_by, personal_owner)
     values ('Meine Boards', 'Deine persönlichen Boards. Einzelne Boards gibst du über „Teilen“ frei.', 'none', $1, $1)
     on conflict (personal_owner) where personal_owner is not null do nothing`,
    [u.id],
  );
  await query(
    `insert into room_members (room_id, principal, role, added_by)
     select id, $2, 'owner', $1 from rooms where personal_owner = $1
     on conflict (room_id, principal) do nothing`,
    [u.id, u.principal],
  );
}

/** Anzeigename zu einer Kennung (E-Mail/Benutzername), falls die Person schon einmal angemeldet war. */
const PERSON_JOIN = `left join lateral (
  select display_name, email from users where principal = x.principal order by last_login_at desc limit 1
) pu on true`;

export const meResponse = (u: User) => ({
  id: u.id,
  displayName: u.displayName,
  email: u.email,
  principal: u.principal,
  isAdmin: u.isAdmin,
  color: colorForUser(u.id),
});

apiRouter.get(
  "/me",
  handle(async (req, res) => {
    res.json(meResponse(user(req)));
  }),
);

/** Persönliche Bibliothek (Excalidraw-Bausteine): gehört nur der angemeldeten Person. */
export const LIBRARY_MAX_ITEMS = 500;
export const LIBRARY_MAX_BYTES = 900_000;
export const libraryItemSchema = z
  .object({
    id: z.string().min(1).max(100),
    status: z.enum(["published", "unpublished"]),
    created: z.number().finite(),
    name: z.string().max(200).optional(),
    elements: z.array(z.record(z.string(), z.unknown())).min(1).max(2000),
  })
  .passthrough();
export const librarySchema = z.object({ libraryItems: z.array(libraryItemSchema).max(LIBRARY_MAX_ITEMS, `Höchstens ${LIBRARY_MAX_ITEMS} Bausteine`) });

apiRouter.get(
  "/library",
  handle(async (req, res) => {
    const u = user(req);
    const { rows } = await query<{ items: unknown[] }>("select items from user_library where user_id = $1", [u.id]);
    res.json({ libraryItems: rows[0]?.items ?? [] });
  }),
);

apiRouter.put(
  "/library",
  handle(async (req, res) => {
    const u = user(req);
    const { libraryItems } = parse(librarySchema, req.body);
    const json = JSON.stringify(libraryItems);
    if (Buffer.byteLength(json) > LIBRARY_MAX_BYTES) throw new HttpError(413, "Bibliothek zu groß – bitte Bausteine entfernen");
    await query(
      `insert into user_library (user_id, items, updated_at) values ($1, $2::jsonb, now())
       on conflict (user_id) do update set items = excluded.items, updated_at = now()`,
      [u.id, json],
    );
    res.json({ ok: true, count: libraryItems.length });
  }),
);

apiRouter.get(
  "/users",
  handle(async (req, res) => {
    user(req);
    const q = typeof req.query["q"] === "string" ? req.query["q"].trim() : "";
    res.json(q.length < 2 ? [] : await searchUsers(q));
  }),
);

apiRouter.get(
  "/rooms",
  handle(async (req, res) => {
    const u = user(req);
    await ensurePersonalRoom(u);
    const { rows } = await query<{
      id: string;
      name: string;
      description: string;
      open_to_all: "none" | "viewer" | "editor";
      member_role: Role | null;
      board_count: number;
      last_activity: Date | null;
      personal_owner: string | null;
      owner_name: string | null;
    }>(
      `select r.id, r.name, r.description, r.open_to_all, m.role as member_role, r.personal_owner,
              (select display_name from users ou where ou.id = r.personal_owner) as owner_name,
              (select count(*) from boards b where b.room_id = r.id)::int as board_count,
              (select max(b.updated_at) from boards b where b.room_id = r.id) as last_activity
         from rooms r
         left join room_members m on m.room_id = r.id and m.principal = $1
        where m.role is not null or r.open_to_all <> 'none'
           or ($2::boolean and (r.personal_owner is null or r.personal_owner = $3))
        order by (r.personal_owner = $3) desc nulls last, lower(r.name)`,
      [u.principal, u.isAdmin, u.id],
    );
    const rank = { viewer: 1, editor: 2, owner: 3 } as const;
    res.json(
      rows.map((r) => {
        const candidates = [r.member_role, r.open_to_all === "none" ? null : r.open_to_all, u.isAdmin ? "owner" : null].filter(
          (x): x is Role => x !== null,
        );
        const role = candidates.sort((a, b) => rank[b] - rank[a])[0] ?? "viewer";
        return {
          id: r.id,
          name: r.personal_owner && r.personal_owner !== u.id ? `Boards von ${r.owner_name ?? "jemand anderem"}` : r.name,
          description: r.description,
          openToAll: r.open_to_all,
          role,
          boardCount: r.board_count,
          lastActivity: r.last_activity,
          personal: r.personal_owner === u.id,
        };
      }),
    );
  }),
);

apiRouter.post(
  "/rooms",
  handle(async (req, res) => {
    const u = user(req);
    const input = parse(roomCreateSchema, req.body);
    const client = await pool.connect();
    try {
      await client.query("begin");
      const { rows } = await client.query<{ id: string }>(
        "insert into rooms (name, description, open_to_all, created_by) values ($1, $2, $3, $4) returning id",
        [input.name, input.description, input.openToAll, u.id],
      );
      const roomId = rows[0]!.id;
      await client.query("insert into room_members (room_id, principal, role, added_by) values ($1, $2, 'owner', $3)", [
        roomId,
        u.principal,
        u.id,
      ]);
      await client.query("commit");
      res.status(201).json({ id: roomId });
    } catch (err) {
      await client.query("rollback");
      throw err;
    } finally {
      client.release();
    }
  }),
);

apiRouter.get(
  "/rooms/:roomId",
  handle(async (req, res) => {
    const u = user(req);
    const roomId = uuidParam(req, "roomId");
    const role = await requireRoomRole(u, roomId, Boolean, "Kein Zugriff");
    const room = await query<{ id: string; name: string; description: string; open_to_all: string; personal_owner: string | null; owner_name: string | null }>(
      `select r.id, r.name, r.description, r.open_to_all, r.personal_owner, ou.display_name as owner_name
         from rooms r left join users ou on ou.id = r.personal_owner where r.id = $1`,
      [roomId],
    );
    const boards = await query<{
      id: string;
      name: string;
      created_by: string | null;
      created_at: Date;
      updated_at: Date;
      updated_by_name: string | null;
      thumbnail_at: Date | null;
    }>(
      `select b.id, b.name, b.created_by, b.created_at, b.updated_at, b.thumbnail_at, u.display_name as updated_by_name
         from boards b left join users u on u.id = b.updated_by
        where b.room_id = $1
        order by b.updated_at desc`,
      [roomId],
    );
    const r = room.rows[0]!;
    // Nur der eigene persönliche Bereich heißt „Meine Boards“ (Admins sehen sonst fremde unter diesem Namen)
    const foreign = r.personal_owner !== null && r.personal_owner !== u.id;
    res.json({
      id: r.id,
      name: foreign ? `Boards von ${r.owner_name ?? "jemand anderem"}` : r.name,
      description: r.description,
      openToAll: r.open_to_all,
      role,
      personal: r.personal_owner === u.id,
      boards: boards.rows.map((b) => ({
        id: b.id,
        name: b.name,
        createdAt: b.created_at,
        updatedAt: b.updated_at,
        updatedByName: b.updated_by_name,
        thumbnailAt: b.thumbnail_at,
        canDelete: isOwner(role) || (canEdit(role) && b.created_by === u.id),
      })),
    });
  }),
);

apiRouter.patch(
  "/rooms/:roomId",
  handle(async (req, res) => {
    const u = user(req);
    const roomId = uuidParam(req, "roomId");
    await requireRoomRole(u, roomId, isOwner, "Nur Besitzer können den Raum ändern");
    const input = parse(roomPatchSchema, req.body);
    await query(
      `update rooms set
         name = coalesce($2, name),
         description = coalesce($3, description),
         open_to_all = coalesce($4, open_to_all)
       where id = $1`,
      [roomId, input.name ?? null, input.description ?? null, input.openToAll ?? null],
    );
    if (input.openToAll !== undefined) await realtime.refreshRoomAccess(roomId);
    res.json({ ok: true });
  }),
);

apiRouter.delete(
  "/rooms/:roomId",
  handle(async (req, res) => {
    const u = user(req);
    const roomId = uuidParam(req, "roomId");
    await requireRoomRole(u, roomId, isOwner, "Nur Besitzer können den Raum löschen");
    const personal = await query("select 1 from rooms where id = $1 and personal_owner is not null", [roomId]);
    if (personal.rows.length) throw new HttpError(400, "„Meine Boards“ kann nicht gelöscht werden – lösche stattdessen einzelne Boards.");
    const boards = await query<{ id: string }>("select id from boards where room_id = $1", [roomId]);
    await query("delete from rooms where id = $1", [roomId]);
    for (const b of boards.rows) realtime.closeBoard(b.id, "Der Raum wurde gelöscht.");
    res.json({ ok: true });
  }),
);

apiRouter.get(
  "/rooms/:roomId/members",
  handle(async (req, res) => {
    const u = user(req);
    const roomId = uuidParam(req, "roomId");
    await requireRoomRole(u, roomId, Boolean, "Kein Zugriff");
    const { rows } = await query<{ principal: string; role: Role; display_name: string | null; email: string | null }>(
      `select m.principal, m.role, u.display_name, u.email
         from room_members m
         left join lateral (
           select display_name, email from users where principal = m.principal order by last_login_at desc limit 1
         ) u on true
        where m.room_id = $1
        order by case m.role when 'owner' then 1 when 'editor' then 2 else 3 end, coalesce(u.display_name, m.principal)`,
      [roomId],
    );
    res.json(rows.map((r) => ({ principal: r.principal, role: r.role, displayName: r.display_name, email: r.email })));
  }),
);

async function ownerCountWithout(roomId: string, principal: string): Promise<number> {
  const { rows } = await query<{ n: number }>(
    "select count(*)::int as n from room_members where room_id = $1 and role = 'owner' and principal <> $2",
    [roomId, principal],
  );
  return rows[0]?.n ?? 0;
}

apiRouter.put(
  "/rooms/:roomId/members",
  handle(async (req, res) => {
    const u = user(req);
    const roomId = uuidParam(req, "roomId");
    await requireRoomRole(u, roomId, isOwner, "Nur Besitzer können Mitglieder verwalten");
    const input = parse(memberSchema, req.body);
    input.principal = await canonicalPrincipal(input.principal);
    if (input.role !== "owner" && (await ownerCountWithout(roomId, input.principal)) === 0) {
      throw new HttpError(400, "Ein Raum braucht mindestens einen Besitzer");
    }
    await query(
      `insert into room_members (room_id, principal, role, added_by) values ($1, $2, $3, $4)
       on conflict (room_id, principal) do update set role = excluded.role`,
      [roomId, input.principal, input.role, u.id],
    );
    await realtime.refreshRoomAccess(roomId);
    res.json({ ok: true });
  }),
);

apiRouter.delete(
  "/rooms/:roomId/members/:principal",
  handle(async (req, res) => {
    const u = user(req);
    const roomId = uuidParam(req, "roomId");
    const principal = String(req.params["principal"] ?? "").trim().toLowerCase();
    const selfLeave = principal === u.principal;
    await requireRoomRole(u, roomId, (role) => isOwner(role) || (selfLeave && role !== null), "Nur Besitzer können Mitglieder entfernen");
    if ((await ownerCountWithout(roomId, principal)) === 0) {
      const { rows } = await query<{ role: Role }>("select role from room_members where room_id = $1 and principal = $2", [roomId, principal]);
      if (rows[0]?.role === "owner") throw new HttpError(400, "Ein Raum braucht mindestens einen Besitzer");
    }
    await query("delete from room_members where room_id = $1 and principal = $2", [roomId, principal]);
    await realtime.refreshRoomAccess(roomId);
    res.json({ ok: true });
  }),
);

apiRouter.post(
  "/rooms/:roomId/boards",
  handle(async (req, res) => {
    const u = user(req);
    const roomId = uuidParam(req, "roomId");
    await requireRoomRole(u, roomId, canEdit, "Keine Berechtigung, Boards anzulegen");
    const input = parse(boardCreateSchema, req.body);
    const { rows } = await query<{ id: string }>(
      "insert into boards (room_id, name, created_by, updated_by) values ($1, $2, $3, $3) returning id",
      [roomId, input.name, u.id],
    );
    res.status(201).json({ id: rows[0]!.id });
  }),
);

apiRouter.get(
  "/boards/:boardId",
  handle(async (req, res) => {
    const u = user(req);
    const boardId = uuidParam(req, "boardId");
    const access = await getBoardAccess(u, boardId);
    if (!access) throw new HttpError(404, "Board nicht gefunden");
    const { rows } = await query<{ name: string; room_name: string; owner_name: string | null }>(
      `select b.name, r.name as room_name, ou.display_name as owner_name
         from boards b join rooms r on r.id = b.room_id left join users ou on ou.id = r.personal_owner
        where b.id = $1`,
      [boardId],
    );
    const own = access.personalOwner === null || access.personalOwner === u.id;
    res.json({
      id: boardId,
      name: rows[0]!.name,
      roomId: access.roomId,
      roomName: own ? rows[0]!.room_name : `Boards von ${rows[0]!.owner_name ?? "jemand anderem"}`,
      role: access.role,
      via: access.via,
      viaRoom: access.via === "room",
      personalRoom: access.personalRoom,
      canShare: canEdit(access.role),
      canDelete: isOwner(access.roomRole) || (canEdit(access.role) && access.createdBy === u.id),
    });
  }),
);

/**
 * Board (oder Auswahl über ?ids=a,b) als strukturierter Text – Grundlage für KI-Werkzeuge.
 * Gleiche Rechte wie das Board selbst; verborgene Rahmen nur für Moderierende.
 */
apiRouter.get(
  "/boards/:boardId/outline",
  handle(async (req, res) => {
    const u = user(req);
    const boardId = uuidParam(req, "boardId");
    const access = await getBoardAccess(u, boardId);
    if (!access) throw new HttpError(404, "Board nicht gefunden");
    const { rows } = await query<{ name: string; elements: unknown }>("select name, elements from boards where id = $1", [boardId]);
    const stored = Array.isArray(rows[0]?.elements) ? (rows[0]!.elements as OutlineElement[]) : [];
    const elements = (realtime.snapshot(boardId) as OutlineElement[] | null) ?? stored;
    const hidden = canModerate(access.role) ? new Set<string>() : hiddenIds(elements);
    const visible = hidden.size ? elements.filter((el) => !hidden.has(el.id)) : elements;
    const ids = typeof req.query["ids"] === "string" ? req.query["ids"].split(",").filter((id) => id && id.length <= 200 && !hidden.has(id)).slice(0, 2000) : [];
    res.json(boardOutline(visible, { boardName: rows[0]?.name, only: ids.length ? new Set(ids) : undefined }));
  }),
);

apiRouter.patch(
  "/boards/:boardId",
  handle(async (req, res) => {
    const u = user(req);
    const boardId = uuidParam(req, "boardId");
    const access = await getBoardAccess(u, boardId);
    if (!access) throw new HttpError(404, "Board nicht gefunden");
    if (!canEdit(access.role)) throw new HttpError(403, "Keine Berechtigung");
    const input = parse(boardPatchSchema, req.body);
    await query("update boards set name = $2 where id = $1", [boardId, input.name]);
    realtime.renameBoard(boardId, input.name);
    res.json({ ok: true });
  }),
);

apiRouter.delete(
  "/boards/:boardId",
  handle(async (req, res) => {
    const u = user(req);
    const boardId = uuidParam(req, "boardId");
    const access = await getBoardAccess(u, boardId);
    if (!access) throw new HttpError(404, "Board nicht gefunden");
    if (!(isOwner(access.roomRole) || (canEdit(access.role) && access.createdBy === u.id))) {
      throw new HttpError(403, "Nur Besitzer des Raums oder wer das Board angelegt hat, kann es löschen");
    }
    await query("delete from boards where id = $1", [boardId]);
    realtime.closeBoard(boardId, "Das Board wurde gelöscht.");
    res.json({ ok: true });
  }),
);

// ---------- Boards einzeln teilen ----------

apiRouter.get(
  "/boards/:boardId/members",
  handle(async (req, res) => {
    const u = user(req);
    const boardId = uuidParam(req, "boardId");
    const access = await getBoardAccess(u, boardId);
    if (!access) throw new HttpError(404, "Board nicht gefunden");
    const members = await query<{ principal: string; role: "editor" | "viewer"; display_name: string | null; email: string | null }>(
      `select x.principal, x.role, pu.display_name, pu.email
         from board_members x ${PERSON_JOIN}
        where x.board_id = $1
        order by case x.role when 'editor' then 1 else 2 end, coalesce(pu.display_name, x.principal)`,
      [boardId],
    );
    const room = await query<{ name: string; open_to_all: string; personal_owner: string | null; member_count: number }>(
      `select r.name, r.open_to_all, r.personal_owner,
              (select count(*) from room_members m where m.room_id = r.id)::int as member_count
         from rooms r where r.id = $1`,
      [access.roomId],
    );
    const roomMembers =
      access.roomRole === null
        ? []
        : (
            await query<{ principal: string; role: Role; display_name: string | null }>(
              `select x.principal, x.role, pu.display_name
                 from room_members x ${PERSON_JOIN}
                where x.room_id = $1
                order by case x.role when 'owner' then 1 when 'editor' then 2 else 3 end, coalesce(pu.display_name, x.principal)`,
              [access.roomId],
            )
          ).rows.map((m) => ({ principal: m.principal, role: m.role, displayName: m.display_name }));
    const r = room.rows[0]!;
    res.json({
      canManage: canEdit(access.role),
      myRole: access.role,
      room: {
        id: access.roomId,
        name: r.name,
        personal: r.personal_owner !== null,
        openToAll: r.open_to_all,
        memberCount: r.member_count,
        members: roomMembers,
      },
      members: members.rows.map((m) => ({ principal: m.principal, role: m.role, displayName: m.display_name, email: m.email })),
    });
  }),
);

apiRouter.put(
  "/boards/:boardId/members",
  handle(async (req, res) => {
    const u = user(req);
    const boardId = uuidParam(req, "boardId");
    const access = await getBoardAccess(u, boardId);
    if (!access) throw new HttpError(404, "Board nicht gefunden");
    if (!canEdit(access.role)) throw new HttpError(403, "Nur wer das Board bearbeiten darf, kann es teilen");
    const input = parse(boardMemberSchema, req.body);
    input.principal = await canonicalPrincipal(input.principal);
    await query(
      `insert into board_members (board_id, principal, role, added_by) values ($1, $2, $3, $4)
       on conflict (board_id, principal) do update set role = excluded.role`,
      [boardId, input.principal, input.role, u.id],
    );
    await realtime.refreshBoardAccess(boardId);
    res.json({ ok: true });
  }),
);

apiRouter.delete(
  "/boards/:boardId/members/:principal",
  handle(async (req, res) => {
    const u = user(req);
    const boardId = uuidParam(req, "boardId");
    const principal = String(req.params["principal"] ?? "").trim().toLowerCase();
    const access = await getBoardAccess(u, boardId);
    if (!access) throw new HttpError(404, "Board nicht gefunden");
    if (!canEdit(access.role) && principal !== u.principal) throw new HttpError(403, "Nur wer das Board bearbeiten darf, kann Freigaben entfernen");
    await query("delete from board_members where board_id = $1 and principal = $2", [boardId, principal]);
    await realtime.refreshBoardAccess(boardId);
    res.json({ ok: true });
  }),
);

/** Boards, die direkt mit mir geteilt sind und die ich nicht ohnehin über einen Raum sehe. */
apiRouter.get(
  "/shared",
  handle(async (req, res) => {
    const u = user(req);
    const { rows } = await query<{
      id: string;
      name: string;
      role: "editor" | "viewer";
      updated_at: Date;
      thumbnail_at: Date | null;
      updated_by_name: string | null;
      owner_name: string | null;
    }>(
      `select b.id, b.name, bm.role, b.updated_at, b.thumbnail_at, uu.display_name as updated_by_name, cu.display_name as owner_name
         from board_members bm
         join boards b on b.id = bm.board_id
         join rooms r on r.id = b.room_id
         left join room_members m on m.room_id = r.id and m.principal = bm.principal
         left join users uu on uu.id = b.updated_by
         left join users cu on cu.id = b.created_by
        where bm.principal = $1 and m.role is null and r.open_to_all = 'none'
        order by b.updated_at desc`,
      [u.principal],
    );
    res.json(
      rows.map((b) => ({
        id: b.id,
        name: b.name,
        role: b.role,
        updatedAt: b.updated_at,
        updatedByName: b.updated_by_name,
        sharedBy: b.owner_name,
        thumbnailAt: b.thumbnail_at,
      })),
    );
  }),
);

apiRouter.use(filesRouter);

export const publicConfig = () => ({
  appName: config.appName,
  authMode: config.authMode,
  maxAttachmentMb: Math.round(config.maxAttachmentBytes / 1024 / 1024),
});
