/**
 * A person's reminders on items, told when their time has come (D-522): the work of `deliver:item-reminders` (`workers.ts`) in one
 * workspace.
 *
 * - **Once.** The line in the inbox and the end of the reminder are one transaction: one at a moment is deleted, one before a due date
 *   keeps the date it was told for. Two processes at once never hold the same one (`for update skip locked`), and one cut off in the
 *   middle has done neither.
 * - **As things stand when it is told.** Each is judged again under its lock, by the rule the API answers with (`toldAt`): the item open, not
 *   in the trash and in no archived project, its due date as it is now, and the person one who gets into projects today.
 * - **Dropped, and nobody is told:** one whose moment comes while its item sleeps or its person does not get in, so that it surprises
 *   nobody weeks later. One before a due date waits for both.
 * - **Late** after a stop, and once: one line for each item (the inbox keeps one unread of a subject), which never says "now".
 * - **Nobody else learns of it.** No trail, no line of the project's log, no fact, no change of the item. A line of the server's log
 *   names the workspace and how many, never whose or on what.
 * - **Locks** (`lock-order.ts`): the workspace's row and the people for key share, then the reminders, for which it never waits. The items
 *   are read and not held.
 */
import type { ExpressionBuilder, Expression, SqlBool } from '@purlay/db';
import { zoneOfDays } from '@purlay/types';
import type { WorkerContext } from '../../modules/workers/module-workers';
import type { WorkspaceSeam } from '../../platform/ports/module-seams';
import type { WorkspaceScope } from '../../platform/ports/record-ref';
import { whoGetsIn } from './assignable';
import { dueReminders, type DueReminder } from './item-reminder-due';
import {
  REMINDER_COLUMNS,
  itemsNamed,
  toldAt,
  type RemindedItem,
  type ReminderRow,
} from './item-reminders';
import { reminderNotice } from './item-trail';
import type { ProjectsSchema, ProjectsTx } from './schema';
import { isAway } from '../../platform/errors';
import { gaveWay } from './worker-failures';

/** Reminders told in one transaction: the people it holds wait for no more than this. */
const BATCH_MAX = 200;

type Held = ReminderRow & DueReminder;

type Visit = Pick<
  WorkerContext,
  'database' | 'clock' | 'entitled' | 'inWorkspace' | 'log' | 'signal' | 'stopping' | 'countFailure'
>;

/** That a row is one of these, each by its whole key. */
const oneOf =
  (reminders: readonly DueReminder[]) =>
  (where: ExpressionBuilder<ProjectsSchema, 'work_item_reminders'>): Expression<SqlBool> =>
    where.or(reminders.map(({ user_id, id }) => where.and({ user_id, id })));

/** Those of the batch that are still there and that nobody else holds: another process, or their person at this moment. */
const held = async (
  transaction: ProjectsTx,
  workspaceId: string,
  batch: readonly DueReminder[],
): Promise<readonly Held[]> =>
  await transaction
    .selectFrom('work_item_reminders')
    .select([...REMINDER_COLUMNS, 'user_id'])
    .where('workspace_id', '=', workspaceId)
    .where(oneOf(batch))
    .forUpdate()
    .skipLocked()
    .execute();

/** A reminder whose time has come, and the item it is of. */
interface Telling {
  readonly row: Held;
  readonly item: RemindedItem;
  readonly moment: Date;
}

/** Ends what was told: deleted, or marked with the date it was told for, a statement for each date there is. */
const settle = async (
  transaction: ProjectsTx,
  workspaceId: string,
  told: readonly Telling[],
  dropped: readonly Held[],
): Promise<void> => {
  const over = [...told.map(({ row }) => row), ...dropped].filter((row) => row.remind_at !== null);
  if (over.length > 0)
    await transaction
      .deleteFrom('work_item_reminders')
      .where('workspace_id', '=', workspaceId)
      .where(oneOf(over))
      .execute();
  const marked = told.filter(({ row }) => row.days_before !== null);
  for (const dueOn of new Set(marked.map(({ item }) => item.dueOn)))
    await transaction
      .updateTable('work_item_reminders')
      .set({ told_for: dueOn })
      .where('workspace_id', '=', workspaceId)
      .where(oneOf(marked.filter(({ item }) => item.dueOn === dueOn).map(({ row }) => row)))
      .execute();
};

