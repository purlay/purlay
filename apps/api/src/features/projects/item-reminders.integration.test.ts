/**
 * What the reads of a person's reminders cost, and that another person's cost and say nothing (D-522): the rows read stay under a
 * bound whatever the statistics know of the tables, in a workspace of many items and many people's reminders (#2837).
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
import { ITEM_REMINDERS_KEPT_MAX } from '@purlay/types';
import { AppError } from '../../platform/errors';
import { fixedClock } from '../../platform/clock';
import { requireWorkspaceMembership, type WorkspaceContext } from '../../platform/tenancy';
import { atomicallyOn } from '../../platform/transactions';
import { memberAtWork } from '../../testing/at-work';
import { NOW } from '../../testing/doubles';
import { anId } from '../../testing/make-world';
import { mostRowsReadByANode } from '../../testing/plan';
import {
  STATISTICS_STATES,
  analyzed,
  statisticsSay,
  vacuumed,
  withoutAutovacuum,
} from '../../testing/planner-statistics';
import { aProjectWorld } from '../../testing/projects-volume';
import { watchStatements } from '../../testing/statement-counter';
import { aUserRow } from '../../testing/users';
import { changeItemReminder, removeItemReminder, setItemReminder } from './item-reminder-changes';
import { itemReminders, myItemReminders } from './item-reminders';
import type { ProjectsTx } from './schema';

const TABLES = ['work_items', 'projects', 'work_item_reminders'] as const;
const PEOPLE = 20;

let cloned: ClonedDatabase;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  await withoutAutovacuum(cloned.db, TABLES);
  // Known once, and gone: what the columns held stays known.
  await aCrowd(cloned.db);
  await analyzed(cloned.db, TABLES);
  await cloned.db.deleteFrom('work_items').execute();
  await vacuumed(cloned.db, TABLES);
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
  await closeIntegrationDatabase();
}, DROP_HOOK_MS);

/** A project of some six thousand items, where twenty people keep as many reminders as they may, each on another item. */
const aCrowd = async (
  db: Executor,
): Promise<{
  readonly context: WorkspaceContext;
  readonly itemId: string;
  readonly items: number;
}> => {
  const { workspaceId, ownerId, items } = await aProjectWorld(db, {
    stages: 20,
    tasks: 20,
    subTasks: 14,
  });
  const people = [ownerId];
  while (people.length < PEOPLE) {
    const { userId } = await aUserRow(db, 'crowd');
    await db
      .insertInto('workspace_members')
      .values({ workspace_id: workspaceId, user_id: userId, role: 'member' })
      .execute();
    people.push(userId);
  }
  const reminded = await db
    .selectFrom('work_items')
    .select('id')
    .where('workspace_id', '=', workspaceId)
    .orderBy('id')
    .limit(ITEM_REMINDERS_KEPT_MAX)
    .execute();
  for (const userId of people)
    await db
      .insertInto('work_item_reminders')
      .values(
        reminded.map((item) => ({
          id: crypto.randomUUID(),
          workspace_id: workspaceId,
          user_id: userId,
          item_id: item.id,
          days_before: 3,
        })),
      )
      .execute();
  const { item_id: itemId } = await db
    .selectFrom('work_item_reminders')
    .select('item_id')
    .where('user_id', '=', ownerId)
    .orderBy('item_id')
    .limit(1)
    .executeTakeFirstOrThrow();
  return { context: await requireWorkspaceMembership(db, ownerId, workspaceId), itemId, items };
};

/**
 * The states, those an analysis from outside makes first, and of those the one that touches nothing in the transaction first: once it
 * has written a table's statistics itself, another connection's analysis of that table waits for it to end.
 */
const OUTSIDE = ['no row counted, the columns known', 'no row counted'] as const;
const STATES = [
  ...OUTSIDE,
  ...STATISTICS_STATES.filter((state) => !OUTSIDE.some((outside) => outside === state)),
];

