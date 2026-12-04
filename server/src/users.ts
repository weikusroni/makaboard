import { config } from "./config.js";
import { pool, query } from "./db.js";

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
  /**
   * email_verified aus dem Login: false = Adresse nicht bestätigt (z. B. im Keycloak-Konto selbst eingetragen).
   * Fehlt die Angabe (manche Anbieter senden sie nicht), gilt die Adresse als vom Anbieter verwaltet.
   */
  emailVerified?: boolean | null;
  username?: string | null;
  name?: string | null;
  roles?: string[];
}

/**
 * E-Mail nur verwenden, wenn der Anmeldedienst sie nicht ausdrücklich als unbestätigt meldet.
 * Sonst könnte jemand die Adresse einer anderen Person eintragen und deren Freigaben oder Admin-Rechte erhalten.
 */
export function trustedEmail(identity: LoginIdentity): string | null {
  const email = identity.email?.trim() || null;
  return identity.emailVerified === false ? null : email;
}

export function isAdminIdentity(identity: LoginIdentity, principal: string): boolean {
  const keys = [principal, trustedEmail(identity), identity.username]
    .filter((v): v is string => typeof v === "string" && v.length > 0)
    .map((v) => v.toLowerCase());
  if (keys.some((k) => config.adminUsers.includes(k))) return true;
  const adminRole = config.oidc.adminRole;
  if (adminRole && identity.roles?.some((r) => r === adminRole || r === `/${adminRole}`)) return true;
  return false;
}

export async function upsertUser(identity: LoginIdentity): Promise<User> {
  // unbestätigte Adressen werden weder Schlüssel noch gespeichert (Teilen per E-Mail fände sonst die falsche Person)
  const email = trustedEmail(identity);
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

/**
 * Eingabe „E-Mail oder Benutzername“ beim Teilen → Schlüssel einer bekannten Person.
 * Freigaben gelten nur für den Schlüssel (meist die E-Mail); wer den Benutzernamen eintippt,
 * soll trotzdem die richtige Person erreichen. Unbekannte Eingaben bleiben, wie sie sind.
 */
export async function canonicalPrincipal(input: string): Promise<string> {
  const value = input.trim().toLowerCase();
  const { rows } = await query<{ principal: string }>(
    `select principal from users
      where principal = $1 or lower(email) = $1 or lower(username) = $1
      order by (principal = $1) desc, last_login_at desc nulls last
      limit 1`,
    [value],
  );
  return rows[0]?.principal ?? value;
}

/**
 * Freigaben, die unter E-Mail oder Benutzername statt unter dem Schlüssel eingetragen wurden
 * (z. B. bevor die Person sich das erste Mal angemeldet hat), beim Anmelden übernehmen.
 * Nie Einträge, die der Schlüssel einer anderen Person sind.
 */
export async function adoptAliasMemberships(user: User): Promise<void> {
  const aliases = [user.email, user.username]
    .filter((v): v is string => typeof v === "string" && v.length > 0)
    .map((v) => v.trim().toLowerCase())
    .filter((v) => v !== user.principal);
  if (!aliases.length) return;
  const { rows } = await query<{ alias: string }>(
    `select a.alias from unnest($1::text[]) as a(alias)
      where not exists (select 1 from users x where x.principal = a.alias and x.id <> $2)`,
    [aliases, user.id],
  );
  const own = rows.map((r) => r.alias);
  if (!own.length) return;
  // alles oder nichts: sonst könnten Freigaben doppelt oder halb übernommen stehen bleiben
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query(
      `insert into board_members (board_id, principal, role, added_by)
       select board_id, $1, case when bool_or(role = 'editor') then 'editor' else 'viewer' end, (array_agg(added_by))[1]
         from board_members where principal = any($2::text[]) group by board_id
       on conflict (board_id, principal) do update
         set role = case when board_members.role = 'editor' or excluded.role = 'editor' then 'editor' else 'viewer' end`,
      [user.principal, own],
    );
    await client.query("delete from board_members where principal = any($1::text[])", [own]);
    await client.query(
      `insert into room_members (room_id, principal, role, added_by)
       select room_id, $1,
              case max(case role when 'owner' then 3 when 'editor' then 2 else 1 end) when 3 then 'owner' when 2 then 'editor' else 'viewer' end,
              (array_agg(added_by))[1]
         from room_members where principal = any($2::text[]) group by room_id
       on conflict (room_id, principal) do update
         set role = case greatest(case room_members.role when 'owner' then 3 when 'editor' then 2 else 1 end,
                                  case excluded.role when 'owner' then 3 when 'editor' then 2 else 1 end)
                    when 3 then 'owner' when 2 then 'editor' else 'viewer' end`,
      [user.principal, own],
    );
    await client.query("delete from room_members where principal = any($1::text[])", [own]);
    await client.query("commit");
  } catch (err) {
    await client.query("rollback").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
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
