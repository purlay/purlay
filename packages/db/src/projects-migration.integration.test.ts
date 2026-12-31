/**
 * Issues become work items (D-364, design §7): a database that applied the retired issues set is renamed in place to the
 * projects module's `work_items`, losing no row and changing no word, whatever `MODULES` says; a fresh database ends in the
 * same shape; a database that never had issues and does not run projects has no `work_items`.
 *
 * "As the last release left it" is made by the issues set itself, kept as a fixture (`testing/retired-issues-set/`, exact
 * copies of the files the release shipped), recorded under the names the release recorded.
 */
import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, test } from 'bun:test';
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';
import { migrateToLatest, setsNamedBy, type MigrationSet } from './migrator';
import { cloneDatabaseName, databaseNameFromUrl } from './scratch-databases';
import { splitStatements } from './statements';
import { closeIntegrationDatabase, dropDatabases, DROP_HOOK_MS } from './testing';

const RETIRED_ISSUES: MigrationSet = {
  id: 'issues',
  directory: join(import.meta.dir, 'testing/retired-issues-set'),
};
/** A workspace's worth of issues, for the test that reads every one back after the upgrade. */
const SEEDED_ISSUES = 10_000;
/** Every mix of title, body, assignee and state the seed makes, once (5 × 7 × 3 × 2): for a test that is not about volume. */
const EVERY_MIX_OF_ISSUES = 210;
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

/** A database of its own: empty, or a copy of `template`, which nothing may be connected to. */
const scratch = async (template = 'template1'): Promise<Kysely<unknown>> => {
  const name = cloneDatabaseName(
    databaseNameFromUrl(process.env['DATABASE_URL'] ?? ''),
    crypto.randomUUID().replaceAll('-', '').slice(0, 12),
  );
  const admin = open('postgres');
  try {
    await sql`create database ${sql.id(name)} template ${sql.id(template)}`.execute(admin);
  } finally {
    await admin.destroy();
  }
  databases.push(name);
  return open(name);
};

/** The name of the last database `scratch` made, for a command that opens it by its address. */
const lastScratch = (): string => databases[databases.length - 1] ?? '';

/** Copies of a database that is made once, by the first test that asks, and closed so that it can be copied. */
const copiesOf = (make: () => Promise<Kysely<unknown>>): (() => Promise<Kysely<unknown>>) => {
  let made: Promise<string> | undefined;
  const makeOnce = async (): Promise<string> => {
    const db = await make();
    const name = lastScratch();
    await db.destroy();
    return name;
  };
  return async () => await scratch(await (made ??= makeOnce()));
};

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
 * The core and chat, migrated once for the file: what every database here has before the projects set. No projects migration
 * is in it, so each test still runs the ones it is about, by the migrator, on its own data. The tests of a database that
 * starts from nothing use `scratch`.
 */
const withChat = copiesOf(async () => {
  const db = await scratch();
  await migrated(db, setsNamedBy('chat'));
  return db;
});

/**
 * Three people (one of them erased, as the core erases: no assignment left, the account anonymised) and as many issues as asked,
 * made in SQL: titles cycling Turkish dotted and dotless letters, an emoji and a title of the longest length; bodies empty
 * and of the longest length; a third assigned, a tenth done, a fifth made by the erased account.
 */
