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
import { momentBeforeDue } from '@purlay/types';
import { mostRowsReadByANode, tablesReadBy, timesRead } from '../../testing/plan';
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

const TABLES = [
  'work_items',
  'projects',
  'work_item_reminders',
  'workspace_members',
  'users',
] as const;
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
      // One before a due date is asked whether it is due, and only then is anything asked of projects and people (#2904).
      const { workspaceId: dated } = await aWorkspace(db, 2);
      const idle = await statementsOf(db, dated, BEFORE_ALL);
      expect(idle).toHaveLength(2);
      for (const table of ['"projects"', '"workspace_members"', '"users"'])
        expect(idle.filter((text) => text.includes(table))).toEqual([]);
      expect(await statementsOf(db, dated, AFTER_ALL)).toHaveLength(4);
      expect(await dueReminders(db, crypto.randomUUID(), AFTER_ALL)).toEqual([]);
    }, cloned.db);
  });

  // A test for each, with a world of its own: one that went through them all took half of its time on a quiet machine.
  test.each(STATES_IN_ONE_TRANSACTION)(
    'never another workspace’s reminders, nor the items once for each, where the statistics are: %s',
    async (state) => {
      await withRollback(async (db: Transaction) => {
        const large = await aWorkspace(db, 4);
        const small = await aProjectWorld(db, { stages: 1, tasks: 2, subTasks: 2 });
        for (const table of TABLES) await statisticsSay(db, cloned.db, table, state);
        const read = async (workspaceId: string, now: Date): Promise<number> =>
          await mostRowsReadByANode(
            db,
            async (watched) => await dueReminders(watched, workspaceId, now),
          );
        const elsewhere = await read(small.workspaceId, AFTER_ALL);
        const idle = await read(large.workspaceId, BEFORE_ALL);
        const all = await read(large.workspaceId, AFTER_ALL);
        // Nobody is looked up for one that is not due: there are as many of those each minute as the workspace keeps.
        const asked = await tablesReadBy(
          db,
          async (watched) => await dueReminders(watched, large.workspaceId, BEFORE_ALL),
        );
        expect({
          people: asked.has('workspace_members') || asked.has('users'),
          elsewhere: elsewhere <= 10 || elsewhere,
          idle: idle <= large.reminders || idle,
          all: all <= large.reminders || all,
        }).toEqual({ people: false, elsewhere: true, idle: true, all: true });
      }, cloned.db);
    },
  );

  test('a project and a person are asked for once for each reminder that is due, never for those that are not', async () => {
    await withRollback(async (db: Transaction) => {
      const { workspaceId, reminders } = await aWorkspace(db, 2);
      const due = 3;
      await db
        .updateTable('work_items')
        .set({ due_on: '2024-12-01' })
        .where('id', 'in', (from) =>
          from
            .selectFrom('work_items')
            .select('id')
            .where('workspace_id', '=', workspaceId)
            .where('state', '=', 'open')
            .where('project_id', 'is not', null)
            .limit(due),
        )
        .execute();
      const list = async (watched: Executor): Promise<unknown> =>
        await dueReminders(watched, workspaceId, BEFORE_ALL);
      expect(await list(db)).toHaveLength(due);
      expect(reminders).toBeGreaterThan(due);
      for (const state of STATES_IN_ONE_TRANSACTION) {
        for (const table of TABLES) await statisticsSay(db, cloned.db, table, state);
        const asked = {
          state,
          projects: await timesRead(db, list, 'projects'),
          members: await timesRead(db, list, 'workspace_members'),
        };
        expect(asked).toEqual({ state, projects: due, members: due });
      }
    }, cloned.db);
  });

  test('the oldest first, of both kinds together, and of each no more than a visit tells', async () => {
    await withRollback(async (db: Transaction) => {
      const { workspaceId } = await aWorkspace(db, 10);
      const listed = await dueReminders(db, workspaceId, AFTER_ALL);
      const rows = await db
        .selectFrom('work_item_reminders')
        .innerJoin('work_items', 'work_items.id', 'work_item_reminders.item_id')
        .select(['work_item_reminders.id', 'remind_at', 'days_before', 'state'])
        .select((select) => select.cast<string | null>('due_on', 'text').as('due_on'))
        .where('work_item_reminders.workspace_id', '=', workspaceId)
        .execute();
      /** By the rule the person is answered with, not by the list's own. */
      const momentOf = new Map(
        rows.flatMap(({ id, remind_at, due_on, days_before, state }) => {
          if (remind_at !== null) return [[id, remind_at.getTime()] as const];
          // On a finished item and without a due date it sleeps.
          if (state !== 'open' || due_on === null) return [];
          return [[id, momentBeforeDue('UTC', due_on, days_before ?? 0).getTime()] as const];
        }),
      );
      const fixed = new Set(rows.filter((row) => row.remind_at !== null).map(({ id }) => id));
      const inOrder = (ids: readonly string[]): readonly number[] =>
        ids
          .map((id) => momentOf.get(id) ?? Number.NaN)
          .toSorted((one, other) => one - other)
          .slice(0, REMINDERS_PER_VISIT_MAX);
      const ids = listed.map(({ id }) => id);
      const all = [...momentOf.keys()];
      const soonest = [
        ...inOrder(all.filter((id) => fixed.has(id))),
        ...inOrder(all.filter((id) => !fixed.has(id))),
      ];
      // As many as a visit tells, of the one kind and of the other: there were more of each.
      expect(fixed.size).toBeGreaterThan(REMINDERS_PER_VISIT_MAX);
      expect(momentOf.size - fixed.size).toBeGreaterThan(REMINDERS_PER_VISIT_MAX);
      expect(ids.map((id) => momentOf.get(id))).toEqual(
        soonest.toSorted((one, other) => one - other),
      );
    }, cloned.db);
  });

  test('before a due date: nobody is listed before nine of the day, nor whoever does not get in, who would be looked at every minute', async () => {
    await withRollback(async (db: Transaction) => {
      const { workspaceId, ownerId } = await aProjectWorld(db, {
        stages: 1,
        tasks: 1,
        subTasks: 1,
      });
      const [item] = await db
        .selectFrom('work_items')
        .select('id')
        .where('workspace_id', '=', workspaceId)
        .where('state', '=', 'open')
        .limit(1)
        .execute();
      if (item === undefined) throw new Error('the world has no open item');
      await db
        .updateTable('work_items')
        .set({ due_on: '2027-03-05' })
        .where('id', '=', item.id)
        .execute();
      await db
        .insertInto('work_item_reminders')
        .values({
          id: crypto.randomUUID(),
          workspace_id: workspaceId,
          user_id: ownerId,
          item_id: item.id,
          days_before: 1,
        })
        .execute();
      const listedAt = async (moment: string): Promise<number> =>
        (await dueReminders(db, workspaceId, new Date(moment))).length;
      expect(await listedAt('2027-03-04T08:59:59Z')).toBe(0);
      expect(await listedAt('2027-03-04T09:00:00Z')).toBe(1);
      const suspend = async (at: Date | null): Promise<void> => {
        await db.updateTable('users').set({ suspended_at: at }).where('id', '=', ownerId).execute();
      };
      await suspend(AFTER_ALL);
      expect(await listedAt('2027-03-04T09:00:00Z')).toBe(0);
      await suspend(null);
      await db.deleteFrom('workspace_members').where('user_id', '=', ownerId).execute();
      expect(await listedAt('2027-03-04T09:00:00Z')).toBe(0);
    }, cloned.db);
  });
});