/** Tells the batch what of it is due, in the transaction it is given. */
const tellBatch = async (
  transaction: ProjectsTx,
  seam: WorkspaceSeam,
  { clock, entitled }: Visit,
  { workspaceId }: WorkspaceScope,
  batch: readonly DueReminder[],
): Promise<void> => {
  // Without projects since it was listed: nothing is told, and nothing is lost. In one that was deleted the inbox takes no line.
  const workspace = await transaction
    .selectFrom('workspaces')
    .select('time_zone')
    .where('id', '=', workspaceId)
    .where(entitled.has('workspaces.id'))
    .forKeyShare()
    .executeTakeFirst();
  if (workspace === undefined) return;
  // Held before the reminders: the notices ask for these people again, and nothing may be waited for with a reminder in hand.
  const people = await whoGetsIn(transaction, workspaceId, [
    ...new Set(batch.map((reminder) => reminder.user_id)),
  ]);
  const rows = await held(transaction, workspaceId, batch);
  const items = await itemsNamed(
    transaction,
    { workspaceId },
    [...new Set(rows.map((row) => row.item_id))],
    false,
  );
  const zone = zoneOfDays(workspace.time_zone);
  const now = clock.now();
  const telling: Telling[] = [];
  const dropped: Held[] = [];
  for (const row of rows) {
    const item = items.get(row.item_id) ?? null;
    const moment = toldAt(row, item, zone);
    if (item !== null && moment !== null && moment <= now && people.has(row.user_id))
      telling.push({ row, item, moment });
    else if (row.remind_at !== null && row.remind_at <= now) dropped.push(row);
  }
  // By their moment, for the inbox lists the last written first. The two of one moment stand in no order of their own.
  const notices = telling
    .toSorted((one, other) => one.moment.getTime() - other.moment.getTime())
    .map(({ row, item }) => reminderNotice(row.user_id, item));
  const written = await seam.notifyMany(notices);
  // A module stopped meanwhile writes nothing: what was not said is not ended either.
  const told = new Set(written.map((notice) => notice.recipientId));
  await settle(
    transaction,
    workspaceId,
    telling.filter(({ row }) => told.has(row.user_id)),
    dropped,
  );
};

/** One visit: every reminder of the workspace that is due, a batch a transaction, until none is left or the pass is to end. */
export const tellDueReminders = async (turn: WorkspaceScope, visit: Visit): Promise<void> => {
  const { database, clock, inWorkspace, log, signal, stopping, countFailure } = visit;
  const failed: unknown[] = [];
  const tell = async (batch: readonly DueReminder[]): Promise<void> => {
    try {
      await inWorkspace(turn, async (transaction, seam) => {
        await tellBatch(transaction, seam, visit, turn, batch);
      });
    } catch (error) {
      signal?.throwIfAborted();
      if (isAway(error)) throw error;
      if (batch.length > 1) for (const reminder of batch) await tell([reminder]);
      else if (!gaveWay(error)) {
        countFailure();
        failed.push(error);
      }
    }
  };
  const due = await dueReminders(database, turn.workspaceId, clock.now());
  for (let from = 0; from < due.length && !stopping(); from += BATCH_MAX)
    await tell(due.slice(from, from + BATCH_MAX));
  if (failed.length > 0)
    log.error('reminders on items could not be told; they are tried again', {
      workspaceId: turn.workspaceId,
      reminders: failed.length,
      err: failed[0],
    });
};
