/**
 * Issues become work items (D-364, design §7): a database that applied the retired issues set is renamed in place to the
 * projects module's `work_items`, losing no row and changing no word, whatever `MODULES` says; a fresh database ends in the
 * same shape; a database that never had issues and does not run projects has no `work_items`.
 *
 * "As the last release left it" is made by the issues set itself, kept as a fixture (`testing/retired-issues-set/`, exact
 * copies of the files the release shipped), recorded under the names the release recorded.
 */
import { join } from 'node:path';
import { afterAll, describe, expect, test } from 'bun:test';
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { migrateToLatest, setsNamedBy, type MigrationSet } from './migrator';
import { cloneDatabaseName, databaseNameFromUrl } from './scratch-databases';
import { closeIntegrationDatabase, dropDatabases, DROP_HOOK_MS } from './testing';

const RETIRED_ISSUES: MigrationSet = {
  id: 'issues',
  directory: join(import.meta.dir, 'testing/retired-issues-set'),
};
const SEEDED_ISSUES = 10_000;
/** Each test makes and migrates databases on a server other files also use. */
const MIGRATING_MS = 120_000;

const databases: string[] = [];

const open = (name: string): Kysely<unknown> => {
  const url = new URL(process.env['DATABASE_URL'] ?? '');
  url.pathname = `/${name}`;
  return new Kysely<unknown>({
    dialect: new PostgresDialect({
      pool: new pg.Pool({ connectionString: url.toString(), max: 1 }),
    }),
  });
};

const urlOf = (name: string): string => {
  const url = new URL(process.env['DATABASE_URL'] ?? '');
  url.pathname = `/${name}`;
  return url.toString();
};

