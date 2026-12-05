import pg from "pg";

import { config } from "./config.js";
import { log } from "./log.js";

export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  max: 10,
});

pool.on("error", (err) => log.error("Postgres-Verbindungsfehler", err));

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(text: string, params: unknown[] = []) {
  return pool.query<T>(text, params);
}

/**
 * Migrationen laufen beim Start automatisch und nur einmal.
 * Neue Migrationen immer hinten anhängen, bestehende nie ändern.
 */
const migrations: { version: number; name: string; sql: string }[] = [
  {
    version: 1,
    name: "Grundschema",
    sql: `
      create table users (
        id uuid primary key default gen_random_uuid(),
        oidc_sub text not null unique,
        principal text not null,
        email text,
        username text,
        display_name text not null,
        is_admin boolean not null default false,
        created_at timestamptz not null default now(),
        last_login_at timestamptz not null default now()
      );
      create index users_principal_idx on users (principal);

      create table rooms (
        id uuid primary key default gen_random_uuid(),
        name text not null,
        description text not null default '',
        open_to_all text not null default 'none' check (open_to_all in ('none', 'viewer', 'editor')),
        created_by uuid references users(id) on delete set null,
        created_at timestamptz not null default now()
      );

      create table room_members (
        room_id uuid not null references rooms(id) on delete cascade,
        principal text not null,
        role text not null check (role in ('owner', 'editor', 'viewer')),
        added_by uuid references users(id) on delete set null,
        added_at timestamptz not null default now(),
        primary key (room_id, principal)
      );
      create index room_members_principal_idx on room_members (principal);

      create table boards (
        id uuid primary key default gen_random_uuid(),
        room_id uuid not null references rooms(id) on delete cascade,
        name text not null,
        elements jsonb not null default '[]'::jsonb,
        app_state jsonb not null default '{}'::jsonb,
        created_by uuid references users(id) on delete set null,
        created_at timestamptz not null default now(),
        updated_by uuid references users(id) on delete set null,
        updated_at timestamptz not null default now()
      );
      create index boards_room_idx on boards (room_id);

      create table board_files (
        board_id uuid not null references boards(id) on delete cascade,
        file_id text not null,
        mime_type text not null,
        data_url text not null,
        created_at timestamptz not null default now(),
        primary key (board_id, file_id)
      );

      create table session (
        sid varchar not null primary key,
        sess json not null,
        expire timestamp(6) not null
      );
      create index session_expire_idx on session (expire);
    `,
  },
  {
    version: 2,
    name: "Dateianhänge und Vorschaubilder",
    sql: `
      create table board_attachments (
        id uuid primary key default gen_random_uuid(),
        board_id uuid not null references boards(id) on delete cascade,
        file_name text not null,
        mime_type text not null,
        size_bytes integer not null,
        data bytea not null,
        created_by uuid references users(id) on delete set null,
        created_at timestamptz not null default now()
      );
      create index board_attachments_board_idx on board_attachments (board_id);

      alter table boards
        add column thumbnail bytea,
        add column thumbnail_mime text,
        add column thumbnail_at timestamptz;
    `,
  },
  {
    version: 3,
    name: "Boards einzeln teilen, persönlicher Raum",
    sql: `
      create table board_members (
        board_id uuid not null references boards(id) on delete cascade,
        principal text not null,
        role text not null check (role in ('editor', 'viewer')),
        added_by uuid references users(id) on delete set null,
        created_at timestamptz not null default now(),
        primary key (board_id, principal)
      );
      create index board_members_principal_idx on board_members (principal);

      alter table rooms add column personal_owner uuid references users(id) on delete cascade;
      create unique index rooms_personal_owner_idx on rooms (personal_owner) where personal_owner is not null;
    `,
  },
  {
    version: 4,
    name: "Persönliche Bibliothek",
    sql: `
      create table user_library (
        user_id uuid primary key references users(id) on delete cascade,
        items jsonb not null default '[]'::jsonb,
        updated_at timestamptz not null default now()
      );
    `,
  },
];

export async function migrate() {
  const client = await pool.connect();
  try {
    await client.query("select pg_advisory_lock(472911)");
    await client.query(`
      create table if not exists schema_migrations (
        version integer primary key,
        name text not null,
        applied_at timestamptz not null default now()
      )
    `);
    const { rows } = await client.query<{ version: number }>("select version from schema_migrations");
    const applied = new Set(rows.map((r) => r.version));
    for (const migration of migrations) {
      if (applied.has(migration.version)) continue;
      log.info(`Datenbank-Migration ${migration.version} (${migration.name}) wird ausgeführt`);
      await client.query("begin");
      try {
        await client.query(migration.sql);
        await client.query("insert into schema_migrations (version, name) values ($1, $2)", [migration.version, migration.name]);
        await client.query("commit");
      } catch (err) {
        await client.query("rollback");
        throw err;
      }
    }
  } finally {
    await client.query("select pg_advisory_unlock(472911)").catch(() => undefined);
    client.release();
  }
}
