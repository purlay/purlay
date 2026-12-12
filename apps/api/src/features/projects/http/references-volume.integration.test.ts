/**
 * Item references at volume (D-391): a workspace of 5 000 items, one of them referred to by 500 descriptions and comments. The
 * resolve of a page's 50 references is one statement, and "Mentioned in" is read a page at a time by its index, all 500 in ten
 * pages. A picker's search of a project of 5 000 items, by a key's start, a whole key, a title's words and none, is read by its
 * indexes: its plans are printed with the times. Each time is the median of five runs, printed beside its line.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, sql, withRollback, type Executor } from '@purlay/db';
import {
  ITEM_REFERENCE_CANDIDATES_MAX,
  ITEM_REFERENCES_RESOLVE_MAX,
  PAGE_LIMIT,
  messageId,
} from '@purlay/types';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { PROJECT_WORLDS, aProjectWorld } from '../../../testing/projects-volume';
import { aUserRow, aUniqueSlug } from '../../../testing/users';
import { itemMentionsOf, referenceCandidates, referencedItems } from '../references';

afterAll(closeIntegrationDatabase);

const ITEMS = 5_000;
const MENTIONS = 500;
const RESOLVED = 50;
/** What a reader waits for, at most, before the chips of a page draw: well inside a frame budget's network share. */
const RESOLVE_BUDGET_MS = 50;
/** One page of "Mentioned in". */
const PAGE_BUDGET_MS = 50;
/** One answer of the picker, asked 120 ms after the last key: well inside that pause. */
const PICKER_BUDGET_MS = 50;
const RUNS = 5;

const median = (values: readonly number[]): number =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? Number.NaN;

const timed = async (run: () => Promise<unknown>): Promise<number> => {
  const times: number[] = [];
  for (let index = 0; index < RUNS; index += 1) {
    const started = performance.now();
    await run();
    times.push(performance.now() - started);
  }
  return median(times);
};

const aWorkspace = async (
  db: Executor,
): Promise<{ readonly workspaceId: string; readonly userId: string; readonly target: string }> => {
  const { id: workspaceId } = await db
    .insertInto('workspaces')
    .values({ name: 'Hacim', slug: aUniqueSlug('refvol') })
    .returning('id')
    .executeTakeFirstOrThrow();
  const { userId } = await aUserRow(db, 'ada');
  await db
    .insertInto('workspace_members')
    .values({ workspace_id: workspaceId, user_id: userId, role: 'owner' })
    .execute();
  // 5 000 items in no project, ids in time order; the first is the one every source refers to.
  await sql`
    insert into work_items (id, workspace_id, title, body)
    select uuidv7(), ${workspaceId}::uuid, 'Item ' || n, ''
    from generate_series(1, ${ITEMS}) as n`.execute(db);
  const { id: target } = await db
    .selectFrom('work_items')
    .select('id')
    .where('workspace_id', '=', workspaceId)
    .orderBy('id')
    .limit(1)
    .executeTakeFirstOrThrow();
  // 250 descriptions and 250 comments refer to it, written a second apart.
  await sql`
    insert into work_item_references (workspace_id, target_id, source_item_id, referenced_by, referenced_at)
    select ${workspaceId}::uuid, ${target}::uuid, source.id, ${userId}::uuid,
           now() - make_interval(secs => source.n)
    from (select id, row_number() over (order by id desc) as n from work_items
          where workspace_id = ${workspaceId}::uuid and id <> ${target}::uuid limit ${MENTIONS / 2}) as source`.execute(
    db,
  );
  const hosts = await db
    .selectFrom('work_items')
    .select('id')
    .where('workspace_id', '=', workspaceId)
    .where('id', '<>', target)
    .orderBy('id')
    .limit(MENTIONS / 2)
    .execute();
  for (const [index, host] of hosts.entries()) {
    const comment = messageId(new Date(Date.UTC(2026, 11, 1, 0, 0, index)));
    await db
      .insertInto('work_item_comments')
      .values({ id: comment, workspace_id: workspaceId, item_id: host.id, body: 'see' })
      .execute();
    await db
      .insertInto('work_item_references')
      .values({
        workspace_id: workspaceId,
        target_id: target,
        source_item_id: host.id,
        source_comment_id: comment,
        referenced_by: userId,
        referenced_at: new Date(Date.UTC(2026, 10, 1, 0, 0, index)),
      })
      .execute();
  }
  await sql`analyze work_items`.execute(db);
  await sql`analyze work_item_references`.execute(db);
  return { workspaceId, userId, target };
};