describe('integration: what a person’s reminders cost to read (D-522)', () => {
  test('never the workspace’s reminders, nor the items once for each, whatever the statistics say', async () => {
    await withRollback(async (db: Transaction) => {
      // One crowd, made before a table's statistics say something else: made on what they say afterwards, it takes seconds.
      const { context, itemId, items } = await aCrowd(db);
      // One pass over the items at the most, which a planner that has counted them may prefer to a thousand looked up: so no
      // read of them for every reminder. The workspace's reminders are three times as many, so none of those either.
      expect(items).toBeLessThan((PEOPLE * ITEM_REMINDERS_KEPT_MAX) / 3);
      for (const state of STATES) {
        for (const table of TABLES) await statisticsSay(db, cloned.db, table, state);
        const overAll = await mostRowsReadByANode(
          db,
          async (watched) => await myItemReminders(watched, context, {}),
        );
        const onItem = await mostRowsReadByANode(
          db,
          async (watched) => await itemReminders(watched, context, itemId),
        );
        expect({
          state,
          overAll: overAll <= items || overAll,
          onItem: onItem <= ITEM_REMINDERS_KEPT_MAX || onItem,
        }).toEqual({ state, overAll: true, onItem: true });
      }
    }, cloned.db);
  });
});

describe('integration: another person’s reminder costs what one that never was does (D-522)', () => {
  test('by its id the same statements are asked, whether set, changed or removed', async () => {
    const { workspaceId, ownerId } = await aProjectWorld(cloned.db, {
      stages: 1,
      tasks: 1,
      subTasks: 1,
    });
    const other = await aUserRow(cloned.db, 'other');
    await cloned.db
      .insertInto('workspace_members')
      .values({ workspace_id: workspaceId, user_id: other.userId, role: 'member' })
      .execute();
    const { id: itemId } = await cloned.db
      .selectFrom('work_items')
      .select('id')
      .where('workspace_id', '=', workspaceId)
      .limit(1)
      .executeTakeFirstOrThrow();
    const clock = fixedClock(NOW);
    const remindAt = new Date(NOW.getTime() + 3_600_000).toISOString();
    type Act = (transaction: ProjectsTx, context: WorkspaceContext, id: string) => Promise<void>;
    /** What the owner, or somebody else, is answered as they do `act` with `id`, and every statement it asked. */
    const asked = async (act: Act, id: string, userId = ownerId): Promise<unknown> => {
      const statements: string[] = [];
      const watched = watchStatements(cloned.db, (text) => {
        statements.push(text);
      });
      const said = await atomicallyOn(watched)(async (transaction) => {
        await act(transaction, await memberAtWork(transaction, userId, workspaceId), id);
        return 'done';
      }).catch((error: unknown) => (error instanceof AppError ? error.body : String(error)));
      return { said, statements };
    };
    const set: Act = async (transaction, context, id) => {
      await setItemReminder(transaction, clock, context, itemId, { id, remindAt });
    };
    const setAndGone: Act = async (transaction, context, id) => {
      await set(transaction, context, id);
      await removeItemReminder(transaction, context, itemId, id);
    };
    const change: Act = async (transaction, context, id) => {
      await changeItemReminder(transaction, clock, context, itemId, id, { daysBefore: 1 });
    };
    const remove: Act = async (transaction, context, id) => {
      await removeItemReminder(transaction, context, itemId, id);
    };
    const theirs = anId();
    expect(await asked(set, theirs, other.userId)).toMatchObject({ said: 'done' });
    for (const [act, said] of [
      [setAndGone, 'done'],
      [change, { code: 'ITEM_REMINDER_NOT_FOUND' }],
      [remove, { code: 'ITEM_REMINDER_NOT_FOUND' }],
    ] as const) {
      const answer = await asked(act, theirs);
      expect(answer).toMatchObject({ said });
      expect(answer).toEqual(await asked(act, anId()));
    }
  });
});
