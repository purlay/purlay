/**
 * The overview's reasons (`overview-why.ts`), planned on every state the statistics of its tables may be in while a large project is
 * written: never analysed, analysed beside the rows and counting none of them, counted (#2807, #2811, #2827). Held to the rows their
 * plans read, never to a time.
 *
 * On a cloned database without autovacuum: the statistics are the whole table's, and say what the test has them say.
 *
 * @needs-modules projects
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  closeIntegrationDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  withRollback,
  type ClonedDatabase,
  type Executor,
} from '@purlay/db';
import type { WorkspaceContext } from '../../platform/tenancy';
import { memberAtWork } from '../../testing/at-work';
import { mostRowsReadByANode, tablesReadBy } from '../../testing/plan';
import {
  analyzed,
  STATISTICS_STATES,
  statisticsSay,
  vacuumed,
  withoutAutovacuum,
  type StatisticsState,
} from '../../testing/planner-statistics';
import { aLinkGraph, aProjectWorld, type ProjectWorld } from '../../testing/projects-volume';
import { overviewOf } from './overview';
import { blockerChainsOf, unestimatedOf, widenedFactsOf } from './overview-why';

/** 605 items a project, all but the five stages under another, at both levels. */
const SHAPE = { stages: 5, tasks: 10, subTasks: 11 } as const;

/** After every due date of the world, so each open blocker is overdue. */
const TODAY = '2027-06-01';

/** What a node may read for each item: its project, its few types and links, its parents. A join of the items reads 1 210. */
const ROWS_AN_ITEM = 20;

/** The tables the reads name: the items and the links, each in a state of its own, and the others, of a few rows, in one. */
const OTHERS = ['projects', 'project_types', 'users', 'workspace_members'] as const;
const TABLES = ['work_items', 'work_item_links', ...OTHERS] as const;

let cloned: ClonedDatabase;

/** Two projects, the first blocking the second, with estimated work and work with none at every level. */
const twoProjects = async (db: Executor): Promise<readonly [ProjectWorld, ProjectWorld]> => {
  const first = await aProjectWorld(db, SHAPE);
  const second = await aProjectWorld(db, SHAPE, first);
  await aLinkGraph(db, [first, second], first.items);
  await db
    .updateTable('work_items')
    .set({ estimate_minutes: 60 })
    .where('workspace_id', '=', first.workspaceId)
    // The world gives every level each priority in turn.
    .where('priority', '=', 'high')
    .execute();
  return [first, second];
};

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  await withoutAutovacuum(cloned.db, TABLES);
  // Rows that were there when the tables were last analysed and are gone since: their columns' statistics stay, as in any
  // database that has been in use.
  const [{ workspaceId }] = await twoProjects(cloned.db);
  await analyzed(cloned.db, TABLES);
  for (const table of ['work_item_links', 'work_items', 'projects'] as const)
    await cloned.db.deleteFrom(table).where('workspace_id', '=', workspaceId).execute();
}, CLONE_HOOK_MS);

beforeEach(async () => {
  await vacuumed(cloned.db, TABLES);
});

afterAll(async () => {
  await cloned.drop();
  await closeIntegrationDatabase();
}, DROP_HOOK_MS);

type Read = (
  db: Executor,
  worlds: readonly ProjectWorld[],
  context: WorkspaceContext,
) => Promise<unknown>;

const READS: Readonly<Record<string, Read>> = {
  'the work left and the blockers': async (db, _worlds, { workspaceId }) =>
    await widenedFactsOf(db, workspaceId, TODAY),
  'the work with no estimate': async (db, worlds, { workspaceId }) =>
    await unestimatedOf(
      db,
      workspaceId,
      worlds.map((world) => world.projectId),
    ),
  'the chains of what is blocked': async (db, _worlds, { workspaceId }) =>
    await blockerChainsOf(db, workspaceId),
  'the whole overview': async (db, _worlds, context) =>
    await overviewOf(db, context, TODAY, 'cause'),
};

const LINK_STATES: readonly StatisticsState[] = ['never analysed', 'no row counted', 'counted'];
/** In this order: once the transaction has said something of a table, nobody outside can analyse it. */
const OTHERS_STATES: readonly StatisticsState[] = ['no row counted', 'counted'];

describe('integration: the overview’s reasons, whatever the statistics know', () => {
  test.each(STATISTICS_STATES.flatMap((items) => LINK_STATES.map((links) => ({ items, links }))))(
    'items $items, links $links: no item is read once for every other',
    async (known) => {
      await withRollback(async (transaction) => {
        const worlds = await twoProjects(transaction);
        const [{ ownerId, workspaceId, items }] = worlds;
        const context = await memberAtWork(transaction, ownerId, workspaceId);
        await statisticsSay(transaction, cloned.db, 'work_items', known.items);
        await statisticsSay(transaction, cloned.db, 'work_item_links', known.links);
        const bound = worlds.length * items * ROWS_AN_ITEM;
        const pastTheBound: string[] = [];
        for (const others of OTHERS_STATES) {
          for (const table of OTHERS) await statisticsSay(transaction, cloned.db, table, others);
          for (const [name, read] of Object.entries(READS)) {
            const most = await mostRowsReadByANode(
              transaction,
              async (watched) => await read(watched, worlds, context),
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
      const worlds = await twoProjects(transaction);
      const [{ ownerId, workspaceId }] = worlds;
      const context = await memberAtWork(transaction, ownerId, workspaceId);
      const read = new Set<string>();
      for (const ask of Object.values(READS))
        for (const table of await tablesReadBy(
          transaction,
          async (watched) => await ask(watched, worlds, context),
        ))
          read.add(table);
      read.delete('pg_class');
      expect([...read].toSorted()).toEqual([...TABLES].toSorted());
    }, cloned.db);
  });
});
