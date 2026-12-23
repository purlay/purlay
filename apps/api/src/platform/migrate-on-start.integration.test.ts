/**
 * Migrating on start as the function a node calls (#248, D-93), against a database that has never been migrated, which is the
 * case the feature exists for. The start of real processes is `system/migrate-on-start.integration.test.ts`.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createDatabase,
  databaseNameFromUrl,
  dropDatabases,
  migrationHistoryProblem,
  onDatabase,
  pendingMigrations,
  PRODUCT_MIGRATION_SETS,
  scratchDatabaseName,
  sql,
} from '@purlay/db';
import type { DatabasePool } from '@purlay/db';
import { migrateOnStart, requireCurrentSchema, untilMigrated } from './migrate-on-start';
import { aRecordingLogger } from '../testing/doubles';
import { everyMigration, migrateWith, recorded } from '../testing/scratch-migrations';

const source = process.env['DATABASE_URL'];
if (source === undefined || source === '') {
  throw new Error('DATABASE_URL is not set, so these tests would silently prove nothing.');
}

const urlFor = (name: string): string => onDatabase(source, name);

const BASE = `${databaseNameFromUrl(source)}_mig_${crypto.randomUUID().replaceAll('-', '').slice(0, 8)}`;
const admin = createDatabase({ connectionString: urlFor('postgres'), poolSize: 1 });
const created: string[] = [];
const freshDatabase = async (suffix: string): Promise<{ name: string; db: DatabasePool }> => {
  const name = scratchDatabaseName(`${BASE}_${suffix}`);
  await sql`create database ${sql.id(name)}`.execute(admin);
  created.push(name);
  return { name, db: createDatabase({ connectionString: urlFor(name), poolSize: 4 }) };
};

const failure = async (promise: Promise<unknown>): Promise<Error> => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof Error) return error;
    throw error;
  }
  throw new Error('expected the promise to reject');
};

afterAll(async () => {
  await dropDatabases(created);
  await admin.destroy();
}, 120_000);

describe('integration: migrating on start, the function', () => {
  test('a deferred reader refuses pending or unrecognized history before any work', async () => {
    const { name, db } = await freshDatabase('worker-fence');
    try {
      expect((await failure(requireCurrentSchema(db, []))).message).toContain(
        'migrations not applied',
      );
      await migrateWith(urlFor(name), []);
      await requireCurrentSchema(db, []);
      await sql`insert into kysely_migration (name, timestamp, checksum)
        values ('9999_unrecognized_worker_schema', '2099-01-01T00:00:00.000Z', ${'0'.repeat(64)})`.execute(
        db,
      );
      expect((await failure(requireCurrentSchema(db, []))).message).toContain(
        'migration history mismatch',
      );
    } finally {
      await db.destroy();
    }
  }, 60_000);

  test('an empty database is migrated to the latest, and starting again changes nothing', async () => {
    const { name, db } = await freshDatabase('one');
    try {
      const files = await everyMigration();
      expect(await migrateOnStart({ connectionString: urlFor(name) })).toEqual(files);
      expect(await recorded(db)).toEqual(files);
      expect(await migrateOnStart({ connectionString: urlFor(name) })).toEqual([]);
    } finally {
      await db.destroy();
    }
  }, 60_000);

  test('with no module set the core alone is applied, and a module opened later brings its own', async () => {
    const { name, db } = await freshDatabase('core-alone');
    try {
      const files = await everyMigration();
      const core = files.filter((file) => !file.includes('/'));
      expect(
        await migrateOnStart({ connectionString: urlFor(name) }, undefined, { sets: [] }),
      ).toEqual(core);
      const tables = async (): Promise<string[]> =>
        (
          await sql<{ table_name: string }>`
            select table_name from information_schema.tables where table_schema = current_schema()`.execute(
            db,
          )
        ).rows.map((row) => row.table_name);
      expect(await tables()).not.toContain('message_attachments');
      // Nothing is pending for a process that runs no module, and one that runs chat sees chat's set waiting.
      await untilMigrated(db, aRecordingLogger().log, 20, []);
      expect(await pendingMigrations(db, undefined, PRODUCT_MIGRATION_SETS)).toEqual(
        files.filter((file) => file.includes('/')),
      );
      // Opened later, chat's set is applied on top, and starting with it off again tolerates its rows.
      expect(await migrateOnStart({ connectionString: urlFor(name) })).toEqual(
        files.filter((file) => file.includes('/')),
      );
      expect(await tables()).toContain('message_attachments');
      expect(
        await migrateOnStart({ connectionString: urlFor(name) }, undefined, { sets: [] }),
      ).toEqual([]);
      expect(await migrationHistoryProblem(db, undefined, undefined, [])).toBeUndefined();
    } finally {
      await db.destroy();
    }
  }, 60_000);

  test('a migration that fails stops the start, naming it and keeping the cause', async () => {
    const { name, db } = await freshDatabase('bad');
    const directory = mkdtempSync(join(tmpdir(), 'migrations-'));
    writeFileSync(join(directory, '0001_broken.sql'), 'this is not sql;');
    try {
      const failed = await failure(migrateOnStart({ connectionString: urlFor(name) }, directory));
      expect(failed.message).toContain('0001_broken');
      expect(failed.cause).toBeDefined();
    } finally {
      rmSync(directory, { recursive: true, force: true });
      await db.destroy();
    }
  }, 60_000);

  /**
   * The application's pool cancels a statement after 30 s (D-87), and the migrator is not
   * the application: an index built on a table of millions of rows is meant to take as long
   * as it takes, and a node whose migration is cancelled exits, restarts, and is cancelled
   * at the same point again. Migrating on start uses a connection of its own, made as
   * `bun run db:migrate` makes it, so the timeout is off. A migration that records what
   * its own session was given shows it without needing one that runs for thirty seconds.
   */
  test('the migration runs on a session with no statement timeout, as the CLI gives it', async () => {
    const { name, db } = await freshDatabase('timeout');
    const directory = mkdtempSync(join(tmpdir(), 'migrations-'));
    writeFileSync(
      join(directory, '0001_seen.sql'),
      "CREATE TABLE seen AS SELECT current_setting('statement_timeout') AS timeout,\n" +
        "current_setting('application_name') AS application;",
    );
    try {
      expect(await migrateOnStart({ connectionString: urlFor(name) }, directory)).toEqual([
        '0001_seen',
      ]);
      const { rows } = await sql<{ timeout: string; application: string }>`
        select timeout, application from seen`.execute(db);
      expect(rows).toEqual([{ timeout: '0', application: 'purlay-api' }]);
    } finally {
      rmSync(directory, { recursive: true, force: true });
      await db.destroy();
    }
  }, 60_000);

  test('the connection it opens is closed when it is done, whether or not it succeeded', async () => {
    const { name, db } = await freshDatabase('closed');
    const directory = mkdtempSync(join(tmpdir(), 'migrations-'));
    writeFileSync(join(directory, '0001_broken.sql'), 'this is not sql;');
    const sessions = async (): Promise<number> =>
      Number(
        (
          await sql<{ n: string }>`
            select count(*) as n from pg_stat_activity
            where datname = ${name} and pid <> pg_backend_pid()`.execute(admin)
        ).rows[0]?.n,
      );
    // A closed connection's server process leaves `pg_stat_activity` a moment after the client
    // hangs up, so the count is waited on to reach zero; a connection left open never does.
    const settled = async (): Promise<number> => {
      const deadline = Date.now() + 20_000;
      let open = await sessions();
      while (open > 0 && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 25));
        open = await sessions();
      }
      return open;
    };
    try {
      await failure(migrateOnStart({ connectionString: urlFor(name) }, directory));
      expect(await settled()).toBe(0);
      writeFileSync(join(directory, '0001_broken.sql'), 'CREATE TABLE fine (id int);');
      await migrateOnStart({ connectionString: urlFor(name) }, directory);
      expect(await settled()).toBe(0);
    } finally {
      rmSync(directory, { recursive: true, force: true });
      await db.destroy();
    }
  }, 60_000);
});
