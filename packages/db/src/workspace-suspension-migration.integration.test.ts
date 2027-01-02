/**
 * `0148_workspace_suspension` on a database with workspaces in it (D-569, D-86): from 0147, run again after a crash left it
 * unrecorded, beside the release before, and taken back as the runbook does and applied again.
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

const MIGRATION = '0148_workspace_suspension';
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
  const directory = mkdtempSync(join(tmpdir(), 'purlay-before-suspension-'));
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

const aPerson = async (db: Kysely<unknown>): Promise<string> => {
  const tag = crypto.randomUUID().slice(0, 8);
  const { rows } = await sql<{ id: string }>`
    insert into users (email, username, display_name)
    values (${`${tag}@example.test`}, ${`p-${tag}`}, 'P') returning id`.execute(db);
  return rows[0]?.id ?? '';
};

const aWorkspace = async (db: Kysely<unknown>): Promise<string> => {
  const { rows } = await sql<{ id: string }>`
    insert into workspaces (name, slug) values ('W', ${`w-${crypto.randomUUID()}`}) returning id`.execute(
    db,
  );
  return rows[0]?.id ?? '';
};

/** What the database refused it with. */
const refusal = async (writing: Promise<unknown>): Promise<string> =>
  await writing.then(
    () => 'taken',
    (error: unknown) => String(error),
  );

const suspend = async (
  db: Kysely<unknown>,
  workspaceId: string,
  reason: string | null,
  by: string | null = null,
): Promise<unknown> =>
  await sql`update workspaces set suspended_at = now(), suspended_by = ${by}, suspension_reason = ${reason}
    where id = ${workspaceId}`.execute(db);

/** The checks, the keys and the indexes of it that the database holds over every row. */
const whole = async (db: Kysely<unknown>): Promise<string[]> =>
  (
    await sql<{ name: string }>`
      select conname as name from pg_constraint
      where conrelid = 'workspaces'::regclass and convalidated
        and conname ~ '(suspen|console)'
      union all
      select indexrelid::regclass::text from pg_index
      where indrelid = 'workspaces'::regclass and indisvalid
        and indexrelid::regclass::text ~ '(suspen|console)'
      order by 1`.execute(db)
  ).rows.map((row) => row.name);

const WHOLE = [
  'idx_workspaces_console_deletion_by',
  'idx_workspaces_suspended_by',
  'workspaces_console_deletion_by_fkey',
  'workspaces_suspended_by_fkey',
  'workspaces_suspension_has_a_reason',
  'workspaces_suspension_reason_bounded',
];

const suspended = async (db: Kysely<unknown>): Promise<string[]> =>
  (
    await sql<{ id: string }>`select id from workspaces where suspended_at is not null`.execute(db)
  ).rows.map((row) => row.id);

describe('integration: 0148_workspace_suspension', () => {
  test(
    'leaves every workspace open, holds a suspension to its reason, and can be run again and taken back',
    async () => {
      const db = await emptyDatabase();
      try {
        await migrated(db, upTo(MIGRATION));
        const through = upTo(`${MIGRATION}.sql`);
        const old = await aWorkspace(db);
        const administrator = await aPerson(db);

        expect(await migrated(db, through)).toContain(MIGRATION);
        expect(await whole(db)).toEqual(WHOLE);
        expect(await suspended(db)).toEqual([]);

        expect(await refusal(suspend(db, old, null))).toContain('suspension_has_a_reason');
        expect(
          await refusal(
            sql`update workspaces set suspension_reason = 'why' where id = ${old}`.execute(db),
          ),
        ).toContain('suspension_has_a_reason');
        for (const reason of ['', ' padded', 'x'.repeat(201)])
          expect(await refusal(suspend(db, old, reason))).toContain('suspension_reason_bounded');
        expect(await refusal(suspend(db, old, 'ğ'.repeat(200), administrator))).toBe('taken');

        // The release before writes workspaces without naming the columns, and a new one of its is open.
        const meanwhile = await aWorkspace(db);
        await sql`update workspaces set name = 'renamed' where id = ${old}`.execute(db);
        expect(await suspended(db)).toEqual([old]);

        // A crash after the last statement: nothing recorded, and the next start runs the file from the top, over a build of
        // an index that was cut off.
        await sql`update pg_index set indisvalid = false
          where indexrelid = 'idx_workspaces_suspended_by'::regclass`.execute(db);
        await sql`delete from kysely_migration where name = ${MIGRATION}`.execute(db);
        expect(await migrated(db, through)).toEqual([MIGRATION]);
        expect(await whole(db)).toEqual(WHOLE);
        expect(await suspended(db)).toEqual([old]);

        // An administrator whose row goes leaves the suspension, without a name.
        await sql`delete from users where id = ${administrator}`.execute(db);
        expect(await suspended(db)).toEqual([old]);

        // Back as the runbook goes, which opens it, and forward again.
        await sql`alter table workspaces drop column suspended_at, drop column suspended_by,
          drop column suspension_reason, drop column suspension_lifted_at,
          drop column console_deletion_at, drop column console_deletion_by`.execute(db);
        await sql`delete from kysely_migration where name = ${MIGRATION}`.execute(db);
        expect(await migrated(db, through)).toEqual([MIGRATION]);
        expect(await whole(db)).toEqual(WHOLE);
        expect(await suspended(db)).toEqual([]);
        const { rows } = await sql<{ id: string }>`select id from workspaces`.execute(db);
        expect(rows.map((row) => row.id).sort()).toEqual([old, meanwhile].sort());
      } finally {
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );
});
