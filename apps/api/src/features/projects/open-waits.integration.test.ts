/**
 * The open work held by open items (`open-waits.ts`): the same rows from each of the two statements it is written as, the one for
 * statistics that count the items and the one for statistics that do not, held to a reckoning of its own over the rows.
 *
 * On a cloned database without autovacuum: the statistics are the whole table's, and say what the test has them say.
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
import { statisticsSay, withoutAutovacuum } from '../../testing/planner-statistics';
import { aLinkGraph, aProjectWorld, itemsOf } from '../../testing/projects-volume';
import { dayOf } from './dates';
import { openWaits } from './open-waits';

const SHAPE = { stages: 3, tasks: 4, subTasks: 3 } as const;
/** In the middle of the world's due dates. */
const DAY = '2026-12-28';

let cloned: ClonedDatabase;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  await withoutAutovacuum(cloned.db, ['work_items', 'work_item_links']);
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
  await closeIntegrationDatabase();
}, DROP_HOOK_MS);

/** The numbers of the items of a world that are `rest` more than a multiple of `of`. */
const numbered = (of: number, rest: number): number[] =>
  Array.from({ length: itemsOf(SHAPE) }, (_, index) => index + 1).filter((n) => n % of === rest);

/**
 * Four projects, each blocking the next, the third archived; some items in the trash and some with no due date; items of no project
 * that block one another and work of the first; and another workspace with links of its own.
 */
const aWorkspaceOfWaits = async (db: Executor): Promise<string> => {
  const first = await aProjectWorld(db, SHAPE);
  const { workspaceId, ownerId, projectId } = first;
  const second = await aProjectWorld(db, SHAPE, first);
  const archived = await aProjectWorld(db, SHAPE, first);
  await aLinkGraph(
    db,
    [first, second, archived, await aProjectWorld(db, SHAPE, first)],
    first.items * 4,
  );
  const elsewhere = await aProjectWorld(db, SHAPE);
  await aLinkGraph(db, [elsewhere, await aProjectWorld(db, SHAPE, elsewhere)], elsewhere.items);
  await db
    .updateTable('projects')
    .set({ archived_at: new Date() })
    .where('id', '=', archived.projectId)
    .execute();
  await db
    .updateTable('work_items')
    .set({ deleted_at: new Date(), deletion_id: crypto.randomUUID() })
    .where('workspace_id', '=', workspaceId)
    .where('depth', '=', 3)
    .where('number', 'in', numbered(5, 1))
    .execute();
  await db
    .updateTable('work_items')
    .set({ due_on: null })
    .where('workspace_id', '=', workspaceId)
    .where('number', 'in', numbered(7, 2))
    .execute();
  const loose = Array.from({ length: 6 }, (_, index) => ({
    id: crypto.randomUUID(),
    workspace_id: workspaceId,
    title: `Projesiz iş ${String(index)}`,
    created_by: ownerId,
    due_on: `2026-12-${String(10 + index * 4)}`,
  }));
  await db.insertInto('work_items').values(loose).execute();
  const held = await db
    .selectFrom('work_items')
    .select('id')
    .where('project_id', '=', projectId)
    .orderBy('number', 'desc')
    .limit(loose.length)
    .execute();
  await db
    .insertInto('work_item_links')
    .values(
      loose.flatMap(({ id }, index) =>
        [held[index], loose[index + 1]].flatMap((target) =>
          target === undefined
            ? []
            : {
                id: crypto.randomUUID(),
                workspace_id: workspaceId,
                kind: 'blocks' as const,
                source_id: id,
                target_id: target.id,
                created_by: ownerId,
              },
        ),
      ),
    )
    .execute();
  return workspaceId;
};

/** The pairs `openWaits` should give, reckoned from the rows read one table at a time. */
const waitsReckoned = async (
  db: Executor,
  workspaceId: string,
  dueBefore: string | undefined,
): Promise<string[]> => {
  const items = await db
    .selectFrom('work_items')
    .select(['id', 'project_id', 'type_id', 'due_on'])
    .where('workspace_id', '=', workspaceId)
    .where('state', '=', 'open')
    .where('deleted_at', 'is', null)
    .execute();
  const links = await db
    .selectFrom('work_item_links')
    .select(['source_id', 'target_id'])
    .where('workspace_id', '=', workspaceId)
    .where('kind', '=', 'blocks')
    .execute();
  const projects = await db
    .selectFrom('projects')
    .select('id')
    .where('archived_at', 'is', null)
    .execute();
  const types = await db
    .selectFrom('project_types')
    .select('id')
    .where('contains', '=', false)
    .execute();
  const open = new Map(items.map((item) => [item.id, item]));
  const inUse = new Set<string | null>(projects.map(({ id }) => id));
  const work = new Set<string | null>(types.map(({ id }) => id));
  return links
    .filter(({ source_id, target_id }) => {
      const held = open.get(target_id);
      const blocker = open.get(source_id);
      if (held === undefined || blocker === undefined) return false;
      if (!inUse.has(held.project_id) || !work.has(held.type_id)) return false;
      const dueOn = dayOf(blocker.due_on);
      return dueBefore === undefined || (dueOn !== null && dueOn < dueBefore);
    })
    .map(({ source_id, target_id }) => `${source_id} holds ${target_id}`)
    .toSorted();
};

describe('integration: the open work held by open items', () => {
  test.each(['counted', 'no row counted'] as const)(
    'where the statistics have the items as %s: the pairs the rows come to, all of them and those due before a day',
    async (known) => {
      await withRollback(async (transaction) => {
        const workspaceId = await aWorkspaceOfWaits(transaction);
        await statisticsSay(transaction, cloned.db, 'work_items', known);
        await statisticsSay(transaction, cloned.db, 'work_item_links', known);
        for (const dueBefore of [undefined, DAY]) {
          const rows = await transaction
            .selectFrom(openWaits(workspaceId, dueBefore).as('wait'))
            .selectAll('wait')
            // A pair without its title would be missing below.
            .where('wait.heldTitle', '!=', '')
            .execute();
          const expected = await waitsReckoned(transaction, workspaceId, dueBefore);
          expect(expected.length).toBeGreaterThan(0);
          expect(rows.map((row) => `${row.blockerId} holds ${row.heldId}`).toSorted()).toEqual(
            expected,
          );
          // A blocker of no project is one like any other, and is said to have none.
          expect(rows.some((row) => row.blockerProjectId === null)).toBe(true);
        }
      }, cloned.db);
    },
  );
});
