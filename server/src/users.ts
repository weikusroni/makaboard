import { config } from "./config.js";
import { query } from "./db.js";

export interface User {
  id: string;
  principal: string;
  email: string | null;
  username: string | null;
  displayName: string;
  isAdmin: boolean;
}

interface UserRow {
  id: string;
  principal: string;
  email: string | null;
  username: string | null;
  display_name: string;
  is_admin: boolean;
}

const toUser = (row: UserRow): User => ({
  id: row.id,
  principal: row.principal,
  email: row.email,
  username: row.username,
  displayName: row.display_name,
  isAdmin: row.is_admin,
});

/** Schlüssel, über den Raum-Mitgliedschaften zugeordnet werden: E-Mail, sonst Benutzername. */
export function principalFor(email: string | null | undefined, username: string | null | undefined, sub: string): string {
  const value = (email || username || sub).trim().toLowerCase();
  return value;
}

export interface LoginIdentity {
  sub: string;
  email?: string | null;
  username?: string | null;
  name?: string | null;
  roles?: string[];
}

export function isAdminIdentity(identity: LoginIdentity, principal: string): boolean {
  const keys = [principal, identity.email, identity.username]
    .filter((v): v is string => typeof v === "string" && v.length > 0)
    .map((v) => v.toLowerCase());
  if (keys.some((k) => config.adminUsers.includes(k))) return true;
  const adminRole = config.oidc.adminRole;
  if (adminRole && identity.roles?.some((r) => r === adminRole || r === `/${adminRole}`)) return true;
  return false;
}

export async function upsertUser(identity: LoginIdentity): Promise<User> {
  const email = identity.email?.trim() || null;
  const username = identity.username?.trim() || null;
  const principal = principalFor(email, username, identity.sub);
  const displayName = identity.name?.trim() || username || email || "Unbekannt";
  const isAdmin = isAdminIdentity(identity, principal);
  const { rows } = await query<UserRow>(
    `insert into users (oidc_sub, principal, email, username, display_name, is_admin, last_login_at)
     values ($1, $2, $3, $4, $5, $6, now())
     on conflict (oidc_sub) do update set
       principal = excluded.principal,
       email = excluded.email,
       username = excluded.username,
       display_name = excluded.display_name,
       is_admin = excluded.is_admin,
       last_login_at = now()
     returning id, principal, email, username, display_name, is_admin`,
    [identity.sub, principal, email, username, displayName, isAdmin],
  );
  return toUser(rows[0]!);
}

export async function getUserById(id: string): Promise<User | null> {
  const { rows } = await query<UserRow>(
    "select id, principal, email, username, display_name, is_admin from users where id = $1",
    [id],
  );
  return rows[0] ? toUser(rows[0]) : null;
}

export async function searchUsers(term: string, limit = 20) {
  const like = `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const { rows } = await query<{ principal: string; display_name: string; email: string | null }>(
    `select principal, display_name, email from users
     where principal ilike $1 or display_name ilike $1 or coalesce(email, '') ilike $1
     order by display_name
     limit $2`,
    [like, limit],
  );
  return rows.map((r) => ({ principal: r.principal, displayName: r.display_name, email: r.email }));
}

const COLORS = [
  { background: "#ffc9c9", stroke: "#e03131" },
  { background: "#b2f2bb", stroke: "#2f9e44" },
  { background: "#a5d8ff", stroke: "#1971c2" },
  { background: "#ffec99", stroke: "#f08c00" },
  { background: "#d0bfff", stroke: "#6741d9" },
  { background: "#99e9f2", stroke: "#0c8599" },
  { background: "#fcc2d7", stroke: "#c2255c" },
  { background: "#ffd8a8", stroke: "#e8590c" },
];

export function colorForUser(userId: string) {
  let hash = 0;
  for (const ch of userId) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return COLORS[hash % COLORS.length]!;
}
