/**
 * What the worker of reminders reads each minute (D-522, `item-reminder-due.ts`): one statement in a workspace with none to look at, never
 * another workspace's reminders, and never the workspace's items once for each, whatever the statistics know (#2837).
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
  type Transaction,
} from '@purlay/db';
import { mostRowsReadByANode } from '../../testing/plan';
import {
  STATES_IN_ONE_TRANSACTION,
  analyzed,
  statisticsSay,
  vacuumed,
  withoutAutovacuum,
} from '../../testing/planner-statistics';
import { aProjectWorld } from '../../testing/projects-volume';
import { remindedOfEach } from '../../testing/reminder-world';
import { watchStatements } from '../../testing/statement-counter';
import { REMINDERS_PER_VISIT_MAX, dueReminders } from './item-reminder-due';

const TABLES = ['work_items', 'projects', 'work_item_reminders'] as const;
/** Long before any due date of the world, and any moment asked for in it. */
const BEFORE_ALL = new Date('2025-01-01T12:00:00Z');
/** Long after all of them. */
const AFTER_ALL = new Date('2030-01-01T12:00:00Z');

let cloned: ClonedDatabase;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  await withoutAutovacuum(cloned.db, TABLES);
  // Known once, and gone: what the columns held stays known.
  await aWorkspace(cloned.db, 1);
  await analyzed(cloned.db, TABLES);
  await cloned.db.deleteFrom('work_items').execute();
  await vacuumed(cloned.db, TABLES);
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
  await closeIntegrationDatabase();
}, DROP_HOOK_MS);

interface Reminded {
  readonly workspaceId: string;
  readonly items: number;
  readonly reminders: number;
}

/** A workspace of 2 100 items, its owner reminded of each so many times: of half a day before it is due, of half at a moment. */
const aWorkspace = async (db: Executor, times: number): Promise<Reminded> => {
  const { workspaceId, ownerId, items } = await aProjectWorld(db, {
    stages: 10,
    tasks: 19,
    subTasks: 10,
  });
  await remindedOfEach(db, { workspaceId, ownerId }, times);
  return { workspaceId, items, reminders: items * times };
};

const statementsOf = async (
  db: Executor,
  workspaceId: string,
  now: Date,
): Promise<readonly string[]> => {
  const statements: string[] = [];
  await dueReminders(
    watchStatements(db, (text) => {
      statements.push(text);
    }),
    workspaceId,
    now,
  );
  return statements;
};

describe('integration: what the worker of reminders reads (D-522)', () => {
  test('a workspace with none to look at is one statement; one that is not there is told nothing', async () => {
    await withRollback(async (db: Transaction) => {
      const { workspaceId } = await aWorkspace(db, 1);
      const none = await aProjectWorld(db, { stages: 1, tasks: 1, subTasks: 1 });
      expect(await statementsOf(db, none.workspaceId, AFTER_ALL)).toHaveLength(1);
      // Those at a moment to come are not listed either.
      expect(await statementsOf(db, workspaceId, BEFORE_ALL)).toHaveLength(1);
      expect(await statementsOf(db, workspaceId, AFTER_ALL)).toHaveLength(2);
      expect(await dueReminders(db, crypto.randomUUID(), AFTER_ALL)).toEqual([]);
    }, cloned.db);
  });

  test('never another workspace’s reminders, nor the items once for each, whatever the statistics say', async () => {
    await withRollback(async (db: Transaction) => {
      const large = await aWorkspace(db, 4);
      const small = await aProjectWorld(db, { stages: 1, tasks: 2, subTasks: 2 });
      for (const state of STATES_IN_ONE_TRANSACTION) {
        for (const table of TABLES) await statisticsSay(db, cloned.db, table, state);
        const read = async (workspaceId: string, now: Date): Promise<number> =>
          await mostRowsReadByANode(
            db,
            async (watched) => await dueReminders(watched, workspaceId, now),
          );
        const elsewhere = await read(small.workspaceId, AFTER_ALL);
        const idle = await read(large.workspaceId, BEFORE_ALL);
        const all = await read(large.workspaceId, AFTER_ALL);
        expect({
          state,
          elsewhere: elsewhere <= 10 || elsewhere,
          idle: idle <= large.reminders || idle,
          all: all <= large.reminders || all,
        }).toEqual({ state, elsewhere: true, idle: true, all: true });
      }
    }, cloned.db);
  });

  test('the oldest first, and of each kind no more than a visit tells', async () => {
    await withRollback(async (db: Transaction) => {
      const { workspaceId, items } = await aWorkspace(db, 6);
      const each = items * 3;
      expect(each).toBeGreaterThan(REMINDERS_PER_VISIT_MAX);
      const listed = await dueReminders(db, workspaceId, AFTER_ALL);
      const rows = await db
        .selectFrom('work_item_reminders')
        .select(['id', 'remind_at'])
        .where('workspace_id', '=', workspaceId)
        .execute();
      const momentOf = new Map(rows.map(({ id, remind_at }) => [id, remind_at?.getTime() ?? null]));
      const moments = listed.map(({ id }) => momentOf.get(id) ?? null);
      const atMoment = moments.filter((moment) => moment !== null);
      expect(atMoment).toHaveLength(REMINDERS_PER_VISIT_MAX);
      expect(moments.slice(0, REMINDERS_PER_VISIT_MAX)).toEqual(
        atMoment.toSorted((one, other) => one - other),
      );
      const newest = Math.max(...rows.map(({ remind_at }) => remind_at?.getTime() ?? 0));
      expect(atMoment.filter((moment) => moment === newest).length).toBeLessThan(items);
      expect(listed.length).toBeLessThanOrEqual(2 * REMINDERS_PER_VISIT_MAX);
    }, cloned.db);
  });
});
