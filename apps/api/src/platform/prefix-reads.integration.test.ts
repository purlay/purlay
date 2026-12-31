/**
 * What the start says of the database's collation (#2793) against what PostgreSQL does with it: in a database made each way, the
 * answer is whether the planner reads the beginning of a key from an ordinary index.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import {
  closeIntegrationDatabase,
  createDatabase,
  databaseNameFromUrl,
  dropDatabases,
  DROP_HOOK_MS,
  onDatabase,
  scratchDatabaseName,
  sql,
  type RawBuilder,
} from '@purlay/db';
import { comparesBytewise, warnWherePrefixReadsUseNoIndex } from './prefix-reads';

const source = process.env['DATABASE_URL'];
if (source === undefined || source === '') {
  throw new Error('DATABASE_URL is not set, so these tests would silently prove nothing.');
}

/** How a database may be made, and whether its prefix reads then use an index: null where the server's C library decides. */
const LOCALES: readonly {
  readonly made: string;
  readonly as: RawBuilder<unknown>;
  readonly indexed: boolean | null;
}[] = [
  { made: 'with the C locale', as: sql`locale_provider libc locale 'C'`, indexed: true },
  { made: 'with the POSIX locale', as: sql`locale_provider libc locale 'POSIX'`, indexed: true },
  {
    made: 'with the built-in C.UTF-8',
    as: sql`locale_provider builtin locale 'C.UTF-8'`,
    indexed: true,
  },
  // Byte-wise in what it sorts. glibc and macOS keep its name, which the planner does not take for C; musl, the library of
  // the Alpine images, answers `C` for it, and the database is made with that.
  {
    made: 'with the C.UTF-8 of the system',
    as: sql`locale_provider libc locale 'C.UTF-8'`,
    indexed: null,
  },
  {
    made: 'with en_US.UTF-8',
    as: sql`locale_provider libc locale 'en_US.UTF-8'`,
    indexed: false,
  },
  {
    made: 'with an ICU locale',
    as: sql`locale_provider icu icu_locale 'en-US' locale 'C'`,
    indexed: false,
  },
];

const BASE = `${databaseNameFromUrl(source)}_pr_${crypto.randomUUID().replaceAll('-', '').slice(0, 8)}`;
const created: string[] = [];
const admin = createDatabase({ connectionString: onDatabase(source, 'postgres'), poolSize: 1 });

afterAll(async () => {
  await admin.destroy();
  await dropDatabases(created);
  await closeIntegrationDatabase();
}, DROP_HOOK_MS);

describe('integration: reading by the beginning of a key, by how the database was made', () => {
  test.each(LOCALES.map((locale, index) => ({ ...locale, index })))(
    'made $made: the answer is what the planner does, and the start says the rest',
    async ({ as, indexed, index }) => {
      const name = scratchDatabaseName(`${BASE}_${String(index)}`);
      await sql`create database ${sql.id(name)} template template0 encoding 'UTF8' ${as}`.execute(
        admin,
      );
      created.push(name);
      const db = createDatabase({ connectionString: onDatabase(source, name), poolSize: 1 });
      try {
        await sql`create table keys (key text not null)`.execute(db);
        await sql`create index keys_key on keys (key)`.execute(db);
        await sql`set enable_seqscan = off`.execute(db);
        const { rows } = await sql<{ 'QUERY PLAN': string }>`
          explain select * from keys where key like 'a:%'`.execute(db);
        const planned = rows.some((row) => row['QUERY PLAN'].includes('Index Cond'));
        if (indexed !== null) expect(planned).toBe(indexed);

        expect(await comparesBytewise(db)).toBe(planned);
        const said: string[] = [];
        await warnWherePrefixReadsUseNoIndex(db, { warn: (message) => void said.push(message) });
        expect(said).toHaveLength(planned ? 0 : 1);
      } finally {
        await db.destroy();
      }
    },
  );
});
