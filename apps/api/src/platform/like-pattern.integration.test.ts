/**
 * `givesTheIndexTrigrams` against what PostgreSQL makes of the same words (#2240): which letters are letters is the database's
 * locale to say, so it is asked in both a server is made with, `C` (`docker-compose.yml`) and `C.UTF-8`.
 *
 * The index is read over one message with no words in it. A pattern with a trigram finds nothing there; one with none is a scan
 * of the whole index, which gives that message back.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  createDatabase,
  databaseNameFromUrl,
  dropDatabases,
  DROP_HOOK_MS,
  integrationDatabase,
  onDatabase,
  scratchDatabaseName,
  sql,
  type DatabasePool,
} from '@purlay/db';
import { givesTheIndexTrigrams, literalPattern } from './like-pattern';

const source = process.env['DATABASE_URL'];
if (source === undefined || source === '') {
  throw new Error('DATABASE_URL is not set, so these tests would silently prove nothing.');
}

const LOCALES = ['C', 'C.UTF-8'] as const;
const BASE = `${databaseNameFromUrl(source)}_tg_${crypto.randomUUID().replaceAll('-', '').slice(0, 8)}`;

const created: string[] = [];
const databases = new Map<string, DatabasePool>();

beforeAll(async () => {
  const shared = integrationDatabase();
  const fold = await sql<{
    definition: string;
  }>`select pg_get_functiondef('purlay_fold(text)'::regprocedure) as definition`.execute(shared);
  const admin = createDatabase({
    connectionString: onDatabase(source, 'postgres'),
    poolSize: 1,
  });
  try {
    for (const [index, locale] of LOCALES.entries()) {
      const name = scratchDatabaseName(`${BASE}_${String(index)}`);
      await sql`create database ${sql.id(name)} template template0 encoding 'UTF8' locale_provider libc locale ${sql.lit(locale)}`.execute(
        admin,
      );
      created.push(name);
      const db = createDatabase({ connectionString: onDatabase(source, name), poolSize: 1 });
      databases.set(locale, db);
      await sql`create extension pg_trgm`.execute(db);
      await sql.raw(fold.rows[0]?.definition ?? '').execute(db);
      await sql`create table words (content text not null)`.execute(db);
      await sql`insert into words values ('')`.execute(db);
      await sql`create index on words using gin (purlay_fold(content) gin_trgm_ops)`.execute(db);
      await sql`set enable_seqscan = off`.execute(db);
    }
  } finally {
    await admin.destroy();
  }
}, DROP_HOOK_MS);

afterAll(async () => {
  for (const db of databases.values()) await db.destroy();
  await dropDatabases(created);
}, DROP_HOOK_MS);

interface PlanNode {
  readonly 'Node Type': string;
  readonly 'Actual Rows': number;
  readonly Plans?: readonly PlanNode[];
}

/** Whether PostgreSQL, in `locale`, takes any trigram from the pattern a search for `words` asks with. */
const indexHasTrigrams = async (locale: string, words: string): Promise<boolean> => {
  const db = databases.get(locale);
  if (db === undefined) throw new Error(`no database of the locale ${locale}`);
  const { rows } = await sql<{ 'QUERY PLAN': readonly { Plan: PlanNode }[] }>`
    explain (analyze, format json)
    select 1 from words where purlay_fold(content) like purlay_fold(${literalPattern(words)})`.execute(
    db,
  );
  const read = rows[0]?.['QUERY PLAN'][0]?.Plan.Plans?.[0];
  if (read?.['Node Type'] !== 'Bitmap Index Scan') throw new Error('the index was not read');
  return read['Actual Rows'] === 0;
};

describe('integration: which words the trigram index can look for', () => {
  test.each([
    'zzqx',
    'fatura',
    'çizelge',
    'İzmir',
    'IŞIK ılık',
    'ISI',
    'ıııı',
    'şu zzqx',
    'привет zzqx',
    'abc_',
    'v12',
    '123',
    'x\\yzt',
  ])('%s: trigrams in every locale', async (words) => {
    expect(givesTheIndexTrigrams(words)).toBe(true);
    for (const locale of LOCALES) expect(await indexHasTrigrams(locale, words)).toBe(true);
  });

  test.each(['!!!', '...', '%%%', '___', 'привет', '会議室', 'ğüş'])(
    '%s: none in C, so none to count on',
    async (words) => {
      expect(givesTheIndexTrigrams(words)).toBe(false);
      expect(await indexHasTrigrams('C', words)).toBe(false);
    },
  );

  // A letter beside a word's edge is a trigram with the edge, which a large part of all messages hold.
  test.each(['şığ', 'gör', 'çağ', 'a b c', 'v1.2'])(
    '%s: only a word’s edge, too common to count on',
    async (words) => {
      expect(givesTheIndexTrigrams(words)).toBe(false);
      expect(await indexHasTrigrams('C', words)).toBe(true);
    },
  );
});
