/**
 * The reads that join the items to what names them, planned on every state the statistics of their tables may be in while a large
 * project is written: never analysed, analysed beside the rows and counting none of them, counted (#2837). The overview's own are
 * held the same way beside it (`overview-why.integration.test.ts`). Held to the rows their plans read, never to a time.
 *
 * On a cloned database without autovacuum: the statistics are the whole table's, and say what the test has them say.
 *
 * @needs-modules projects
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  closeIntegrationDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  isTransaction,
  withRollback,
  type ClonedDatabase,
  type Executor,
} from '@purlay/db';
import type { WorkspaceContext } from '../../platform/tenancy';
import { memberAtWork } from '../../testing/at-work';
import { NOW } from '../../testing/doubles';
import { givesUpAfter, mostRowsReadByANode, tablesReadBy } from '../../testing/plan';
import {
  analyzed,
  STATISTICS_STATES,
  statisticsSay,
  vacuumed,
  withoutAutovacuum,
  type StatisticsState,
} from '../../testing/planner-statistics';
import {
  aLinkGraph,
  aProjectWorld,
  VOLUME_DAY_ZERO,
  type ProjectWorld,
} from '../../testing/projects-volume';
import { aUserRow } from '../../testing/users';
import { dashboardOf } from './dashboard';
import { dashboardItemsOf } from './dashboard-items';
import { weekOf } from './event-log';
import { workItemPage } from './list';
import { myWorkItemsPage } from './my-work-lists';
import { linksAt } from './many/delete';
import { holdIdeasOf } from './trash-restore';

/** 605 items a project, all but the five stages under another, at both levels. */
const SHAPE = { stages: 5, tasks: 10, subTasks: 11 } as const;
const IDEAS = 600;

/** What a node may read for each item: its project, its few types and links, its parents. A join of the items reads 1 210. */
const ROWS_AN_ITEM = 20;

/** A plan that loops over every item for every other runs for minutes: the test ends, red, without waiting for it. */
const GIVE_UP_MS = 3_000;

/** The items and the links, each in a state of its own; the others in one. */
const OTHERS = [
  'ideas',
  'idea_work_items',
  'project_events',
  'project_events_since',
  'projects',
  'project_types',
  'project_statuses',
  'users',
  'work_item_followers',
  'workspace_members',
  'workspaces',
] as const;
const TABLES = ['work_items', 'work_item_links', ...OTHERS] as const;

let cloned: ClonedDatabase;

interface World {
  readonly projects: readonly [ProjectWorld, ProjectWorld];
  /** Deletions in the trash, of twenty items each. */
  readonly deletionIds: readonly string[];
  /** Items at an end of links. */
  readonly linkedIds: readonly string[];
}

/**
 * Two projects, the first blocking the second, with a line in the log for each item of the second; ideas, each made into an item of
 * the first; and some of those items in the trash.
 */
const aWorld = async (db: Executor): Promise<World> => {
  const first = await aProjectWorld(db, SHAPE);
  const second = await aProjectWorld(db, SHAPE, first);
  await aLinkGraph(db, [first, second], first.items * 4);
  const { workspaceId } = first;
  const ideas = Array.from({ length: IDEAS }, (_, index) => ({
    id: randomUUID(),
    workspace_id: workspaceId,
    number: index + 1,
    kind: 'idea' as const,
    title: `Fikir ${String(index + 1)}`,
    source: 'web' as const,
  }));
  await db.insertInto('ideas').values(ideas).execute();
  const items = await db
    .selectFrom('work_items')
    .select('id')
    .where('project_id', '=', first.projectId)
    .orderBy('depth', 'desc')
    .orderBy('number')
    .limit(IDEAS)
    .execute();
  await db
    .insertInto('idea_work_items')
    .values(
      items.map((item, index) => ({
        workspace_id: workspaceId,
        idea_id: ideas[index]?.id ?? '',
        work_item_id: item.id,
      })),
    )
    .execute();
  const logged = await db
    .selectFrom('work_items')
    .select('id')
    .where('project_id', '=', second.projectId)
    .orderBy('number')
    .limit(IDEAS)
    .execute();
  await db
    .insertInto('project_events')
    .values(
      logged.map((item) => ({
        id: randomUUID(),
        workspace_id: workspaceId,
        project_id: second.projectId,
        occurred_at: new Date(`${VOLUME_DAY_ZERO}T12:00:00Z`),
        kind: 'item_due_moved' as const,
        to_date: VOLUME_DAY_ZERO,
        cause_ref: item.id,
      })),
    )
    .execute();
  const followed = await db
    .selectFrom('work_items')
    .select('id')
    .where('workspace_id', '=', workspaceId)
    .execute();
  await db
    .insertInto('work_item_followers')
    .values(
      followed.map((item) => ({
        workspace_id: workspaceId,
        item_id: item.id,
        user_id: first.ownerId,
      })),
    )
    .execute();
  const deletionIds = [randomUUID(), randomUUID()];
  for (const [index, deletionId] of deletionIds.entries())
    await db
      .updateTable('work_items')
      .set({ deleted_at: NOW, deletion_id: deletionId })
      .where(
        'id',
        'in',
        items.slice(index * 20, (index + 1) * 20).map(({ id }) => id),
      )
      .execute();
  return { projects: [first, second], deletionIds, linkedIds: logged.map(({ id }) => id) };
};

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  await withoutAutovacuum(cloned.db, TABLES);
  // Rows that were there when the tables were last analysed and are gone since: their columns' statistics stay, as in any
  // database that has been in use.
  const { workspaceId } = (await aWorld(cloned.db)).projects[0];
  await analyzed(cloned.db, TABLES);
  for (const table of [
    'project_events',
    'idea_work_items',
    'ideas',
    'work_item_links',
    'work_items',
    'projects',
  ] as const)
    await cloned.db.deleteFrom(table).where('workspace_id', '=', workspaceId).execute();
}, CLONE_HOOK_MS);