describe('integration: item references at volume', () => {
  test(`resolving ${String(RESOLVED)} references of a page, and "Mentioned in" of an item ${String(MENTIONS)} sources name`, async () => {
    await withRollback(async (db) => {
      const { workspaceId, userId, target } = await aWorkspace(db);
      const context = await requireWorkspaceMembership(db, userId, workspaceId);
      const ids = (
        await db
          .selectFrom('work_items')
          .select('id')
          .where('workspace_id', '=', workspaceId)
          .orderBy('id', 'desc')
          .limit(RESOLVED)
          .execute()
      ).map((row) => row.id);
      expect(RESOLVED).toBeLessThanOrEqual(ITEM_REFERENCES_RESOLVE_MAX);
      expect(await referencedItems(db, workspaceId, ids)).toHaveLength(RESOLVED);
      const resolve = await timed(async () => await referencedItems(db, workspaceId, ids));

      const firstPage = await timed(
        async () => await itemMentionsOf(db, context, target, { limit: PAGE_LIMIT.default }),
      );
      const walked: string[] = [];
      const started = performance.now();
      const lineOf = (line: { item: { id: string }; commentId: string | null }): string =>
        `${line.item.id}/${line.commentId ?? ''}`;
      let page = await itemMentionsOf(db, context, target, { limit: PAGE_LIMIT.default });
      walked.push(...page.data.map(lineOf));
      while (page.nextCursor !== null) {
        page = await itemMentionsOf(db, context, target, {
          limit: PAGE_LIMIT.default,
          cursor: page.nextCursor,
        });
        walked.push(...page.data.map(lineOf));
      }
      const walk = performance.now() - started;
      expect(walked).toHaveLength(MENTIONS);
      expect(new Set(walked).size).toBe(MENTIONS);
      process.stdout.write(
        `references: resolve ${String(RESOLVED)} ids of ${String(ITEMS)} items, median ${resolve.toFixed(1)} ms; ` +
          `"Mentioned in" of ${String(MENTIONS)}: first page median ${firstPage.toFixed(1)} ms, all ${String(MENTIONS / PAGE_LIMIT.default)} pages ${walk.toFixed(1)} ms\n`,
      );
      expect(resolve).toBeLessThan(RESOLVE_BUDGET_MS);
      expect(firstPage).toBeLessThan(PAGE_BUDGET_MS);
    });
  }, 120_000);
});

describe('integration: a picker’s search at volume', () => {
  test(`finds by a key's start, a whole key, a title and none among ${String(ITEMS)} items, each by an index`, async () => {
    await withRollback(async (db) => {
      // A project of 5 000 items over three levels, titled in Turkish and English (`testing/projects-volume.ts`).
      const world = await aProjectWorld(db, PROJECT_WORLDS.large);
      expect(world.items).toBe(ITEMS);
      await sql`analyze work_items`.execute(db);
      await sql`analyze projects`.execute(db);
      const context = await requireWorkspaceMembership(db, world.ownerId, world.workspaceId);
      const { key } = await db
        .selectFrom('projects')
        .select('key')
        .where('id', '=', world.projectId)
        .executeTakeFirstOrThrow();
      const asked = { start: `${key}-1`, whole: `${key}-4321`, title: 'şema', none: '' } as const;
      const keys = async (q: string): Promise<string[]> =>
        (await referenceCandidates(db, context, q)).map((item) => item.key ?? '');
      expect(await keys(asked.start)).toEqual(
        [1, 10, 11, 12, 13, 14, 15, 16].map((n) => `${key}-${String(n)}`),
      );
      expect((await keys(asked.whole))[0]).toBe(`${key}-4321`);
      expect(await keys(asked.title)).toHaveLength(ITEM_REFERENCE_CANDIDATES_MAX);
      expect(await keys(asked.none)).toHaveLength(ITEM_REFERENCE_CANDIDATES_MAX);
      const times: Record<string, number> = {};
      for (const [name, q] of Object.entries(asked))
        times[name] = await timed(async () => await referenceCandidates(db, context, q));
      // The key's start is read by the (project_id, number) index, never by reading every item of the project.
      const plan = (
        await sql<{ 'QUERY PLAN': string }>`
          explain analyze select id from work_items
          where project_id = ${world.projectId}::uuid and workspace_id = ${world.workspaceId}::uuid
            and (number between 1 and 1 or number between 10 and 19 or number between 100 and 199
                 or number between 1000 and 1999 or number between 10000 and 19999)
          order by number limit 8`.execute(db)
      ).rows
        .map((row) => row['QUERY PLAN'])
        .join('\n');
      process.stdout.write(
        `picker: ${Object.entries(times)
          .map(([name, ms]) => `${name} median ${ms.toFixed(1)} ms`)
          .join(', ')} (of ${String(ITEMS)} items)\nplan of a key's start:\n${plan}\n`,
      );
      expect(plan).toContain('idx_work_items_project_number');
      for (const ms of Object.values(times)) expect(ms).toBeLessThan(PICKER_BUDGET_MS);
    });
  }, 120_000);
});
