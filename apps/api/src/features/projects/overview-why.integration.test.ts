/**
 * The overview's reasons (`overview-why.ts`), planned on statistics that say the table of items holds no row: what an `ANALYZE`
 * records beside a project not committed yet (#2807, #2811). Held to the rows their plans read, never to a time.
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
import { mostRowsReadByANode } from '../../testing/plan';
import { analyzed, rowsKnownOf } from '../../testing/planner-statistics';
import { aLinkGraph, aProjectWorld, type ProjectWorld } from '../../testing/projects-volume';
import { overviewOf } from './overview';
import { blockerChainsOf, unestimatedOf, widenedFactsOf } from './overview-why';

/** 605 items a project, all but the five stages under another, at both levels. */
const SHAPE = { stages: 5, tasks: 10, subTasks: 11 } as const;

/** After every due date of the world, so each open blocker is overdue. */
const TODAY = '2027-06-01';

/** What a node may read for each item: its project, its few types and links, its parents. A join of the items reads 1 210. */
const ROWS_AN_ITEM = 20;

let cloned: ClonedDatabase;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  // Items that were there when the table was last analysed and are gone since: their columns' statistics stay, as in any
  // database that has been in use.
  const { workspaceId } = await aProjectWorld(cloned.db, SHAPE);
  await analyzed(cloned.db, ['work_items']);
  await cloned.db.deleteFrom('work_items').where('workspace_id', '=', workspaceId).execute();
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
  await closeIntegrationDatabase();
}, DROP_HOOK_MS);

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

describe('integration: the overview’s reasons, where the statistics know of no item', () => {
  test.each(Object.entries(READS).map(([name, read]) => ({ name, read })))(
    '$name: no item is read once for every other',
    async ({ read }) => {
      await withRollback(async (transaction) => {
        const worlds = await twoProjects(transaction);
        const [{ ownerId, workspaceId, items }] = worlds;
        // From another connection, which sees none of the projects' rows.
        await analyzed(cloned.db, ['work_items']);
        expect(await rowsKnownOf(transaction, 'work_items')).toBe(0);
        const context = await memberAtWork(transaction, ownerId, workspaceId);
        const most = await mostRowsReadByANode(
          transaction,
          async (watched) => await read(watched, worlds, context),
        );
        expect(most).toBeGreaterThan(0);
        expect(most).toBeLessThanOrEqual(worlds.length * items * ROWS_AN_ITEM);
      }, cloned.db);
    },
  );
});
