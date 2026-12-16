/**
 * The waiting of a node that does not migrate (`untilMigrated`, D-93): it reads its settings only once every
 * migration of its sets is in, and says once why it waits. Apart from `migrate-on-start.integration.test.ts`, whose
 * real processes take minutes: a mutation of the wait ran that whole file, was stopped at the mutation runner's limit
 * and counted as caught, with no test seen failing (#1838). A wait that ends before it said why fails at once here,
 * not after the twenty seconds the line is waited for.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createDatabase,
  databaseNameFromUrl,
  dropDatabases,
  onDatabase,
  scratchDatabaseName,
  sql,
} from '@purlay/db';
import type { DatabasePool, MigrationSet } from '@purlay/db';
import { migrateOnStart, untilMigrated } from './migrate-on-start';
import { aRecordingLogger } from '../testing/doubles';
import { eventually } from '../testing/cluster-node';
import { migrateWith, WAITING } from '../testing/scratch-migrations';

const source = process.env['DATABASE_URL'];
if (source === undefined || source === '') {
  throw new Error('DATABASE_URL is not set, so these tests would silently prove nothing.');
}

const urlFor = (name: string): string => onDatabase(source, name);

const BASE = `${databaseNameFromUrl(source)}_um_${crypto.randomUUID().replaceAll('-', '').slice(0, 8)}`;
const admin = createDatabase({ connectionString: urlFor('postgres'), poolSize: 1 });
const created: string[] = [];
/** A database nothing has migrated, which is what a node that does not migrate waits on. */
const freshDatabase = async (suffix: string): Promise<{ name: string; db: DatabasePool }> => {
  const name = scratchDatabaseName(`${BASE}_${suffix}`);
  await sql`create database ${sql.id(name)}`.execute(admin);
  created.push(name);
  return { name, db: createDatabase({ connectionString: urlFor(name), poolSize: 4 }) };
};

afterAll(async () => {
  await dropDatabases(created);
  await admin.destroy();
}, 120_000);

/** A module set of its own, one table, for a test that needs a set that is not every product set. */
const aSetOf = (id: string, table: string): { set: MigrationSet; remove: () => void } => {
  const directory = mkdtempSync(join(tmpdir(), 'migration-set-'));
  writeFileSync(join(directory, '0001_table.sql'), `CREATE TABLE ${table} (id int);`);
  return {
    set: { id, directory },
    remove: (): void => {
      rmSync(directory, { recursive: true, force: true });
    },
  };
};

/** As long as a loaded runner may take to say why it waits. */
const WAITED_FOR_AT_MOST = 20_000;

