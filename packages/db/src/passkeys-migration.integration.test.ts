/**
 * `0147_passkeys` on a database with sessions in it (D-566, D-86): from 0146, run again after a crash left it unrecorded,
 * and taken back as the runbook does and applied again with a session that says `passkey` already there.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { MIGRATIONS_DIRECTORY, migrateToLatest } from './migrator';
import { cloneDatabaseName, databaseNameFromUrl } from './scratch-databases';
import { closeIntegrationDatabase, dropDatabases, DROP_HOOK_MS } from './testing';

const MIGRATION = '0147_passkeys';
const METHOD_CHECK = 'session_authentication_evidence_method_check';
/** Makes and migrates a database of its own, on a server other files also use. */
const MIGRATING_MS = 120_000;

const databases: string[] = [];
const directories: string[] = [];

afterAll(async () => {
  for (const directory of directories) rmSync(directory, { recursive: true, force: true });
  await dropDatabases(databases);
  await closeIntegrationDatabase();
}, DROP_HOOK_MS);

const open = (name: string): Kysely<unknown> => {
  const url = new URL(process.env['DATABASE_URL'] ?? '');
  url.pathname = `/${name}`;
  return new Kysely<unknown>({
    dialect: new PostgresDialect({
      pool: new pg.Pool({ connectionString: url.toString(), max: 1 }),
    }),
  });
};

const emptyDatabase = async (): Promise<Kysely<unknown>> => {
  const name = cloneDatabaseName(
    databaseNameFromUrl(process.env['DATABASE_URL'] ?? ''),
    crypto.randomUUID().replaceAll('-', '').slice(0, 12),
  );
  const admin = open('postgres');
  try {
    await sql`create database ${sql.id(name)}`.execute(admin);
  } finally {
    await admin.destroy();
  }
  databases.push(name);
  return open(name);
};

/**
 * The core's migrations up to a file's name, copied where they can be applied alone. This one is the last here: run again with a
 * later one recorded after it, the migrator refuses.
 */
const upTo = (last: string): string => {
  const directory = mkdtempSync(join(tmpdir(), 'purlay-before-passkeys-'));
  directories.push(directory);
  for (const file of readdirSync(MIGRATIONS_DIRECTORY)) {
    if (file.endsWith('.sql') && file <= last) {
      copyFileSync(join(MIGRATIONS_DIRECTORY, file), join(directory, file));
    }
  }
  return directory;
};

const migrated = async (db: Kysely<unknown>, directory?: string): Promise<string[]> => {
  const { error, results } = await migrateToLatest(db, directory);
  expect(error).toBeUndefined();
  return (results ?? []).map((result) => result.migrationName);
};

/** A person with one session, opened by `method`. */
const aSessionOpenedBy = async (db: Kysely<unknown>, method: string): Promise<void> => {
  const tag = crypto.randomUUID().slice(0, 8);
  const { rows } = await sql<{ id: string; user_id: string }>`
    with person as (
      insert into users (email, username, display_name)
      values (${`${tag}@example.test`}, ${`p-${tag}`}, 'P') returning id
    )
    insert into sessions (user_id, token_hash, expires_at)
    select id, ${tag}, now() + interval '1 day' from person returning id, user_id`.execute(db);
  await sql`
    insert into session_authentication_evidence (session_id, user_id, method, authenticated_at)
    values (${rows[0]?.id}, ${rows[0]?.user_id}, ${method}, now())`.execute(db);
};

/** What the database refused it with. */
const refusal = async (writing: Promise<void>): Promise<string> =>
  await writing.then(
    () => 'taken',
    (error: unknown) => String(error),
  );

const methods = async (db: Kysely<unknown>): Promise<string[]> =>
  (
    await sql<{ method: string }>`
      select method from session_authentication_evidence order by method`.execute(db)
  ).rows.map((row) => row.method);

/** Whether the database holds the check over every row. */
const checked = async (db: Kysely<unknown>): Promise<boolean | undefined> =>
  (
    await sql<{ convalidated: boolean }>`
      select convalidated from pg_constraint
      where conname = ${METHOD_CHECK}
        and conrelid = 'session_authentication_evidence'::regclass`.execute(db)
  ).rows[0]?.convalidated;

describe('integration: 0147_passkeys', () => {
  test(
    'keeps the sessions there are, takes a passkey’s, and can be run again and taken back',
    async () => {
      const db = await emptyDatabase();
      try {
        await migrated(db, upTo(MIGRATION));
        const through = upTo(`${MIGRATION}.sql`);
        await aSessionOpenedBy(db, 'password');
        await aSessionOpenedBy(db, 'google');
        expect(await refusal(aSessionOpenedBy(db, 'passkey'))).toContain(METHOD_CHECK);

        expect(await migrated(db, through)).toContain(MIGRATION);
        expect(await methods(db)).toEqual(['google', 'password']);
        expect(await checked(db)).toBe(true);
        await aSessionOpenedBy(db, 'passkey');
        expect(await refusal(aSessionOpenedBy(db, 'telepathy'))).toContain(METHOD_CHECK);

        // A crash after the last statement: nothing recorded, and the next start runs the file from the top.
        await sql`delete from kysely_migration where name = ${MIGRATION}`.execute(db);
        expect(await migrated(db, through)).toEqual([MIGRATION]);
        expect(await checked(db)).toBe(true);

        // Back as the runbook goes, the check left wide, and forward again.
        await sql`drop table passkeys`.execute(db);
        await sql`delete from kysely_migration where name = ${MIGRATION}`.execute(db);
        expect(await migrated(db, through)).toEqual([MIGRATION]);
        expect(await methods(db)).toEqual(['google', 'passkey', 'password']);
        expect(await checked(db)).toBe(true);
        expect((await sql`select id from passkeys`.execute(db)).rows).toEqual([]);
      } finally {
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );
});