const scratch = async (): Promise<Kysely<unknown>> => {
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

/** The name of the last database `scratch` made, for a command that opens it by its address. */
const lastScratch = (): string => databases[databases.length - 1] ?? '';

const migrated = async (
  db: Kysely<unknown>,
  modules: readonly MigrationSet[],
): Promise<readonly string[]> => {
  const dormant: string[] = [];
  const { error } = await migrateToLatest(db, undefined, {
    modules,
    onDormant: (names) => dormant.push(...names),
  });
  expect(error).toBeUndefined();
  return dormant;
};

/**
 * Three people (one of them erased, as the core erases: no assignment left, the account anonymised) and ten thousand issues
 * made in SQL: titles cycling Turkish dotted and dotless letters, an emoji and a title of the longest length; bodies empty
 * and of the longest length; a third assigned, a tenth done, a fifth made by the erased account.
 */
const seedIssues = async (db: Kysely<unknown>): Promise<void> => {
  await sql`
    insert into users (id, email, username, display_name) values
      ('00000000-0000-7000-8000-00000000a001', 'ayse@example.test', 'ayse', 'Ayşe Yılmaz'),
      ('00000000-0000-7000-8000-00000000a002', 'ilker@example.test', 'ilker', 'İlker Öztürk'),
      ('00000000-0000-7000-8000-00000000a003', 'gone@example.test', 'gone', 'Gone')`.execute(db);
  await sql`update users set deleted_at = '2026-11-01T00:00:00Z', email = 'deleted-a003@deleted.invalid', username = 'deleted-a003',
              display_name = 'Deleted user' where id = '00000000-0000-7000-8000-00000000a003'`.execute(
    db,
  );
  await sql`insert into workspaces (id, name, slug) values
      ('00000000-0000-7000-8000-00000000b001', 'Acme', 'acme')`.execute(db);
  await sql`
    insert into issues (id, workspace_id, title, body, status, assignee_id, created_by, created_at, updated_at)
    select uuidv7(),
           '00000000-0000-7000-8000-00000000b001',
           case n % 5 when 0 then 'İş planı ' || n when 1 then 'ışık ' || n when 2 then 'Iğdır ' || n
                      when 3 then '🚀 yayın ' || n else repeat('ş', 200) end,
           case when n % 7 = 0 then repeat('Ğ', 10000) when n % 2 = 0 then '' else 'Ayrıntı ' || n end,
           case when n % 10 = 0 then 'done' else 'open' end::issue_status,
           case when n % 3 = 0 then '00000000-0000-7000-8000-00000000a002'::uuid end,
           case when n % 5 = 4 then '00000000-0000-7000-8000-00000000a003'::uuid
                else '00000000-0000-7000-8000-00000000a001'::uuid end,
           timestamptz '2026-01-01T00:00:00Z' + n * interval '1 minute',
           timestamptz '2026-01-01T00:00:00Z' + n * interval '2 minutes'
    from generate_series(1, ${SEEDED_ISSUES}) as n`.execute(db);
};

interface Digest {
  readonly rows: number;
  readonly digest: string;
}

/** Every word, state, person and time of every row, in one hash; `column` is `status` before the rename and `state` after. */
const digestOf = async (
  db: Kysely<unknown>,
  table: string,
  column: 'status' | 'state',
): Promise<Digest> => {
  const { rows } = await sql<{ rows: string; digest: string | null }>`
    select count(*)::text as rows,
           md5(string_agg(id::text || title || body || ${sql.ref(column)}::text
               || coalesce(assignee_id::text, '') || coalesce(created_by::text, '')
               || created_at::text || updated_at::text, '|' order by id)) as digest
    from ${sql.table(table)}`.execute(db);
  return { rows: Number(rows[0]?.rows), digest: rows[0]?.digest ?? '' };
};

const exists = async (db: Kysely<unknown>, table: string): Promise<boolean> => {
  const { rows } = await sql<{ present: boolean }>`
    select to_regclass(${table}) is not null as present`.execute(db);
  return rows[0]?.present === true;
};

/** The catalogue of `work_items`: columns, constraints, indexes and the state's labels, each ordered by name. */
const catalogueOf = async (db: Kysely<unknown>): Promise<readonly string[]> => {
  const { rows } = await sql<{ line: string }>`
    select line from (
      select 'column ' || column_name || ' ' || data_type || ' ' || udt_name || ' ' || is_nullable
             || ' ' || coalesce(column_default, '') as line
      from information_schema.columns where table_schema = current_schema() and table_name = 'work_items'
      union all
      select 'constraint ' || conname || ' ' || pg_get_constraintdef(oid)
      from pg_constraint where conrelid = 'work_items'::regclass
      union all
      select 'index ' || indexname || ' ' || indexdef from pg_indexes
      where schemaname = current_schema() and tablename = 'work_items'
      union all
      select 'label ' || enumlabel || ' ' || enumsortorder::text from pg_enum
      where enumtypid = 'work_item_state'::regtype
    ) catalogue order by line`.execute(db);
  return rows.map((row) => row.line);
};

afterAll(async () => {
  await dropDatabases(databases);
  await closeIntegrationDatabase();
}, DROP_HOOK_MS);

describe('integration: issues become work items', () => {
  /** A database as the last release left it: the core and the issues set applied, ten thousand issues in it. */
  const lastRelease = async (): Promise<Kysely<unknown>> => {
    const db = await scratch();
    await migrated(db, [...setsNamedBy('chat'), RETIRED_ISSUES]);
    await seedIssues(db);
    return db;
  };

  test(
    'every issue is a work item with the same words, state, people and times',
    async () => {
      const db = await lastRelease();
      try {
        const before = await digestOf(db, 'issues', 'status');
        expect(before.rows).toBe(SEEDED_ISSUES);
        const dormant = await migrated(db, setsNamedBy('chat,projects'));
        expect(dormant).toEqual(['issues/0001_issues', 'issues/0002_issues_search']);
        expect(await exists(db, 'issues')).toBe(false);
        expect(await digestOf(db, 'work_items', 'state')).toEqual(before);
      } finally {
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );

  test(
    'a database that ran issues and runs only chat still renames its table, the issues rows dormant',
    async () => {
      const db = await lastRelease();
      try {
        const before = await digestOf(db, 'issues', 'status');
        const dormant = await migrated(db, setsNamedBy('chat'));
        expect(dormant).toEqual(['issues/0001_issues', 'issues/0002_issues_search']);
        expect(await exists(db, 'work_items')).toBe(true);
        expect(await exists(db, 'issues')).toBe(false);
        expect(await digestOf(db, 'work_items', 'state')).toEqual(before);
        // Migrated again, nothing is pending and nothing changes.
        expect(await migrated(db, setsNamedBy('chat'))).toEqual(dormant);
        expect(await digestOf(db, 'work_items', 'state')).toEqual(before);
      } finally {
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );

  test(
    '`db:migrate` with MODULES=chat says which rows of the history are dormant, and renames the table',
    async () => {
      const db = await lastRelease();
      try {
        const migrate = Bun.spawnSync(
          ['bun', '--no-env-file', 'run', join(import.meta.dir, 'cli/migrate.ts')],
          {
            env: {
              PATH: process.env['PATH'] ?? '',
              HOME: process.env['HOME'] ?? '',
              DATABASE_URL: urlOf(lastScratch()),
              MODULES: 'chat',
            },
          },
        );
        const said = migrate.stdout.toString();
        expect(migrate.exitCode).toBe(0);
        expect(said).toContain('dormant  issues/0001_issues');
        expect(said).toContain('dormant  issues/0002_issues_search');
        expect(said).toContain('applied  projects/0001_projects');
        expect(await exists(db, 'work_items')).toBe(true);
      } finally {
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );

  test(
    'a fresh database ends in the same shape as an upgraded one',
    async () => {
      const upgraded = await lastRelease();
      const fresh = await scratch();
      try {
        await migrated(upgraded, setsNamedBy('chat,projects'));
        expect(await migrated(fresh, setsNamedBy('chat,projects'))).toEqual([]);
        const shape = await catalogueOf(upgraded);
        expect(shape.length).toBeGreaterThan(10);
        expect(await catalogueOf(fresh)).toEqual(shape);
      } finally {
        await upgraded.destroy();
        await fresh.destroy();
      }
    },
    MIGRATING_MS,
  );

  test(
    'a fresh database that runs only chat and never had issues has no work items',
    async () => {
      const db = await scratch();
      try {
        await migrated(db, setsNamedBy('chat'));
        expect(await exists(db, 'work_items')).toBe(false);
      } finally {
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );
});