describe('integration: waiting for the migrations', () => {
  test('waiting for the migrations ends once they are in, and says once why it waits', async () => {
    const { name, db } = await freshDatabase('until');
    const { log, lines } = aRecordingLogger();
    let done = false;
    const waiting = untilMigrated(db, log, 20).then(() => {
      done = true;
    });
    try {
      await eventually(
        'the wait to say why it waits',
        () => done || lines.some((line) => line['msg'] === WAITING),
        WAITED_FOR_AT_MOST,
      );
      expect(done).toBe(false);
      await migrateOnStart({ connectionString: urlFor(name) });
      await waiting;
      expect(done).toBe(true);
      const said = lines.filter(
        (line) => line['msg'] === 'waiting for the migrations before reading the settings',
      );
      expect(said).toHaveLength(1);
      expect(String(said[0]?.['reason'])).toContain('migrations not applied');
    } finally {
      await db.destroy();
    }
  }, 60_000);

  test('waiting for the migrations survives a database that does not answer, says so once, and ends when it does', async () => {
    const { name, db } = await freshDatabase('unreachable');
    await migrateOnStart({ connectionString: urlFor(name) });
    const { log, lines } = aRecordingLogger();
    let answering = false;
    const flaky = db.withPlugin({
      transformQuery: (args) => {
        if (!answering) throw new Error('connection refused');
        return args.node;
      },
      transformResult: (args) => Promise.resolve(args.result),
    });
    let done = false;
    const waiting = untilMigrated(flaky, log, 20).then(() => {
      done = true;
    });
    try {
      await eventually(
        'the wait to say why it waits',
        () => done || lines.some((line) => line['msg'] === WAITING),
        WAITED_FOR_AT_MOST,
      );
      expect(done).toBe(false);
      answering = true;
      await waiting;
      expect(done).toBe(true);
      const said = lines.filter(
        (line) => line['msg'] === 'waiting for the migrations before reading the settings',
      );
      expect(said).toHaveLength(1);
      expect(String(said[0]?.['reason'])).toBe('the database did not answer: connection refused');
    } finally {
      await db.destroy();
    }
  }, 60_000);

  test('waiting for the migrations is for the sets it is given: a database that has exactly those is waited on no longer', async () => {
    const { name, db } = await freshDatabase('until-partial');
    const extra = aSetOf('extra', 'extra_things');
    try {
      // The core and one set that is not the product's: neither the product's chat set nor its absence counts.
      await migrateWith(urlFor(name), [extra.set]);
      const { log, lines } = aRecordingLogger();
      const outcome = await Promise.race([
        untilMigrated(db, log, 20, [extra.set]).then(() => 'resolved' as const),
        Bun.sleep(10_000).then(() => 'still waiting' as const),
      ]);
      expect({ outcome, said: lines.filter((line) => line['msg'] === WAITING) }).toEqual({
        outcome: 'resolved',
        said: [],
      });
    } finally {
      extra.remove();
      await db.destroy();
    }
  }, 60_000);

  test('waiting for the migrations keeps waiting for a set of the list that is not applied, saying so once', async () => {
    const { name, db } = await freshDatabase('until-missing');
    const extra = aSetOf('extra', 'extra_things');
    try {
      await migrateWith(urlFor(name), []);
      const { log, lines } = aRecordingLogger();
      let done = false;
      const waiting = untilMigrated(db, log, 20, [extra.set]).then(() => {
        done = true;
      });
      await eventually(
        'the wait to say why it waits',
        () => done || lines.some((line) => line['msg'] === WAITING),
        WAITED_FOR_AT_MOST,
      );
      // Several polls have gone by once the line is written and its reason is read again.
      await Bun.sleep(100);
      expect(done).toBe(false);
      const said = lines.filter((line) => line['msg'] === WAITING);
      expect(said).toHaveLength(1);
      expect(String(said[0]?.['reason'])).toContain('extra/0001_table');
      await migrateWith(urlFor(name), [extra.set]);
      await waiting;
      expect(done).toBe(true);
    } finally {
      extra.remove();
      await db.destroy();
    }
  }, 60_000);

  test('waiting for the migrations judges the history of the sets it is given: one edited after it was applied is waited on', async () => {
    const { name, db } = await freshDatabase('until-edited');
    const extra = aSetOf('extra', 'extra_things');
    try {
      await migrateWith(urlFor(name), [extra.set]);
      const { rows } = await sql<{ checksum: string }>`
        select checksum from kysely_migration where name = 'extra/0001_table'`.execute(db);
      const checksum = rows[0]?.checksum ?? '';
      await sql`update kysely_migration set checksum = repeat('0', 64)
        where name = 'extra/0001_table'`.execute(db);
      const { log, lines } = aRecordingLogger();
      let done = false;
      const waiting = untilMigrated(db, log, 20, [extra.set]).then(() => {
        done = true;
      });
      await eventually(
        'the wait to say why it waits',
        () => done || lines.some((line) => line['msg'] === WAITING),
        WAITED_FOR_AT_MOST,
      );
      await Bun.sleep(100);
      expect(done).toBe(false);
      const said = lines.filter((line) => line['msg'] === WAITING);
      expect(said).toHaveLength(1);
      expect(String(said[0]?.['reason'])).toContain('extra/0001_table was edited');
      await sql`update kysely_migration set checksum = ${checksum}
        where name = 'extra/0001_table'`.execute(db);
      await waiting;
      expect(done).toBe(true);
    } finally {
      extra.remove();
      await db.destroy();
    }
  }, 60_000);
});