beforeEach(async () => {
  await vacuumed(cloned.db, TABLES);
});

afterAll(async () => {
  await cloned.drop();
  await closeIntegrationDatabase();
}, DROP_HOOK_MS);

type Read = (db: Executor, world: World, context: WorkspaceContext) => Promise<unknown>;

const READS: Readonly<Record<string, Read>> = {
  'the blocked list, newest first': async (db, _world, context) =>
    await workItemPage(db, context, { blocked: true }),
  'the blocked list of a project, by due day': async (db, { projects: [, second] }, context) =>
    await workItemPage(db, context, { blocked: true, project: second.projectId, order: 'due' }),
  'the items a person made': async (db, _world, context) =>
    await myWorkItemsPage(db, context, { list: 'made', state: 'open' }),
  'the items a person follows': async (db, _world, context) =>
    await myWorkItemsPage(db, context, { list: 'following', state: 'open' }),
  'the dashboard': async (db, _world, context) =>
    await dashboardOf(db, context, VOLUME_DAY_ZERO, 'UTC'),
  'the week of the log': async (db, _world, context) =>
    await weekOf(db, context, VOLUME_DAY_ZERO, 'UTC'),
  'the links a delete of many ends': async (db, { linkedIds }) => {
    if (!isTransaction(db)) throw new Error('a delete is a transaction');
    await linksAt(db, linkedIds);
  },
  'the blocked work the dashboard lists': async (db, _world, context) =>
    await dashboardItemsOf(db, context, VOLUME_DAY_ZERO, {
      kind: 'blocked',
      today: VOLUME_DAY_ZERO,
    }),
  'the ideas a restore holds': async (db, { deletionIds }, context) => {
    if (!isTransaction(db)) throw new Error('locks are held by a transaction');
    await holdIdeasOf(db, context, deletionIds);
  },
};

describe('integration: what is blocked, from either way of asking', () => {
  test.each(['no row counted', 'counted'] as const)(
    'items and links %s: the same items, those with an open blocker in use',
    async (known) => {
      await withRollback(async (transaction) => {
        const [{ ownerId, workspaceId }, { projectId }] = (await aWorld(transaction)).projects;
        const links = await transaction
          .selectFrom('work_item_links')
          .select(['id', 'source_id', 'target_id'])
          .where('workspace_id', '=', workspaceId)
          .orderBy('source_id')
          .orderBy('target_id')
          .execute();
        // A link that only relates two items holds nothing; it is kept from the lower id to the higher.
        const relating = new Set(links.filter((_, index) => index % 3 > 0).map(({ id }) => id));
        await transaction
          .updateTable('work_item_links')
          .set((link) => ({
            kind: 'relates',
            source_id: link.fn<string>('least', ['source_id', 'target_id']),
            target_id: link.fn<string>('greatest', ['source_id', 'target_id']),
          }))
          .where('id', 'in', [...relating])
          .execute();
        const items = await transaction
          .selectFrom('work_items')
          .select(['id', 'state', 'deleted_at'])
          .where('workspace_id', '=', workspaceId)
          .execute();
        const open = new Set(
          items
            .filter((item) => item.state === 'open' && item.deleted_at === null)
            .map(({ id }) => id),
        );
        const blocked = new Set(
          links
            .filter((link) => !relating.has(link.id) && open.has(link.source_id))
            .map((link) => link.target_id)
            .filter((id) => open.has(id)),
        );
        for (const table of ['work_items', 'work_item_links'] as const)
          await statisticsSay(transaction, cloned.db, table, known);
        const context = await memberAtWork(transaction, ownerId, workspaceId);
        const listed: string[] = [];
        let before: string | undefined;
        do {
          const page = await workItemPage(transaction, context, {
            blocked: true,
            project: projectId,
            ...(before === undefined ? {} : { before }),
          });
          listed.push(...page.data.map(({ id }) => id));
          expect(Object.keys(page.blocked ?? {}).toSorted()).toEqual(
            page.data.map(({ id }) => id).toSorted(),
          );
          before = page.nextCursor ?? undefined;
        } while (before !== undefined);
        expect(blocked.size).toBeGreaterThan(0);
        expect(blocked.size).toBeLessThan(open.size);
        expect(listed.toSorted()).toEqual([...blocked].toSorted());
      }, cloned.db);
    },
  );
});