const seedIssues = async (db: Kysely<unknown>, count: number): Promise<void> => {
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
    from generate_series(1, ${count}) as n`.execute(db);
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

/** The work items that sit in no project. */
const outsideAnyProject = async (db: Kysely<unknown>): Promise<number> => {
  const { rows } = await sql<{ count: string }>`
    select count(*)::text as count from work_items where project_id is null`.execute(db);
  return Number(rows[0]?.count);
};

const exists = async (db: Kysely<unknown>, table: string): Promise<boolean> => {
  const { rows } = await sql<{ present: boolean }>`
    select to_regclass(${table}) is not null as present`.execute(db);
  return rows[0]?.present === true;
};

/** The module's tables: the work items, and the projects they may sit in with their types, statuses and templates. */
const MODULE_TABLES = [
  'work_items',
  'projects',
  'project_types',
  'project_statuses',
  'project_templates',
  'work_item_comments',
  'work_item_followers',
] as const;

/** The catalogue of the module's tables: columns, constraints, indexes and the state's labels, each ordered by name. */
const catalogueOf = async (db: Kysely<unknown>): Promise<readonly string[]> => {
  const tables = sql.join(MODULE_TABLES.map((table) => sql.lit(table)));
  const { rows } = await sql<{ line: string }>`
    select line from (
      select 'column ' || table_name || ' ' || column_name || ' ' || data_type || ' ' || udt_name || ' '
             || is_nullable || ' ' || coalesce(column_default, '') as line
      from information_schema.columns where table_schema = current_schema() and table_name in (${tables})
      union all
      select 'constraint ' || conrelid::regclass::text || ' ' || conname || ' ' || pg_get_constraintdef(oid)
      from pg_constraint where conrelid::regclass::text in (${tables})
      union all
      select 'index ' || tablename || ' ' || indexname || ' ' || indexdef from pg_indexes
      where schemaname = current_schema() and tablename in (${tables})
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
  /** A database as the last release left it: the core and the issues set applied, and that many issues in it. */
  const lastReleaseWith = async (issues: number): Promise<Kysely<unknown>> => {
    const db = await withChat();
    await migrated(db, [...setsNamedBy('chat'), RETIRED_ISSUES]);
    await seedIssues(db, issues);
    return db;
  };
  const lastRelease = copiesOf(async () => await lastReleaseWith(EVERY_MIX_OF_ISSUES));

  test(
    'every issue is a work item with the same words, state, people and times',
    async () => {
      const db = await lastReleaseWith(SEEDED_ISSUES);
      try {
        const before = await digestOf(db, 'issues', 'status');
        expect(before.rows).toBe(SEEDED_ISSUES);
        const dormant = await migrated(db, setsNamedBy('chat,projects'));
        expect(dormant).toEqual(['issues/0001_issues', 'issues/0002_issues_search']);
        expect(await exists(db, 'issues')).toBe(false);
        expect(await digestOf(db, 'work_items', 'state')).toEqual(before);
        expect(await outsideAnyProject(db)).toBe(SEEDED_ISSUES);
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
    'the issues’ two find indexes go with the upgrade (renamed by 0002, dropped by 0016); 0002 run again builds one an interrupted build left invalid',
    async () => {
      const db = await lastRelease();
      const fresh = await scratch();
      try {
        const oids = async (names: readonly string[]): Promise<readonly unknown[]> =>
          (
            await sql<{ oid: number; valid: boolean }>`
              select c.oid::int as oid, i.indisvalid as valid from pg_class c join pg_index i on i.indexrelid = c.oid
              where c.relname in (${sql.join(names.map((name) => sql.lit(name)))}) order by c.relname`.execute(
              db,
            )
          ).rows;
        const before = await oids(['idx_issues_search_body', 'idx_issues_search_title']);
        expect(before).toHaveLength(2);
        await migrated(db, setsNamedBy('chat,projects'));
        expect(await oids(['idx_issues_search_body', 'idx_issues_search_title'])).toEqual([]);
        // Renamed by `0002` without a build, then dropped by `0016`: nothing reads `purlay_fold` of a title or a body.
        expect(await oids(['idx_work_items_search_body', 'idx_work_items_search_title'])).toEqual(
          [],
        );
        // A build stopped part way leaves its index invalid under its name, here by a unique build over two equal rows.
        await migrated(fresh, setsNamedBy('chat,projects'));
        const shape = await catalogueOf(fresh);
        await sql`insert into workspaces (id, name, slug) values
          ('00000000-0000-7000-8000-00000000b001', 'Acme', 'acme')`.execute(fresh);
        await sql`insert into work_items (id, workspace_id, title) values
          (uuidv7(), '00000000-0000-7000-8000-00000000b001', 'Bir'),
          (uuidv7(), '00000000-0000-7000-8000-00000000b001', 'İki')`.execute(fresh);
        const failed = await sql`create unique index concurrently idx_work_items_search_title
          on work_items (workspace_id)`
          .execute(fresh)
          .then(
            () => 'built',
            (error: unknown) => (error as { code?: string }).code,
          );
        expect(failed).toBe('23505');
        // Run again from its top, as the migrator runs a file it has not recorded: statement by statement.
        const file = readFileSync(
          join(import.meta.dir, '../migrations/projects/0002_projects_search.sql'),
          'utf8',
        );
        for (const statement of splitStatements(file)) await sql.raw(statement).execute(fresh);
        const valid = await sql<{ valid: boolean }>`select indisvalid as valid from pg_index
          where indexrelid = 'idx_work_items_search_title'::regclass`.execute(fresh);
        expect(valid.rows).toEqual([{ valid: true }]);
        // And `0016` run again takes it away, back to the shape every database ends in.
        const drop = readFileSync(
          join(import.meta.dir, '../migrations/projects/0016_projects_search_drop_folded.sql'),
          'utf8',
        );
        for (const statement of splitStatements(drop)) await sql.raw(statement).execute(fresh);
        expect(await catalogueOf(fresh)).toEqual(shape);
      } finally {
        await db.destroy();
        await fresh.destroy();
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
        for (const table of MODULE_TABLES) {
          expect(shape.some((line) => line.startsWith(`column ${table} `))).toBe(true);
        }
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

describe("integration: an item's place in a project", () => {
  const WORKSPACE = '00000000-0000-7000-8000-00000000b001';
  const FIRST = '00000000-0000-7000-8000-00000000c001';
  const SECOND = '00000000-0000-7000-8000-00000000c002';

  /** Two projects of one workspace, each with a type and a container type, and an open and a done status. */
  const twoProjects = async (): Promise<Kysely<unknown>> => {
    const db = await withChat();
    await migrated(db, setsNamedBy('chat,projects'));
    await sql`insert into workspaces (id, name, slug) values (${WORKSPACE}, 'Acme', 'acme')`.execute(
      db,
    );
    for (const [project, digit] of [
      [FIRST, '1'],
      [SECOND, '2'],
    ] as const) {
      await sql`insert into projects (id, workspace_id, name, key)
          values (${project}, ${WORKSPACE}, ${`Proje ${digit}`}, ${`P${digit}`})`.execute(db);
      await sql`insert into project_types (id, workspace_id, project_id, name, position, glyph, contains) values
          (${`00000000-0000-7000-8000-00000000d${digit}01`}, ${WORKSPACE}, ${project}, 'Görev', 0, 'task', false),
          (${`00000000-0000-7000-8000-00000000d${digit}02`}, ${WORKSPACE}, ${project}, 'Aşama', 1, 'stage', true)`.execute(
        db,
      );
      await sql`insert into project_statuses (id, workspace_id, project_id, name, position, category) values
          (${`00000000-0000-7000-8000-00000000e${digit}01`}, ${WORKSPACE}, ${project}, 'Yapılacak', 0, 'open'),
          (${`00000000-0000-7000-8000-00000000e${digit}02`}, ${WORKSPACE}, ${project}, 'Bitti', 1, 'done')`.execute(
        db,
      );
    }
    return db;
  };

  /** The numbers items in a project are given here: one count for both projects, so never one twice in either. */
  let given = 0;
  /** Inserts an item of the first project's workspace; each part of its place may be left out. A child is at depth 2. */
  const anItem = (
    db: Kysely<unknown>,
    place: {
      readonly id?: string;
      readonly project?: string;
      readonly type?: string;
      readonly status?: string;
      readonly parent?: string;
    },
  ): Promise<unknown> =>
    sql`insert into work_items (id, workspace_id, title, project_id, type_id, status_id, parent_id, depth, parent_depth, number,
                                rank)
        values (${place.id ?? crypto.randomUUID()}, ${WORKSPACE}, 'İş', ${place.project ?? null},
                ${place.type ?? null}, ${place.status ?? null}, ${place.parent ?? null},
                ${place.parent === undefined ? 1 : 2}, ${place.parent === undefined ? null : 1},
                ${place.project === undefined ? null : (given += 1)}, ${place.project === undefined ? null : 'V'})`.execute(
      db,
    );

  /** The SQLSTATE a statement failed with, or `none`. */
  const refusal = async (attempt: Promise<unknown>): Promise<string> => {
    try {
      await attempt;
      return 'none';
    } catch (error) {
      return (error as { code?: string }).code ?? 'unknown';
    }
  };

  const CHECK_VIOLATION = '23514';
  const FOREIGN_KEY_VIOLATION = '23503';
  const UNIQUE_VIOLATION = '23505';

  test(
    'an item in a project has a type and a status, both of its own project, and a parent of its own project',
    async () => {
      const db = await twoProjects();
      try {
        expect(await refusal(anItem(db, { project: FIRST }))).toBe(CHECK_VIOLATION);
        expect(await refusal(anItem(db, { status: '00000000-0000-7000-8000-00000000e101' }))).toBe(
          CHECK_VIOLATION,
        );
        expect(
          await refusal(
            anItem(db, {
              project: FIRST,
              type: '00000000-0000-7000-8000-00000000d101',
              status: '00000000-0000-7000-8000-00000000e201',
            }),
          ),
        ).toBe(FOREIGN_KEY_VIOLATION);
        expect(
          await refusal(
            anItem(db, {
              project: FIRST,
              type: '00000000-0000-7000-8000-00000000d201',
              status: '00000000-0000-7000-8000-00000000e101',
            }),
          ),
        ).toBe(FOREIGN_KEY_VIOLATION);
        const stage = '00000000-0000-7000-8000-00000000f201';
        await anItem(db, {
          id: stage,
          project: SECOND,
          type: '00000000-0000-7000-8000-00000000d202',
          status: '00000000-0000-7000-8000-00000000e201',
        });
        expect(
          await refusal(
            anItem(db, {
              project: FIRST,
              type: '00000000-0000-7000-8000-00000000d101',
              status: '00000000-0000-7000-8000-00000000e101',
              parent: stage,
            }),
          ),
        ).toBe(FOREIGN_KEY_VIOLATION);
        expect(
          await refusal(
            anItem(db, {
              project: SECOND,
              type: '00000000-0000-7000-8000-00000000d201',
              status: '00000000-0000-7000-8000-00000000e201',
              parent: stage,
            }),
          ),
        ).toBe('none');
        expect(await refusal(anItem(db, {}))).toBe('none');
      } finally {
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );

  test(
    'a type has one of the item glyphs, the epic among them',
    async () => {
      const db = await twoProjects();
      try {
        expect(
          await refusal(
            sql`insert into project_types (id, workspace_id, project_id, name, position, glyph, contains)
                values (${crypto.randomUUID()}, ${WORKSPACE}, ${FIRST}, 'Epik', 2, 'epic', true)`.execute(
              db,
            ),
          ),
        ).toBe('none');
        expect(
          await refusal(
            sql`insert into project_types (id, workspace_id, project_id, name, position, glyph, contains)
                values (${crypto.randomUUID()}, ${WORKSPACE}, ${FIRST}, 'Saga', 3, 'saga', false)`.execute(
              db,
            ),
          ),
        ).toBe(CHECK_VIOLATION);
      } finally {
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );

  test(
    'deleting a project removes its items, its types and its statuses, and leaves the other project whole',
    async () => {
      const db = await twoProjects();
      try {
        const stage = '00000000-0000-7000-8000-00000000f101';
        await anItem(db, {
          id: stage,
          project: FIRST,
          type: '00000000-0000-7000-8000-00000000d102',
          status: '00000000-0000-7000-8000-00000000e101',
        });
        await anItem(db, {
          project: FIRST,
          type: '00000000-0000-7000-8000-00000000d101',
          status: '00000000-0000-7000-8000-00000000e102',
          parent: stage,
        });
        await anItem(db, {
          project: SECOND,
          type: '00000000-0000-7000-8000-00000000d201',
          status: '00000000-0000-7000-8000-00000000e201',
        });
        await anItem(db, {});
        await sql`delete from projects where id = ${FIRST}`.execute(db);
        const { rows } = await sql<{ place: string; count: string }>`
          select 'item ' || coalesce(project_id::text, 'none') as place, count(*)::text as count from work_items group by 1
          union all select 'type ' || project_id::text, count(*)::text from project_types group by 1
          union all select 'status ' || project_id::text, count(*)::text from project_statuses group by 1
          order by 1`.execute(db);
        expect(rows).toEqual([
          { place: 'item 00000000-0000-7000-8000-00000000c002', count: '1' },
          { place: 'item none', count: '1' },
          { place: 'status 00000000-0000-7000-8000-00000000c002', count: '2' },
          { place: 'type 00000000-0000-7000-8000-00000000c002', count: '2' },
        ]);
      } finally {
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );

  test(
    'two statuses or two types swap their positions in one transaction, and two at one position do not commit',
    async () => {
      const db = await twoProjects();
      try {
        for (const table of ['project_statuses', 'project_types'] as const) {
          const [first, second] =
            table === 'project_statuses'
              ? ['00000000-0000-7000-8000-00000000e101', '00000000-0000-7000-8000-00000000e102']
              : ['00000000-0000-7000-8000-00000000d101', '00000000-0000-7000-8000-00000000d102'];
          await db.transaction().execute(async (trx) => {
            await sql`update ${sql.table(table)} set position = 1 where id = ${first}`.execute(trx);
            await sql`update ${sql.table(table)} set position = 0 where id = ${second}`.execute(
              trx,
            );
          });
          const { rows } = await sql<{ id: string }>`
            select id from ${sql.table(table)} where project_id = ${FIRST} order by position`.execute(
            db,
          );
          expect(rows.map((row) => row.id)).toEqual([second, first]);
          expect(
            await refusal(
              db.transaction().execute(async (trx) => {
                await sql`update ${sql.table(table)} set position = 0 where id = ${first}`.execute(
                  trx,
                );
              }),
            ),
          ).toBe(UNIQUE_VIOLATION);
        }
      } finally {
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );
});

describe('integration: three levels, a start, an estimate and a finish (D-366)', () => {
  const WORKSPACE = '00000000-0000-7000-8000-00000000b001';
  const PROJECT = '00000000-0000-7000-8000-00000000c001';
  const STAGE_TYPE = '00000000-0000-7000-8000-00000000d102';
  const TASK_TYPE = '00000000-0000-7000-8000-00000000d101';
  const OPEN = '00000000-0000-7000-8000-00000000e101';
  const DONE = '00000000-0000-7000-8000-00000000e102';
  const STAGE = '00000000-0000-7000-8000-00000000f001';
  const CHILD = '00000000-0000-7000-8000-00000000f002';
  const LOOSE_DONE = '00000000-0000-7000-8000-00000000f003';
  /** Numbers for items made after the upgrade: the two made before it are 1 and 2. */
  let given = 2;

  /** The projects set as the first milestone left it: its files up to `0005`, under the set's own id. */
  const firstMilestone = (): MigrationSet => {
    const directory = mkdtempSync(join(tmpdir(), 'projects-0005-'));
    const source = join(import.meta.dir, '../migrations/projects');
    for (const file of readdirSync(source).filter((name) => /^000[1-5]_/.test(name)))
      copyFileSync(join(source, file), join(directory, file));
    made.push(directory);
    return { id: 'projects', directory };
  };
  const made: string[] = [];
  afterAll(() => {
    for (const directory of made.splice(0)) rmSync(directory, { recursive: true, force: true });
  });

  /** A database at `0005` with a stage holding a task, and a done item with no project edited after it was done. */
  const beforeDepth = async (): Promise<Kysely<unknown>> => {
    const db = await withChat();
    await migrated(db, [...setsNamedBy('chat'), firstMilestone()]);
    await sql`insert into workspaces (id, name, slug) values (${WORKSPACE}, 'Acme', 'acme')`.execute(
      db,
    );
    await sql`insert into projects (id, workspace_id, name) values (${PROJECT}, ${WORKSPACE}, 'Proje')`.execute(
      db,
    );
    await sql`insert into project_types (id, workspace_id, project_id, name, position, glyph, contains) values
        (${TASK_TYPE}, ${WORKSPACE}, ${PROJECT}, 'Görev', 0, 'task', false),
        (${STAGE_TYPE}, ${WORKSPACE}, ${PROJECT}, 'Aşama', 1, 'stage', true)`.execute(db);
    await sql`insert into project_statuses (id, workspace_id, project_id, name, position, category) values
        (${OPEN}, ${WORKSPACE}, ${PROJECT}, 'Yapılacak', 0, 'open'),
        (${DONE}, ${WORKSPACE}, ${PROJECT}, 'Bitti', 1, 'done')`.execute(db);
    await sql`insert into work_items (id, workspace_id, title, project_id, type_id, status_id, parent_id, state, updated_at)
        values (${STAGE}, ${WORKSPACE}, 'Onay Aşaması', ${PROJECT}, ${STAGE_TYPE}, ${OPEN}, null, 'open', now()),
               (${CHILD}, ${WORKSPACE}, 'İş 1', ${PROJECT}, ${TASK_TYPE}, ${OPEN}, ${STAGE}, 'open', now()),
               (${LOOSE_DONE}, ${WORKSPACE}, 'ışık testi', null, null, null, null, 'done',
                '2026-11-20T10:00:00Z')`.execute(db);
    return db;
  };

  const rows = async (
    db: Kysely<unknown>,
  ): Promise<
    readonly {
      id: string;
      depth: number;
      parent_depth: number | null;
      completed_at: string | null;
    }[]
  > =>
    (
      await sql<{
        id: string;
        depth: number;
        parent_depth: number | null;
        completed_at: string | null;
      }>`
        select id, depth, parent_depth, to_char(completed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI') as completed_at
        from work_items order by id`.execute(db)
    ).rows;

  const refusal = async (attempt: Promise<unknown>): Promise<string> => {
    try {
      await attempt;
      return 'none';
    } catch (error) {
      return (error as { code?: string }).code ?? 'unknown';
    }
  };

  test(
    'an upgraded database gives each item its depth, and a done item its finish from its last change',
    async () => {
      const db = await beforeDepth();
      try {
        await migrated(db, setsNamedBy('chat,projects'));
        expect(await rows(db)).toEqual([
          { id: STAGE, depth: 1, parent_depth: null, completed_at: null },
          { id: CHILD, depth: 2, parent_depth: 1, completed_at: null },
          { id: LOOSE_DONE, depth: 1, parent_depth: null, completed_at: '2026-11-20T10:00' },
        ]);
        // Run again, nothing is pending and nothing changes.
        await migrated(db, setsNamedBy('chat,projects'));
        expect((await rows(db)).map((row) => row.depth)).toEqual([1, 2, 1]);
      } finally {
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );

  test(
    'a child’s title is written between every statement of the upgrade, the backfill’s among them, and each write succeeds',
    async () => {
      const db = await beforeDepth();
      const writer = open(lastScratch());
      try {
        const said: string[] = [];
        for (const name of [
          '0006_projects_depth',
          '0007_projects_depth_indexes',
          '0008_projects_depth_key',
        ]) {
          const file = readFileSync(
            join(import.meta.dir, `../migrations/projects/${name}.sql`),
            'utf8',
          );
          for (const [index, statement] of splitStatements(file).entries()) {
            await sql.raw(statement).execute(db);
            said.push(
              await refusal(
                sql`update work_items set title = ${`İş 1 · ${name} ${String(index)}`} where id = ${CHILD}`.execute(
                  writer,
                ),
              ),
            );
          }
        }
        expect(said.length).toBeGreaterThan(10);
        expect(said.filter((outcome) => outcome !== 'none')).toEqual([]);
        expect((await rows(db)).find((row) => row.id === CHILD)).toMatchObject({
          depth: 2,
          parent_depth: 1,
        });
      } finally {
        await writer.destroy();
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );

  test(
    'no row is at depth four, and a child whose depth is not its parent’s plus one does not commit',
    async () => {
      const db = await beforeDepth();
      try {
        await migrated(db, setsNamedBy('chat,projects'));
        const grandchild = '00000000-0000-7000-8000-00000000f004';
        const insert = (
          id: string,
          parent: string,
          depth: number,
          parentDepth: number,
          executor: Kysely<unknown> = db,
        ): Promise<unknown> =>
          sql`insert into work_items (id, workspace_id, title, project_id, type_id, status_id, parent_id, depth, parent_depth,
                                      number, rank)
              values (${id}, ${WORKSPACE}, 'Alt iş', ${PROJECT}, ${TASK_TYPE}, ${OPEN}, ${parent}, ${depth}, ${parentDepth},
                      ${(given += 1)}, 'V')`.execute(executor);
        expect(await refusal(insert(grandchild, CHILD, 3, 2))).toBe('none');
        // Depth four: the range check, at once.
        expect(
          await refusal(insert('00000000-0000-7000-8000-00000000f005', grandchild, 4, 3)),
        ).toBe(CHECK_VIOLATION_CODE);
        // A depth and a parent's depth that agree with each other but not with the parent: the deferred key, at commit.
        expect(
          await refusal(
            db.transaction().execute(async (trx) => {
              await insert('00000000-0000-7000-8000-00000000f006', STAGE, 3, 2, trx);
            }),
          ),
        ).toBe(FOREIGN_KEY_VIOLATION_CODE);
        // A parent's depth that is not the child's less one: the check, at once.
        expect(await refusal(insert('00000000-0000-7000-8000-00000000f007', STAGE, 3, 1))).toBe(
          CHECK_VIOLATION_CODE,
        );
        // A root that says it has a depth of two.
        expect(
          await refusal(
            sql`insert into work_items (id, workspace_id, title, depth) values
                (${crypto.randomUUID()}, ${WORKSPACE}, 'Kök', 2)`.execute(db),
          ),
        ).toBe(CHECK_VIOLATION_CODE);
        // A whole branch moved in one transaction, its depths rewritten together: checked when whole, at the commit.
        const otherStage = '00000000-0000-7000-8000-00000000f008';
        await sql`insert into work_items (id, workspace_id, title, project_id, type_id, status_id, number, rank)
            values (${otherStage}, ${WORKSPACE}, 'Teslim', ${PROJECT}, ${STAGE_TYPE}, ${OPEN}, ${(given += 1)}, 'V')`.execute(
          db,
        );
        expect(
          await refusal(
            db.transaction().execute(async (trx) => {
              await sql`update work_items set parent_id = ${otherStage} where id = ${CHILD}`.execute(
                trx,
              );
            }),
          ),
        ).toBe('none');
        // A start after the due day, and an estimate past 999 hours.
        expect(
          await refusal(
            sql`update work_items set starts_on = '2026-12-10', due_on = '2026-12-01' where id = ${STAGE}`.execute(
              db,
            ),
          ),
        ).toBe(CHECK_VIOLATION_CODE);
        expect(
          await refusal(
            sql`update work_items set estimate_minutes = 59941 where id = ${STAGE}`.execute(db),
          ),
        ).toBe(CHECK_VIOLATION_CODE);
        expect(
          await refusal(
            sql`update work_items set estimate_minutes = 59940, remaining_minutes = 0 where id = ${STAGE}`.execute(
              db,
            ),
          ),
        ).toBe('none');
      } finally {
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );
});

describe('integration: who last changed an item (D-366, design §6.25)', () => {
  const WORKSPACE = '00000000-0000-7000-8000-00000000b101';
  const ITEM = '00000000-0000-7000-8000-00000000f101';
  const ADA = '00000000-0000-7000-8000-00000000a101';

  /** The projects set as Part A of the third milestone left it: its files up to `0009`, under the set's own id. */
  const atComments = (): MigrationSet => {
    const directory = mkdtempSync(join(tmpdir(), 'projects-0009-'));
    const source = join(import.meta.dir, '../migrations/projects');
    for (const file of readdirSync(source).filter((name) => /^000[1-9]_/.test(name)))
      copyFileSync(join(source, file), join(directory, file));
    made.push(directory);
    return { id: 'projects', directory };
  };
  const made: string[] = [];
  afterAll(() => {
    for (const directory of made.splice(0)) rmSync(directory, { recursive: true, force: true });
  });

  const beforeUpdatedBy = async (): Promise<Kysely<unknown>> => {
    const db = await withChat();
    await migrated(db, [...setsNamedBy('chat'), atComments()]);
    await sql`insert into workspaces (id, name, slug) values (${WORKSPACE}, 'Acme', 'acme')`.execute(
      db,
    );
    await sql`insert into users (id, email, username, display_name)
        values (${ADA}, 'ada@example.test', 'ada', 'Ada Şahin')`.execute(db);
    await sql`insert into work_items (id, workspace_id, title, created_by)
        values (${ITEM}, ${WORKSPACE}, 'Eski iş', ${ADA})`.execute(db);
    return db;
  };

  const updatedBy = async (db: Kysely<unknown>): Promise<string | null | undefined> =>
    (
      await sql<{
        updated_by: string | null;
      }>`select updated_by from work_items where id = ${ITEM}`.execute(db)
    ).rows[0]?.updated_by;

  test(
    'an upgraded item names nobody as its last changer rather than guess; the column names a person by key, kept as `created_by` is',
    async () => {
      const db = await beforeUpdatedBy();
      try {
        await migrated(db, setsNamedBy('chat,projects'));
        expect(await updatedBy(db)).toBeNull();
        // Run again, nothing is pending and nothing changes.
        await migrated(db, setsNamedBy('chat,projects'));
        await sql`update work_items set updated_by = ${ADA} where id = ${ITEM}`.execute(db);
        expect(await updatedBy(db)).toBe(ADA);
        // Somebody who never was is refused by the key.
        let refused = 'none';
        try {
          await sql`update work_items set updated_by = ${crypto.randomUUID()} where id = ${ITEM}`.execute(
            db,
          );
        } catch (error) {
          refused = (error as { code?: string }).code ?? 'unknown';
        }
        expect(refused).toBe(FOREIGN_KEY_VIOLATION_CODE);
        const index = await sql<{
          indexdef: string;
        }>`select indexdef from pg_indexes where indexname = 'idx_work_items_updated_by'`.execute(
          db,
        );
        expect(index.rows[0]?.indexdef).toContain('WHERE (updated_by IS NOT NULL)');
        // An account's row gone (never in the product, which anonymises it; a backstop) leaves the item, naming nobody.
        await sql`delete from users where id = ${ADA}`.execute(db);
        expect(await updatedBy(db)).toBeNull();
      } finally {
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );

  test(
    'an item’s title is written between every statement of the upgrade, and each write succeeds',
    async () => {
      const db = await beforeUpdatedBy();
      const writer = open(lastScratch());
      try {
        const file = readFileSync(
          join(import.meta.dir, '../migrations/projects/0010_projects_updated_by.sql'),
          'utf8',
        );
        const said: string[] = [];
        for (const [index, statement] of splitStatements(file).entries()) {
          await sql.raw(statement).execute(db);
          try {
            await sql`update work_items set title = ${`Eski iş · ${String(index)}`} where id = ${ITEM}`.execute(
              writer,
            );
            said.push('none');
          } catch (error) {
            said.push((error as { code?: string }).code ?? 'unknown');
          }
        }
        expect(said.length).toBeGreaterThan(3);
        expect(said.filter((outcome) => outcome !== 'none')).toEqual([]);
      } finally {
        await writer.destroy();
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );
});

describe('integration: keys, a project’s and an item’s (design §6.26)', () => {
  const WORKSPACE = '00000000-0000-7000-8000-00000000b201';
  const OTHER_WORKSPACE = '00000000-0000-7000-8000-00000000b202';
  const TASK_TYPE = '00000000-0000-7000-8000-00000000d201';
  const OPEN = '00000000-0000-7000-8000-00000000e201';
  const LOOSE = '00000000-0000-7000-8000-00000000f2ff';
  /**
   * Names that bring every rule of `projectKeyFrom` to the database (Turkish letters, one word, no Latin word, repeats), each with
   * the key it makes there (`packages/types/src/projects-keys.test.ts` holds the function to the same names) and, for a repeat,
   * the next free one. This package does not read the contract's, so the keys are written out.
   */
  const NAMES = [
    'İzmir şube açılışı',
    'izmir',
    'Iğdır',
    'ışık testi',
    'Öğrenci Üye Şenliği 2027',
    'X',
    '2026 bütçesi',
    '東京オフィス',
    '🚀 🚀',
    'Crème brûlée — Paris',
    'Straße',
    'Москва Ömer',
    'İzmir Şube Açılışı',
    'izmir',
    'Q4 planning',
  ];
  const projectId = (at: number): string =>
    `00000000-0000-7000-8000-${(0xc200 + at).toString(16).padStart(12, '0')}`;
  const itemId = (at: number): string =>
    `00000000-0000-7000-8000-${(0xf200 + at).toString(16).padStart(12, '0')}`;

  /** The projects set as the first round of the screens left it: its files up to `0010`, under the set's own id. */
  const atUpdatedBy = (): MigrationSet => {
    const directory = mkdtempSync(join(tmpdir(), 'projects-0010-'));
    const source = join(import.meta.dir, '../migrations/projects');
    for (const file of readdirSync(source).filter((name) => /^00(0[1-9]|10)_/.test(name)))
      copyFileSync(join(source, file), join(directory, file));
    made.push(directory);
    return { id: 'projects', directory };
  };
  const made: string[] = [];
  afterAll(() => {
    for (const directory of made.splice(0)) rmSync(directory, { recursive: true, force: true });
  });

  /**
   * A database at `0010`: every name a project of one workspace, made in that order; the first name once more in another; the
   * first project holding three items, made out of the order of their titles, and an item in no project.
   */
  const beforeKeys = async (): Promise<Kysely<unknown>> => {
    const db = await withChat();
    await migrated(db, [...setsNamedBy('chat'), atUpdatedBy()]);
    await sql`insert into workspaces (id, name, slug) values
        (${WORKSPACE}, 'Acme', 'acme'), (${OTHER_WORKSPACE}, 'Başka', 'baska')`.execute(db);
    for (const [at, name] of NAMES.entries())
      await sql`insert into projects (id, workspace_id, name) values (${projectId(at)}, ${WORKSPACE}, ${name})`.execute(
        db,
      );
    await sql`insert into projects (id, workspace_id, name)
        values (${projectId(NAMES.length)}, ${OTHER_WORKSPACE}, ${NAMES[0] ?? ''})`.execute(db);
    await sql`insert into project_types (id, workspace_id, project_id, name, position, glyph)
        values (${TASK_TYPE}, ${WORKSPACE}, ${projectId(0)}, 'Görev', 0, 'task')`.execute(db);
    await sql`insert into project_statuses (id, workspace_id, project_id, name, position, category)
        values (${OPEN}, ${WORKSPACE}, ${projectId(0)}, 'Yapılacak', 0, 'open')`.execute(db);
    for (const [at, title] of ['Üçüncü', 'Birinci', 'İkinci'].entries())
      await sql`insert into work_items (id, workspace_id, title, project_id, type_id, status_id)
          values (${itemId(at)}, ${WORKSPACE}, ${title}, ${projectId(0)}, ${TASK_TYPE}, ${OPEN})`.execute(
        db,
      );
    await sql`insert into work_items (id, workspace_id, title) values (${LOOSE}, ${WORKSPACE}, 'Serbest')`.execute(
      db,
    );
    return db;
  };

  const keys = async (db: Kysely<unknown>): Promise<readonly string[]> =>
    (
      await sql<{
        key: string;
      }>`select key from projects where workspace_id = ${WORKSPACE} order by id`.execute(db)
    ).rows.map((row) => row.key);

  const numbers = async (
    db: Kysely<unknown>,
  ): Promise<readonly { id: string; number: number | null }[]> =>
    (
      await sql<{
        id: string;
        number: number | null;
      }>`select id, number from work_items order by id`.execute(db)
    ).rows;

  const refusal = async (attempt: Promise<unknown>): Promise<string> => {
    try {
      await attempt;
      return 'none';
    } catch (error) {
      return (error as { code?: string }).code ?? 'unknown';
    }
  };

  test(
    'an upgraded project takes the key its name makes, the later of two alike the next free; items count up in the order they were made',
    async () => {
      const db = await beforeKeys();
      try {
        await migrated(db, setsNamedBy('chat,projects'));
        const expected = [
          'ISA',
          'IZM',
          'IGD',
          'IT',
          'OUS',
          'PRJ',
          'BUT',
          'PRJ2',
          'PRJ3',
          'CBP',
          'STR',
          'OME',
          'ISA2',
          'IZM2',
          'QP',
        ];
        expect(await keys(db)).toEqual(expected);
        // Another workspace's project holds the key this one's first does.
        const other = await sql<{
          key: string;
        }>`select key from projects where workspace_id = ${OTHER_WORKSPACE}`.execute(db);
        expect(other.rows.map((row) => row.key)).toEqual(['ISA']);
        expect(await numbers(db)).toEqual([
          { id: itemId(0), number: 1 },
          { id: itemId(1), number: 2 },
          { id: itemId(2), number: 3 },
          { id: LOOSE, number: null },
        ]);
        const counters = await sql<{
          last_item_number: number;
        }>`select last_item_number from projects where id in (${projectId(0)}, ${projectId(1)}) order by id`.execute(
          db,
        );
        expect(counters.rows.map((row) => row.last_item_number)).toEqual([3, 0]);
        // The function that made the keys is the migration's own, gone with it.
        const helper =
          await sql`select 1 from pg_proc where proname = 'purlay_project_key_from'`.execute(db);
        expect(helper.rows).toEqual([]);
        // Run again, nothing is pending and nothing changes.
        await migrated(db, setsNamedBy('chat,projects'));
        expect(await keys(db)).toEqual(expected);
      } finally {
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );

  test(
    'an item of a project has a number, one in its project; a project has a key, one in its workspace and of capitals and digits',
    async () => {
      const db = await beforeKeys();
      try {
        await migrated(db, setsNamedBy('chat,projects'));
        const insert = (
          number: number | null,
          project: string | null = projectId(0),
        ): Promise<unknown> =>
          sql`insert into work_items (id, workspace_id, title, project_id, type_id, status_id, number, rank)
              values (${crypto.randomUUID()}, ${WORKSPACE}, 'Yeni', ${project}, ${project === null ? null : TASK_TYPE},
                      ${project === null ? null : OPEN}, ${number}, ${project === null ? null : 'V'})`.execute(
            db,
          );
        expect(await refusal(insert(null))).toBe(CHECK_VIOLATION_CODE);
        expect(await refusal(insert(0))).toBe(CHECK_VIOLATION_CODE);
        expect(await refusal(insert(3))).toBe(UNIQUE_VIOLATION_CODE);
        expect(await refusal(insert(7, null))).toBe(CHECK_VIOLATION_CODE);
        expect(await refusal(insert(4))).toBe('none');
        const rename = (key: string): Promise<unknown> =>
          sql`update projects set key = ${key} where id = ${projectId(1)}`.execute(db);
        expect(await refusal(rename('ISA'))).toBe(UNIQUE_VIOLATION_CODE);
        expect(await refusal(rename('izm'))).toBe(CHECK_VIOLATION_CODE);
        expect(await refusal(rename('İZM'))).toBe(CHECK_VIOLATION_CODE);
        expect(await refusal(rename('A'))).toBe(CHECK_VIOLATION_CODE);
        expect(await refusal(rename('ABCDEFGHIJK'))).toBe(CHECK_VIOLATION_CODE);
        expect(await refusal(rename('IZMIR2026'))).toBe('none');
        expect(
          await refusal(
            sql`insert into projects (id, workspace_id, name) values (${crypto.randomUUID()}, ${WORKSPACE}, 'Anahtarsız')`.execute(
              db,
            ),
          ),
        ).toBe(NOT_NULL_VIOLATION_CODE);
      } finally {
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );

  test(
    'between every statement of the upgrade a title is written and an item is made as the service makes one, and each succeeds with a number of its own',
    async () => {
      const db = await beforeKeys();
      const writer = open(lastScratch());
      try {
        const file = readFileSync(
          join(import.meta.dir, '../migrations/projects/0011_projects_item_keys.sql'),
          'utf8',
        );
        const said: string[] = [];
        let made = 0;
        for (const [index, statement] of splitStatements(file).entries()) {
          await sql.raw(statement).execute(db);
          said.push(
            await refusal(
              sql`update work_items set title = ${`Birinci · ${String(index)}`} where id = ${itemId(1)}`.execute(
                writer,
              ),
            ),
          );
          const numbered = await sql`select 1 from information_schema.columns
              where table_name = 'work_items' and column_name = 'number'`.execute(writer);
          if (numbered.rows.length === 0) continue;
          // The service's make: the project's counter taken under its row, the item given the next.
          said.push(
            await refusal(
              sql`with given as (
                    update projects set last_item_number = last_item_number + 1 where id = ${projectId(0)}
                    returning last_item_number)
                  insert into work_items (id, workspace_id, title, project_id, type_id, status_id, number)
                  select ${crypto.randomUUID()}, ${WORKSPACE}, ${`Yeni ${String(index)}`}, ${projectId(0)}, ${TASK_TYPE},
                         ${OPEN}, last_item_number from given`.execute(writer),
            ),
          );
          made += 1;
        }
        expect(made).toBeGreaterThan(5);
        expect(said.filter((outcome) => outcome !== 'none')).toEqual([]);
        const inProject = (await numbers(db)).filter((row) => row.id !== LOOSE);
        expect(inProject).toHaveLength(3 + made);
        expect(new Set(inProject.map((row) => row.number)).size).toBe(3 + made);
        const counter = await sql<{
          last_item_number: number;
        }>`select last_item_number from projects where id = ${projectId(0)}`.execute(db);
        expect(counter.rows[0]?.last_item_number).toBe(3 + made);
      } finally {
        await writer.destroy();
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );
});

describe('integration: an item’s priority and comments counted, a status’s look (design §6.26)', () => {
  const WORKSPACE = '00000000-0000-7000-8000-00000000b301';
  const PROJECT = '00000000-0000-7000-8000-00000000c301';
  const TASK_TYPE = '00000000-0000-7000-8000-00000000d301';
  const TALKED = '00000000-0000-7000-8000-00000000f301';
  const QUIET = '00000000-0000-7000-8000-00000000f302';
  /** Three open statuses and two done ones, put in out of their order. */
  const STATUSES = [
    ['00000000-0000-7000-8000-00000000e301', 'Bitti', 3, 'done'],
    ['00000000-0000-7000-8000-00000000e302', 'Yapılacak', 0, 'open'],
    ['00000000-0000-7000-8000-00000000e303', 'İncelemede', 2, 'open'],
    ['00000000-0000-7000-8000-00000000e304', 'Sürüyor', 1, 'open'],
    ['00000000-0000-7000-8000-00000000e305', 'Gerekmiyor', 4, 'done'],
  ] as const;

  /** The projects set as keys left it: its files up to `0011`, under the set's own id. */
  const atKeys = (): MigrationSet => {
    const directory = mkdtempSync(join(tmpdir(), 'projects-0011-'));
    const source = join(import.meta.dir, '../migrations/projects');
    for (const file of readdirSync(source).filter((name) => /^00(0[1-9]|1[01])_/.test(name)))
      copyFileSync(join(source, file), join(directory, file));
    made.push(directory);
    return { id: 'projects', directory };
  };
  const made: string[] = [];
  afterAll(() => {
    for (const directory of made.splice(0)) rmSync(directory, { recursive: true, force: true });
  });

  /** A database at `0011`: a project with five statuses, an item with two comments and a finishing reason, one with none. */
  const beforeLooks = async (): Promise<Kysely<unknown>> => {
    const db = await withChat();
    await migrated(db, [...setsNamedBy('chat'), atKeys()]);
    await sql`insert into workspaces (id, name, slug) values (${WORKSPACE}, 'Acme', 'acme')`.execute(
      db,
    );
    await sql`insert into projects (id, workspace_id, name, key, last_item_number)
        values (${PROJECT}, ${WORKSPACE}, 'Proje', 'PRJ', 2)`.execute(db);
    await sql`insert into project_types (id, workspace_id, project_id, name, position, glyph)
        values (${TASK_TYPE}, ${WORKSPACE}, ${PROJECT}, 'Görev', 0, 'task')`.execute(db);
    for (const [id, name, position, category] of STATUSES)
      await sql`insert into project_statuses (id, workspace_id, project_id, name, position, category)
          values (${id}, ${WORKSPACE}, ${PROJECT}, ${name}, ${position}, ${category})`.execute(db);
    for (const [at, id] of [TALKED, QUIET].entries())
      await sql`insert into work_items (id, workspace_id, title, project_id, type_id, status_id, number)
          values (${id}, ${WORKSPACE}, 'İş', ${PROJECT}, ${TASK_TYPE}, ${STATUSES[1][0]}, ${at + 1})`.execute(
        db,
      );
    await sql`insert into work_item_comments (id, workspace_id, item_id, kind, body) values
        (${crypto.randomUUID()}, ${WORKSPACE}, ${TALKED}, 'comment', 'Bir'),
        (${crypto.randomUUID()}, ${WORKSPACE}, ${TALKED}, 'comment', 'İki'),
        (${crypto.randomUUID()}, ${WORKSPACE}, ${TALKED}, 'override_reason', 'Gerekçe')`.execute(
      db,
    );
    return db;
  };

  const refusal = async (attempt: Promise<unknown>): Promise<string> => {
    try {
      await attempt;
      return 'none';
    } catch (error) {
      return (error as { code?: string }).code ?? 'unknown';
    }
  };

  const items = async (
    db: Kysely<unknown>,
  ): Promise<readonly { id: string; priority: string; comment_count: number }[]> =>
    (
      await sql<{
        id: string;
        priority: string;
        comment_count: number;
      }>`select id, priority, comment_count from work_items order by id`.execute(db)
    ).rows;

  const looks = async (db: Kysely<unknown>): Promise<readonly (readonly string[])[]> =>
    (
      await sql<{
        name: string;
        tone: string;
        glyph: string;
      }>`select name, tone, glyph from project_statuses order by position`.execute(db)
    ).rows.map((row) => [row.name, row.tone, row.glyph]);

  test(
    'an upgraded item has no priority and counts the comments people wrote; each status takes the look its place gives',
    async () => {
      const db = await beforeLooks();
      try {
        await migrated(db, setsNamedBy('chat,projects'));
        expect(await items(db)).toEqual([
          { id: TALKED, priority: 'none', comment_count: 2 },
          { id: QUIET, priority: 'none', comment_count: 0 },
        ]);
        expect(await looks(db)).toEqual([
          ['Yapılacak', 'neutral', 'dashed'],
          ['Sürüyor', 'blue', 'half'],
          ['İncelemede', 'violet', 'three_quarters'],
          ['Bitti', 'green', 'check'],
          ['Gerekmiyor', 'green', 'check'],
        ]);
        // Run again, nothing is pending and nothing changes.
        await migrated(db, setsNamedBy('chat,projects'));
        expect((await items(db)).map((row) => row.comment_count)).toEqual([2, 0]);
        const update = (set: string): Promise<unknown> =>
          sql.raw(`update work_items set ${set} where id = '${QUIET}'`).execute(db);
        expect(await refusal(update(`priority = 'urgent'`))).toBe('none');
        expect(await refusal(update(`priority = 'critical'`))).toBe(INVALID_TEXT_CODE);
        expect(await refusal(update('comment_count = -1'))).toBe(CHECK_VIOLATION_CODE);
        const restyle = (set: string): Promise<unknown> =>
          sql.raw(`update project_statuses set ${set} where id = '${STATUSES[0][0]}'`).execute(db);
        expect(await refusal(restyle(`tone = 'amber', glyph = 'half'`))).toBe('none');
        // projects/0028: teal and pink are tones too, and nothing else is.
        expect(await refusal(restyle(`tone = 'teal'`))).toBe('none');
        expect(await refusal(restyle(`tone = 'pink'`))).toBe('none');
        expect(await refusal(restyle(`tone = 'orange'`))).toBe(CHECK_VIOLATION_CODE);
        expect(await refusal(restyle(`glyph = 'star'`))).toBe(CHECK_VIOLATION_CODE);
        // projects/0028: every status upgraded has no work-in-progress limit and a soft mode; a limit is 1 to 99.
        const limits = await sql<{
          wip_limit: number | null;
          wip_mode: string;
        }>`select wip_limit, wip_mode from project_statuses order by position`.execute(db);
        expect(limits.rows.map((row) => [row.wip_limit, row.wip_mode])).toEqual(
          STATUSES.map(() => [null, 'soft']),
        );
        expect(await refusal(restyle(`wip_limit = 1, wip_mode = 'hard'`))).toBe('none');
        expect(await refusal(restyle('wip_limit = 99'))).toBe('none');
        expect(await refusal(restyle('wip_limit = NULL'))).toBe('none');
        expect(await refusal(restyle('wip_limit = 0'))).toBe(CHECK_VIOLATION_CODE);
        expect(await refusal(restyle('wip_limit = 100'))).toBe(CHECK_VIOLATION_CODE);
        expect(await refusal(restyle(`wip_mode = 'strict'`))).toBe(CHECK_VIOLATION_CODE);
        expect(await refusal(restyle('wip_mode = NULL'))).not.toBe('none');
      } finally {
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );

  test(
    'an item’s title and a comment are written between every statement of the priority’s and the count’s upgrades, and each succeeds',
    async () => {
      const db = await beforeLooks();
      const writer = open(lastScratch());
      try {
        const said: string[] = [];
        for (const name of ['0012_projects_priority', '0013_projects_comment_count']) {
          const file = readFileSync(
            join(import.meta.dir, `../migrations/projects/${name}.sql`),
            'utf8',
          );
          for (const [index, statement] of splitStatements(file).entries()) {
            await sql.raw(statement).execute(db);
            said.push(
              await refusal(
                sql`update work_items set title = ${`İş · ${name} ${String(index)}`} where id = ${QUIET}`.execute(
                  writer,
                ),
              ),
            );
            said.push(
              await refusal(
                sql`insert into work_item_comments (id, workspace_id, item_id, body)
                    values (${crypto.randomUUID()}, ${WORKSPACE}, ${QUIET}, ${`Yorum ${String(index)}`})`.execute(
                  writer,
                ),
              ),
            );
          }
        }
        expect(said.length).toBeGreaterThan(6);
        expect(said.filter((outcome) => outcome !== 'none')).toEqual([]);
      } finally {
        await writer.destroy();
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );
});

describe('integration: manual order, a rank among siblings (design §6.28)', () => {
  const WORKSPACE = '00000000-0000-7000-8000-00000000b401';
  const PROJECT = '00000000-0000-7000-8000-00000000c401';
  const LONG_PROJECT = '00000000-0000-7000-8000-00000000c402';
  const STAGE_TYPE = '00000000-0000-7000-8000-00000000d401';
  const TASK_TYPE = '00000000-0000-7000-8000-00000000d402';
  const LONG_TASK_TYPE = '00000000-0000-7000-8000-00000000d403';
  const OPEN = '00000000-0000-7000-8000-00000000e401';
  const LONG_OPEN = '00000000-0000-7000-8000-00000000e402';
  /**
   * Two stages a template made within one millisecond, whose ids sort against the order they were numbered in; two tasks
   * under the first, a sub-task under one of them, and an item at the top that is no stage. Ids end in their row's letter.
   */
  const SECOND_STAGE = '00000000-0000-7000-8000-0000000004a1';
  const FIRST_STAGE = '00000000-0000-7000-8000-0000000004a2';
  const TASK_ONE = '00000000-0000-7000-8000-0000000004b1';
  const TASK_TWO = '00000000-0000-7000-8000-0000000004b2';
  const SUB_TASK = '00000000-0000-7000-8000-0000000004c1';
  const LOOSE = '00000000-0000-7000-8000-0000000004d1';
  const NO_PROJECT = '00000000-0000-7000-8000-0000000004e1';
  /** The long project's three hundred items at its top, in the order they were numbered. */
  const LONG_COUNT = 300;
  /**
   * `rankSpread(3)` and points of `rankSpread(300)`, as `packages/types/src/projects-rank.test.ts` holds them: the database and the
   * code give one set one list of keys.
   */
  const SPREAD_OF_THREE = ['FV', 'V', 'kV'];
  const SPREAD_OF_TWO = ['Kf', 'fK'];
  const SPREAD_OF_THREE_HUNDRED_AT = { 0: '0Cl', 1: '0PX', 149: 'Utc', 298: 'zaS', 299: 'znE' };

  /** The projects set as the find's cleanup left it: its files up to `0016`, under the set's own id. */
  const atSearch = (): MigrationSet => {
    const directory = mkdtempSync(join(tmpdir(), 'projects-0016-'));
    const source = join(import.meta.dir, '../migrations/projects');
    for (const file of readdirSync(source).filter((name) => /^00(0[1-9]|1[0-6])_/.test(name)))
      copyFileSync(join(source, file), join(directory, file));
    made.push(directory);
    return { id: 'projects', directory };
  };
  const made: string[] = [];
  afterAll(() => {
    for (const directory of made.splice(0)) rmSync(directory, { recursive: true, force: true });
  });

  const item = async (
    db: Kysely<unknown>,
    row: {
      id: string;
      project: string;
      type: string;
      status: string;
      number: number;
      parent?: string;
      depth?: number;
    },
  ): Promise<void> => {
    const depth = row.depth ?? 1;
    await sql`insert into work_items
        (id, workspace_id, title, project_id, type_id, status_id, number, parent_id, depth, parent_depth)
        values (${row.id}, ${WORKSPACE}, 'İş', ${row.project}, ${row.type}, ${row.status}, ${row.number},
                ${row.parent ?? null}, ${depth}, ${depth === 1 ? null : depth - 1})`.execute(db);
  };

  /** A database at `0016`: the project above, a long project of three hundred items, and an item in no project. */
  const beforeRank = async (): Promise<Kysely<unknown>> => {
    const db = await withChat();
    await migrated(db, [...setsNamedBy('chat'), atSearch()]);
    await sql`insert into workspaces (id, name, slug) values (${WORKSPACE}, 'Acme', 'acme')`.execute(
      db,
    );
    for (const [id, key] of [
      [PROJECT, 'PRJ'],
      [LONG_PROJECT, 'LNG'],
    ] as const)
      await sql`insert into projects (id, workspace_id, name, key, last_item_number)
          values (${id}, ${WORKSPACE}, 'Proje', ${key}, ${LONG_COUNT})`.execute(db);
    await sql`insert into project_types (id, workspace_id, project_id, name, position, glyph, contains) values
        (${STAGE_TYPE}, ${WORKSPACE}, ${PROJECT}, 'Aşama', 0, 'stage', true),
        (${TASK_TYPE}, ${WORKSPACE}, ${PROJECT}, 'Görev', 1, 'task', false),
        (${LONG_TASK_TYPE}, ${WORKSPACE}, ${LONG_PROJECT}, 'Görev', 0, 'task', false)`.execute(db);
    await sql`insert into project_statuses (id, workspace_id, project_id, name, position, category) values
        (${OPEN}, ${WORKSPACE}, ${PROJECT}, 'Yapılacak', 0, 'open'),
        (${LONG_OPEN}, ${WORKSPACE}, ${LONG_PROJECT}, 'Yapılacak', 0, 'open')`.execute(db);
    const inProject = { project: PROJECT, status: OPEN } as const;
    await item(db, { ...inProject, id: SECOND_STAGE, type: STAGE_TYPE, number: 2 });
    await item(db, { ...inProject, id: FIRST_STAGE, type: STAGE_TYPE, number: 1 });
    await item(db, { ...inProject, id: LOOSE, type: TASK_TYPE, number: 6 });
    await item(db, {
      ...inProject,
      id: TASK_TWO,
      type: TASK_TYPE,
      number: 4,
      parent: FIRST_STAGE,
      depth: 2,
    });
    await item(db, {
      ...inProject,
      id: TASK_ONE,
      type: TASK_TYPE,
      number: 3,
      parent: FIRST_STAGE,
      depth: 2,
    });
    await item(db, {
      ...inProject,
      id: SUB_TASK,
      type: TASK_TYPE,
      number: 5,
      parent: TASK_ONE,
      depth: 3,
    });
    await sql`insert into work_items (id, workspace_id, title) values (${NO_PROJECT}, ${WORKSPACE}, 'Serbest')`.execute(
      db,
    );
    await sql`insert into work_items (id, workspace_id, title, project_id, type_id, status_id, number)
        select uuidv7(), ${WORKSPACE}, 'Uzun ' || n, ${LONG_PROJECT}, ${LONG_TASK_TYPE}, ${LONG_OPEN}, n
          from generate_series(1, ${LONG_COUNT}) as n`.execute(db);
    return db;
  };

  const ranks = async (
    db: Kysely<unknown>,
    project: string | null,
  ): Promise<Map<string, string | null>> =>
    new Map(
      (
        await sql<{ id: string; rank: string | null }>`select id, rank from work_items
          where project_id is not distinct from ${project} order by number nulls first, id`.execute(
          db,
        )
      ).rows.map((row) => [row.id, row.rank]),
    );

  const refusal = async (attempt: Promise<unknown>): Promise<string> => {
    try {
      await attempt;
      return 'none';
    } catch (error) {
      return (error as { code?: string }).code ?? 'unknown';
    }
  };

  test(
    'each sibling set is ranked in the order it was numbered, evenly spaced as the code spreads it; an item in no project has none',
    async () => {
      const db = await beforeRank();
      try {
        await migrated(db, setsNamedBy('chat,projects'));
        const project = await ranks(db, PROJECT);
        // The stages by number, though their ids sort the other way, with the item that is no stage after them.
        expect([project.get(FIRST_STAGE), project.get(SECOND_STAGE), project.get(LOOSE)]).toEqual(
          SPREAD_OF_THREE,
        );
        expect([project.get(TASK_ONE), project.get(TASK_TWO)]).toEqual(SPREAD_OF_TWO);
        expect(project.get(SUB_TASK)).toBe('V');
        expect((await ranks(db, null)).get(NO_PROJECT)).toBeNull();
        const long = [...(await ranks(db, LONG_PROJECT)).values()];
        expect(long).toHaveLength(LONG_COUNT);
        for (const [at, key] of Object.entries(SPREAD_OF_THREE_HUNDRED_AT))
          expect(long[Number(at)]).toBe(key);
        expect(long.toSorted()).toEqual(long);
        expect(new Set(long).size).toBe(LONG_COUNT);

        // Run again, nothing is pending and nothing changes.
        const before = await ranks(db, LONG_PROJECT);
        const file = readFileSync(
          join(import.meta.dir, '../migrations/projects/0017_projects_item_rank.sql'),
          'utf8',
        );
        for (const statement of splitStatements(file)) await sql.raw(statement).execute(db);
        expect(await ranks(db, LONG_PROJECT)).toEqual(before);

        const update = (set: string, id = LOOSE): Promise<unknown> =>
          sql.raw(`update work_items set ${set} where id = '${id}'`).execute(db);
        expect(await refusal(update(`rank = 'Zz'`))).toBe('none');
        expect(await refusal(update('rank = null'))).toBe(CHECK_VIOLATION_CODE);
        expect(await refusal(update(`rank = 'a-b'`))).toBe(CHECK_VIOLATION_CODE);
        expect(await refusal(update(`rank = '${'V'.repeat(49)}'`))).toBe(CHECK_VIOLATION_CODE);
        expect(await refusal(update(`rank = 'V'`, NO_PROJECT))).toBe(CHECK_VIOLATION_CODE);
        // Byte order, whatever the database's own collation: every digit before every capital, every capital before every small.
        const order = await sql<{
          rank: string;
        }>`select rank from (values ('a'), ('Z'), ('0'), ('b0'))
          as keys(rank) order by rank collate "C"`.execute(db);
        expect(order.rows.map((row) => row.rank)).toEqual(['0', 'Z', 'a', 'b0']);
        const column = await sql<{ collation: string }>`select collation_name as collation
          from information_schema.columns where table_name = 'work_items' and column_name = 'rank'`.execute(
          db,
        );
        expect(column.rows).toEqual([{ collation: 'C' }]);
        const index = await sql<{ valid: boolean }>`select indisvalid as valid from pg_index
          where indexrelid = 'idx_work_items_sibling_rank'::regclass`.execute(db);
        expect(index.rows).toEqual([{ valid: true }]);
      } finally {
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );

  test(
    'an item is written and one is made, as the service makes it, between every statement of the rank’s upgrade, and each succeeds',
    async () => {
      const db = await beforeRank();
      const writer = open(lastScratch());
      try {
        const said: string[] = [];
        let number = LONG_COUNT;
        for (const name of ['0017_projects_item_rank', '0018_projects_item_rank_index']) {
          const file = readFileSync(
            join(import.meta.dir, `../migrations/projects/${name}.sql`),
            'utf8',
          );
          for (const [index, statement] of splitStatements(file).entries()) {
            await sql.raw(statement).execute(db);
            said.push(
              await refusal(
                sql`update work_items set title = ${`İş · ${name} ${String(index)}`} where id = ${TASK_ONE}`.execute(
                  writer,
                ),
              ),
            );
            number += 1;
            // The service ranks what it makes, once the column is there: after the largest key of the item's siblings.
            const hasRank = (
              await sql<{ found: boolean }>`select exists (select 1 from information_schema.columns
                where table_name = 'work_items' and column_name = 'rank') as found`.execute(writer)
            ).rows[0]?.found;
            said.push(
              await refusal(
                hasRank === true
                  ? sql`insert into work_items (id, workspace_id, title, project_id, type_id, status_id, number, rank)
                      values (uuidv7(), ${WORKSPACE}, 'Yeni', ${LONG_PROJECT}, ${LONG_TASK_TYPE}, ${LONG_OPEN}, ${number},
                              ${`zz${String(index % 10)}V`})`.execute(writer)
                  : sql`insert into work_items (id, workspace_id, title, project_id, type_id, status_id, number)
                      values (uuidv7(), ${WORKSPACE}, 'Yeni', ${LONG_PROJECT}, ${LONG_TASK_TYPE}, ${LONG_OPEN}, ${number})`.execute(
                      writer,
                    ),
              ),
            );
          }
        }
        expect(said.length).toBeGreaterThan(6);
        expect(said.filter((outcome) => outcome !== 'none')).toEqual([]);
        const left = await sql<{ count: string }>`select count(*) as count from work_items
          where project_id is not null and rank is null`.execute(db);
        expect(left.rows).toEqual([{ count: '0' }]);
      } finally {
        await writer.destroy();
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );
});

describe('integration: a recorded line keeps its item’s key alone (projects/0022, D-375, r5 F4 and PM 1)', () => {
  const WORKSPACE = '00000000-0000-7000-8000-00000000b801';
  const PROJECT = '00000000-0000-7000-8000-00000000c801';
  const ITEM = '00000000-0000-7000-8000-00000000d801';
  const SET_FIRST = '00000000-0000-7000-8000-00000000e801';
  const MOVED = '00000000-0000-7000-8000-00000000e802';
  const PROJECT_SET_FIRST = '00000000-0000-7000-8000-00000000e803';
  const HEALTH = '00000000-0000-7000-8000-00000000e804';
  const CLEARED = '00000000-0000-7000-8000-00000000e805';
  const made: string[] = [];
  afterAll(() => {
    for (const directory of made.splice(0)) rmSync(directory, { recursive: true, force: true });
  });

  /** The projects set as the item lines left it: its files up to `0021`, under the set's own id. */
  const atItemLines = (): MigrationSet => {
    const directory = mkdtempSync(join(tmpdir(), 'projects-0021-'));
    const source = join(import.meta.dir, '../migrations/projects');
    for (const file of readdirSync(source).filter((name) => /^00(0\d|1\d|2[01])_/.test(name)))
      copyFileSync(join(source, file), join(directory, file));
    made.push(directory);
    return { id: 'projects', directory };
  };

  const fileOf = (name: string): string =>
    readFileSync(join(import.meta.dir, '../migrations/projects', name), 'utf8');

  /** The header's way back, as written in the file: the statements indented under its "Undone by" paragraph. */
  const downOf = (text: string): string =>
    text
      .slice(text.indexOf('Undone by'))
      .split('\n')
      .filter((line) => /^-- {3}/.test(line))
      .map((line) => line.replace(/^-- {3}/, ''))
      .join('\n');

  const lines = async (
    db: Kysely<unknown>,
  ): Promise<readonly { id: string; kind: string; subject_number: number | null }[]> =>
    (
      await sql<{
        id: string;
        kind: string;
        subject_number: number | null;
      }>`select id, kind::text as kind, subject_number from project_events order by id`.execute(db)
    ).rows;

  const hasTitle = async (db: Kysely<unknown>): Promise<boolean> => {
    const { rows } = await sql<{ present: boolean }>`
      select exists (select 1 from information_schema.columns
                     where table_name = 'project_events' and column_name = 'subject_title') as present`.execute(
      db,
    );
    return rows[0]?.present === true;
  };

  test(
    'the titles go with their column, the first dates recorded as moves go, every other line stays; and the way back rehearses',
    async () => {
      const db = await withChat();
      try {
        await migrated(db, [...setsNamedBy('chat'), atItemLines()]);
        await sql`insert into workspaces (id, name, slug) values (${WORKSPACE}, 'Acme', 'acme-0022')`.execute(
          db,
        );
        await sql`insert into projects (id, workspace_id, name, key, last_item_number)
            values (${PROJECT}, ${WORKSPACE}, 'Proje', 'IZM', 8)`.execute(db);
        await sql`insert into project_events
            (id, workspace_id, project_id, occurred_at, kind, from_health, to_health, cause, cause_ref, from_date, to_date,
             subject_number, subject_title) values
            (${SET_FIRST}, ${WORKSPACE}, ${PROJECT}, now(), 'item_due_moved', null, null, null, ${ITEM}, null, '2026-12-10',
             8, 'Ayşe Yılmaz TCKN 12345678901'),
            (${MOVED}, ${WORKSPACE}, ${PROJECT}, now(), 'item_due_moved', null, null, null, ${ITEM}, '2026-12-10',
             '2026-12-20', 8, 'Ayşe Yılmaz TCKN 12345678901'),
            (${PROJECT_SET_FIRST}, ${WORKSPACE}, ${PROJECT}, now(), 'due_moved', null, null, null, null, null, '2026-12-31',
             null, null),
            (${HEALTH}, ${WORKSPACE}, ${PROJECT}, now(), 'health_changed', 'on_track', 'late', 'item_overdue', ${ITEM}, null,
             null, 8, 'Ayşe Yılmaz TCKN 12345678901'),
            (${CLEARED}, ${WORKSPACE}, ${PROJECT}, now(), 'stage_due_moved', null, null, null, ${ITEM}, '2026-12-20', null,
             8, 'Kurulum')`.execute(db);

        await migrated(db, setsNamedBy('chat,projects'));
        expect(await hasTitle(db)).toBe(false);
        // The move from none is gone; a move, a clearing and a health line stay, each with the item's number.
        expect(await lines(db)).toEqual([
          { id: MOVED, kind: 'item_due_moved', subject_number: 8 },
          { id: HEALTH, kind: 'health_changed', subject_number: 8 },
          { id: CLEARED, kind: 'stage_due_moved', subject_number: 8 },
        ]);
        const { rows } = await sql<{
          line: string;
        }>`select row_to_json(e)::text as line from project_events e`.execute(db);
        expect(rows.map((row) => row.line).join('\n')).not.toContain('Ayşe');
        // Run again, nothing is pending and nothing changes.
        await migrated(db, setsNamedBy('chat,projects'));
        expect(await lines(db)).toHaveLength(3);

        // The way back the header gives: the column returns, empty; the titles and the deleted lines are not restored.
        const file = fileOf('0022_projects_events_keep_key_only.sql');
        for (const statement of splitStatements(downOf(file))) await sql.raw(statement).execute(db);
        expect(await hasTitle(db)).toBe(true);
        const back = await sql<{ titled: string }>`
          select count(*)::text as titled from project_events where subject_title is not null`.execute(
          db,
        );
        expect(back.rows[0]?.titled).toBe('0');
        // And forward again.
        for (const statement of splitStatements(file)) await sql.raw(statement).execute(db);
        expect(await hasTitle(db)).toBe(false);
        expect(await lines(db)).toHaveLength(3);
      } finally {
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );
});

describe('integration: saved views and the views a project opens on (projects/0023, D-377)', () => {
  const WORKSPACE = '00000000-0000-7000-8000-00000000b901';
  const PROJECT = '00000000-0000-7000-8000-00000000c901';
  const OTHER_PROJECT = '00000000-0000-7000-8000-00000000c902';
  const AYSE = '00000000-0000-7000-8000-00000000a901';
  const SHARED = '00000000-0000-7000-8000-00000000e901';
  const MINE = '00000000-0000-7000-8000-00000000e902';
  const ELSEWHERE = '00000000-0000-7000-8000-00000000e903';
  const made: string[] = [];
  afterAll(() => {
    for (const directory of made.splice(0)) rmSync(directory, { recursive: true, force: true });
  });

  /** The projects set as the recorded week left it: its files up to `0022`, under the set's own id. */
  const atRecordedWeek = (): MigrationSet => {
    const directory = mkdtempSync(join(tmpdir(), 'projects-0022-'));
    const source = join(import.meta.dir, '../migrations/projects');
    for (const file of readdirSync(source).filter((name) => /^00(0\d|1\d|2[0-2])_/.test(name)))
      copyFileSync(join(source, file), join(directory, file));
    made.push(directory);
    return { id: 'projects', directory };
  };

  const fileText = (): string =>
    readFileSync(
      join(import.meta.dir, '../migrations/projects', '0023_projects_saved_views.sql'),
      'utf8',
    );

  /** The header's way back, as written in the file: the statements indented under its "Undone by" paragraph. */
  const downOf = (text: string): string =>
    text
      .slice(text.indexOf('Undone by'))
      .split('\n')
      .filter((line) => /^-- {3}/.test(line))
      .map((line) => line.replace(/^-- {3}/, ''))
      .join('\n');

  const refusal = async (attempt: Promise<unknown>): Promise<string> => {
    try {
      await attempt;
      return 'none';
    } catch (error) {
      return (error as { code?: string }).code ?? 'unknown';
    }
  };

  interface Defaults {
    readonly id: string;
    readonly default_kind: string | null;
    readonly default_view_id: string | null;
  }

  const projectRows = async (db: Kysely<unknown>): Promise<readonly Defaults[]> =>
    (
      await sql<Defaults>`select id, default_kind, default_view_id from projects order by id`.execute(
        db,
      )
    ).rows;

  const view = (
    db: Kysely<unknown>,
    id: string,
    project: string,
    owner: string | null,
    name: string,
    definition = '{"v":1}',
  ): Promise<unknown> =>
    sql`insert into project_saved_views
          (id, workspace_id, project_id, visibility, owner_id, created_by, name, name_key, kind, definition, position)
        values (${id}, ${WORKSPACE}, ${project}, ${owner === null ? 'shared' : 'personal'}, ${owner}, ${AYSE}, ${name},
                lower(${name}), 'list', ${definition}::jsonb, 0)`.execute(db);

  const tables = async (db: Kysely<unknown>): Promise<readonly string[]> =>
    (
      await sql<{ name: string }>`
        select table_name as name from information_schema.tables
         where table_schema = current_schema() and table_name in ('project_saved_views', 'project_view_prefs')
         order by 1`.execute(db)
    ).rows.map((row) => row.name);

  test(
    'projects keep every row with no default, a deleted view clears the defaults that named it, a default stays in its project; and the way back rehearses',
    async () => {
      const db = await withChat();
      try {
        await migrated(db, [...setsNamedBy('chat'), atRecordedWeek()]);
        await sql`insert into users (id, email, username, display_name)
            values (${AYSE}, 'ayse-0023@example.test', 'ayse0023', 'Ayşe Yılmaz')`.execute(db);
        await sql`insert into workspaces (id, name, slug) values (${WORKSPACE}, 'Acme', 'acme-0023')`.execute(
          db,
        );
        await sql`insert into projects (id, workspace_id, name, key) values
            (${PROJECT}, ${WORKSPACE}, 'İzmir', 'IZM'), (${OTHER_PROJECT}, ${WORKSPACE}, 'Iğdır', 'IGD')`.execute(
          db,
        );
        const before = await sql<{ line: string }>`
          select to_jsonb(p)::text as line from projects p order by id`.execute(db);

        await migrated(db, setsNamedBy('chat,projects'));
        // Every project as it was, with no default of its own: List.
        expect(await projectRows(db)).toEqual([
          { id: PROJECT, default_kind: null, default_view_id: null },
          { id: OTHER_PROJECT, default_kind: null, default_view_id: null },
        ]);
        const after = await sql<{ line: string }>`
          select (to_jsonb(p) - 'default_kind' - 'default_view_id')::text as line
            from projects p order by id`.execute(db);
        expect(after.rows.map((row) => JSON.parse(row.line) as unknown)).toEqual(
          before.rows.map((row) => JSON.parse(row.line) as unknown),
        );
        // The checks and the key were validated, not left NOT VALID.
        const unvalidated = await sql<{ name: string }>`
          select conname as name from pg_constraint
           where conrelid in ('projects'::regclass, 'project_saved_views'::regclass, 'project_view_prefs'::regclass)
             and not convalidated`.execute(db);
        expect(unvalidated.rows).toEqual([]);

        await view(db, SHARED, PROJECT, null, 'Bu hafta');
        await view(db, MINE, PROJECT, AYSE, 'Benim');
        await view(db, ELSEWHERE, OTHER_PROJECT, null, 'Başka');
        await sql`update projects set default_view_id = ${SHARED} where id = ${PROJECT}`.execute(
          db,
        );
        await sql`insert into project_view_prefs (workspace_id, project_id, user_id, default_view_id)
            values (${WORKSPACE}, ${PROJECT}, ${AYSE}, ${MINE})`.execute(db);
        // A default is a view of its own project, and one default at most, of a kind there is.
        expect(
          await refusal(
            sql`update projects set default_view_id = ${ELSEWHERE} where id = ${PROJECT}`.execute(
              db,
            ),
          ),
        ).toBe(FOREIGN_KEY_VIOLATION_CODE);
        expect(
          await refusal(
            sql`update projects set default_kind = 'board' where id = ${PROJECT}`.execute(db),
          ),
        ).toBe(CHECK_VIOLATION_CODE);
        expect(
          await refusal(
            sql`update projects set default_view_id = null, default_kind = 'gantt'
                 where id = ${PROJECT}`.execute(db),
          ),
        ).toBe(CHECK_VIOLATION_CODE);
        // A personal view has an owner and a shared one none; a name is unique in its part, by its key.
        expect(
          await refusal(
            sql`insert into project_saved_views
                  (id, workspace_id, project_id, visibility, owner_id, name, name_key, kind, definition, position)
                values (${crypto.randomUUID()}, ${WORKSPACE}, ${PROJECT}, 'personal', null, 'x', 'x', 'list', '{}', 0)`.execute(
              db,
            ),
          ),
        ).toBe(CHECK_VIOLATION_CODE);
        expect(await refusal(view(db, crypto.randomUUID(), PROJECT, null, 'Bu hafta'))).toBe(
          UNIQUE_VIOLATION_CODE,
        );
        expect(await refusal(view(db, crypto.randomUUID(), PROJECT, AYSE, 'Bu hafta'))).toBe(
          'none',
        );
        // A definition is an object, and the backstop holds its size.
        expect(await refusal(view(db, crypto.randomUUID(), PROJECT, AYSE, 'Dizi', '[]'))).toBe(
          CHECK_VIOLATION_CODE,
        );
        expect(
          await refusal(
            view(
              db,
              crypto.randomUUID(),
              PROJECT,
              AYSE,
              'Büyük',
              JSON.stringify({ v: 1, x: 'ş'.repeat(5000) }),
            ),
          ),
        ).toBe(CHECK_VIOLATION_CODE);

        // Deleting a view clears the project's default and a person's that named it, and nothing else.
        await sql`delete from project_saved_views where id = ${SHARED}`.execute(db);
        expect((await projectRows(db))[0]).toEqual({
          id: PROJECT,
          default_kind: null,
          default_view_id: null,
        });
        await sql`delete from project_saved_views where id = ${MINE}`.execute(db);
        const prefs = await sql<{ user_id: string; default_view_id: string | null }>`
          select user_id, default_view_id from project_view_prefs`.execute(db);
        expect(prefs.rows).toEqual([{ user_id: AYSE, default_view_id: null }]);
        // A project's delete takes its views and its defaults with it, its own default naming one of them.
        await sql`update projects set default_view_id = ${ELSEWHERE} where id = ${OTHER_PROJECT}`.execute(
          db,
        );
        await sql`delete from projects where id = ${OTHER_PROJECT}`.execute(db);
        const left = await sql<{
          id: string;
        }>`select id from project_saved_views where id = ${ELSEWHERE}`.execute(db);
        expect(left.rows).toEqual([]);

        // Run again, nothing is pending and nothing changes.
        await migrated(db, setsNamedBy('chat,projects'));
        expect(await tables(db)).toEqual(['project_saved_views', 'project_view_prefs']);

        // The way back the header gives: the tables and the columns go; projects keep every other column and row.
        for (const statement of splitStatements(downOf(fileText())))
          await sql.raw(statement).execute(db);
        expect(await tables(db)).toEqual([]);
        const columns = await sql<{ name: string }>`
          select column_name as name from information_schema.columns
           where table_name = 'projects' and column_name like 'default%'`.execute(db);
        expect(columns.rows).toEqual([]);
        const back = await sql<{ id: string }>`select id from projects order by id`.execute(db);
        expect(back.rows).toEqual([{ id: PROJECT }]);
        // And forward again, in a transaction as the migrator runs it.
        await db.transaction().execute(async (transaction) => {
          for (const statement of splitStatements(fileText()))
            await sql.raw(statement).execute(transaction);
        });
        expect(await tables(db)).toEqual(['project_saved_views', 'project_view_prefs']);
        expect(await projectRows(db)).toEqual([
          { id: PROJECT, default_kind: null, default_view_id: null },
        ]);
      } finally {
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );
});

describe('integration: links between items (projects/0024, plan G2)', () => {
  const WORKSPACE = '00000000-0000-7000-8000-00000000b241';
  const OTHER_WORKSPACE = '00000000-0000-7000-8000-00000000b242';
  const AYSE = '00000000-0000-7000-8000-00000000a241';
  const A = '00000000-0000-7000-8000-00000000d241';
  const B = '00000000-0000-7000-8000-00000000d242';
  const C = '00000000-0000-7000-8000-00000000d243';
  const D = '00000000-0000-7000-8000-00000000d244';
  const FOREIGN = '00000000-0000-7000-8000-00000000d245';
  const made: string[] = [];
  afterAll(() => {
    for (const directory of made.splice(0)) rmSync(directory, { recursive: true, force: true });
  });

  /** The projects set as the saved views left it: its files up to `0023`, under the set's own id. */
  const atSavedViews = (): MigrationSet => {
    const directory = mkdtempSync(join(tmpdir(), 'projects-0023-'));
    const source = join(import.meta.dir, '../migrations/projects');
    for (const file of readdirSync(source).filter((name) => /^00(0\d|1\d|2[0-3])_/.test(name)))
      copyFileSync(join(source, file), join(directory, file));
    made.push(directory);
    return { id: 'projects', directory };
  };

  const fileText = (): string =>
    readFileSync(
      join(import.meta.dir, '../migrations/projects', '0024_projects_links.sql'),
      'utf8',
    );

  /** The header's way back, as written in the file: the statements indented under its "Undone by" paragraph. */
  const downOf = (text: string): string =>
    text
      .slice(text.indexOf('Undone by'))
      .split('\n')
      .filter((line) => /^-- {3}/.test(line))
      .map((line) => line.replace(/^-- {3}/, ''))
      .join('\n');

  const refusal = async (attempt: Promise<unknown>): Promise<string> => {
    try {
      await attempt;
      return 'none';
    } catch (error) {
      return (error as { code?: string }).code ?? 'unknown';
    }
  };

  const link = (
    db: Kysely<unknown>,
    kind: 'blocks' | 'relates',
    source: string,
    target: string,
    workspace = WORKSPACE,
  ): Promise<unknown> =>
    sql`insert into work_item_links (id, workspace_id, kind, source_id, target_id, created_by)
        values (${crypto.randomUUID()}, ${workspace}, ${kind}::work_item_link_kind, ${source}, ${target}, ${AYSE})`.execute(
      db,
    );

  const links = async (db: Kysely<unknown>): Promise<readonly string[]> =>
    (
      await sql<{ line: string }>`
        select kind || ':' || right(source_id::text, 1) || '>' || right(target_id::text, 1) as line
          from work_item_links order by 1`.execute(db)
    ).rows.map((row) => row.line);

  const tables = async (db: Kysely<unknown>): Promise<readonly string[]> =>
    (
      await sql<{ name: string }>`
        select table_name as name from information_schema.tables
         where table_schema = current_schema() and table_name = 'work_item_links'`.execute(db)
    ).rows.map((row) => row.name);

  test(
    'the database refuses a link to itself, a second link of a pair either way, a related pair spelt backwards and a link across workspaces; a link goes with its item and its workspace; and the way back rehearses',
    async () => {
      const db = await withChat();
      try {
        await migrated(db, [...setsNamedBy('chat'), atSavedViews()]);
        await sql`insert into users (id, email, username, display_name)
            values (${AYSE}, 'ayse-0024@example.test', 'ayse0024', 'Ayşe Yılmaz')`.execute(db);
        await sql`insert into workspaces (id, name, slug) values
            (${WORKSPACE}, 'Acme', 'acme-0024'), (${OTHER_WORKSPACE}, 'Öteki', 'oteki-0024')`.execute(
          db,
        );
        await sql`insert into work_items (id, workspace_id, title) values
            (${A}, ${WORKSPACE}, 'Tedarikçi onayı'), (${B}, ${WORKSPACE}, 'Kurulum'),
            (${C}, ${WORKSPACE}, 'Eğitim'), (${D}, ${WORKSPACE}, 'İmza'),
            (${FOREIGN}, ${OTHER_WORKSPACE}, 'Başka')`.execute(db);
        const before = await sql<{ line: string }>`
          select to_jsonb(w)::text as line from work_items w order by id`.execute(db);

        await migrated(db, setsNamedBy('chat,projects'));
        // No item changed, but for how its body is written (projects/0025), which every item stored before is plain.
        const after = await sql<{ line: string }>`
          select (to_jsonb(w) - 'body_format' - ${TRASH_COLUMNS})::text as line from work_items w order by id`.execute(
          db,
        );
        expect(after.rows).toEqual(before.rows);
        const formats = await sql<{ format: string }>`
          select distinct body_format as format from work_items`.execute(db);
        expect(formats.rows).toEqual([{ format: 'plain' }]);

        expect(await refusal(link(db, 'blocks', A, B))).toBe('none');
        // Itself; the pair again, either way and of either kind.
        expect(await refusal(link(db, 'blocks', C, C))).toBe(CHECK_VIOLATION_CODE);
        expect(await refusal(link(db, 'blocks', A, B))).toBe(UNIQUE_VIOLATION_CODE);
        expect(await refusal(link(db, 'blocks', B, A))).toBe(UNIQUE_VIOLATION_CODE);
        expect(await refusal(link(db, 'relates', A, B))).toBe(UNIQUE_VIOLATION_CODE);
        // A related pair is stored the smaller id first.
        expect(await refusal(link(db, 'relates', D, C))).toBe(CHECK_VIOLATION_CODE);
        expect(await refusal(link(db, 'relates', C, D))).toBe('none');
        // An item of another workspace, named under either workspace, is never reached.
        expect(await refusal(link(db, 'blocks', A, FOREIGN))).toBe(FOREIGN_KEY_VIOLATION_CODE);
        expect(await refusal(link(db, 'blocks', A, FOREIGN, OTHER_WORKSPACE))).toBe(
          FOREIGN_KEY_VIOLATION_CODE,
        );
        expect(await refusal(link(db, 'blocks', B, C))).toBe('none');
        expect(await links(db)).toEqual(['blocks:1>2', 'blocks:2>3', 'relates:3>4']);

        // An item's delete takes its links, either end; the maker's delete leaves the link with nobody named.
        await sql`delete from work_items where id = ${B}`.execute(db);
        expect(await links(db)).toEqual(['relates:3>4']);
        await sql`delete from users where id = ${AYSE}`.execute(db);
        const makers = await sql<{ created_by: string | null }>`
          select created_by from work_item_links`.execute(db);
        expect(makers.rows).toEqual([{ created_by: null }]);
        // The workspace's delete, the purge's last step, takes the rest.
        await sql`delete from workspaces where id = ${WORKSPACE}`.execute(db);
        expect(await links(db)).toEqual([]);

        // Run again, nothing is pending and nothing changes.
        await migrated(db, setsNamedBy('chat,projects'));
        expect(await tables(db)).toEqual(['work_item_links']);

        // The way back the header gives: the table and its kind go, every item stays.
        await sql`insert into work_items (id, workspace_id, title) values (${A}, ${OTHER_WORKSPACE}, 'Yeniden')`.execute(
          db,
        );
        await sql`insert into work_item_links (id, workspace_id, kind, source_id, target_id)
            values (${crypto.randomUUID()}, ${OTHER_WORKSPACE}, 'blocks', ${A}, ${FOREIGN})`.execute(
          db,
        );
        for (const statement of splitStatements(downOf(fileText())))
          await sql.raw(statement).execute(db);
        expect(await tables(db)).toEqual([]);
        const kinds = await sql<{ name: string }>`
          select typname as name from pg_type where typname = 'work_item_link_kind'`.execute(db);
        expect(kinds.rows).toEqual([]);
        const items = await sql<{ id: string }>`select id from work_items order by id`.execute(db);
        expect(items.rows).toEqual([{ id: A }, { id: FOREIGN }]);
        // And forward again, in a transaction as the migrator runs it.
        await db.transaction().execute(async (transaction) => {
          for (const statement of splitStatements(fileText()))
            await sql.raw(statement).execute(transaction);
        });
        expect(await tables(db)).toEqual(['work_item_links']);
        const again = await sql<{ id: string }>`
          insert into work_item_links (id, workspace_id, kind, source_id, target_id)
          values (${crypto.randomUUID()}, ${OTHER_WORKSPACE}, 'blocks', ${A}, ${FOREIGN}) returning id`.execute(
          db,
        );
        expect(again.rows).toHaveLength(1);
      } finally {
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );
});

describe('integration: how an item’s body is written (projects/0025, D-384)', () => {
  test('every item is plain by default, the database holds the format to plain or markdown, and the way back drops it', async () => {
    const db = await withChat();
    try {
      await migrated(db, setsNamedBy('chat,projects'));
      await sql`insert into workspaces (id, name, slug) values
          ('0199155c-0025-7b7f-8c11-2a4d3f9e1b70', 'Acme', 'acme-0025')`.execute(db);
      await sql`insert into work_items (id, workspace_id, title, body) values
          ('0199155c-0025-7b7f-8c11-2a4d3f9e1b71', '0199155c-0025-7b7f-8c11-2a4d3f9e1b70', 'Eski', 'Call __init__')`.execute(
        db,
      );
      const stored = await sql<{ format: string }>`
        select body_format as format from work_items`.execute(db);
      expect(stored.rows).toEqual([{ format: 'plain' }]);
      const refused = await sql`update work_items set body_format = 'html'`.execute(db).then(
        () => 'none',
        (error: unknown) => (error as { code?: string }).code ?? 'unknown',
      );
      expect(refused).toBe(CHECK_VIOLATION_CODE);
      await sql`update work_items set body_format = 'markdown'`.execute(db);
      // The way back its header gives: the column goes, the words stay.
      await sql`alter table work_items drop column if exists body_format`.execute(db);
      const left = await sql<{ body: string }>`select body from work_items`.execute(db);
      expect(left.rows).toEqual([{ body: 'Call __init__' }]);
    } finally {
      await db.destroy();
    }
  });
});

describe('integration: a person’s own My work sections (projects/0026, D-386)', () => {
  const WORKSPACE = '00000000-0000-7000-8000-00000000b261';
  const OTHER_WORKSPACE = '00000000-0000-7000-8000-00000000b262';
  const AYSE = '00000000-0000-7000-8000-00000000a261';
  const BORA = '00000000-0000-7000-8000-00000000a262';
  const A = '00000000-0000-7000-8000-00000000d261';
  const B = '00000000-0000-7000-8000-00000000d262';
  const FOREIGN = '00000000-0000-7000-8000-00000000d263';
  const made: string[] = [];
  afterAll(() => {
    for (const directory of made.splice(0)) rmSync(directory, { recursive: true, force: true });
  });

  /** The projects set as the body format left it: its files up to `0025`, under the set's own id. */
  const atBodyFormat = (): MigrationSet => {
    const directory = mkdtempSync(join(tmpdir(), 'projects-0025-'));
    const source = join(import.meta.dir, '../migrations/projects');
    for (const file of readdirSync(source).filter((name) => /^00(0\d|1\d|2[0-5])_/.test(name)))
      copyFileSync(join(source, file), join(directory, file));
    made.push(directory);
    return { id: 'projects', directory };
  };

  const fileText = (): string =>
    readFileSync(
      join(import.meta.dir, '../migrations/projects', '0026_projects_my_work_placements.sql'),
      'utf8',
    );

  /** The header's way back, as written in the file: the statements indented under its "Undone by" paragraph. */
  const downOf = (text: string): string =>
    text
      .slice(text.indexOf('Undone by'))
      .split('\n')
      .filter((line) => /^-- {3}/.test(line))
      .map((line) => line.replace(/^-- {3}/, ''))
      .join('\n');

  const refusal = async (attempt: Promise<unknown>): Promise<string> => {
    try {
      await attempt;
      return 'none';
    } catch (error) {
      return (error as { code?: string }).code ?? 'unknown';
    }
  };

  const place = (
    db: Kysely<unknown>,
    user: string,
    item: string,
    section: string,
    rank = 'V',
    workspace = WORKSPACE,
  ): Promise<unknown> =>
    sql`insert into my_work_placements (workspace_id, user_id, work_item_id, section, rank)
        values (${workspace}, ${user}, ${item}, ${section}, ${rank})`.execute(db);

  const placements = async (db: Kysely<unknown>): Promise<readonly string[]> =>
    (
      await sql<{ line: string }>`
        select right(user_id::text, 1) || ':' || right(work_item_id::text, 1) || ':' || section as line
          from my_work_placements order by 1`.execute(db)
    ).rows.map((row) => row.line);

  const tables = async (db: Kysely<unknown>): Promise<readonly string[]> =>
    (
      await sql<{ name: string }>`
        select table_name as name from information_schema.tables
         where table_schema = current_schema() and table_name = 'my_work_placements'`.execute(db)
    ).rows.map((row) => row.name);

  test(
    'no item changes; the database holds a placement to the three sections, a rank key, one per person and item, and the item’s own workspace; it goes with its item, its person and its workspace; and the way back rehearses',
    async () => {
      const db = await withChat();
      try {
        await migrated(db, [...setsNamedBy('chat'), atBodyFormat()]);
        await sql`insert into users (id, email, username, display_name) values
            (${AYSE}, 'ayse-0026@example.test', 'ayse0026', 'Ayşe Yılmaz'),
            (${BORA}, 'bora-0026@example.test', 'bora0026', 'Bora Işık')`.execute(db);
        await sql`insert into workspaces (id, name, slug) values
            (${WORKSPACE}, 'Acme', 'acme-0026'), (${OTHER_WORKSPACE}, 'Öteki', 'oteki-0026')`.execute(
          db,
        );
        await sql`insert into work_items (id, workspace_id, title, assignee_id) values
            (${A}, ${WORKSPACE}, 'Tedarikçi onayı', ${AYSE}), (${B}, ${WORKSPACE}, 'İmza', ${BORA}),
            (${FOREIGN}, ${OTHER_WORKSPACE}, 'Başka', ${AYSE})`.execute(db);
        const before = await sql<{ line: string }>`
          select (to_jsonb(w) - ${TRASH_COLUMNS})::text as line from work_items w order by id`.execute(
          db,
        );

        await migrated(db, setsNamedBy('chat,projects'));
        const after = await sql<{ line: string }>`
          select (to_jsonb(w) - ${TRASH_COLUMNS})::text as line from work_items w order by id`.execute(
          db,
        );
        expect(after.rows).toEqual(before.rows);
        expect(await placements(db)).toEqual([]);

        expect(await refusal(place(db, AYSE, A, 'today'))).toBe('none');
        expect(await refusal(place(db, BORA, A, 'later'))).toBe('none');
        expect(await refusal(place(db, AYSE, B, 'next_week', 'V0x'))).toBe('none');
        // One placement per person and item; a section of the three; a key of the rank's shape.
        expect(await refusal(place(db, AYSE, A, 'later'))).toBe(UNIQUE_VIOLATION_CODE);
        expect(await refusal(place(db, BORA, B, 'recently_assigned'))).toBe(CHECK_VIOLATION_CODE);
        expect(await refusal(place(db, BORA, B, 'today', ''))).toBe(CHECK_VIOLATION_CODE);
        expect(await refusal(place(db, BORA, B, 'today', 'ş'))).toBe(CHECK_VIOLATION_CODE);
        expect(await refusal(place(db, BORA, B, 'today', 'V'.repeat(49)))).toBe(
          CHECK_VIOLATION_CODE,
        );
        // An item of another workspace is never placed under this one, nor this one's item under another.
        expect(await refusal(place(db, AYSE, FOREIGN, 'today'))).toBe(FOREIGN_KEY_VIOLATION_CODE);
        expect(await refusal(place(db, BORA, B, 'today', 'V', OTHER_WORKSPACE))).toBe(
          FOREIGN_KEY_VIOLATION_CODE,
        );
        expect(await placements(db)).toEqual(['1:1:today', '1:2:next_week', '2:1:later']);
        // Rank keys order byte by byte, as the items' own do.
        const collation = await sql<{ name: string | null }>`
          select collation_name as name from information_schema.columns
           where table_name = 'my_work_placements' and column_name = 'rank'`.execute(db);
        expect(collation.rows).toEqual([{ name: 'C' }]);
        const unvalidated = await sql<{ name: string }>`
          select conname as name from pg_constraint
           where conrelid = 'my_work_placements'::regclass and not convalidated`.execute(db);
        expect(unvalidated.rows).toEqual([]);

        // An item's delete takes its placements; a person's delete takes theirs.
        await sql`delete from work_items where id = ${B}`.execute(db);
        expect(await placements(db)).toEqual(['1:1:today', '2:1:later']);
        await sql`delete from users where id = ${BORA}`.execute(db);
        expect(await placements(db)).toEqual(['1:1:today']);
        // The workspace's delete, the purge's last step, takes the rest.
        await sql`delete from workspaces where id = ${WORKSPACE}`.execute(db);
        expect(await placements(db)).toEqual([]);

        // Run again, nothing is pending and nothing changes.
        await migrated(db, setsNamedBy('chat,projects'));
        expect(await tables(db)).toEqual(['my_work_placements']);

        // The way back the header gives: the table goes, every item stays.
        await place(db, AYSE, FOREIGN, 'later', 'V', OTHER_WORKSPACE);
        for (const statement of splitStatements(downOf(fileText())))
          await sql.raw(statement).execute(db);
        expect(await tables(db)).toEqual([]);
        const items = await sql<{ id: string }>`select id from work_items order by id`.execute(db);
        expect(items.rows).toEqual([{ id: FOREIGN }]);
        // And forward again, in a transaction as the migrator runs it.
        await db.transaction().execute(async (transaction) => {
          for (const statement of splitStatements(fileText()))
            await sql.raw(statement).execute(transaction);
        });
        expect(await tables(db)).toEqual(['my_work_placements']);
        expect(await refusal(place(db, AYSE, FOREIGN, 'later', 'V', OTHER_WORKSPACE))).toBe('none');
      } finally {
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );
});

describe('integration: a project’s labels and the labels an item wears (projects/0029)', () => {
  const WORKSPACE = '00000000-0000-7000-8000-00000000b291';
  const OTHER_WORKSPACE = '00000000-0000-7000-8000-00000000b292';
  const AYSE = '00000000-0000-7000-8000-00000000a291';
  const PROJECT = '00000000-0000-7000-8000-00000000c291';
  const SECOND_PROJECT = '00000000-0000-7000-8000-00000000c292';
  const FOREIGN_PROJECT = '00000000-0000-7000-8000-00000000c293';
  const A = '00000000-0000-7000-8000-00000000d291';
  const B = '00000000-0000-7000-8000-00000000d292';
  const C = '00000000-0000-7000-8000-00000000d293';
  const FOREIGN = '00000000-0000-7000-8000-00000000d294';
  const URGENT = '00000000-0000-7000-8000-00000000e291';
  const WAITING = '00000000-0000-7000-8000-00000000e292';
  const SECOND_URGENT = '00000000-0000-7000-8000-00000000e293';
  const FOREIGN_LABEL = '00000000-0000-7000-8000-00000000e294';
  const made: string[] = [];
  afterAll(() => {
    for (const directory of made.splice(0)) rmSync(directory, { recursive: true, force: true });
  });

  /** The projects set as the work-in-progress limits left it: its files up to `0028`, under the set's own id. */
  const atWipLimits = (): MigrationSet => {
    const directory = mkdtempSync(join(tmpdir(), 'projects-0028-'));
    const source = join(import.meta.dir, '../migrations/projects');
    for (const file of readdirSync(source).filter((name) => /^00(0\d|1\d|2[0-8])_/.test(name)))
      copyFileSync(join(source, file), join(directory, file));
    made.push(directory);
    return { id: 'projects', directory };
  };

  const fileText = (): string =>
    readFileSync(
      join(import.meta.dir, '../migrations/projects', '0029_projects_labels.sql'),
      'utf8',
    );

  /** The header's way back, as written in the file: the statements indented under its "Undone by" paragraph. */
  const downOf = (text: string): string =>
    text
      .slice(text.indexOf('Undone by'))
      .split('\n')
      .filter((line) => /^-- {3}/.test(line))
      .map((line) => line.replace(/^-- {3}/, ''))
      .join('\n');

  const refusal = async (attempt: Promise<unknown>): Promise<string> => {
    try {
      await attempt;
      return 'none';
    } catch (error) {
      return (error as { code?: string }).code ?? 'unknown';
    }
  };

  const label = (
    db: Kysely<unknown>,
    row: {
      id: string;
      project: string;
      name: string;
      key?: string;
      position: number;
      tone?: string;
      workspace?: string;
    },
  ): Promise<unknown> =>
    sql`insert into project_labels (id, workspace_id, project_id, name, name_key, tone, position, created_by)
        values (${row.id}, ${row.workspace ?? WORKSPACE}, ${row.project}, ${row.name},
                ${row.key ?? row.name.toLowerCase()}, ${row.tone ?? 'blue'}, ${row.position}, ${AYSE})`.execute(
      db,
    );

  const wear = (
    db: Kysely<unknown>,
    row: { item: string; label: string; position: number; project?: string; workspace?: string },
  ): Promise<unknown> =>
    sql`insert into work_item_labels (workspace_id, project_id, work_item_id, label_id, position)
        values (${row.workspace ?? WORKSPACE}, ${row.project ?? PROJECT}, ${row.item}, ${row.label},
                ${row.position})`.execute(db);

  const worn = async (db: Kysely<unknown>): Promise<readonly string[]> =>
    (
      await sql<{ line: string }>`
        select right(work_item_id::text, 1) || ':' || position || ':' || right(label_id::text, 1) as line
          from work_item_labels order by 1`.execute(db)
    ).rows.map((row) => row.line);

  const labels = async (db: Kysely<unknown>): Promise<readonly string[]> =>
    (
      await sql<{ line: string }>`
        select right(project_id::text, 1) || ':' || name as line from project_labels order by 1`.execute(
        db,
      )
    ).rows.map((row) => row.line);

  const tables = async (db: Kysely<unknown>): Promise<readonly string[]> =>
    (
      await sql<{ name: string }>`
        select table_name as name from information_schema.tables
         where table_schema = current_schema() and table_name in ('project_labels', 'work_item_labels')
         order by 1`.execute(db)
    ).rows.map((row) => row.name);

  const indexes = async (db: Kysely<unknown>): Promise<readonly string[]> =>
    (
      await sql<{ name: string }>`
        select indexname as name from pg_indexes
         where schemaname = current_schema()
           and (tablename in ('project_labels', 'work_item_labels') or indexname = 'uq_projects_workspace_project')
         order by 1`.execute(db)
    ).rows.map((row) => row.name);

  /** Two projects of the workspace and one of another, each with a type and a status; two items in the first, one in the second. */
  const seed = async (db: Kysely<unknown>): Promise<void> => {
    await sql`insert into users (id, email, username, display_name)
        values (${AYSE}, 'ayse-0029@example.test', 'ayse0029', 'Ayşe Yılmaz')`.execute(db);
    await sql`insert into workspaces (id, name, slug) values
        (${WORKSPACE}, 'Acme', 'acme-0029'), (${OTHER_WORKSPACE}, 'Öteki', 'oteki-0029')`.execute(
      db,
    );
    await sql`insert into projects (id, workspace_id, name, key, last_item_number) values
        (${PROJECT}, ${WORKSPACE}, 'İzmir', 'IZM', 2), (${SECOND_PROJECT}, ${WORKSPACE}, 'Iğdır', 'IGD', 1),
        (${FOREIGN_PROJECT}, ${OTHER_WORKSPACE}, 'Başka', 'BSK', 1)`.execute(db);
    for (const [project, workspace] of [
      [PROJECT, WORKSPACE],
      [SECOND_PROJECT, WORKSPACE],
      [FOREIGN_PROJECT, OTHER_WORKSPACE],
    ] as const) {
      const type = crypto.randomUUID();
      const status = crypto.randomUUID();
      await sql`insert into project_types (id, workspace_id, project_id, name, position, glyph)
          values (${type}, ${workspace}, ${project}, 'Görev', 0, 'task')`.execute(db);
      await sql`insert into project_statuses (id, workspace_id, project_id, name, position, category)
          values (${status}, ${workspace}, ${project}, 'Yapılacak', 0, 'open')`.execute(db);
      const items = project === PROJECT ? [A, B] : project === SECOND_PROJECT ? [C] : [FOREIGN];
      for (const [index, id] of items.entries())
        await sql`insert into work_items (id, workspace_id, title, project_id, type_id, status_id, number, rank)
            values (${id}, ${workspace}, 'İş', ${project}, ${type}, ${status}, ${index + 1},
                    ${index === 0 ? 'V' : 'W'})`.execute(db);
    }
  };

  test(
    'no project or item changes; the database holds a label’s name, tone and key to its project, an item’s labels to its own project and workspace, ten at most in a fixed order; they go with their item, label, project and workspace; a move out of the project is refused while labels stay; and the way back rehearses',
    async () => {
      const db = await withChat();
      try {
        await migrated(db, [...setsNamedBy('chat'), atWipLimits()]);
        await seed(db);
        const before = await sql<{ line: string }>`
          select (to_jsonb(w) - ${TRASH_COLUMNS})::text as line from work_items w
          union all select to_jsonb(p)::text from projects p order by 1`.execute(db);

        await migrated(db, setsNamedBy('chat,projects'));
        const after = await sql<{ line: string }>`
          select (to_jsonb(w) - ${TRASH_COLUMNS})::text as line from work_items w
          union all select to_jsonb(p)::text from projects p order by 1`.execute(db);
        expect(after.rows).toEqual(before.rows);
        expect(await tables(db)).toEqual(['project_labels', 'work_item_labels']);
        expect(await indexes(db)).toEqual([
          'idx_project_labels_created_by',
          'idx_work_item_labels_label',
          'idx_work_item_labels_workspace',
          'project_labels_name_key',
          'project_labels_pkey',
          'project_labels_position',
          'project_labels_project_label',
          'project_labels_workspace_label',
          'uq_projects_workspace_project',
          'work_item_labels_pkey',
          'work_item_labels_position',
        ]);

        expect(
          await refusal(label(db, { id: URGENT, project: PROJECT, name: 'Acil', position: 0 })),
        ).toBe('none');
        expect(
          await refusal(
            label(db, {
              id: WAITING,
              project: PROJECT,
              name: 'Bekliyor',
              position: 1,
              tone: 'pink',
            }),
          ),
        ).toBe('none');
        // One name a project, by its key; another project may hold it.
        expect(
          await refusal(
            label(db, {
              id: crypto.randomUUID(),
              project: PROJECT,
              name: 'ACİL',
              key: 'acil',
              position: 2,
            }),
          ),
        ).toBe(UNIQUE_VIOLATION_CODE);
        expect(
          await refusal(
            label(db, { id: SECOND_URGENT, project: SECOND_PROJECT, name: 'Acil', position: 0 }),
          ),
        ).toBe('none');
        // A name of one to forty characters, a tone of the eight, a place that is not below zero, one label a place.
        for (const wrong of [
          { name: '', position: 3 },
          { name: 'ş'.repeat(41), position: 3 },
          { name: 'Turuncu', position: 3, tone: 'orange' },
          { name: 'Eksi', position: -1 },
        ])
          expect(
            await refusal(label(db, { id: crypto.randomUUID(), project: PROJECT, ...wrong })),
          ).toBe(CHECK_VIOLATION_CODE);
        expect(
          await refusal(
            label(db, { id: crypto.randomUUID(), project: PROJECT, name: 'Aynı yer', position: 1 }),
          ),
        ).toBe(UNIQUE_VIOLATION_CODE);
        // A label of another workspace's project is never made under this one, nor this one's under another.
        expect(
          await refusal(
            label(db, {
              id: crypto.randomUUID(),
              project: FOREIGN_PROJECT,
              name: 'Sızma',
              position: 0,
            }),
          ),
        ).toBe(FOREIGN_KEY_VIOLATION_CODE);
        expect(
          await refusal(
            label(db, {
              id: crypto.randomUUID(),
              project: PROJECT,
              name: 'Sızma',
              position: 5,
              workspace: OTHER_WORKSPACE,
            }),
          ),
        ).toBe(FOREIGN_KEY_VIOLATION_CODE);
        expect(
          await refusal(
            label(db, {
              id: FOREIGN_LABEL,
              project: FOREIGN_PROJECT,
              name: 'Başka',
              position: 0,
              workspace: OTHER_WORKSPACE,
            }),
          ),
        ).toBe('none');

        expect(await refusal(wear(db, { item: A, label: URGENT, position: 0 }))).toBe('none');
        expect(await refusal(wear(db, { item: A, label: WAITING, position: 1 }))).toBe('none');
        expect(await refusal(wear(db, { item: B, label: WAITING, position: 0 }))).toBe('none');
        // One label once an item; one label a place; ten places, 0 to 9.
        expect(await refusal(wear(db, { item: A, label: WAITING, position: 2 }))).toBe(
          UNIQUE_VIOLATION_CODE,
        );
        expect(await refusal(wear(db, { item: B, label: URGENT, position: 0 }))).toBe(
          UNIQUE_VIOLATION_CODE,
        );
        expect(await refusal(wear(db, { item: B, label: URGENT, position: 10 }))).toBe(
          CHECK_VIOLATION_CODE,
        );
        // Every mix of another project's or workspace's item, label or project is unrepresentable.
        for (const wrong of [
          // Another project's label on this project's item, named under either project.
          { item: A, label: SECOND_URGENT, position: 2 },
          { item: A, label: SECOND_URGENT, position: 2, project: SECOND_PROJECT },
          // This project's label on another project's item.
          { item: C, label: URGENT, position: 0 },
          // Another workspace's item or label, named under either workspace.
          { item: FOREIGN, label: URGENT, position: 0 },
          { item: A, label: FOREIGN_LABEL, position: 2, project: FOREIGN_PROJECT },
          { item: B, label: URGENT, position: 2, workspace: OTHER_WORKSPACE },
          { item: FOREIGN, label: FOREIGN_LABEL, position: 0, project: FOREIGN_PROJECT },
        ])
          expect(await refusal(wear(db, wrong))).toBe(FOREIGN_KEY_VIOLATION_CODE);
        expect(
          await refusal(
            wear(db, {
              item: FOREIGN,
              label: FOREIGN_LABEL,
              position: 0,
              project: FOREIGN_PROJECT,
              workspace: OTHER_WORKSPACE,
            }),
          ),
        ).toBe('none');
        expect(await worn(db)).toEqual(['1:0:1', '1:1:2', '2:0:2', '4:0:4']);
        const unvalidated = await sql<{ name: string }>`
          select conname as name from pg_constraint
           where conrelid in ('project_labels'::regclass, 'work_item_labels'::regclass) and not convalidated`.execute(
          db,
        );
        expect(unvalidated.rows).toEqual([]);

        // An item does not leave its project wearing its labels: the move takes them off first.
        const leave = sql`update work_items set project_id = null, type_id = null, status_id = null, number = null,
                                 rank = null where id = ${A}`;
        expect(await refusal(leave.execute(db))).toBe(FOREIGN_KEY_VIOLATION_CODE);
        await sql`delete from work_item_labels where work_item_id = ${A}`.execute(db);
        expect(await refusal(leave.execute(db))).toBe('none');

        // A label's delete takes it off every item; an item's delete takes its labels; the maker's delete leaves nobody named.
        await wear(db, { item: B, label: URGENT, position: 1 });
        await sql`delete from project_labels where id = ${WAITING}`.execute(db);
        expect(await worn(db)).toEqual(['2:1:1', '4:0:4']);
        await sql`delete from work_items where id = ${B}`.execute(db);
        expect(await worn(db)).toEqual(['4:0:4']);
        await sql`delete from users where id = ${AYSE}`.execute(db);
        const makers = await sql<{ created_by: string | null }>`
          select distinct created_by from project_labels`.execute(db);
        expect(makers.rows).toEqual([{ created_by: null }]);
        // A project's delete takes its labels; the workspace's delete, the purge's last step, takes the rest.
        await sql`delete from projects where id = ${SECOND_PROJECT}`.execute(db);
        expect(await labels(db)).toEqual(['1:Acil', '3:Başka']);
        await sql`delete from workspaces where id = ${OTHER_WORKSPACE}`.execute(db);
        expect(await labels(db)).toEqual(['1:Acil']);
        expect(await worn(db)).toEqual([]);

        // Run again, nothing is pending and nothing changes.
        await migrated(db, setsNamedBy('chat,projects'));
        expect(await tables(db)).toEqual(['project_labels', 'work_item_labels']);

        // The way back the header gives: both tables and the projects' key go, every label with them; every item stays.
        await sql`insert into users (id, email, username, display_name)
            values (${AYSE}, 'ayse-0029b@example.test', 'ayse0029b', 'Ayşe Yılmaz')`.execute(db);
        // Later files' keys lean on the projects' key (`0036`'s repeats, `0035`'s templates, `0031`'s fields): undone first,
        // newest first, as a rollback would be.
        for (const later of [
          '0036_projects_item_repeats.sql',
          '0035_projects_item_templates.sql',
          '0031_projects_fields.sql',
        ]) {
          const text = readFileSync(join(import.meta.dir, '../migrations/projects', later), 'utf8');
          for (const statement of splitStatements(downOf(text)))
            await sql.raw(statement).execute(db);
        }
        for (const statement of splitStatements(downOf(fileText())))
          await sql.raw(statement).execute(db);
        expect(await tables(db)).toEqual([]);
        expect(await indexes(db)).toEqual([]);
        const items = await sql<{ id: string }>`select id from work_items order by id`.execute(db);
        expect(items.rows).toEqual([{ id: A }]);
        // And forward again, in a transaction as the migrator runs it.
        await db.transaction().execute(async (transaction) => {
          for (const statement of splitStatements(fileText()))
            await sql.raw(statement).execute(transaction);
        });
        expect(await tables(db)).toEqual(['project_labels', 'work_item_labels']);
        expect(
          await refusal(label(db, { id: URGENT, project: PROJECT, name: 'Acil', position: 0 })),
        ).toBe('none');
      } finally {
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );
});

describe('integration: ideas and bugs, their decisions and the work they became (projects/0030)', () => {
  const WORKSPACE = '00000000-0000-7000-8000-00000000b301';
  const OTHER_WORKSPACE = '00000000-0000-7000-8000-00000000b302';
  const AYSE = '00000000-0000-7000-8000-00000000a301';
  const BETUL = '00000000-0000-7000-8000-00000000a302';
  const PROJECT = '00000000-0000-7000-8000-00000000c301';
  const FOREIGN_PROJECT = '00000000-0000-7000-8000-00000000c302';
  const ITEM = '00000000-0000-7000-8000-00000000d301';
  const SECOND_ITEM = '00000000-0000-7000-8000-00000000d302';
  const FOREIGN_ITEM = '00000000-0000-7000-8000-00000000d303';
  const FIRST = '00000000-0000-7000-8000-00000000f301';
  const SECOND = '00000000-0000-7000-8000-00000000f302';
  const FOREIGN_IDEA = '00000000-0000-7000-8000-00000000f303';
  const MESSAGE = '00000000-0000-7000-8000-00000000e301';
  const DECIDED_AT = '2026-12-20T10:00:00Z';
  const made: string[] = [];
  afterAll(() => {
    for (const directory of made.splice(0)) rmSync(directory, { recursive: true, force: true });
  });

  /** The projects set as the labels left it: its files up to `0029`, under the set's own id. */
  const atLabels = (): MigrationSet => {
    const directory = mkdtempSync(join(tmpdir(), 'projects-0029-'));
    const source = join(import.meta.dir, '../migrations/projects');
    for (const file of readdirSync(source).filter((name) => /^00([0-1]\d|2\d)_/.test(name)))
      copyFileSync(join(source, file), join(directory, file));
    made.push(directory);
    return { id: 'projects', directory };
  };

  const fileText = (): string =>
    readFileSync(
      join(import.meta.dir, '../migrations/projects', '0030_projects_ideas.sql'),
      'utf8',
    );

  /** The header's way back, as written in the file: the statements indented under its "Undone by" paragraph. */
  const downOf = (text: string): string =>
    text
      .slice(text.indexOf('Undone by'))
      .split('\n')
      .filter((line) => /^-- {3}/.test(line))
      .map((line) => line.replace(/^-- {3}/, ''))
      .join('\n');

  const NEW_TABLES = [
    'idea_counters',
    'idea_events',
    'idea_followers',
    'idea_notes',
    'idea_views',
    'idea_votes',
    'idea_work_items',
    'ideas',
  ];

  const refusal = async (attempt: Promise<unknown>): Promise<string> => {
    try {
      await attempt;
      return 'none';
    } catch (error) {
      return (error as { code?: string }).code ?? 'unknown';
    }
  };

  type Row = Readonly<Record<string, unknown>>;

  /** A row to try, with what it is (a rule, or the table it goes in). */
  type Attempt = readonly [name: string, row: Row];

  /** The attempts that did not end as `expected`, so a failure names the rule that gave way. */
  const endingOtherwise = async (
    expected: string,
    attempts: readonly Attempt[],
    run: (name: string, row: Row) => Promise<unknown>,
  ): Promise<readonly string[]> => {
    const otherwise: string[] = [];
    for (const [name, row] of attempts) {
      const code = await refusal(run(name, row));
      if (code !== expected) otherwise.push(`${name}: ${code}`);
    }
    return otherwise;
  };

  const insert = (db: Kysely<unknown>, table: string, row: Row): Promise<unknown> => {
    const entries = Object.entries(row);
    return sql`insert into ${sql.id(table)} (${sql.join(entries.map(([column]) => sql.id(column)))})
        values (${sql.join(entries.map(([, value]) => sql`${value}`))})`.execute(db);
  };

  /** A valid idea of the workspace, a row each override changes: what a refusal is measured against. */
  const idea = (db: Kysely<unknown>, row: Row): Promise<unknown> =>
    insert(db, 'ideas', {
      id: crypto.randomUUID(),
      workspace_id: WORKSPACE,
      number: Math.floor(Math.random() * 1_000_000) + 100,
      kind: 'idea',
      title: 'Karanlık mod',
      source: 'web',
      author_id: AYSE,
      ...row,
    });

  const bug = (db: Kysely<unknown>, row: Row): Promise<unknown> =>
    idea(db, { kind: 'bug', title: 'Çöküyor', severity: 'high', steps: ['Aç', 'Dokun'], ...row });

  const scored = { impact: 3, effort: 2, confidence: 2, scored_by: AYSE, scored_at: DECIDED_AT };
  const decided = (decision: 'do' | 'later' | 'no', row: Row = {}): Row => ({
    status: 'decided',
    decision,
    decided_by: AYSE,
    decided_at: DECIDED_AT,
    ...row,
  });

  const names = async (db: Kysely<unknown>): Promise<readonly string[]> =>
    (
      await sql<{ name: string }>`
        select table_name as name from information_schema.tables
         where table_schema = current_schema() and (table_name like 'idea\\_%' or table_name = 'ideas')
         order by 1`.execute(db)
    ).rows.map((row) => row.name);

  const counts = async (db: Kysely<unknown>): Promise<Readonly<Record<string, number>>> => {
    const result: Record<string, number> = {};
    for (const table of NEW_TABLES) {
      const row = await sql<{ n: number }>`select count(*)::int as n from ${sql.id(table)}`.execute(
        db,
      );
      result[table] = row.rows[0]?.n ?? 0;
    }
    return result;
  };

  /** Two workspaces, each with a project and an item or two, and two people: the world an idea is made in. */
  const seed = async (db: Kysely<unknown>): Promise<void> => {
    await sql`insert into users (id, email, username, display_name) values
        (${AYSE}, 'ayse-0030@example.test', 'ayse0030', 'Ayşe Yılmaz'),
        (${BETUL}, 'betul-0030@example.test', 'betul0030', 'Betül Işık')`.execute(db);
    await sql`insert into workspaces (id, name, slug) values
        (${WORKSPACE}, 'Acme', 'acme-0030'), (${OTHER_WORKSPACE}, 'Öteki', 'oteki-0030')`.execute(
      db,
    );
    await sql`insert into projects (id, workspace_id, name, key, last_item_number) values
        (${PROJECT}, ${WORKSPACE}, 'İzmir', 'IZM', 2), (${FOREIGN_PROJECT}, ${OTHER_WORKSPACE}, 'Başka', 'BSK', 1)`.execute(
      db,
    );
    for (const [project, workspace, items] of [
      [PROJECT, WORKSPACE, [ITEM, SECOND_ITEM]],
      [FOREIGN_PROJECT, OTHER_WORKSPACE, [FOREIGN_ITEM]],
    ] as const) {
      const type = crypto.randomUUID();
      const status = crypto.randomUUID();
      await sql`insert into project_types (id, workspace_id, project_id, name, position, glyph)
          values (${type}, ${workspace}, ${project}, 'Görev', 0, 'task')`.execute(db);
      await sql`insert into project_statuses (id, workspace_id, project_id, name, position, category)
          values (${status}, ${workspace}, ${project}, 'Yapılacak', 0, 'open')`.execute(db);
      for (const [index, id] of items.entries())
        await sql`insert into work_items (id, workspace_id, title, project_id, type_id, status_id, number, rank)
            values (${id}, ${workspace}, 'İş', ${project}, ${type}, ${status}, ${index + 1},
                    ${index === 0 ? 'V' : 'W'})`.execute(db);
    }
  };

  test(
    'a database with real data is migrated: no existing row changes, the eight tables and their indexes appear, and a second run finds nothing to do',
    async () => {
      const db = await withChat();
      try {
        await migrated(db, [...setsNamedBy('chat'), atLabels()]);
        await seed(db);
        const existing = sql<{ line: string }>`
          select (to_jsonb(w) - ${TRASH_COLUMNS})::text as line from work_items w
          union all select to_jsonb(p)::text from projects p
          union all select to_jsonb(u)::text from users u
          union all select to_jsonb(k)::text from workspaces k order by 1`;
        const before = await existing.execute(db);
        expect(await names(db)).toEqual([]);

        await migrated(db, setsNamedBy('chat,projects'));
        expect((await existing.execute(db)).rows).toEqual(before.rows);
        expect(await names(db)).toEqual(NEW_TABLES);
        const indexes = await sql<{ name: string }>`
          select indexname as name from pg_indexes
           where schemaname = current_schema() and (tablename like 'idea\\_%' or tablename = 'ideas')
           order by 1`.execute(db);
        expect(indexes.rows.map((row) => row.name)).toEqual([
          'idea_counters_pkey',
          'idea_events_dedupe_key_key',
          'idea_events_pkey',
          'idea_followers_pkey',
          'idea_notes_pkey',
          'idea_views_pkey',
          'idea_votes_pkey',
          'idea_work_items_one_idea',
          'idea_work_items_pkey',
          'ideas_pkey',
          'ideas_workspace_idea',
          'ideas_workspace_number',
          'idx_idea_events_actor',
          'idx_idea_events_idea',
          'idx_idea_events_workspace',
          'idx_idea_followers_user',
          'idx_idea_followers_workspace',
          'idx_idea_notes_author',
          'idx_idea_notes_idea',
          'idx_idea_notes_workspace',
          'idx_idea_views_user',
          'idx_idea_views_workspace',
          'idx_idea_votes_user',
          'idx_idea_votes_workspace',
          'idx_idea_work_items_created_by',
          'idx_idea_work_items_workspace',
          'idx_ideas_author',
          'idx_ideas_decided_by',
          'idx_ideas_later',
          'idx_ideas_merged_into',
          'idx_ideas_scored_by',
          'uq_ideas_source_message',
        ]);
        expect(await counts(db)).toEqual(Object.fromEntries(NEW_TABLES.map((table) => [table, 0])));
        const unvalidated = await sql<{ name: string }>`
          select conname as name from pg_constraint
           where conrelid::regclass::text like 'idea%' and not convalidated`.execute(db);
        expect(unvalidated.rows).toEqual([]);

        await migrated(db, setsNamedBy('chat,projects'));
        expect(await names(db)).toEqual(NEW_TABLES);
      } finally {
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );

  test(
    'the database refuses every row the rules forbid, and takes the neighbouring row each rule allows',
    async () => {
      const db = await withChat();
      try {
        await migrated(db, setsNamedBy('chat,projects'));
        await seed(db);

        // What is allowed: an idea, a bug, a captured chat message, every decision, a merge in the same workspace.
        const allowed: readonly Row[] = [
          { number: 1 },
          {
            number: 2,
            title: 'ş'.repeat(200),
            note: 'ş'.repeat(10_000),
            status: 'evaluating',
            ...scored,
          },
          { number: 3, source: 'chat', source_message_id: MESSAGE },
          { number: 4, ...decided('do') },
          { number: 5, ...decided('no', { decision_reason: 'ş'.repeat(500) }) },
          {
            number: 6,
            ...decided('later', { decision_reason: 'Ocakta', revisit_on: '2027-01-15' }),
          },
        ];
        expect(
          await endingOtherwise(
            'none',
            allowed.map((row): Attempt => [`number ${String(row['number'])}`, row]),
            (_, row) => idea(db, row),
          ),
        ).toEqual([]);
        expect(await refusal(bug(db, { number: 7, steps: ['ş'.repeat(500)] }))).toBe('none');
        expect(
          await refusal(
            bug(db, {
              number: 8,
              severity: null,
              environment: 'iOS 26',
              steps: Array.from({ length: 20 }, (_, i) => `Adım ${String(i)}`),
              expected: 'Açılır',
              actual: 'Çöker',
            }),
          ),
        ).toBe('none');
        expect(await refusal(idea(db, { number: 9, id: SECOND, status: 'new' }))).toBe('none');
        expect(
          await refusal(idea(db, { number: 10, status: 'merged', merged_into_id: SECOND })),
        ).toBe('none');

        // What is refused, each by its own rule.
        const refused: readonly Attempt[] = [
          ['an empty title', { title: '' }],
          ['a title of 201 characters', { title: 'ş'.repeat(201) }],
          ['an empty note', { note: '' }],
          ['number zero', { number: 0 }],
          ['an unknown kind', { kind: 'epic' }],
          ['an unknown source', { source: 'fax' }],
          ['an unknown status', { status: 'archived' }],
          ['severity on an idea', { severity: 'high' }],
          ['steps on an idea', { steps: ['Aç'] }],
          ['an environment on an idea', { environment: 'iOS' }],
          ['an expected result on an idea', { expected: 'Açılır' }],
          ['an unknown severity on a bug', { kind: 'bug', severity: 'urgent' }],
          ['a bug with no steps listed', { kind: 'bug', steps: [] }],
          ['a bug with 21 steps', { kind: 'bug', steps: Array.from({ length: 21 }, () => 'Adım') }],
          ['an empty step', { kind: 'bug', steps: ['Aç', ''] }],
          ['a step that is NULL', { kind: 'bug', steps: ['Aç', null] }],
          ['a step of 501 characters', { kind: 'bug', steps: ['ş'.repeat(501)] }],
          ['a chat idea without its message', { source: 'chat' }],
          ['a message on an idea not from chat', { source_message_id: MESSAGE }],
          ['an impact of 4', { ...scored, impact: 4 }],
          ['half a score: impact alone', { impact: 2, scored_at: DECIDED_AT }],
          ['half a score: impact and effort', { impact: 2, effort: 2, scored_at: DECIDED_AT }],
          ['a score nobody dated', { impact: 2, effort: 2, confidence: 2 }],
          ['a score date without a score', { scored_at: DECIDED_AT }],
          ['decided with no decision', { status: 'decided' }],
          ['a decision on an idea not decided', { decision: 'do', decided_at: DECIDED_AT }],
          ['an unknown decision', decided('do', { decision: 'maybe' })],
          ['a decision nobody dated', { status: 'decided', decision: 'do' }],
          ['Hayır without a reason', decided('no')],
          ['Sonra without a reason', decided('later', { revisit_on: '2027-01-15' })],
          ['an empty reason', decided('no', { decision_reason: '' })],
          ['a reason of 501 characters', decided('no', { decision_reason: 'ş'.repeat(501) })],
          ['Sonra without a day', decided('later', { decision_reason: 'Ocakta' })],
          ['a day on Yap', decided('do', { revisit_on: '2027-01-15' })],
          ['a day on Hayır', decided('no', { decision_reason: 'Hayır', revisit_on: '2027-01-15' })],
          ['a day on an idea with no decision', { revisit_on: '2027-01-15' }],
          ['merged without a target', { status: 'merged' }],
          ['a target on an idea not merged', { merged_into_id: SECOND }],
          [
            'an idea merged into itself',
            { id: FOREIGN_IDEA, status: 'merged', merged_into_id: FOREIGN_IDEA },
          ],
        ];
        expect(
          await endingOtherwise(CHECK_VIOLATION_CODE, refused, (_, row) => idea(db, row)),
        ).toEqual([]);

        // A number is the workspace's, and so is a message.
        expect(await refusal(idea(db, { number: 1 }))).toBe(UNIQUE_VIOLATION_CODE);
        expect(await refusal(idea(db, { number: 1, workspace_id: OTHER_WORKSPACE }))).toBe('none');
        expect(
          await refusal(idea(db, { number: 11, source: 'chat', source_message_id: MESSAGE })),
        ).toBe(UNIQUE_VIOLATION_CODE);
        expect(
          await refusal(
            idea(db, {
              number: 12,
              source: 'chat',
              source_message_id: MESSAGE,
              workspace_id: OTHER_WORKSPACE,
            }),
          ),
        ).toBe('none');
        // The id is the idea's alone.
        expect(await refusal(idea(db, { id: SECOND, number: 13 }))).toBe(UNIQUE_VIOLATION_CODE);

        // The other tables' own rules.
        const event = (row: Row): Row => ({
          id: crypto.randomUUID(),
          workspace_id: WORKSPACE,
          idea_id: SECOND,
          kind: 'captured',
          ...row,
        });
        expect(await refusal(insert(db, 'idea_events', event({})))).toBe('none');
        expect(
          await refusal(
            insert(
              db,
              'idea_events',
              event({
                kind: 'merged_from',
                other_idea_id: crypto.randomUUID(),
                undo_state: { votes: [] },
              }),
            ),
          ),
        ).toBe('none');
        expect(
          await endingOtherwise(
            CHECK_VIOLATION_CODE,
            [
              ['an unknown event kind', event({ kind: 'liked' })],
              ['a from-value of 41 characters', event({ from_value: 'ş'.repeat(41) })],
              ['a to-value of 41 characters', event({ to_value: 'ş'.repeat(41) })],
              ['an empty reason', event({ reason: '' })],
              ['a reason of 501 characters', event({ reason: 'ş'.repeat(501) })],
              ['an undo state on a capture', event({ undo_state: { votes: [] } })],
              ['an undo state on a merge into', event({ kind: 'merged_into', undo_state: {} })],
            ],
            (_, row) => insert(db, 'idea_events', row),
          ),
        ).toEqual([]);
        expect(
          await refusal(insert(db, 'idea_events', event({ dedupe_key: 'returned:a:2027-01-15' }))),
        ).toBe('none');
        expect(
          await refusal(insert(db, 'idea_events', event({ dedupe_key: 'returned:a:2027-01-15' }))),
        ).toBe(UNIQUE_VIOLATION_CODE);
        expect(
          await refusal(
            insert(db, 'idea_notes', {
              id: crypto.randomUUID(),
              workspace_id: WORKSPACE,
              idea_id: SECOND,
              body: '',
            }),
          ),
        ).toBe(CHECK_VIOLATION_CODE);
        expect(
          await refusal(
            insert(db, 'idea_notes', {
              id: crypto.randomUUID(),
              workspace_id: WORKSPACE,
              idea_id: SECOND,
              author_id: BETUL,
              body: 'Katılıyorum',
            }),
          ),
        ).toBe('none');
        expect(
          await refusal(insert(db, 'idea_counters', { workspace_id: WORKSPACE, last_number: -1 })),
        ).toBe(CHECK_VIOLATION_CODE);

        // The counter: the API's one upsert gives 1, then 2, and never the same number twice.
        const next = async (): Promise<number> =>
          (
            await sql<{ last_number: number }>`
              insert into idea_counters (workspace_id, last_number) values (${WORKSPACE}, 1)
              on conflict (workspace_id) do update set last_number = idea_counters.last_number + 1
              returning last_number`.execute(db)
          ).rows[0]?.last_number ?? -1;
        expect(await next()).toBe(1);
        expect(await next()).toBe(2);
        expect(await next()).toBe(3);
      } finally {
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );

  test(
    'deleting an idea, or a workspace’s ideas, finds the ideas merged into it by an index, not by reading the table',
    async () => {
      const db = await withChat();
      try {
        await migrated(db, setsNamedBy('chat,projects'));
        const workspaces = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
        for (const [index, id] of workspaces.entries())
          await sql`insert into workspaces (id, name, slug)
              values (${id}, ${`Ölçüm ${String(index)}`}, ${`olcum-0030-${String(index)}`})`.execute(
            db,
          );
        // Three thousand ideas in each, a third of them merged into the one before: a table large enough that reading it
        // costs more than looking its key up.
        await sql`insert into ideas (id, workspace_id, number, kind, title, source)
            select gen_random_uuid(), w.id, n, 'idea', 'Fikir ' || n, 'web'
              from unnest(${workspaces}::uuid[]) as w(id) cross join generate_series(1, 3000) as n`.execute(
          db,
        );
        await sql`update ideas as merged set status = 'merged', merged_into_id = kept.id
              from ideas as kept
             where kept.workspace_id = merged.workspace_id and kept.number = merged.number - 1
               and merged.number % 3 = 0`.execute(db);
        await sql`analyze ideas`.execute(db);

        const scansOfIdeas = async (): Promise<number> => {
          await sql`select pg_stat_force_next_flush()`.execute(db);
          const { rows } = await sql<{ scans: string }>`
            select seq_scan::text as scans from pg_stat_user_tables
             where schemaname = current_schema() and relname = 'ideas'`.execute(db);
          return Number(rows[0]?.scans);
        };

        // One idea nothing was merged into: the key's check looks for its merged ones.
        const alone = await sql<{ id: string }>`
          select id from ideas where workspace_id = ${workspaces[0]} and number = 3000`.execute(db);
        const before = await scansOfIdeas();
        await sql`delete from ideas where id = ${alone.rows[0]?.id}`.execute(db);
        expect(await scansOfIdeas()).toBe(before);

        // A workspace's whole set goes by the cascade, the purge's last step, and each row's check is a lookup too.
        const beforeCascade = await scansOfIdeas();
        await sql`delete from workspaces where id = ${workspaces[1]}`.execute(db);
        // The cascade reads the third of the table it removes once; without `idx_ideas_merged_into` each of the 3,000 rows
        // it removes would read the whole table (3,002 scans measured), so what is held is that scans do not follow the rows.
        expect((await scansOfIdeas()) - beforeCascade).toBeLessThan(10);
        const left = await sql<{ n: string }>`
          select count(*)::text as n from ideas where workspace_id = ${workspaces[1]}`.execute(db);
        expect(left.rows[0]?.n).toBe('0');
      } finally {
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );

  test(
    'a row of one workspace never names another’s idea or item; a person has one vote, follow and view an idea; deletes cascade as the header says; and the way back rehearses',
    async () => {
      const db = await withChat();
      try {
        await migrated(db, setsNamedBy('chat,projects'));
        await seed(db);
        await idea(db, { id: FIRST, number: 1 });
        await idea(db, { id: SECOND, number: 2, author_id: BETUL });
        await idea(db, { id: FOREIGN_IDEA, number: 1, workspace_id: OTHER_WORKSPACE });

        // An idea merges into an idea of its own workspace and into no other.
        const mergeInto = (
          id: string,
          target: string,
          workspace: string,
          number: number,
        ): Promise<unknown> =>
          idea(db, {
            id,
            number,
            workspace_id: workspace,
            status: 'merged',
            merged_into_id: target,
          });
        expect(await refusal(mergeInto(crypto.randomUUID(), FOREIGN_IDEA, WORKSPACE, 3))).toBe(
          FOREIGN_KEY_VIOLATION_CODE,
        );
        expect(
          await refusal(mergeInto(crypto.randomUUID(), crypto.randomUUID(), WORKSPACE, 3)),
        ).toBe(FOREIGN_KEY_VIOLATION_CODE);
        const MERGED = '00000000-0000-7000-8000-00000000f304';
        expect(await refusal(mergeInto(MERGED, FIRST, WORKSPACE, 3))).toBe('none');
        // An idea others were merged into is not deleted.
        expect(await refusal(sql`delete from ideas where id = ${FIRST}`.execute(db))).toBe(
          FOREIGN_KEY_VIOLATION_CODE,
        );

        // A vote, follow, view, note, event and link of workspace A's idea naming B (and B's naming A) is unrepresentable.
        const keyed = (workspace: string, ideaId: string, extra: Row = {}): Row => ({
          workspace_id: workspace,
          idea_id: ideaId,
          ...extra,
        });
        const people = (workspace: string, ideaId: string, user: string): readonly Attempt[] => [
          ['idea_votes', keyed(workspace, ideaId, { user_id: user })],
          ['idea_followers', keyed(workspace, ideaId, { user_id: user })],
          ['idea_views', keyed(workspace, ideaId, { user_id: user, seen_at: DECIDED_AT })],
          ['idea_notes', keyed(workspace, ideaId, { id: crypto.randomUUID(), body: 'Not' })],
          ['idea_events', keyed(workspace, ideaId, { id: crypto.randomUUID(), kind: 'captured' })],
        ];
        const intoTable = (table: string, row: Row): Promise<unknown> => insert(db, table, row);
        expect(
          await endingOtherwise(
            FOREIGN_KEY_VIOLATION_CODE,
            [...people(OTHER_WORKSPACE, FIRST, AYSE), ...people(WORKSPACE, FOREIGN_IDEA, AYSE)],
            intoTable,
          ),
        ).toEqual([]);
        expect(await endingOtherwise('none', people(WORKSPACE, FIRST, AYSE), intoTable)).toEqual(
          [],
        );
        // One vote, follow and view a person an idea; a second person's is another row.
        expect(
          await endingOtherwise(
            UNIQUE_VIOLATION_CODE,
            people(WORKSPACE, FIRST, AYSE).slice(0, 3),
            intoTable,
          ),
        ).toEqual([]);
        expect(
          await refusal(insert(db, 'idea_votes', keyed(WORKSPACE, FIRST, { user_id: BETUL }))),
        ).toBe('none');
        expect(
          await refusal(
            insert(db, 'idea_votes', keyed(WORKSPACE, FIRST, { user_id: crypto.randomUUID() })),
          ),
        ).toBe(FOREIGN_KEY_VIOLATION_CODE);

        // The work an idea became: the item of the idea's own workspace, once.
        const link = (workspace: string, ideaId: string, item: string): Promise<unknown> =>
          insert(
            db,
            'idea_work_items',
            keyed(workspace, ideaId, { work_item_id: item, created_by: AYSE }),
          );
        expect(await refusal(link(WORKSPACE, FIRST, FOREIGN_ITEM))).toBe(
          FOREIGN_KEY_VIOLATION_CODE,
        );
        expect(await refusal(link(OTHER_WORKSPACE, FIRST, ITEM))).toBe(FOREIGN_KEY_VIOLATION_CODE);
        expect(await refusal(link(WORKSPACE, FOREIGN_IDEA, ITEM))).toBe(FOREIGN_KEY_VIOLATION_CODE);
        expect(await refusal(link(WORKSPACE, FIRST, crypto.randomUUID()))).toBe(
          FOREIGN_KEY_VIOLATION_CODE,
        );
        expect(await refusal(link(WORKSPACE, FIRST, ITEM))).toBe('none');
        expect(await refusal(link(WORKSPACE, SECOND, ITEM))).toBe(UNIQUE_VIOLATION_CODE);
        expect(await refusal(link(WORKSPACE, SECOND, SECOND_ITEM))).toBe('none');
        expect(await refusal(link(OTHER_WORKSPACE, FOREIGN_IDEA, FOREIGN_ITEM))).toBe('none');

        // History names a partner and a work item by id alone, so it outlives both.
        const gone = crypto.randomUUID();
        expect(
          await refusal(
            insert(
              db,
              'idea_events',
              keyed(WORKSPACE, FIRST, {
                id: crypto.randomUUID(),
                kind: 'converted',
                other_idea_id: gone,
                work_item_id: gone,
              }),
            ),
          ),
        ).toBe('none');

        // Deleting a work item removes its link and nothing else.
        const before = await counts(db);
        await sql`delete from work_items where id = ${SECOND_ITEM}`.execute(db);
        expect(await counts(db)).toEqual({
          ...before,
          idea_work_items: (before['idea_work_items'] ?? 0) - 1,
        });
        // Deleting an account leaves what it made under no name, and takes its votes, follows and views.
        await sql`delete from users where id = ${AYSE}`.execute(db);
        const authors = await sql<{ author_id: string | null }>`
          select distinct author_id from ideas where workspace_id = ${WORKSPACE} order by 1`.execute(
          db,
        );
        expect(authors.rows).toEqual([{ author_id: BETUL }, { author_id: null }]);
        const votes = await sql<{ user_id: string }>`select user_id from idea_votes`.execute(db);
        expect(votes.rows).toEqual([{ user_id: BETUL }]);
        const linkMaker = await sql<{ created_by: string | null }>`
          select created_by from idea_work_items where workspace_id = ${WORKSPACE}`.execute(db);
        expect(linkMaker.rows).toEqual([{ created_by: null }]);
        // Deleting an idea takes what hangs on it; its merged idea, once released, goes the same way.
        await sql`delete from ideas where id = ${MERGED}`.execute(db);
        await sql`delete from ideas where id = ${FIRST}`.execute(db);
        const hanging = await sql<{ n: number }>`
          select (select count(*) from idea_votes) + (select count(*) from idea_followers)
               + (select count(*) from idea_views) + (select count(*) from idea_notes)
               + (select count(*) from idea_events) + (select count(*) from idea_work_items
                  where workspace_id = ${WORKSPACE})::int as n`.execute(db);
        expect(Number(hanging.rows[0]?.n)).toBe(0);
        // A workspace's delete, the purge's last step, takes every idea and its counter with it.
        await insert(db, 'idea_counters', { workspace_id: OTHER_WORKSPACE, last_number: 1 });
        await sql`delete from workspaces where id = ${OTHER_WORKSPACE}`.execute(db);
        expect(await counts(db)).toEqual({
          ...Object.fromEntries(NEW_TABLES.map((table) => [table, 0])),
          ideas: 1,
        });

        // The way back the header gives: the eight tables go, every idea with them; the work items stay.
        await sql`insert into users (id, email, username, display_name)
            values (${AYSE}, 'ayse-0030b@example.test', 'ayse0030b', 'Ayşe Yılmaz')`.execute(db);
        for (const statement of splitStatements(downOf(fileText())))
          await sql.raw(statement).execute(db);
        expect(await names(db)).toEqual([]);
        const items = await sql<{ id: string }>`select id from work_items order by id`.execute(db);
        expect(items.rows).toEqual([{ id: ITEM }]);
        // And forward again, in a transaction as the migrator runs it.
        await db.transaction().execute(async (transaction) => {
          for (const statement of splitStatements(fileText()))
            await sql.raw(statement).execute(transaction);
        });
        expect(await names(db)).toEqual(NEW_TABLES);
        expect(await refusal(idea(db, { number: 1 }))).toBe('none');
      } finally {
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );
});

describe('integration: a project’s fields and the values its items hold in them (projects/0031, D-457)', () => {
  const WORKSPACE = '00000000-0000-7000-8000-00000000b311';
  const OTHER_WORKSPACE = '00000000-0000-7000-8000-00000000b312';
  const AYSE = '00000000-0000-7000-8000-00000000a311';
  const PROJECT = '00000000-0000-7000-8000-00000000c311';
  const SECOND_PROJECT = '00000000-0000-7000-8000-00000000c312';
  const FOREIGN_PROJECT = '00000000-0000-7000-8000-00000000c313';
  const A = '00000000-0000-7000-8000-00000000d311';
  const B = '00000000-0000-7000-8000-00000000d312';
  const C = '00000000-0000-7000-8000-00000000d313';
  const FOREIGN = '00000000-0000-7000-8000-00000000d314';
  const TEXT = '00000000-0000-7000-8000-00000000e311';
  const AMOUNT = '00000000-0000-7000-8000-00000000e312';
  const STAGE = '00000000-0000-7000-8000-00000000e313';
  const TAGS = '00000000-0000-7000-8000-00000000e314';
  const OWNER = '00000000-0000-7000-8000-00000000e315';
  const DONE = '00000000-0000-7000-8000-00000000e316';
  const SECOND_TEXT = '00000000-0000-7000-8000-00000000e317';
  const FOREIGN_TEXT = '00000000-0000-7000-8000-00000000e318';
  const STAGE_OPEN = '00000000-0000-7000-8000-00000000f311';
  const STAGE_SHUT = '00000000-0000-7000-8000-00000000f312';
  const TAG_RED = '00000000-0000-7000-8000-00000000f313';
  const TAG_BLUE = '00000000-0000-7000-8000-00000000f314';
  const NEW_TABLES = [
    'project_field_options',
    'project_fields',
    'work_item_field_choices',
    'work_item_field_values',
  ];
  const made: string[] = [];
  afterAll(() => {
    for (const directory of made.splice(0)) rmSync(directory, { recursive: true, force: true });
  });

  /** The projects set as Fikirler left it: its files up to `0030`, under the set's own id. */
  const atIdeas = (): MigrationSet => {
    const directory = mkdtempSync(join(tmpdir(), 'projects-0030-'));
    const source = join(import.meta.dir, '../migrations/projects');
    for (const file of readdirSync(source).filter((name) => /^00([0-2]\d|30)_/.test(name)))
      copyFileSync(join(source, file), join(directory, file));
    made.push(directory);
    return { id: 'projects', directory };
  };

  const fileText = (): string =>
    readFileSync(
      join(import.meta.dir, '../migrations/projects', '0031_projects_fields.sql'),
      'utf8',
    );

  /** The header's way back, as written in the file: the statements indented under its "Undone by" paragraph. */
  const downOf = (text: string): string =>
    text
      .slice(text.indexOf('Undone by'))
      .split('\n')
      .filter((line) => /^-- {3}/.test(line))
      .map((line) => line.replace(/^-- {3}/, ''))
      .join('\n');

  const refusal = async (attempt: Promise<unknown>): Promise<string> => {
    try {
      await attempt;
      return 'none';
    } catch (error) {
      return (error as { code?: string }).code ?? 'unknown';
    }
  };

  interface FieldRow {
    readonly id: string;
    readonly name: string;
    readonly kind: string;
    readonly position: number;
    readonly project?: string;
    readonly workspace?: string;
    readonly key?: string;
    readonly format?: string | null;
    readonly currency?: string | null;
    readonly decimals?: number | null;
  }

  const field = (db: Kysely<unknown>, row: FieldRow): Promise<unknown> =>
    sql`insert into project_fields (id, workspace_id, project_id, name, name_key, kind, number_format, currency,
                                    decimals, position, created_by)
        values (${row.id}, ${row.workspace ?? WORKSPACE}, ${row.project ?? PROJECT}, ${row.name},
                ${row.key ?? row.name.toLowerCase()}, ${row.kind}, ${row.format ?? null}, ${row.currency ?? null},
                ${row.decimals ?? null}, ${row.position}, ${AYSE})`.execute(db);

  const option = (
    db: Kysely<unknown>,
    row: {
      id: string;
      field: string;
      name: string;
      position: number;
      tone?: string;
      workspace?: string;
      kind?: string;
    },
  ): Promise<unknown> =>
    sql`insert into project_field_options (id, workspace_id, field_id, kind, name, name_key, tone, position)
        values (${row.id}, ${row.workspace ?? WORKSPACE}, ${row.field},
                ${row.kind ?? (row.field === TAGS ? 'multi_select' : 'select')}, ${row.name},
                ${row.name.toLowerCase()}, ${row.tone ?? 'teal'}, ${row.position})`.execute(db);

  interface ValueRow {
    readonly item: string;
    readonly field: string;
    readonly kind: string;
    readonly text?: string | null;
    readonly number?: string | null;
    readonly date?: string | null;
    readonly user?: string | null;
    readonly project?: string;
    readonly workspace?: string;
  }

  const value = (db: Kysely<unknown>, row: ValueRow): Promise<unknown> =>
    sql`insert into work_item_field_values (workspace_id, project_id, work_item_id, field_id, kind, text_value,
                                            number_value, date_value, user_id)
        values (${row.workspace ?? WORKSPACE}, ${row.project ?? PROJECT}, ${row.item}, ${row.field}, ${row.kind},
                ${row.text ?? null}, ${row.number ?? null}::numeric, ${row.date ?? null}::date,
                ${row.user ?? null})`.execute(db);

  const tick = (
    db: Kysely<unknown>,
    row: {
      item: string;
      field: string;
      kind: string;
      option: string;
      position: number;
      project?: string;
      workspace?: string;
    },
  ): Promise<unknown> =>
    sql`insert into work_item_field_choices (workspace_id, project_id, work_item_id, field_id, kind, option_id,
                                             position)
        values (${row.workspace ?? WORKSPACE}, ${row.project ?? PROJECT}, ${row.item}, ${row.field}, ${row.kind},
                ${row.option}, ${row.position})`.execute(db);

  const values = async (db: Kysely<unknown>): Promise<readonly string[]> =>
    (
      await sql<{ line: string }>`
        select right(work_item_id::text, 1) || ':' || right(field_id::text, 1) || ':' ||
               coalesce(text_value, number_value::text, date_value::text, right(user_id::text, 1), 'ticked') as line
          from work_item_field_values order by 1`.execute(db)
    ).rows.map((row) => row.line);

  const ticks = async (db: Kysely<unknown>): Promise<readonly string[]> =>
    (
      await sql<{ line: string }>`
        select right(work_item_id::text, 1) || ':' || right(field_id::text, 1) || ':' || position || ':' ||
               right(option_id::text, 1) as line
          from work_item_field_choices order by 1`.execute(db)
    ).rows.map((row) => row.line);

  const fields = async (db: Kysely<unknown>): Promise<readonly string[]> =>
    (
      await sql<{ line: string }>`
        select right(project_id::text, 1) || ':' || name as line from project_fields order by 1`.execute(
        db,
      )
    ).rows.map((row) => row.line);

  const tables = async (db: Kysely<unknown>): Promise<readonly string[]> =>
    (
      await sql<{ name: string }>`
        select table_name as name from information_schema.tables
         where table_schema = current_schema() and table_name = any(${NEW_TABLES})
         order by 1`.execute(db)
    ).rows.map((row) => row.name);

  const indexes = async (db: Kysely<unknown>): Promise<readonly string[]> =>
    (
      await sql<{ name: string }>`
        select indexname as name from pg_indexes
         where schemaname = current_schema() and tablename = any(${NEW_TABLES})
         order by 1`.execute(db)
    ).rows.map((row) => row.name);

  /** Two projects of the workspace and one of another, each with a type and a status; two items in the first, one in the others. */
  const seed = async (db: Kysely<unknown>): Promise<void> => {
    await sql`insert into users (id, email, username, display_name)
        values (${AYSE}, 'ayse-0031@example.test', 'ayse0031', 'Ayşe Yılmaz')`.execute(db);
    await sql`insert into workspaces (id, name, slug) values
        (${WORKSPACE}, 'Acme', 'acme-0031'), (${OTHER_WORKSPACE}, 'Öteki', 'oteki-0031')`.execute(
      db,
    );
    await sql`insert into projects (id, workspace_id, name, key, last_item_number) values
        (${PROJECT}, ${WORKSPACE}, 'İzmir', 'IZM', 2), (${SECOND_PROJECT}, ${WORKSPACE}, 'Iğdır', 'IGD', 1),
        (${FOREIGN_PROJECT}, ${OTHER_WORKSPACE}, 'Başka', 'BSK', 1)`.execute(db);
    for (const [project, workspace] of [
      [PROJECT, WORKSPACE],
      [SECOND_PROJECT, WORKSPACE],
      [FOREIGN_PROJECT, OTHER_WORKSPACE],
    ] as const) {
      const type = crypto.randomUUID();
      const status = crypto.randomUUID();
      await sql`insert into project_types (id, workspace_id, project_id, name, position, glyph)
          values (${type}, ${workspace}, ${project}, 'Görev', 0, 'task')`.execute(db);
      await sql`insert into project_statuses (id, workspace_id, project_id, name, position, category)
          values (${status}, ${workspace}, ${project}, 'Yapılacak', 0, 'open')`.execute(db);
      const items = project === PROJECT ? [A, B] : project === SECOND_PROJECT ? [C] : [FOREIGN];
      for (const [index, id] of items.entries())
        await sql`insert into work_items (id, workspace_id, title, project_id, type_id, status_id, number, rank)
            values (${id}, ${workspace}, 'İş', ${project}, ${type}, ${status}, ${index + 1},
                    ${index === 0 ? 'V' : 'W'})`.execute(db);
    }
  };

  /** The fields every case below stands on: one of each kind in the first project, a text in the second and another workspace's. */
  const define = async (db: Kysely<unknown>): Promise<void> => {
    for (const row of [
      { id: TEXT, name: 'Müşteri', kind: 'text', position: 0 },
      {
        id: AMOUNT,
        name: 'Tutar',
        kind: 'number',
        position: 1,
        format: 'currency',
        currency: 'TRY',
        decimals: 2,
      },
      { id: STAGE, name: 'Aşama', kind: 'select', position: 2 },
      { id: TAGS, name: 'Etiketler', kind: 'multi_select', position: 3 },
      { id: OWNER, name: 'Sorumlu', kind: 'person', position: 4 },
      { id: DONE, name: 'Onaylandı', kind: 'checkbox', position: 5 },
      { id: SECOND_TEXT, name: 'Müşteri', kind: 'text', position: 0, project: SECOND_PROJECT },
      {
        id: FOREIGN_TEXT,
        name: 'Müşteri',
        kind: 'text',
        position: 0,
        project: FOREIGN_PROJECT,
        workspace: OTHER_WORKSPACE,
      },
    ] satisfies FieldRow[])
      expect(await refusal(field(db, row))).toBe('none');
    for (const row of [
      { id: STAGE_OPEN, field: STAGE, name: 'Açık', position: 0 },
      { id: STAGE_SHUT, field: STAGE, name: 'Kapalı', position: 1 },
      { id: TAG_RED, field: TAGS, name: 'Kırmızı', position: 0, tone: 'red' },
      { id: TAG_BLUE, field: TAGS, name: 'Mavi', position: 1, tone: 'blue' },
    ])
      expect(await refusal(option(db, row))).toBe('none');
  };

  test(
    'no project or item changes; the database holds a field’s name, kind and number format, an option to its field, and a value to its item’s project and workspace and to the column its field’s kind fills; a move out of the project is refused while values stay; deletes cascade as the header says; and the way back rehearses',
    async () => {
      const db = await withChat();
      try {
        await migrated(db, [...setsNamedBy('chat'), atIdeas()]);
        await seed(db);
        const before = await sql<{ line: string }>`
          select (to_jsonb(w) - ${TRASH_COLUMNS})::text as line from work_items w
          union all select to_jsonb(p)::text from projects p order by 1`.execute(db);

        await migrated(db, setsNamedBy('chat,projects'));
        const after = await sql<{ line: string }>`
          select (to_jsonb(w) - ${TRASH_COLUMNS})::text as line from work_items w
          union all select to_jsonb(p)::text from projects p order by 1`.execute(db);
        expect(after.rows).toEqual(before.rows);
        expect(await tables(db)).toEqual(NEW_TABLES);
        expect(await indexes(db)).toEqual([
          'idx_project_field_options_workspace',
          'idx_project_fields_created_by',
          'idx_work_item_field_choices_field',
          'idx_work_item_field_choices_option',
          'idx_work_item_field_choices_workspace',
          'idx_work_item_field_values_field',
          'idx_work_item_field_values_user',
          'idx_work_item_field_values_workspace',
          'project_field_options_field_option',
          'project_field_options_name_key',
          'project_field_options_pkey',
          'project_field_options_position',
          'project_fields_name_key',
          'project_fields_pkey',
          'project_fields_position',
          'project_fields_project_field_kind',
          'project_fields_workspace_field_kind',
          'work_item_field_choices_pkey',
          'work_item_field_choices_position',
          'work_item_field_values_pkey',
        ]);

        await define(db);
        // One name a project, by its key; another project holds its own.
        expect(
          await refusal(
            field(db, {
              id: crypto.randomUUID(),
              name: 'MÜŞTERİ',
              key: 'müşteri',
              kind: 'date',
              position: 6,
            }),
          ),
        ).toBe(UNIQUE_VIOLATION_CODE);
        // One field a place.
        expect(
          await refusal(
            field(db, { id: crypto.randomUUID(), name: 'Aynı yer', kind: 'date', position: 1 }),
          ),
        ).toBe(UNIQUE_VIOLATION_CODE);
        // A name of one to forty characters, a kind of the nine, a place not below zero, and a number's format with it alone.
        for (const wrong of [
          { name: '', kind: 'date' },
          { name: 'ş'.repeat(41), kind: 'date' },
          { name: 'Formül', kind: 'formula' },
          { name: 'Eksi', kind: 'date', position: -1 },
          { name: 'Biçimsiz', kind: 'number' },
          { name: 'Ondalıksız', kind: 'number', format: 'plain' },
          { name: 'Biçimli tarih', kind: 'date', format: 'plain', decimals: 0 },
          { name: 'Kurusuz', kind: 'number', format: 'currency', decimals: 2 },
          { name: 'Kurlu yüzde', kind: 'number', format: 'percent', currency: 'EUR', decimals: 0 },
          { name: 'Küçük kur', kind: 'number', format: 'currency', currency: 'try', decimals: 2 },
          { name: 'Beş ondalık', kind: 'number', format: 'plain', decimals: 5 },
          { name: 'Bilimsel', kind: 'number', format: 'scientific', decimals: 2 },
        ])
          expect(
            await refusal(
              field(db, { id: crypto.randomUUID(), position: 7, ...wrong } satisfies FieldRow),
            ),
          ).toBe(CHECK_VIOLATION_CODE);
        // A field of another workspace's project is never made under this one, nor this one's under another.
        for (const wrong of [
          { project: FOREIGN_PROJECT },
          { project: PROJECT, workspace: OTHER_WORKSPACE },
        ])
          expect(
            await refusal(
              field(db, {
                id: crypto.randomUUID(),
                name: 'Sızma',
                kind: 'date',
                position: 8,
                ...wrong,
              }),
            ),
          ).toBe(FOREIGN_KEY_VIOLATION_CODE);

        // An option: one name and one place a field, a tone of the eight, under its field's workspace only.
        expect(
          await refusal(
            option(db, { id: crypto.randomUUID(), field: STAGE, name: 'AÇIK', position: 2 }),
          ),
        ).toBe('none');
        expect(
          await refusal(
            option(db, { id: crypto.randomUUID(), field: STAGE, name: 'Açık', position: 3 }),
          ),
        ).toBe(UNIQUE_VIOLATION_CODE);
        expect(
          await refusal(
            option(db, { id: crypto.randomUUID(), field: STAGE, name: 'Yarım', position: 0 }),
          ),
        ).toBe(UNIQUE_VIOLATION_CODE);
        expect(
          await refusal(
            option(db, {
              id: crypto.randomUUID(),
              field: STAGE,
              name: 'Turuncu',
              position: 4,
              tone: 'orange',
            }),
          ),
        ).toBe(CHECK_VIOLATION_CODE);
        expect(
          await refusal(
            option(db, {
              id: crypto.randomUUID(),
              field: STAGE,
              name: 'Sızma',
              position: 5,
              workspace: OTHER_WORKSPACE,
            }),
          ),
        ).toBe(FOREIGN_KEY_VIOLATION_CODE);
        // Only a select or a multi-select has options, each of its own field's kind: not a text, nor a select's under another kind.
        expect(
          await refusal(
            option(db, {
              id: crypto.randomUUID(),
              field: TEXT,
              name: 'Metin seçeneği',
              position: 0,
              kind: 'text',
            }),
          ),
        ).toBe(CHECK_VIOLATION_CODE);
        for (const [field, kind] of [
          [TEXT, 'select'],
          [STAGE, 'multi_select'],
        ] as const)
          expect(
            await refusal(
              option(db, { id: crypto.randomUUID(), field, name: 'Yanlış tür', position: 6, kind }),
            ),
          ).toBe(FOREIGN_KEY_VIOLATION_CODE);

        // A value of each kind with one value, in the column its kind fills.
        for (const row of [
          { item: A, field: TEXT, kind: 'text', text: 'Ege Lojistik' },
          { item: A, field: AMOUNT, kind: 'number', number: '-99999999999.9999' },
          { item: B, field: AMOUNT, kind: 'number', number: '1250.5' },
          { item: A, field: OWNER, kind: 'person', user: AYSE },
          { item: A, field: DONE, kind: 'checkbox' },
          { item: C, field: SECOND_TEXT, kind: 'text', text: 'İç', project: SECOND_PROJECT },
        ] satisfies ValueRow[])
          expect(await refusal(value(db, row))).toBe('none');
        // One value an item and a field.
        expect(
          await refusal(value(db, { item: A, field: TEXT, kind: 'text', text: 'İkinci' })),
        ).toBe(UNIQUE_VIOLATION_CODE);
        // The kind's column and no other, within the kind's length; a checkbox's row fills none.
        for (const wrong of [
          { field: TEXT, kind: 'text', text: '' },
          { field: TEXT, kind: 'text', text: 'ş'.repeat(201) },
          { field: TEXT, kind: 'text' },
          { field: TEXT, kind: 'text', text: 'Ege', number: '1' },
          { field: AMOUNT, kind: 'number' },
          { field: AMOUNT, kind: 'number', number: '1', text: '1' },
          { field: OWNER, kind: 'person', user: null },
          { field: OWNER, kind: 'person', user: AYSE, date: '2026-12-20' },
          { field: DONE, kind: 'checkbox', text: 'evet' },
          { field: DONE, kind: 'checkbox', number: '1' },
        ])
          expect(await refusal(value(db, { item: B, ...wrong }))).toBe(CHECK_VIOLATION_CODE);
        // Eleven digits before the point: twelve do not fit the column.
        expect(
          await refusal(
            value(db, { item: B, field: AMOUNT, kind: 'number', number: '100000000000' }),
          ),
        ).toBe(NUMERIC_OUT_OF_RANGE_CODE);
        // A select's options are not a value of their own, and a kind of no value-row is no row.
        expect(await refusal(value(db, { item: B, field: STAGE, kind: 'select' }))).toBe(
          CHECK_VIOLATION_CODE,
        );
        // Every mix of another kind, field, project or workspace is unrepresentable.
        for (const wrong of [
          // A value naming its field by another kind than the field's.
          { item: B, field: TEXT, kind: 'url', text: 'https://purlay.test' },
          // Another project's field on this project's item, named under either project.
          { item: B, field: SECOND_TEXT, kind: 'text', text: 'Sızma' },
          { item: B, field: SECOND_TEXT, kind: 'text', text: 'Sızma', project: SECOND_PROJECT },
          // This project's field on another project's item.
          { item: C, field: TEXT, kind: 'text', text: 'Sızma' },
          // Another workspace's item or field, named under either workspace.
          { item: FOREIGN, field: TEXT, kind: 'text', text: 'Sızma' },
          {
            item: B,
            field: FOREIGN_TEXT,
            kind: 'text',
            text: 'Sızma',
            project: FOREIGN_PROJECT,
          },
          { item: B, field: TEXT, kind: 'text', text: 'Sızma', workspace: OTHER_WORKSPACE },
        ] satisfies ValueRow[])
          expect(await refusal(value(db, wrong))).toBe(FOREIGN_KEY_VIOLATION_CODE);
        expect(
          await refusal(
            value(db, {
              item: FOREIGN,
              field: FOREIGN_TEXT,
              kind: 'text',
              text: 'Öteki',
              project: FOREIGN_PROJECT,
              workspace: OTHER_WORKSPACE,
            }),
          ),
        ).toBe('none');

        // Ticks: a select's one option at the first place, a multi-select's in order, each once and one a place.
        expect(
          await refusal(
            tick(db, { item: A, field: STAGE, kind: 'select', option: STAGE_OPEN, position: 0 }),
          ),
        ).toBe('none');
        expect(
          await refusal(
            tick(db, { item: A, field: STAGE, kind: 'select', option: STAGE_SHUT, position: 1 }),
          ),
        ).toBe(CHECK_VIOLATION_CODE);
        expect(
          await refusal(
            tick(db, { item: A, field: STAGE, kind: 'select', option: STAGE_SHUT, position: 0 }),
          ),
        ).toBe(UNIQUE_VIOLATION_CODE);
        for (const [position, chosen] of [TAG_BLUE, TAG_RED].entries())
          expect(
            await refusal(
              tick(db, { item: A, field: TAGS, kind: 'multi_select', option: chosen, position }),
            ),
          ).toBe('none');
        expect(
          await refusal(
            tick(db, { item: A, field: TAGS, kind: 'multi_select', option: TAG_RED, position: 2 }),
          ),
        ).toBe(UNIQUE_VIOLATION_CODE);
        expect(
          await refusal(
            tick(db, {
              item: B,
              field: TAGS,
              kind: 'multi_select',
              option: TAG_RED,
              position: 50,
            }),
          ),
        ).toBe(CHECK_VIOLATION_CODE);
        for (const wrong of [
          // Another field's option.
          { item: B, field: TAGS, kind: 'multi_select', option: STAGE_OPEN, position: 0 },
          // The field by another kind than its own: a multi-select read as a select.
          { item: B, field: TAGS, kind: 'select', option: TAG_RED, position: 0 },
          // This project's field on another project's item, and on another workspace's.
          { item: C, field: STAGE, kind: 'select', option: STAGE_OPEN, position: 0 },
          { item: FOREIGN, field: STAGE, kind: 'select', option: STAGE_OPEN, position: 0 },
          {
            item: B,
            field: STAGE,
            kind: 'select',
            option: STAGE_OPEN,
            position: 0,
            workspace: OTHER_WORKSPACE,
          },
        ])
          expect(await refusal(tick(db, wrong))).toBe(FOREIGN_KEY_VIOLATION_CODE);
        expect(await values(db)).toEqual([
          '1:1:Ege Lojistik',
          '1:2:-99999999999.9999',
          '1:5:1',
          '1:6:ticked',
          '2:2:1250.5000',
          '3:7:İç',
          '4:8:Öteki',
        ]);
        expect(await ticks(db)).toEqual(['1:3:0:1', '1:4:0:4', '1:4:1:3']);
        const unvalidated = await sql<{ name: string }>`
          select conname as name from pg_constraint
           where conrelid = any(${NEW_TABLES}::regclass[]) and not convalidated`.execute(db);
        expect(unvalidated.rows).toEqual([]);

        // An item does not leave its project holding its values or ticks: the move takes them off first.
        const leave = sql`update work_items set project_id = null, type_id = null, status_id = null, number = null,
                                 rank = null where id = ${A}`;
        expect(await refusal(leave.execute(db))).toBe(FOREIGN_KEY_VIOLATION_CODE);
        await sql`delete from work_item_field_values where work_item_id = ${A}`.execute(db);
        expect(await refusal(leave.execute(db))).toBe(FOREIGN_KEY_VIOLATION_CODE);
        await sql`delete from work_item_field_choices where work_item_id = ${A}`.execute(db);
        expect(await refusal(leave.execute(db))).toBe('none');

        // An option's delete takes its ticks; a field's, its values, ticks and options; an item's, its own.
        await tick(db, {
          item: B,
          field: TAGS,
          kind: 'multi_select',
          option: TAG_RED,
          position: 0,
        });
        await tick(db, {
          item: B,
          field: TAGS,
          kind: 'multi_select',
          option: TAG_BLUE,
          position: 1,
        });
        await tick(db, { item: B, field: STAGE, kind: 'select', option: STAGE_SHUT, position: 0 });
        await value(db, { item: B, field: OWNER, kind: 'person', user: AYSE });
        await sql`delete from project_field_options where id = ${TAG_RED}`.execute(db);
        expect(await ticks(db)).toEqual(['2:3:0:2', '2:4:1:4']);
        await sql`delete from project_fields where id = ${STAGE}`.execute(db);
        expect(await ticks(db)).toEqual(['2:4:1:4']);
        const options = await sql<{ n: string }>`
          select count(*)::text as n from project_field_options where field_id = ${STAGE}`.execute(
          db,
        );
        expect(options.rows[0]?.n).toBe('0');
        // A person's row goes if the account's row ever does; its field's maker is then nobody. (An erasure soft-deletes the
        // account, so the value keeps naming it: D-457 point 10.)
        await sql`delete from users where id = ${AYSE}`.execute(db);
        expect(await values(db)).toEqual(['2:2:1250.5000', '3:7:İç', '4:8:Öteki']);
        const makers = await sql<{ created_by: string | null }>`
          select distinct created_by from project_fields`.execute(db);
        expect(makers.rows).toEqual([{ created_by: null }]);
        await sql`delete from work_items where id = ${B}`.execute(db);
        expect(await values(db)).toEqual(['3:7:İç', '4:8:Öteki']);
        expect(await ticks(db)).toEqual([]);
        // A project's delete takes its fields and values; the workspace's delete, the purge's last step, takes the rest.
        await sql`delete from projects where id = ${SECOND_PROJECT}`.execute(db);
        expect(await values(db)).toEqual(['4:8:Öteki']);
        await sql`delete from workspaces where id = ${OTHER_WORKSPACE}`.execute(db);
        expect(await values(db)).toEqual([]);
        expect(await fields(db)).toEqual([
          '1:Etiketler',
          '1:Müşteri',
          '1:Onaylandı',
          '1:Sorumlu',
          '1:Tutar',
        ]);

        // Run again, nothing is pending and nothing changes.
        await migrated(db, setsNamedBy('chat,projects'));
        expect(await tables(db)).toEqual(NEW_TABLES);

        // The way back the header gives: the four tables go, every field and value with them; every item stays.
        await sql`insert into users (id, email, username, display_name)
            values (${AYSE}, 'ayse-0031b@example.test', 'ayse0031b', 'Ayşe Yılmaz')`.execute(db);
        for (const statement of splitStatements(downOf(fileText())))
          await sql.raw(statement).execute(db);
        expect(await tables(db)).toEqual([]);
        const items = await sql<{ id: string }>`select id from work_items order by id`.execute(db);
        expect(items.rows).toEqual([{ id: A }]);
        // And forward again, in a transaction as the migrator runs it.
        await db.transaction().execute(async (transaction) => {
          for (const statement of splitStatements(fileText()))
            await sql.raw(statement).execute(transaction);
        });
        expect(await tables(db)).toEqual(NEW_TABLES);
        expect(
          await refusal(field(db, { id: TEXT, name: 'Müşteri', kind: 'text', position: 0 })),
        ).toBe('none');
      } finally {
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );
});

describe('integration: a work item’s GitHub issue and the attempts to open one (projects/0032, D-454)', () => {
  const WORKSPACE = '00000000-0000-7000-8000-00000000b321';
  const OTHER_WORKSPACE = '00000000-0000-7000-8000-00000000b322';
  const AYSE = '00000000-0000-7000-8000-00000000a321';
  const PROJECT = '00000000-0000-7000-8000-00000000c321';
  const FOREIGN_PROJECT = '00000000-0000-7000-8000-00000000c322';
  const A = '00000000-0000-7000-8000-00000000d321';
  const B = '00000000-0000-7000-8000-00000000d322';
  const FOREIGN = '00000000-0000-7000-8000-00000000d323';
  const NEW_TABLES = ['work_item_github_links', 'work_item_github_operations'];
  const DIGEST = 'a'.repeat(64);
  const made: string[] = [];
  afterAll(() => {
    for (const directory of made.splice(0)) rmSync(directory, { recursive: true, force: true });
  });

  /** The projects set as the fields left it: its files up to `0031`, under the set's own id. */
  const atFields = (): MigrationSet => {
    const directory = mkdtempSync(join(tmpdir(), 'projects-0031-'));
    const source = join(import.meta.dir, '../migrations/projects');
    for (const file of readdirSync(source).filter((name) => /^00([0-2]\d|3[01])_/.test(name)))
      copyFileSync(join(source, file), join(directory, file));
    made.push(directory);
    return { id: 'projects', directory };
  };

  const fileText = (): string =>
    readFileSync(
      join(import.meta.dir, '../migrations/projects', '0032_projects_work_item_github.sql'),
      'utf8',
    );

  /** The header's way back, as written in the file: the statements indented under its "Undone by" paragraph. */
  const downOf = (text: string): string =>
    text
      .slice(text.indexOf('Undone by'))
      .split('\n')
      .filter((line) => /^-- {3}/.test(line))
      .map((line) => line.replace(/^-- {3}/, ''))
      .join('\n');

  const refusal = async (attempt: Promise<unknown>): Promise<string> => {
    try {
      await attempt;
      return 'none';
    } catch (error) {
      return (error as { code?: string }).code ?? 'unknown';
    }
  };

  interface LinkRow {
    readonly item: string;
    readonly number: number;
    readonly workspace?: string;
    readonly repository?: number;
    readonly kind?: string;
    readonly state?: string;
    readonly origin?: string;
    readonly title?: string;
  }

  const link = (db: Kysely<unknown>, row: LinkRow): Promise<unknown> =>
    sql`insert into work_item_github_links (work_item_id, workspace_id, repository_id, repository_full_name, kind,
                                            number, title, state, state_at, origin, created_by)
        values (${row.item}, ${row.workspace ?? WORKSPACE}, ${row.repository ?? 77}, 'acme/api',
                ${row.kind ?? 'issue'}, ${row.number}, ${row.title ?? 'Karanlık mod'}, ${row.state ?? 'open'},
                now(), ${row.origin ?? 'created'}, ${AYSE})`.execute(db);

  interface OperationRow {
    readonly item: string;
    readonly status: string;
    readonly workspace?: string;
    readonly request?: string;
    readonly reason?: string | null;
    readonly issue?: number | null;
    readonly digest?: string;
  }

  const operation = (db: Kysely<unknown>, row: OperationRow): Promise<unknown> => {
    const request = row.request ?? crypto.randomUUID();
    return sql`insert into work_item_github_operations (id, workspace_id, work_item_id, actor_id, client_request_id,
                                                        content_digest, repository_id, repository_full_name, marker,
                                                        status, reason, issue_number, created_at, updated_at)
        values (${crypto.randomUUID()}, ${row.workspace ?? WORKSPACE}, ${row.item}, ${AYSE}, ${request},
                ${row.digest ?? DIGEST}, 77, 'acme/api', ${`<!-- purlay:${request} -->`}, ${row.status},
                ${row.reason ?? null}, ${row.issue ?? null}, now(), now())`.execute(db);
  };

  const links = async (db: Kysely<unknown>): Promise<readonly string[]> =>
    (
      await sql<{ line: string }>`
        select right(work_item_id::text, 1) || ':' || kind || ':' || number || ':' || coalesce(right(created_by::text, 1), '-')
               as line
          from work_item_github_links order by 1`.execute(db)
    ).rows.map((row) => row.line);

  const operations = async (db: Kysely<unknown>): Promise<readonly string[]> =>
    (
      await sql<{ line: string }>`
        select right(work_item_id::text, 1) || ':' || status as line
          from work_item_github_operations order by 1`.execute(db)
    ).rows.map((row) => row.line);

  const tables = async (db: Kysely<unknown>): Promise<readonly string[]> =>
    (
      await sql<{ name: string }>`
        select table_name as name from information_schema.tables
         where table_schema = current_schema() and table_name = any(${NEW_TABLES})
         order by 1`.execute(db)
    ).rows.map((row) => row.name);

  const indexes = async (db: Kysely<unknown>): Promise<readonly string[]> =>
    (
      await sql<{ name: string }>`
        select indexname as name from pg_indexes
         where schemaname = current_schema() and tablename = any(${NEW_TABLES})
         order by 1`.execute(db)
    ).rows.map((row) => row.name);

  /** A project of the workspace with two items, and one of another workspace with one. */
  const seed = async (db: Kysely<unknown>): Promise<void> => {
    await sql`insert into users (id, email, username, display_name)
        values (${AYSE}, 'ayse-0032@example.test', 'ayse0032', 'Ayşe Yılmaz')`.execute(db);
    await sql`insert into workspaces (id, name, slug) values
        (${WORKSPACE}, 'Acme', 'acme-0032'), (${OTHER_WORKSPACE}, 'Öteki', 'oteki-0032')`.execute(
      db,
    );
    await sql`insert into projects (id, workspace_id, name, key, last_item_number) values
        (${PROJECT}, ${WORKSPACE}, 'İzmir', 'IZM', 2), (${FOREIGN_PROJECT}, ${OTHER_WORKSPACE}, 'Başka', 'BSK', 1)`.execute(
      db,
    );
    for (const [project, workspace] of [
      [PROJECT, WORKSPACE],
      [FOREIGN_PROJECT, OTHER_WORKSPACE],
    ] as const) {
      const type = crypto.randomUUID();
      const status = crypto.randomUUID();
      await sql`insert into project_types (id, workspace_id, project_id, name, position, glyph)
          values (${type}, ${workspace}, ${project}, 'Görev', 0, 'task')`.execute(db);
      await sql`insert into project_statuses (id, workspace_id, project_id, name, position, category)
          values (${status}, ${workspace}, ${project}, 'Yapılacak', 0, 'open')`.execute(db);
      const items = project === PROJECT ? [A, B] : [FOREIGN];
      for (const [index, id] of items.entries())
        await sql`insert into work_items (id, workspace_id, title, project_id, type_id, status_id, number, rank)
            values (${id}, ${workspace}, 'İş', ${project}, ${type}, ${status}, ${index + 1},
                    ${index === 0 ? 'V' : 'W'})`.execute(db);
    }
  };

  test(
    'no item changes; the database holds one link an item and a GitHub item to one item of a workspace, a merge to a pull request and an opening to an issue, one undecided attempt an item and an attempt’s issue and reason to its status; deletes cascade as the header says; and the way back rehearses',
    async () => {
      const db = await withChat();
      try {
        await migrated(db, [...setsNamedBy('chat'), atFields()]);
        await seed(db);
        const before = await sql<{ line: string }>`
          select (to_jsonb(w) - ${TRASH_COLUMNS})::text as line from work_items w order by 1`.execute(
          db,
        );

        await migrated(db, setsNamedBy('chat,projects'));
        const after = await sql<{ line: string }>`
          select (to_jsonb(w) - ${TRASH_COLUMNS})::text as line from work_items w order by 1`.execute(
          db,
        );
        expect(after.rows).toEqual(before.rows);
        expect(await tables(db)).toEqual(NEW_TABLES);
        expect(await indexes(db)).toEqual([
          'idx_work_item_github_links_created_by',
          'idx_work_item_github_operations_actor',
          'idx_work_item_github_operations_item',
          'idx_work_item_github_operations_undecided',
          'idx_work_item_github_operations_updated',
          'work_item_github_links_github_item',
          'work_item_github_links_pkey',
          'work_item_github_operations_pkey',
          'work_item_github_operations_request',
        ]);

        // A link: one an item; a GitHub item linked to one item of a workspace, and to another workspace's item too.
        expect(await refusal(link(db, { item: A, number: 12 }))).toBe('none');
        expect(await refusal(link(db, { item: A, number: 13 }))).toBe(UNIQUE_VIOLATION_CODE);
        expect(await refusal(link(db, { item: B, number: 12 }))).toBe(UNIQUE_VIOLATION_CODE);
        expect(
          await refusal(link(db, { item: B, number: 12, kind: 'pull', origin: 'linked' })),
        ).toBe('none');
        expect(
          await refusal(link(db, { item: FOREIGN, number: 12, workspace: OTHER_WORKSPACE })),
        ).toBe('none');
        await sql`delete from work_item_github_links where work_item_id in (${B}, ${FOREIGN})`.execute(
          db,
        );
        // Another workspace's item, named under this workspace, is not a key that holds.
        expect(await refusal(link(db, { item: FOREIGN, number: 14 }))).toBe(
          FOREIGN_KEY_VIOLATION_CODE,
        );
        // Merged is a pull request's; an opening from an item is an issue's; a title GitHub's length at most.
        expect(await refusal(link(db, { item: B, number: 15, state: 'merged' }))).toBe(
          CHECK_VIOLATION_CODE,
        );
        expect(await refusal(link(db, { item: B, number: 15, kind: 'pull' }))).toBe(
          CHECK_VIOLATION_CODE,
        );
        expect(await refusal(link(db, { item: B, number: 15, title: 'ş'.repeat(257) }))).toBe(
          CHECK_VIOLATION_CODE,
        );
        expect(await refusal(link(db, { item: B, number: 15, repository: 0 }))).toBe(
          CHECK_VIOLATION_CODE,
        );
        expect(await refusal(link(db, { item: B, number: 0 }))).toBe(CHECK_VIOLATION_CODE);
        expect(
          await refusal(
            link(db, {
              item: B,
              number: 15,
              kind: 'pull',
              state: 'merged',
              origin: 'linked',
              title: 'ş'.repeat(256),
            }),
          ),
        ).toBe('none');

        // An attempt: one undecided an item, whoever made it; a decided one leaves room for the next.
        const request = crypto.randomUUID();
        expect(await refusal(operation(db, { item: A, status: 'pending', request }))).toBe('none');
        expect(await refusal(operation(db, { item: A, status: 'unknown' }))).toBe(
          UNIQUE_VIOLATION_CODE,
        );
        expect(await refusal(operation(db, { item: B, status: 'pending', request }))).toBe(
          UNIQUE_VIOLATION_CODE,
        );
        expect(await refusal(operation(db, { item: A, status: 'created', issue: 12 }))).toBe(
          'none',
        );
        expect(
          await refusal(operation(db, { item: A, status: 'refused', reason: 'no-access' })),
        ).toBe('none');
        // A created attempt names its issue; a refused one its reason; nothing else either.
        expect(await refusal(operation(db, { item: B, status: 'created' }))).toBe(
          CHECK_VIOLATION_CODE,
        );
        expect(await refusal(operation(db, { item: B, status: 'refused' }))).toBe(
          CHECK_VIOLATION_CODE,
        );
        expect(
          await refusal(operation(db, { item: B, status: 'pending', reason: 'no-access' })),
        ).toBe(CHECK_VIOLATION_CODE);
        expect(await refusal(operation(db, { item: B, status: 'unknown', issue: 3 }))).toBe(
          CHECK_VIOLATION_CODE,
        );
        expect(await refusal(operation(db, { item: B, status: 'waiting' }))).toBe(
          CHECK_VIOLATION_CODE,
        );
        expect(
          await refusal(operation(db, { item: B, status: 'pending', digest: 'A'.repeat(64) })),
        ).toBe(CHECK_VIOLATION_CODE);
        expect(await refusal(operation(db, { item: FOREIGN, status: 'pending' }))).toBe(
          FOREIGN_KEY_VIOLATION_CODE,
        );
        expect(await operations(db)).toEqual(['1:created', '1:pending', '1:refused']);

        // The account's row gone: its link names nobody, its attempts go. (An erasure soft-deletes the account, so both keep
        // naming it: D-256.)
        expect(await refusal(operation(db, { item: B, status: 'pending' }))).toBe('none');
        await sql`delete from users where id = ${AYSE}`.execute(db);
        expect(await links(db)).toEqual(['1:issue:12:-', '2:pull:15:-']);
        expect(await operations(db)).toEqual([]);
        // An item's delete takes its link; the workspace's delete, the purge's last step, takes the rest.
        await sql`insert into users (id, email, username, display_name)
            values (${AYSE}, 'ayse-0032b@example.test', 'ayse0032b', 'Ayşe Yılmaz')`.execute(db);
        expect(await refusal(operation(db, { item: B, status: 'pending' }))).toBe('none');
        await sql`delete from work_items where id = ${B}`.execute(db);
        expect(await links(db)).toEqual(['1:issue:12:-']);
        expect(await operations(db)).toEqual([]);
        expect(
          await refusal(link(db, { item: FOREIGN, number: 12, workspace: OTHER_WORKSPACE })),
        ).toBe('none');
        await sql`delete from workspaces where id = ${OTHER_WORKSPACE}`.execute(db);
        expect(await links(db)).toEqual(['1:issue:12:-']);

        // Run again, nothing is pending and nothing changes.
        await migrated(db, setsNamedBy('chat,projects'));
        expect(await tables(db)).toEqual(NEW_TABLES);

        // The way back the header gives: both tables go, every link and attempt with them; every item stays.
        for (const statement of splitStatements(downOf(fileText())))
          await sql.raw(statement).execute(db);
        expect(await tables(db)).toEqual([]);
        expect(await indexes(db)).toEqual([]);
        const items = await sql<{ id: string }>`select id from work_items order by id`.execute(db);
        expect(items.rows).toEqual([{ id: A }]);
        // And forward again, in a transaction as the migrator runs it.
        await db.transaction().execute(async (transaction) => {
          for (const statement of splitStatements(fileText()))
            await sql.raw(statement).execute(transaction);
        });
        expect(await tables(db)).toEqual(NEW_TABLES);
        expect(await refusal(link(db, { item: A, number: 12 }))).toBe('none');
      } finally {
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );
});

describe('integration: the trash of work items (projects/0033 and 0034, D-508)', () => {
  const WORKSPACE = '00000000-0000-7000-8000-00000000b331';
  const AYSE = '00000000-0000-7000-8000-00000000a331';
  const PROJECT = '00000000-0000-7000-8000-00000000c331';
  const A = '00000000-0000-7000-8000-00000000d331';
  const B = '00000000-0000-7000-8000-00000000d332';
  const DELETION = '00000000-0000-7000-8000-00000000e331';
  const NEW_INDEXES = ['idx_work_items_deleted_by', 'idx_work_items_trash'];
  const made: string[] = [];
  afterAll(() => {
    for (const directory of made.splice(0)) rmSync(directory, { recursive: true, force: true });
  });

  /** The projects set as the last release left it: its files up to `0032`, under the set's own id. */
  const atGitHub = (): MigrationSet => {
    const directory = mkdtempSync(join(tmpdir(), 'projects-0032-'));
    const source = join(import.meta.dir, '../migrations/projects');
    for (const file of readdirSync(source).filter((name) => /^00([0-2]\d|3[0-2])_/.test(name)))
      copyFileSync(join(source, file), join(directory, file));
    made.push(directory);
    return { id: 'projects', directory };
  };

  const fileText = (name: string): string =>
    readFileSync(join(import.meta.dir, '../migrations/projects', `${name}.sql`), 'utf8');

  /** The header's way back, as written in the file: the statements indented under its "Undone by" paragraph. */
  const downOf = (text: string): string =>
    text
      .slice(text.indexOf('Undone by'))
      .split('\n')
      .filter((line) => /^-- {3}/.test(line))
      .map((line) => line.replace(/^-- {3}/, ''))
      .join('\n');

  const refusal = async (attempt: Promise<unknown>): Promise<string> => {
    try {
      await attempt;
      return 'none';
    } catch (error) {
      return (error as { code?: string }).code ?? 'unknown';
    }
  };

  const NEW_COLUMNS = ['deleted_at', 'deleted_by', 'deleted_from_parent_id', 'deletion_id'];

  const columns = async (db: Kysely<unknown>): Promise<readonly string[]> =>
    (
      await sql<{ name: string }>`
        select column_name as name from information_schema.columns
         where table_schema = current_schema() and table_name = 'work_items' and column_name = any(${NEW_COLUMNS})
         order by 1`.execute(db)
    ).rows.map((row) => row.name);

  const indexes = async (db: Kysely<unknown>): Promise<readonly string[]> =>
    (
      await sql<{ name: string }>`
        select c.relname as name from pg_index i join pg_class c on c.oid = i.indexrelid
         where i.indisvalid and c.relname = any(${NEW_INDEXES}) order by 1`.execute(db)
    ).rows.map((row) => row.name);

  const validated = async (db: Kysely<unknown>): Promise<readonly string[]> =>
    (
      await sql<{ name: string }>`
        select conname as name from pg_constraint
         where convalidated and conname in ('work_items_deleted_by_fkey', 'work_items_trash_shape') order by 1`.execute(
        db,
      )
    ).rows.map((row) => row.name);

  /** Every item as it was before the columns: what the upgrade must not change. */
  const items = async (db: Kysely<unknown>): Promise<readonly string[]> =>
    (
      await sql<{ line: string }>`
        select (to_jsonb(w) - ${NEW_COLUMNS}::text[])::text as line from work_items w order by 1`.execute(
        db,
      )
    ).rows.map((row) => row.line);

  /** A project of two items, the second under the first and worded with every letter Turkish folds, and one item of no project. */
  const asReleased = async (): Promise<Kysely<unknown>> => {
    const db = await withChat();
    await migrated(db, [...setsNamedBy('chat'), atGitHub()]);
    await sql`insert into users (id, email, username, display_name)
        values (${AYSE}, 'ayse-0033@example.test', 'ayse0033', 'Ayşe Yılmaz')`.execute(db);
    await sql`insert into workspaces (id, name, slug) values (${WORKSPACE}, 'Acme', 'acme-0033')`.execute(
      db,
    );
    await sql`insert into projects (id, workspace_id, name, key, last_item_number)
        values (${PROJECT}, ${WORKSPACE}, 'İzmir', 'IZM', 2)`.execute(db);
    const type = crypto.randomUUID();
    const status = crypto.randomUUID();
    await sql`insert into project_types (id, workspace_id, project_id, name, position, glyph)
        values (${type}, ${WORKSPACE}, ${PROJECT}, 'Görev', 0, 'task')`.execute(db);
    await sql`insert into project_statuses (id, workspace_id, project_id, name, position, category)
        values (${status}, ${WORKSPACE}, ${PROJECT}, 'Yapılacak', 0, 'open')`.execute(db);
    await sql`insert into work_items (id, workspace_id, title, project_id, type_id, status_id, number, rank, created_by)
        values (${A}, ${WORKSPACE}, 'ışık İşi', ${PROJECT}, ${type}, ${status}, 1, 'V', ${AYSE})`.execute(
      db,
    );
    await sql`insert into work_items (id, workspace_id, title, project_id, type_id, status_id, number, rank, parent_id,
                                      parent_depth, depth, assignee_id)
        values (${B}, ${WORKSPACE}, 'Alt iş', ${PROJECT}, ${type}, ${status}, 2, 'V', ${A}, 1, 2, ${AYSE})`.execute(
      db,
    );
    await sql`insert into work_items (id, workspace_id, title) values (uuidv7(), ${WORKSPACE}, 'Projesiz')`.execute(
      db,
    );
    return db;
  };

  test(
    'no item changes and none is in the trash; a row in the trash says when and with what it went and one in use neither; the one who deleted it is forgotten with their account; both files run again; and the way back rehearses',
    async () => {
      const db = await asReleased();
      try {
        const before = await items(db);
        expect(before).toHaveLength(3);
        await migrated(db, setsNamedBy('chat,projects'));
        expect(await items(db)).toEqual(before);
        expect(await columns(db)).toEqual(NEW_COLUMNS);
        expect(await indexes(db)).toEqual(NEW_INDEXES);
        expect(await validated(db)).toEqual([
          'work_items_deleted_by_fkey',
          'work_items_trash_shape',
        ]);
        const trashed = await sql<{ count: number }>`
          select count(*)::int as count from work_items where num_nonnulls(deleted_at, deleted_by, deletion_id, deleted_from_parent_id) > 0`.execute(
          db,
        );
        expect(trashed.rows).toEqual([{ count: 0 }]);

        const mark = (set: ReturnType<typeof sql>): Promise<unknown> =>
          sql`update work_items set ${set} where id = ${B}`.execute(db);
        for (const half of [
          sql`deleted_at = now()`,
          sql`deletion_id = ${DELETION}`,
          sql`deleted_by = ${AYSE}`,
          sql`deleted_from_parent_id = ${A}`,
        ])
          expect(await refusal(mark(half))).toBe(CHECK_VIOLATION_CODE);
        expect(
          await refusal(
            mark(sql`deleted_at = now(), deletion_id = ${DELETION}, deleted_by = ${A}`),
          ),
        ).toBe(FOREIGN_KEY_VIOLATION_CODE);
        expect(
          await refusal(
            mark(
              sql`deleted_at = now(), deletion_id = ${DELETION}, deleted_by = ${AYSE}, deleted_from_parent_id = ${A}`,
            ),
          ),
        ).toBe('none');
        await sql`delete from users where id = ${AYSE}`.execute(db);
        const kept = await sql<{ kept: boolean }>`
          select deleted_at is not null and deleted_by is null and deletion_id = ${DELETION} as kept
            from work_items where id = ${B}`.execute(db);
        expect(kept.rows).toEqual([{ kept: true }]);

        // Each file finds nothing left to do, or does it once more, when it is run again by hand.
        const names = ['0033_projects_trash', '0034_projects_trash_indexes'];
        const forward = async (): Promise<void> => {
          for (const name of names)
            for (const statement of splitStatements(fileText(name)))
              await sql.raw(statement).execute(db);
        };
        await forward();
        expect(await indexes(db)).toEqual(NEW_INDEXES);

        // The ways back the headers give, the later file's first: the item in the trash is an item in use again.
        for (const name of names.toReversed())
          for (const statement of splitStatements(downOf(fileText(name))))
            await sql.raw(statement).execute(db);
        expect(await columns(db)).toEqual([]);
        expect(await indexes(db)).toEqual([]);
        expect(await validated(db)).toEqual([]);
        expect(await items(db)).toHaveLength(3);
        await forward();
        expect(await columns(db)).toEqual(NEW_COLUMNS);
        expect(await indexes(db)).toEqual(NEW_INDEXES);
      } finally {
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );

  test(
    'an item is made and one is renamed between every statement of the upgrade, as the running image does, and each write succeeds',
    async () => {
      const db = await asReleased();
      const writer = open(lastScratch());
      try {
        let writes = 0;
        for (const name of ['0033_projects_trash', '0034_projects_trash_indexes'])
          for (const statement of splitStatements(fileText(name))) {
            await sql.raw(statement).execute(db);
            writes += 1;
            await sql`update work_items set title = ${`iş ${String(writes)}`} where id = ${B}`.execute(
              writer,
            );
            await sql`insert into work_items (id, workspace_id, title) values (uuidv7(), ${WORKSPACE}, 'arada')`.execute(
              writer,
            );
          }
        const written = await sql<{ title: string; between: number }>`
          select (select title from work_items where id = ${B}) as title,
                 (select count(*)::int from work_items where title = 'arada') as between`.execute(
          writer,
        );
        expect(written.rows).toEqual([{ title: `iş ${String(writes)}`, between: writes }]);
      } finally {
        await writer.destroy();
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );
});

describe('integration: a project’s item templates (projects/0035, D-516)', () => {
  const WORKSPACE = '00000000-0000-7000-8000-00000000b351';
  const OTHER_WORKSPACE = '00000000-0000-7000-8000-00000000b352';
  const AYSE = '00000000-0000-7000-8000-00000000a351';
  const PROJECT = '00000000-0000-7000-8000-00000000c351';
  const SECOND_PROJECT = '00000000-0000-7000-8000-00000000c352';
  const RELEASE = '00000000-0000-7000-8000-00000000e351';
  const CUSTOMER = '00000000-0000-7000-8000-00000000e352';
  const SECOND_RELEASE = '00000000-0000-7000-8000-00000000e353';
  const NEEDLE = '00000000-0000-7000-8000-00000000e354';
  /** The largest definition the contract takes (`ITEM_TEMPLATE_DEFINITION_MAX_BYTES`), in octets of its compact JSON. */
  const CONTRACT_MAX_BYTES = 57_344;
  const made: string[] = [];
  afterAll(() => {
    for (const directory of made.splice(0)) rmSync(directory, { recursive: true, force: true });
  });

  /** The projects set as the trash left it: its files up to `0034`, under the set's own id. */
  const atTrash = (): MigrationSet => {
    const directory = mkdtempSync(join(tmpdir(), 'projects-0034-'));
    const source = join(import.meta.dir, '../migrations/projects');
    for (const file of readdirSync(source).filter((name) => /^00([0-2]\d|3[0-4])_/.test(name)))
      copyFileSync(join(source, file), join(directory, file));
    made.push(directory);
    return { id: 'projects', directory };
  };

  const fileText = (): string =>
    readFileSync(
      join(import.meta.dir, '../migrations/projects', '0035_projects_item_templates.sql'),
      'utf8',
    );

  /** The header's way back, as written in the file: the statements indented under its "Undone by" paragraph. */
  const downOf = (text: string): string =>
    text
      .slice(text.indexOf('Undone by'))
      .split('\n')
      .filter((line) => /^-- {3}/.test(line))
      .map((line) => line.replace(/^-- {3}/, ''))
      .join('\n');

  const refusal = async (attempt: Promise<unknown>): Promise<string> => {
    try {
      await attempt;
      return 'none';
    } catch (error) {
      return (error as { code?: string }).code ?? 'unknown';
    }
  };

  /** Every row of what the new table points at, whole. */
  const rowsBefore = async (db: Kysely<unknown>): Promise<readonly string[]> =>
    (
      await sql<{ line: string }>`
        select to_jsonb(p)::text as line from projects p
        union all select to_jsonb(u)::text from users u order by 1`.execute(db)
    ).rows.map((row) => row.line);

  const names = async (db: Kysely<unknown>): Promise<readonly string[]> =>
    (
      await sql<{ name: string }>`
        select name from project_item_templates order by project_id, position`.execute(db)
    ).rows.map((row) => row.name);

  const isThere = async (db: Kysely<unknown>): Promise<boolean> =>
    (
      await sql<{ there: boolean }>`
        select to_regclass('project_item_templates') is not null as there`.execute(db)
    ).rows[0]?.there === true;

  interface Template {
    readonly id?: string;
    readonly workspace?: string;
    readonly project?: string;
    readonly name?: string;
    /** As the API computes it (`savedViewNameKey`), never the database: `lower()` follows its locale, and C knows no `Ü`. */
    readonly key?: string;
    readonly definition?: string;
    readonly position?: number;
  }

  const template = (db: Kysely<unknown>, row: Template): Promise<unknown> =>
    sql`insert into project_item_templates
          (id, workspace_id, project_id, name, name_key, definition, position, created_by)
        values (${row.id ?? crypto.randomUUID()}, ${row.workspace ?? WORKSPACE}, ${row.project ?? PROJECT},
                ${row.name ?? 'Başka'}, ${row.key ?? (row.name ?? 'Başka').toLowerCase()}, ${row.definition ?? '{"v":1}'}::jsonb,
                ${row.position ?? 9}, ${AYSE})`.execute(db);

  test(
    'no project and no account changes; a template keeps to its project, its name and its size; an order is written at once; it outlives its maker and goes with its project; and the way back rehearses',
    async () => {
      const db = await withChat();
      try {
        await migrated(db, [...setsNamedBy('chat'), atTrash()]);
        await sql`insert into users (id, email, username, display_name)
            values (${AYSE}, 'ayse-0035@example.test', 'ayse0035', 'Ayşe Yılmaz')`.execute(db);
        await sql`insert into workspaces (id, name, slug) values
            (${WORKSPACE}, 'Acme', 'acme-0035'), (${OTHER_WORKSPACE}, 'Başka', 'baska-0035')`.execute(
          db,
        );
        await sql`insert into projects (id, workspace_id, name, key, lead_id) values
            (${PROJECT}, ${WORKSPACE}, 'İzmir', 'IZM', ${AYSE}), (${SECOND_PROJECT}, ${WORKSPACE}, 'Iğdır', 'IGD', null)`.execute(
          db,
        );
        const before = await rowsBefore(db);
        expect(before).toHaveLength(3);

        await migrated(db, setsNamedBy('chat,projects'));
        expect(await rowsBefore(db)).toEqual(before);
        expect(await names(db)).toEqual([]);

        await template(db, { id: RELEASE, name: 'Sürüm', position: 0 });
        await template(db, { id: CUSTOMER, name: 'Yeni müşteri', position: 1 });
        await template(db, {
          id: SECOND_RELEASE,
          project: SECOND_PROJECT,
          name: 'Sürüm',
          position: 0,
        });
        // A name is one template's in its project, by its key, and free in another; a workspace is the project's own.
        expect(await refusal(template(db, { name: 'SÜRÜM' }))).toBe(UNIQUE_VIOLATION_CODE);
        await template(db, { id: NEEDLE, name: 'İğne', key: 'iğne', position: 2 });
        expect(await refusal(template(db, { name: 'IĞNE', key: 'iğne' }))).toBe(
          UNIQUE_VIOLATION_CODE,
        );
        await sql`delete from project_item_templates where id = ${NEEDLE}`.execute(db);
        expect(await refusal(template(db, { workspace: OTHER_WORKSPACE }))).toBe(
          FOREIGN_KEY_VIOLATION_CODE,
        );
        expect(await refusal(template(db, { name: 'ş'.repeat(61) }))).toBe(CHECK_VIOLATION_CODE);
        // Two on one place are refused when the statement's transaction ends, so an order is written at once.
        expect(await refusal(template(db, { position: 1 }))).toBe(UNIQUE_VIOLATION_CODE);
        await sql`update project_item_templates set position = 1 - position where project_id = ${PROJECT}`.execute(
          db,
        );
        expect(await names(db)).toEqual(['Yeni müşteri', 'Sürüm', 'Sürüm']);

        // A definition is an object. The largest the contract takes is kept, spelled with as many spaces as jsonb can give it.
        expect(await refusal(template(db, { definition: '[]' }))).toBe(CHECK_VIOLATION_CODE);
        const ones = (count: number): string => JSON.stringify({ v: 1, of: Array(count).fill(1) });
        const largest = ones((CONTRACT_MAX_BYTES - ones(1).length) / 2 + 1);
        expect(largest).toHaveLength(CONTRACT_MAX_BYTES);
        expect(
          await refusal(template(db, { name: 'En büyük', definition: largest, position: 2 })),
        ).toBe('none');
        expect(await refusal(template(db, { definition: ones(50_000) }))).toBe(
          CHECK_VIOLATION_CODE,
        );

        // It outlives its maker, and goes with its project and no other.
        await sql`delete from users where id = ${AYSE}`.execute(db);
        const makers = await sql<{ made: number }>`
          select count(created_by)::int as made from project_item_templates`.execute(db);
        expect(makers.rows).toEqual([{ made: 0 }]);
        await sql`delete from projects where id = ${PROJECT}`.execute(db);
        expect(await names(db)).toEqual(['Sürüm']);

        // The way back the header gives: the table goes, and nothing else. And forward again, in a transaction as the migrator runs it.
        const kept = await rowsBefore(db);
        for (const statement of splitStatements(downOf(fileText())))
          await sql.raw(statement).execute(db);
        expect(await isThere(db)).toBe(false);
        expect(await rowsBefore(db)).toEqual(kept);
        await db.transaction().execute(async (transaction) => {
          for (const statement of splitStatements(fileText()))
            await sql.raw(statement).execute(transaction);
        });
        expect(await names(db)).toEqual([]);
      } finally {
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );
});

describe('integration: items that repeat (projects/0036, D-521)', () => {
  const WORKSPACE = '00000000-0000-7000-8000-00000000b361';
  const OTHER_WORKSPACE = '00000000-0000-7000-8000-00000000b362';
  const AYSE = '00000000-0000-7000-8000-00000000a361';
  const PROJECT = '00000000-0000-7000-8000-00000000c361';
  const SECOND_PROJECT = '00000000-0000-7000-8000-00000000c362';
  const TYPE = '00000000-0000-7000-8000-00000000d361';
  const STATUS = '00000000-0000-7000-8000-00000000d362';
  const TEMPLATE = '00000000-0000-7000-8000-00000000e361';
  const REPORT = '00000000-0000-7000-8000-00000000e362';
  const BACKUP = '00000000-0000-7000-8000-00000000e363';
  const FIRST = '00000000-0000-7000-8000-00000000f361';
  const SECOND = '00000000-0000-7000-8000-00000000f362';
  const THEIRS = '00000000-0000-7000-8000-00000000f363';
  const MONDAY = '2027-01-04';
  const NEXT_MONDAY = '2027-01-11';
  const made: string[] = [];
  afterAll(() => {
    for (const directory of made.splice(0)) rmSync(directory, { recursive: true, force: true });
  });

  /** The projects set as the item templates left it: its files up to `0035`, under the set's own id. */
  const atTemplates = (): MigrationSet => {
    const directory = mkdtempSync(join(tmpdir(), 'projects-0035-'));
    const source = join(import.meta.dir, '../migrations/projects');
    for (const file of readdirSync(source).filter((name) => /^00([0-2]\d|3[0-5])_/.test(name)))
      copyFileSync(join(source, file), join(directory, file));
    made.push(directory);
    return { id: 'projects', directory };
  };

  const fileText = (): string =>
    readFileSync(
      join(import.meta.dir, '../migrations/projects', '0036_projects_item_repeats.sql'),
      'utf8',
    );

  /** The header's way back, as written in the file: the statements indented under its "Undone by" paragraph. */
  const downOf = (text: string): string =>
    text
      .slice(text.indexOf('Undone by'))
      .split('\n')
      .filter((line) => /^-- {3}/.test(line))
      .map((line) => line.replace(/^-- {3}/, ''))
      .join('\n');

  const refusal = async (attempt: Promise<unknown>): Promise<string> => {
    try {
      await attempt;
      return 'none';
    } catch (error) {
      return (error as { code?: string }).code ?? 'unknown';
    }
  };

  /** Every row of what the new tables point at and of the table made before them, whole. */
  const rowsBefore = async (db: Kysely<unknown>): Promise<readonly string[]> =>
    (
      await sql<{ line: string }>`
        select to_jsonb(p)::text as line from projects p
        union all select to_jsonb(u)::text from users u
        union all select to_jsonb(i)::text from work_items i
        union all select to_jsonb(t)::text from project_item_templates t order by 1`.execute(db)
    ).rows.map((row) => row.line);

  /** Each day a repeat was made on, with the item that is still there. */
  const runs = async (db: Kysely<unknown>): Promise<readonly string[]> =>
    (
      await sql<{ line: string }>`
        select occurs_on::text || ' ' || coalesce(item_id::text, 'gone') as line
        from project_item_repeat_runs order by repeat_id, occurs_on`.execute(db)
    ).rows.map((row) => row.line);

  const tablesThere = async (db: Kysely<unknown>): Promise<number> =>
    (
      await sql<{ there: number }>`
        select count(*)::int as there from pg_class
        where relkind = 'r' and relname in ('project_item_repeats', 'project_item_repeat_runs')`.execute(
        db,
      )
    ).rows[0]?.there ?? 0;

  interface Repeat {
    readonly id?: string;
    readonly workspace?: string;
    readonly project?: string;
    readonly definition?: string;
    readonly rule?: string;
    readonly startsOn?: string;
    readonly endsOn?: string | null;
    readonly nextOn?: string | null;
    readonly refusedAt?: string | null;
    readonly refusal?: string | null;
  }

  const repeat = (db: Kysely<unknown>, row: Repeat): Promise<unknown> =>
    sql`insert into project_item_repeats
          (id, workspace_id, project_id, definition, rule, starts_on, ends_on, next_on, refused_at, refusal, created_by)
        values (${row.id ?? crypto.randomUUID()}, ${row.workspace ?? WORKSPACE}, ${row.project ?? PROJECT},
                ${row.definition ?? '{"v":1}'}::jsonb, ${row.rule ?? '{"unit":"week","every":1,"weekdays":[1]}'}::jsonb,
                ${row.startsOn ?? MONDAY}, ${row.endsOn ?? null}, ${row.nextOn ?? null}, ${row.refusedAt ?? null},
                ${row.refusal ?? null}, ${AYSE})`.execute(db);

  const run = (
    db: Kysely<unknown>,
    repeatId: string,
    day: string,
    itemId: string | null,
    workspace = WORKSPACE,
  ): Promise<unknown> =>
    sql`insert into project_item_repeat_runs (repeat_id, occurs_on, workspace_id, item_id)
        values (${repeatId}, ${day}, ${workspace}, ${itemId})`.execute(db);

  test(
    'nothing there before changes; a repeat keeps to its project and its days; a day is made once and an item is one repeat’s; the day outlives its item; and the way back rehearses',
    async () => {
      const db = await withChat();
      try {
        await migrated(db, [...setsNamedBy('chat'), atTemplates()]);
        await sql`insert into users (id, email, username, display_name)
            values (${AYSE}, 'ayse-0036@example.test', 'ayse0036', 'Ayşe Yılmaz')`.execute(db);
        await sql`insert into workspaces (id, name, slug) values
            (${WORKSPACE}, 'Acme', 'acme-0036'), (${OTHER_WORKSPACE}, 'Başka', 'baska-0036')`.execute(
          db,
        );
        await sql`insert into projects (id, workspace_id, name, key, lead_id, last_item_number) values
            (${PROJECT}, ${WORKSPACE}, 'İzmir', 'IZM', ${AYSE}, 2), (${SECOND_PROJECT}, ${WORKSPACE}, 'Iğdır', 'IGD', null, 0)`.execute(
          db,
        );
        await sql`insert into project_types (id, workspace_id, project_id, name, position, glyph)
            values (${TYPE}, ${WORKSPACE}, ${PROJECT}, 'Görev', 0, 'task')`.execute(db);
        await sql`insert into project_statuses (id, workspace_id, project_id, name, position, category)
            values (${STATUS}, ${WORKSPACE}, ${PROJECT}, 'Yapılacak', 0, 'open')`.execute(db);
        for (const [number, id] of [FIRST, SECOND].entries())
          await sql`insert into work_items
              (id, workspace_id, project_id, type_id, status_id, title, number, rank, created_by)
            values (${id}, ${WORKSPACE}, ${PROJECT}, ${TYPE}, ${STATUS}, 'Haftalık rapor', ${number + 1},
              ${`a${String(number)}`}, ${AYSE})`.execute(db);
        await sql`insert into project_item_templates
            (id, workspace_id, project_id, name, name_key, definition, position, created_by)
          values (${TEMPLATE}, ${WORKSPACE}, ${PROJECT}, 'Sürüm', 'sürüm', '{"v":1}', 0, ${AYSE})`.execute(
          db,
        );
        const before = await rowsBefore(db);
        expect(before).toHaveLength(6);

        await migrated(db, setsNamedBy('chat,projects'));
        expect(await rowsBefore(db)).toEqual(before);
        expect(await tablesThere(db)).toBe(2);
        expect(await runs(db)).toEqual([]);

        await repeat(db, { id: REPORT, nextOn: NEXT_MONDAY });
        await repeat(db, { id: BACKUP, project: SECOND_PROJECT, endsOn: MONDAY });
        // A workspace is the project's own.
        expect(await refusal(repeat(db, { workspace: OTHER_WORKSPACE }))).toBe(
          FOREIGN_KEY_VIOLATION_CODE,
        );
        // It is due within its days, and ends on none before its first.
        for (const days of [
          { endsOn: '2027-01-03' },
          { nextOn: '2027-01-03' },
          { endsOn: '2027-01-10', nextOn: NEXT_MONDAY },
        ])
          expect({ days, refused: await refusal(repeat(db, days)) }).toEqual({
            days,
            refused: CHECK_VIOLATION_CODE,
          });
        expect(await refusal(repeat(db, { endsOn: NEXT_MONDAY, nextOn: NEXT_MONDAY }))).toBe(
          'none',
        );
        // A refusal has its reason and its time, or neither.
        for (const half of [{ refusedAt: '2027-01-04T00:01:00Z' }, { refusal: 'error' }])
          expect(await refusal(repeat(db, half))).toBe(CHECK_VIOLATION_CODE);
        expect(
          await refusal(repeat(db, { refusedAt: '2027-01-04T00:01:00Z', refusal: 'error' })),
        ).toBe('none');
        // Both documents are objects, and no larger than anything the API takes can be.
        for (const documents of [
          { definition: '[]' },
          { rule: '"weekly"' },
          { definition: JSON.stringify({ of: 'x'.repeat(131_072) }) },
          { rule: JSON.stringify({ of: 'x'.repeat(1_024) }) },
        ])
          expect(await refusal(repeat(db, documents))).toBe(CHECK_VIOLATION_CODE);
        // A reason is a word of the API's, neither empty nor a text.
        const refusedAt = '2027-01-04T00:01:00Z';
        for (const [length, answer] of [
          [0, CHECK_VIOLATION_CODE],
          [32, 'none'],
          [33, CHECK_VIOLATION_CODE],
        ] as const)
          expect({
            length,
            answer: await refusal(repeat(db, { refusedAt, refusal: 'x'.repeat(length) })),
          }).toEqual({ length, answer });
        // What asks what is due, and the export and the purge of the days, find their rows by these.
        const indexes = await sql<{ line: string }>`
          select substring(indexdef from 'INDEX (.*)$') as line from pg_indexes
          where indexname in ('idx_project_item_repeats_due', 'idx_project_item_repeat_runs_workspace')
          order by 1`.execute(db);
        expect(indexes.rows.map((row) => row.line)).toEqual([
          'idx_project_item_repeat_runs_workspace ON public.project_item_repeat_runs USING btree (workspace_id)',
          'idx_project_item_repeats_due ON public.project_item_repeats USING btree (workspace_id, next_on, id)',
        ]);

        // The key alone keeps a day from being made twice, and an item is made by one repeat.
        await run(db, REPORT, MONDAY, FIRST);
        expect(await refusal(run(db, REPORT, MONDAY, SECOND))).toBe(UNIQUE_VIOLATION_CODE);
        expect(await refusal(run(db, REPORT, NEXT_MONDAY, FIRST))).toBe(UNIQUE_VIOLATION_CODE);
        await run(db, REPORT, NEXT_MONDAY, SECOND);
        await run(db, BACKUP, MONDAY, null);
        await run(db, BACKUP, NEXT_MONDAY, null);
        expect(await refusal(run(db, BACKUP, '2027-01-18', null, OTHER_WORKSPACE))).toBe(
          FOREIGN_KEY_VIOLATION_CODE,
        );
        // Nor does a run name an item of another workspace.
        await sql`insert into work_items (id, workspace_id, title, created_by)
          values (${THEIRS}, ${OTHER_WORKSPACE}, 'Başkasının işi', ${AYSE})`.execute(db);
        expect(await refusal(run(db, BACKUP, '2027-01-18', THEIRS))).toBe(
          FOREIGN_KEY_VIOLATION_CODE,
        );
        // An item deleted for good leaves its day behind, in its workspace, so it is not made again.
        await sql`delete from work_items where id = ${FIRST}`.execute(db);
        expect(await runs(db)).toEqual([
          `${MONDAY} gone`,
          `${NEXT_MONDAY} ${SECOND}`,
          `${MONDAY} gone`,
          `${NEXT_MONDAY} gone`,
        ]);
        expect(await refusal(run(db, REPORT, MONDAY, null))).toBe(UNIQUE_VIOLATION_CODE);

        // The way back the header gives, with repeats and their days there: the tables go, and nothing else.
        const kept = await rowsBefore(db);
        const back = async (): Promise<void> => {
          for (const statement of splitStatements(downOf(fileText())))
            await sql.raw(statement).execute(db);
        };
        await back();
        expect(await tablesThere(db)).toBe(0);
        expect(await rowsBefore(db)).toEqual(kept);
        // And forward again, in a transaction as the migrator runs it.
        await db.transaction().execute(async (transaction) => {
          for (const statement of splitStatements(fileText()))
            await sql.raw(statement).execute(transaction);
        });
        expect(await rowsBefore(db)).toEqual(kept);
        expect(await runs(db)).toEqual([]);

        // A repeat outlives who set it, and goes with its project and no other, its days with it.
        await repeat(db, { id: REPORT });
        await repeat(db, { id: BACKUP, project: SECOND_PROJECT });
        await run(db, REPORT, MONDAY, SECOND);
        await run(db, BACKUP, MONDAY, null);
        await sql`delete from users where id = ${AYSE}`.execute(db);
        await sql`delete from projects where id = ${PROJECT}`.execute(db);
        const left = await sql<{ id: string; created_by: string | null }>`
          select id, created_by from project_item_repeats`.execute(db);
        expect(left.rows).toEqual([{ id: BACKUP, created_by: null }]);
        expect(await runs(db)).toEqual([`${MONDAY} gone`]);
      } finally {
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );
});

describe('integration: reminders on an item (projects/0037, D-522)', () => {
  const WORKSPACE = '00000000-0000-7000-8000-00000000b371';
  const OTHER_WORKSPACE = '00000000-0000-7000-8000-00000000b372';
  const AYSE = '00000000-0000-7000-8000-00000000a371';
  const BORA = '00000000-0000-7000-8000-00000000a372';
  const REPORT = '00000000-0000-7000-8000-00000000d371';
  const BACKUP = '00000000-0000-7000-8000-00000000d372';
  const THEIRS = '00000000-0000-7000-8000-00000000d373';
  const ONE = '00000000-0000-7000-8000-00000000e371';
  const MOMENT = '2027-01-04T06:00:00Z';
  const made: string[] = [];
  afterAll(() => {
    for (const directory of made.splice(0)) rmSync(directory, { recursive: true, force: true });
  });

  /** The projects set as the items that repeat left it: its files up to `0036`, under the set's own id. */
  const atRepeats = (): MigrationSet => {
    const directory = mkdtempSync(join(tmpdir(), 'projects-0036-'));
    const source = join(import.meta.dir, '../migrations/projects');
    for (const file of readdirSync(source).filter((name) => /^00([0-2]\d|3[0-6])_/.test(name)))
      copyFileSync(join(source, file), join(directory, file));
    made.push(directory);
    return { id: 'projects', directory };
  };

  const fileText = (): string =>
    readFileSync(
      join(import.meta.dir, '../migrations/projects', '0037_projects_item_reminders.sql'),
      'utf8',
    );

  /** The header's way back, as written in the file: the statements indented under its "Undone by" paragraph. */
  const downOf = (text: string): string =>
    text
      .slice(text.indexOf('Undone by'))
      .split('\n')
      .filter((line) => /^-- {3}/.test(line))
      .map((line) => line.replace(/^-- {3}/, ''))
      .join('\n');

  const refusal = async (attempt: Promise<unknown>): Promise<string> => {
    try {
      await attempt;
      return 'none';
    } catch (error) {
      return (error as { code?: string }).code ?? 'unknown';
    }
  };

  /** Every row of what the new table points at, whole. */
  const rowsBefore = async (db: Kysely<unknown>): Promise<readonly string[]> =>
    (
      await sql<{ line: string }>`
        select to_jsonb(u)::text as line from users u
        union all select to_jsonb(i)::text from work_items i order by 1`.execute(db)
    ).rows.map((row) => row.line);

  const isThere = async (db: Kysely<unknown>): Promise<boolean> =>
    (
      await sql<{ there: boolean }>`
        select to_regclass('work_item_reminders') is not null as there`.execute(db)
    ).rows[0]?.there ?? false;

  interface Reminder {
    readonly id?: string;
    readonly workspace?: string;
    readonly user?: string;
    readonly item?: string;
    readonly at?: string | null;
    readonly before?: number | null;
    readonly toldFor?: string | null;
  }

  const remind = (db: Kysely<unknown>, row: Reminder): Promise<unknown> =>
    sql`insert into work_item_reminders (id, workspace_id, user_id, item_id, remind_at, days_before, told_for)
        values (${row.id ?? crypto.randomUUID()}, ${row.workspace ?? WORKSPACE}, ${row.user ?? AYSE},
                ${row.item ?? REPORT}, ${row.at ?? null}, ${row.before ?? null}, ${row.toldFor ?? null})`.execute(
      db,
    );

  /** Whose reminders are there, of which item. */
  const reminders = async (db: Kysely<unknown>): Promise<readonly string[]> =>
    (
      await sql<{ line: string }>`
        select user_id::text || ' ' || item_id::text as line from work_item_reminders order by 1`.execute(
        db,
      )
    ).rows.map((row) => row.line);

  test(
    'nothing there before changes; a reminder is of one kind, once, of an item of its workspace; an id is its person’s alone; it goes with its item and its person; and the way back rehearses',
    async () => {
      const db = await withChat();
      try {
        await migrated(db, [...setsNamedBy('chat'), atRepeats()]);
        await sql`insert into users (id, email, username, display_name) values
            (${AYSE}, 'ayse-0037@example.test', 'ayse0037', 'Ayşe Yılmaz'),
            (${BORA}, 'bora-0037@example.test', 'bora0037', 'Bora Işık')`.execute(db);
        await sql`insert into workspaces (id, name, slug) values
            (${WORKSPACE}, 'Acme', 'acme-0037'), (${OTHER_WORKSPACE}, 'Başka', 'baska-0037')`.execute(
          db,
        );
        await sql`insert into work_items (id, workspace_id, title, created_by) values
            (${REPORT}, ${WORKSPACE}, 'Haftalık rapor', ${AYSE}),
            (${BACKUP}, ${WORKSPACE}, 'Yedek', ${AYSE}),
            (${THEIRS}, ${OTHER_WORKSPACE}, 'Başkasının işi', ${BORA})`.execute(db);
        const before = await rowsBefore(db);
        expect(before).toHaveLength(5);

        await migrated(db, setsNamedBy('chat,projects'));
        expect(await rowsBefore(db)).toEqual(before);
        expect(await isThere(db)).toBe(true);
        expect(await reminders(db)).toEqual([]);

        // At a moment or before the due date: one of the two, and never both.
        await remind(db, { id: ONE, at: MOMENT });
        await remind(db, { before: 0 });
        expect(await refusal(remind(db, {}))).toBe(CHECK_VIOLATION_CODE);
        expect(await refusal(remind(db, { item: BACKUP, at: MOMENT, before: 1 }))).toBe(
          CHECK_VIOLATION_CODE,
        );
        for (const [days, answer] of [
          [-1, CHECK_VIOLATION_CODE],
          [30, 'none'],
          [31, CHECK_VIOLATION_CODE],
        ] as const)
          expect({ days, answer: await refusal(remind(db, { before: days })) }).toEqual({
            days,
            answer,
          });
        // Only what follows a due date was told for one.
        expect(await refusal(remind(db, { item: BACKUP, at: MOMENT, toldFor: '2027-01-04' }))).toBe(
          CHECK_VIOLATION_CODE,
        );
        expect(await refusal(remind(db, { item: BACKUP, before: 2, toldFor: '2027-01-04' }))).toBe(
          'none',
        );

        // One person has one of an item for one moment, and for one count of days; somebody else has their own.
        expect(await refusal(remind(db, { at: MOMENT }))).toBe(UNIQUE_VIOLATION_CODE);
        expect(await refusal(remind(db, { before: 0 }))).toBe(UNIQUE_VIOLATION_CODE);
        expect(await refusal(remind(db, { user: BORA, at: MOMENT }))).toBe('none');
        // An id somebody has is free to everybody else, so nobody is told that it is taken.
        expect(await refusal(remind(db, { id: ONE, before: 3 }))).toBe(UNIQUE_VIOLATION_CODE);
        expect(await refusal(remind(db, { id: ONE, user: BORA, before: 3 }))).toBe('none');

        // An item is of the reminder's workspace.
        expect(await refusal(remind(db, { item: THEIRS, before: 1 }))).toBe(
          FOREIGN_KEY_VIOLATION_CODE,
        );
        // What the worker reads a workspace by; a read of one person's can use neither.
        const index = await sql<{ line: string }>`
          select substring(indexdef from 'INDEX (.*)$') as line from pg_indexes
          where indexname in ('idx_work_item_reminders_due', 'idx_work_item_reminders_before') order by 1`.execute(
          db,
        );
        expect(index.rows.map((row) => row.line)).toEqual([
          'idx_work_item_reminders_before ON public.work_item_reminders USING btree (workspace_id) WHERE (days_before IS NOT NULL)',
          'idx_work_item_reminders_due ON public.work_item_reminders USING btree (workspace_id, remind_at) WHERE (remind_at IS NOT NULL)',
        ]);

        // The way back the header gives, with reminders there: the table goes, and nothing else.
        for (const statement of splitStatements(downOf(fileText())))
          await sql.raw(statement).execute(db);
        expect(await isThere(db)).toBe(false);
        expect(await rowsBefore(db)).toEqual(before);
        // And forward again, in a transaction as the migrator runs it.
        await db.transaction().execute(async (transaction) => {
          for (const statement of splitStatements(fileText()))
            await sql.raw(statement).execute(transaction);
        });
        expect(await rowsBefore(db)).toEqual(before);
        expect(await reminders(db)).toEqual([]);

        // A reminder goes with its item and with its person, and nobody else's does.
        await remind(db, { at: MOMENT });
        await remind(db, { item: BACKUP, before: 1 });
        await remind(db, { user: BORA, before: 1 });
        await remind(db, { user: BORA, item: BACKUP, before: 1 });
        await sql`delete from work_items where id = ${BACKUP}`.execute(db);
        expect(await reminders(db)).toEqual([`${AYSE} ${REPORT}`, `${BORA} ${REPORT}`]);
        await sql`delete from users where id = ${AYSE}`.execute(db);
        expect(await reminders(db)).toEqual([`${BORA} ${REPORT}`]);
      } finally {
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );
});

describe('integration: a workspace’s own saved views (projects/0038, D-547)', () => {
  const WORKSPACE = '00000000-0000-7000-8000-00000000b381';
  const OTHER_WORKSPACE = '00000000-0000-7000-8000-00000000b382';
  const AYSE = '00000000-0000-7000-8000-00000000a381';
  const BORA = '00000000-0000-7000-8000-00000000a382';
  const ONE = '00000000-0000-7000-8000-00000000e381';
  const FILE = join(import.meta.dir, '../migrations/projects/0038_projects_workspace_views.sql');
  const made: string[] = [];
  afterAll(() => {
    for (const directory of made.splice(0)) rmSync(directory, { recursive: true, force: true });
  });

  /** The projects set as the reminders left it: its files up to `0037`, under the set's own id. */
  const atReminders = (): MigrationSet => {
    const directory = mkdtempSync(join(tmpdir(), 'projects-0037-'));
    const source = join(import.meta.dir, '../migrations/projects');
    for (const file of readdirSync(source).filter((name) => /^00([0-2]\d|3[0-7])_/.test(name)))
      copyFileSync(join(source, file), join(directory, file));
    made.push(directory);
    return { id: 'projects', directory };
  };

  /** The header's way back, as written in the file: the statements indented under its "Undone by" paragraph. */
  const downOf = (text: string): string =>
    text
      .slice(text.indexOf('Undone by'))
      .split('\n')
      .filter((line) => /^-- {3}/.test(line))
      .map((line) => line.replace(/^-- {3}/, ''))
      .join('\n');

  const refusal = async (attempt: Promise<unknown>): Promise<string> => {
    try {
      await attempt;
      return 'none';
    } catch (error) {
      return (error as { code?: string }).code ?? 'unknown';
    }
  };

  /** Every row of what the new table points at, whole. */
  const rowsBefore = async (db: Kysely<unknown>): Promise<readonly string[]> =>
    (
      await sql<{ line: string }>`
        select to_jsonb(u)::text as line from users u
        union all select to_jsonb(w)::text from workspaces w order by 1`.execute(db)
    ).rows.map((row) => row.line);

  const isThere = async (db: Kysely<unknown>): Promise<boolean> =>
    (
      await sql<{ there: boolean }>`
        select to_regclass('workspace_saved_views') is not null as there`.execute(db)
    ).rows[0]?.there ?? false;

  interface View {
    readonly id?: string;
    readonly workspace?: string;
    readonly visibility?: string;
    readonly owner?: string | null;
    readonly by?: string;
    readonly name: string;
    readonly definition?: string;
  }

  const keep = (db: Kysely<unknown>, view: View): Promise<unknown> =>
    sql`insert into workspace_saved_views
          (id, workspace_id, visibility, owner_id, created_by, name, name_key, kind, definition, position)
        values (${view.id ?? crypto.randomUUID()}, ${view.workspace ?? WORKSPACE},
                ${view.visibility ?? 'personal'}, ${view.owner === undefined ? AYSE : view.owner},
                ${view.by ?? AYSE}, ${view.name}, ${view.name}, 'list',
                ${view.definition ?? '{"v":1}'}::jsonb, 0)`.execute(db);

  const shared = (db: Kysely<unknown>, view: View): Promise<unknown> =>
    keep(db, { visibility: 'shared', owner: null, ...view });

  /** Which views are there, and who made each. */
  const views = async (db: Kysely<unknown>): Promise<readonly string[]> =>
    (
      await sql<{ line: string }>`
        select name || ' ' || coalesce(created_by::text, 'nobody') as line
        from workspace_saved_views order by 1`.execute(db)
    ).rows.map((row) => row.line);

  test(
    'nothing there before changes; a view is one person’s or the workspace’s; a name is one in its part, an id in its workspace; a person’s own go with them and a shared one stays; and the way back rehearses',
    async () => {
      const db = await withChat();
      try {
        await migrated(db, [...setsNamedBy('chat'), atReminders()]);
        await sql`insert into users (id, email, username, display_name) values
            (${AYSE}, 'ayse-0038@example.test', 'ayse0038', 'Ayşe Yılmaz'),
            (${BORA}, 'bora-0038@example.test', 'bora0038', 'Bora Işık')`.execute(db);
        await sql`insert into workspaces (id, name, slug) values
            (${WORKSPACE}, 'Acme', 'acme-0038'), (${OTHER_WORKSPACE}, 'Başka', 'baska-0038')`.execute(
          db,
        );
        const before = await rowsBefore(db);
        expect(before).toHaveLength(4);
        expect(await isThere(db)).toBe(false);

        await migrated(db, setsNamedBy('chat,projects'));
        expect(await rowsBefore(db)).toEqual(before);
        expect(await views(db)).toEqual([]);

        // Personal with whose it is, shared with nobody's; and never the one shaped as the other.
        await keep(db, { id: ONE, name: 'hafta' });
        await shared(db, { name: 'hafta' });
        expect(await refusal(keep(db, { name: 'a', owner: null }))).toBe(CHECK_VIOLATION_CODE);
        expect(await refusal(shared(db, { name: 'a', owner: AYSE }))).toBe(CHECK_VIOLATION_CODE);
        expect(await refusal(shared(db, { name: 'a', definition: '[]' }))).toBe(
          CHECK_VIOLATION_CODE,
        );

        // A name is one in a person's own views and in the shared ones; another person and another workspace have their own.
        expect(await refusal(keep(db, { name: 'hafta' }))).toBe(UNIQUE_VIOLATION_CODE);
        expect(await refusal(shared(db, { name: 'hafta', by: BORA }))).toBe(UNIQUE_VIOLATION_CODE);
        expect(await refusal(keep(db, { name: 'hafta', owner: BORA, by: BORA }))).toBe('none');
        expect(await refusal(shared(db, { name: 'hafta', workspace: OTHER_WORKSPACE }))).toBe(
          'none',
        );
        // An id is one workspace's: free to another, so nobody is told that it is taken there.
        expect(await refusal(keep(db, { id: ONE, name: 'başka' }))).toBe(UNIQUE_VIOLATION_CODE);
        expect(
          await refusal(keep(db, { id: ONE, name: 'başka', workspace: OTHER_WORKSPACE })),
        ).toBe('none');

        // The way back the header gives, with views there: the table goes, and nothing else.
        const text = readFileSync(FILE, 'utf8');
        for (const statement of splitStatements(downOf(text))) await sql.raw(statement).execute(db);
        expect(await isThere(db)).toBe(false);
        expect(await rowsBefore(db)).toEqual(before);
        // And forward again, in a transaction as the migrator runs it.
        await db.transaction().execute(async (transaction) => {
          for (const statement of splitStatements(text))
            await sql.raw(statement).execute(transaction);
        });
        expect(await rowsBefore(db)).toEqual(before);
        expect(await views(db)).toEqual([]);

        // A person's own go with them; what they shared stays, made by nobody; a workspace's go with it.
        await keep(db, { name: 'benim' });
        await shared(db, { name: 'ekip' });
        await keep(db, { name: 'boranın', owner: BORA, by: BORA });
        await shared(db, { name: 'orada', workspace: OTHER_WORKSPACE, by: BORA });
        await sql`delete from users where id = ${AYSE}`.execute(db);
        expect(await views(db)).toEqual([`boranın ${BORA}`, 'ekip nobody', `orada ${BORA}`]);
        await sql`delete from workspaces where id = ${OTHER_WORKSPACE}`.execute(db);
        expect(await views(db)).toEqual([`boranın ${BORA}`, 'ekip nobody']);
      } finally {
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );
});

describe('integration: the index of a workspace’s items in due order (projects/0039, D-550)', () => {
  const NAME = 'idx_work_items_workspace_due';
  const FILE = join(import.meta.dir, '../migrations/projects/0039_projects_due_order_index.sql');
  const made: string[] = [];
  afterAll(() => {
    for (const directory of made.splice(0)) rmSync(directory, { recursive: true, force: true });
  });

  /** The projects set as the workspace's views left it: its files up to `0038`, under the set's own id. */
  const atViews = (): MigrationSet => {
    const directory = mkdtempSync(join(tmpdir(), 'projects-0038-'));
    const source = join(import.meta.dir, '../migrations/projects');
    for (const file of readdirSync(source).filter((name) => /^00([0-2]\d|3[0-8])_/.test(name)))
      copyFileSync(join(source, file), join(directory, file));
    made.push(directory);
    return { id: 'projects', directory };
  };

  const indexAsItIs = async (db: Kysely<unknown>): Promise<unknown> =>
    (
      await sql<{ valid: boolean; line: string }>`
        select i.indisvalid as valid, substring(pg_get_indexdef(i.indexrelid) from 'USING (.*)$') as line
        from pg_index i join pg_class c on c.oid = i.indexrelid where c.relname = ${NAME}`.execute(
        db,
      )
    ).rows;

  const BUILT = [{ valid: true, line: 'btree (workspace_id, due_on, id)' }];

  test(
    'a build cut off half way is built again by the next start, and the way back and forward again leave it as it was',
    async () => {
      const db = await withChat();
      try {
        await migrated(db, [...setsNamedBy('chat'), atViews()]);
        const workspace = crypto.randomUUID();
        await sql`insert into workspaces (id, name, slug) values (${workspace}, 'Acme', 'acme-0039')`.execute(
          db,
        );
        await sql`insert into work_items (id, workspace_id, title) select uuidv7(), ${workspace}, 'İş ' || n
          from generate_series(1, 2) as n`.execute(db);
        // What a build that fails on the way leaves under the name: an index that is there and not valid.
        const cutOff = sql.raw(
          `create unique index concurrently ${NAME} on work_items (workspace_id)`,
        );
        expect(
          await cutOff.execute(db).then(
            () => 'built',
            () => 'cut off',
          ),
        ).toBe('cut off');
        expect(await indexAsItIs(db)).toEqual([{ valid: false, line: 'btree (workspace_id)' }]);

        await migrated(db, setsNamedBy('chat,projects'));
        expect(await indexAsItIs(db)).toEqual(BUILT);

        await sql.raw(`drop index concurrently if exists ${NAME}`).execute(db);
        expect(await indexAsItIs(db)).toEqual([]);
        for (const statement of splitStatements(readFileSync(FILE, 'utf8')))
          await sql.raw(statement).execute(db);
        expect(await indexAsItIs(db)).toEqual(BUILT);
      } finally {
        await db.destroy();
      }
    },
    MIGRATING_MS,
  );
});

/** What projects/0033 adds to every item, empty: left out where a test asks that an earlier file changes none. */
const TRASH_COLUMNS = sql`'{deleted_at,deleted_by,deletion_id,deleted_from_parent_id}'::text[]`;
const CHECK_VIOLATION_CODE = '23514';
const FOREIGN_KEY_VIOLATION_CODE = '23503';
const UNIQUE_VIOLATION_CODE = '23505';
const NOT_NULL_VIOLATION_CODE = '23502';
const INVALID_TEXT_CODE = '22P02';
const NUMERIC_OUT_OF_RANGE_CODE = '22003';
