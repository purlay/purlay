/**
 * The reads that count a project's items by the item at the top of their branch (`topOfBranch`), planned on statistics that say the
 * table holds no row: what an `ANALYZE` records beside a project not committed yet (#2807). A write of an item in a project makes
 * the first of them, to judge the project's health. Held to the rows their plans read, never to a time.
 *
 * On a cloned database: the statistics are the whole table's, and stay.
 *
 * @needs-modules projects
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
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
import { mostPagesReadByAStatement, mostRowsReadByANode } from '../../testing/plan';
import { analyzed, rowsKnownOf } from '../../testing/planner-statistics';
import { aProjectWorld, VOLUME_DAY_ZERO, type ProjectWorld } from '../../testing/projects-volume';
import { dashboardOf } from './dashboard';
import { projectFactsOf } from './overview';

/** 600 items at the top, and 605 of which all but the five stages are under another. */
const SHAPES = {
  flat: { stages: 600, tasks: 0, subTasks: 0 },
  branched: { stages: 5, tasks: 10, subTasks: 11 },
} as const;

/** Six hundred parents, each looked up for the one item under it. */
const PARENTS = { stages: 1, tasks: 600, subTasks: 1 } as const;
/** An index's levels and the row's page, for the item, its parent and its few types; a walk of a whole index takes some twenty. */
const PAGES_AN_ITEM = 10;

/** What a node may read for each item: its project, its few types, its parent. A join of the items to themselves reads 600. */
const ROWS_AN_ITEM = 20;

let cloned: ClonedDatabase;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  // Items that were there when the table was last analysed and are gone since: their columns' statistics stay, as in any
  // database that has been in use.
  const { workspaceId } = await aProjectWorld(cloned.db, SHAPES.branched);
  await analyzed(cloned.db, ['work_items']);
  await cloned.db.deleteFrom('work_items').where('workspace_id', '=', workspaceId).execute();
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
  await closeIntegrationDatabase();
}, DROP_HOOK_MS);

const READS: Readonly<
  Record<string, (db: Executor, world: ProjectWorld, context: WorkspaceContext) => Promise<unknown>>
> = {
  'the facts a write judges its project by': async (db, world) =>
    await projectFactsOf(db, world.workspaceId, [{ id: world.projectId, due_on: null }]),
  'the dashboard': async (db, _world, context) =>
    await dashboardOf(db, context, VOLUME_DAY_ZERO, 'UTC'),
};

describe('integration: items counted by the top of their branch, where the statistics know of no item', () => {
  test.each(
    Object.entries(READS).flatMap(([name, read]) =>
      (['flat', 'branched'] as const).map((shape) => ({ name, read, shape })),
    ),
  )('$name, $shape: no item is read once for every other', async ({ read, shape }) => {
    await withRollback(async (transaction) => {
      const world = await aProjectWorld(transaction, SHAPES[shape]);
      // From another connection, which sees none of the project's rows.
      await analyzed(cloned.db, ['work_items']);
      expect(await rowsKnownOf(transaction, 'work_items')).toBe(0);
      const context = await memberAtWork(transaction, world.ownerId, world.workspaceId);
      const most = await mostRowsReadByANode(
        transaction,
        async (watched) => await read(watched, world, context),
      );
      expect(most).toBeGreaterThanOrEqual(world.items);
      expect(most).toBeLessThanOrEqual(world.items * ROWS_AN_ITEM);
    }, cloned.db);
  });

  test.each(Object.entries(READS).map(([name, read]) => ({ name, read })))(
    '$name: no index is walked whole for a parent',
    async ({ read }) => {
      await withRollback(async (transaction) => {
        const world = await aProjectWorld(transaction, PARENTS);
        await analyzed(cloned.db, ['work_items']);
        const context = await memberAtWork(transaction, world.ownerId, world.workspaceId);
        const most = await mostPagesReadByAStatement(
          transaction,
          async (watched) => await read(watched, world, context),
        );
        expect(most).toBeLessThanOrEqual(world.items * PAGES_AN_ITEM);
      }, cloned.db);
    },
  );
});