describe('integration: what a person follows, from either way of asking', () => {
  test.each(['no row counted', 'counted'] as const)(
    'followers %s: theirs alone, every page of it',
    async (known) => {
      await withRollback(async (transaction) => {
        const [{ workspaceId, ownerId }] = (await aWorld(transaction)).projects;
        const items = await transaction
          .selectFrom('work_items')
          .select(['id', 'state', 'deleted_at'])
          .where('workspace_id', '=', workspaceId)
          // The stages are no work, and stand in no list of it.
          .where('depth', '>', 1)
          .orderBy('id', 'desc')
          .execute();
        // Every item keeps a follower; one in seven keeps this person.
        const dropped = items.filter((_, index) => index % 7 > 0).map(({ id }) => id);
        const other = await aUserRow(transaction, 'takipci');
        await transaction
          .updateTable('work_item_followers')
          .set({ user_id: other.userId })
          .where('item_id', 'in', dropped)
          .execute();
        for (const table of ['work_items', 'work_item_followers'] as const)
          await statisticsSay(transaction, cloned.db, table, known);
        const context = await memberAtWork(transaction, ownerId, workspaceId);
        const listed: string[] = [];
        let before: string | undefined;
        do {
          const page = await myWorkItemsPage(transaction, context, {
            list: 'following',
            state: 'open',
            ...(before === undefined ? {} : { before }),
          });
          listed.push(...page.data.map(({ id }) => id));
          before = page.nextCursor ?? undefined;
        } while (before !== undefined);
        const theirs = items.filter(
          (item) => !dropped.includes(item.id) && item.state === 'open' && item.deleted_at === null,
        );
        expect(theirs.length).toBeGreaterThan(0);
        expect(listed).toEqual(theirs.map(({ id }) => id));
      }, cloned.db);
    },
  );
});

const LINK_STATES: readonly StatisticsState[] = ['never analysed', 'no row counted', 'counted'];
/** In this order: once the transaction has said something of a table, nobody outside can analyse it. */
const OTHERS_STATES: readonly StatisticsState[] = ['no row counted', 'counted'];

describe('integration: the reads that join the items, whatever the statistics know', () => {
  test.each(STATISTICS_STATES.flatMap((items) => LINK_STATES.map((links) => ({ items, links }))))(
    'items $items, links $links: no item is read once for every other',
    async (known) => {
      await withRollback(async (transaction) => {
        const world = await aWorld(transaction);
        const [{ ownerId, workspaceId, items }] = world.projects;
        const context = await memberAtWork(transaction, ownerId, workspaceId);
        await statisticsSay(transaction, cloned.db, 'work_items', known.items);
        await statisticsSay(transaction, cloned.db, 'work_item_links', known.links);
        await givesUpAfter(transaction, GIVE_UP_MS);
        const bound = world.projects.length * items * ROWS_AN_ITEM;
        const pastTheBound: string[] = [];
        for (const others of OTHERS_STATES) {
          for (const table of OTHERS) await statisticsSay(transaction, cloned.db, table, others);
          for (const [name, read] of Object.entries(READS)) {
            const most = await mostRowsReadByANode(
              transaction,
              async (watched) => await read(watched, world, context),
            );
            expect(most).toBeGreaterThan(0);
            if (most > bound) pastTheBound.push(`${name}, the others ${others}: ${String(most)}`);
          }
        }
        expect(pastTheBound).toEqual([]);
      }, cloned.db);
    },
  );

  test('no table the reads name is left out of the statistics said', async () => {
    await withRollback(async (transaction) => {
      const world = await aWorld(transaction);
      const [{ ownerId, workspaceId }] = world.projects;
      const context = await memberAtWork(transaction, ownerId, workspaceId);
      const read = new Set<string>();
      for (const ask of Object.values(READS))
        for (const table of await tablesReadBy(
          transaction,
          async (watched) => await ask(watched, world, context),
        ))
          read.add(table);
      read.delete('pg_class');
      expect([...read].toSorted()).toEqual([...TABLES].toSorted());
    }, cloned.db);
  });
});
