/**
 * A reminder on a work item set, changed and removed by the person it is for (D-522). Reading them is `item-reminders.ts`', and
 * telling them a worker's.
 *
 * - **Who.** Whoever reads the item, for themselves: a guest let into projects too, as they may follow it. None is set or
 *   changed on an item of an archived project; the routes refuse it first (`write-rule.ts`, D-371). One there is removed, as one on
 *   a finished item or on one in the trash is: it changes nothing of the project, and it counts towards what the person keeps.
 * - **Nobody else learns of it.** No line of the trail or of the project's log, no notice, no event, no change of the item's row; and a
 *   refusal speaks of the caller's own alone, since an id is one person's in one workspace (`projects/0037`).
 * - **When** is asked as it is set: a moment a minute to a year ahead, or days before a due date the item has, whose moment is still to
 *   come. After that the date may move or go: the reminder follows it, or sleeps.
 * - **Limits and locks** (`lock-order.ts`): the caller's own reminder lock, an advisory lock no other writer takes, under which their
 *   reminders are counted, so two of their requests at once take turns; then the item for key share (level 3); then the reminder
 *   (level 4). Never their membership row: a change of their role would wait for it, and close a circle with a write of the item.
 */
import {
  ITEM_REMINDERS_KEPT_MAX,
  ITEM_REMINDERS_PER_ITEM_MAX,
  ITEM_REMINDERS_PER_WORKSPACE_MAX,
  ITEM_REMINDER_AHEAD_MIN_MS,
  SCHEDULE_AHEAD_MAX_DAYS,
  momentBeforeDue,
  type ChangeItemReminderRequest,
  type ItemReminder,
  type ItemRemindersLimitDetails,
  type SetItemReminderRequest,
} from '@purlay/types';
import { DAY_MS, type Clock } from '../../platform/clock';
import { AppError } from '../../platform/errors';
import type { WorkspaceContext } from '../../platform/tenancy';
import {
  REMINDER_COLUMNS,
  isAwake,
  ownInWorkspace,
  ownOnItem,
  reminderAnswer,
  remindedItem,
  type RemindedItem,
  type ReminderRow,
} from './item-reminders';
import { invalid, requireItemId } from './item-row';
import { workspaceZone } from './item-template-ground';
import type { ProjectsTx } from './schema';

const reminderNotFound = (): AppError =>
  new AppError({ code: 'ITEM_REMINDER_NOT_FOUND', message: 'Reminder not found.' });

const limitReached = (scope: ItemRemindersLimitDetails['scope'], limit: number): AppError =>
  new AppError({
    code: 'ITEM_REMINDERS_LIMIT',
    message: `You have ${String(limit)} reminders ${WHERE[scope]}: remove one first.`,
    details: { scope, limit },
  });

const WHERE: Readonly<Record<ItemRemindersLimitDetails['scope'], string>> = {
  item: 'on this item',
  open: 'on open items of this workspace',
  kept: 'in this workspace, those on finished items and in the trash among them',
};

/** When a person asked to be reminded: one of the two kinds, whole. */
type When =
  | { readonly field: 'remindAt'; readonly moment: Date }
  | { readonly field: 'daysBefore'; readonly days: number };

const whenOf = ({ remindAt, daysBefore }: ChangeItemReminderRequest): When => {
  if (remindAt !== undefined && daysBefore !== undefined)
    throw invalid('daysBefore', 'Give `remindAt` or `daysBefore`, not both.');
  if (daysBefore !== undefined) return { field: 'daysBefore', days: daysBefore };
  if (remindAt !== undefined) return { field: 'remindAt', moment: new Date(remindAt) };
  throw invalid('remindAt', 'Give `remindAt` or `daysBefore`.');
};

const columnsOf = (
  when: When,
): { readonly remind_at: Date | null; readonly days_before: number | null } =>
  when.field === 'remindAt'
    ? { remind_at: when.moment, days_before: null }
    : { remind_at: null, days_before: when.days };

const isFor = (row: ReminderRow, when: When): boolean =>
  when.field === 'remindAt'
    ? row.remind_at?.getTime() === when.moment.getTime()
    : row.days_before === when.days;

/** The caller's reminder on the item a path names; an id that is somebody else's names none, as one that never was. */
const named = (onItem: readonly ReminderRow[], reminderId: string): ReminderRow => {
  const row = onItem.find(({ id }) => id === reminderId.toLowerCase());
  if (row === undefined) throw reminderNotFound();
  return row;
};

/** Refuses a moment that is not ahead, or too far, and days before a due date the item does not have. */
const requireToCome = (when: When, item: RemindedItem, zone: string, now: Date): void => {
  if (when.field === 'remindAt') {
    const ahead = when.moment.getTime() - now.getTime();
    // Written so that a moment that is none is refused too.
    if (!(ahead >= ITEM_REMINDER_AHEAD_MIN_MS && ahead <= SCHEDULE_AHEAD_MAX_DAYS * DAY_MS))
      throw invalid('remindAt', 'Choose a time between a minute and a year from now.');
    return;
  }
  if (item.dueOn === null) throw invalid('daysBefore', 'This item has no due date.');
  if (momentBeforeDue(zone, item.dueOn, when.days).getTime() <= now.getTime())
    throw invalid('daysBefore', 'That time is past: choose fewer days, or a time of its own.');
};

const requireOpen = (item: RemindedItem): void => {
  if (!item.awake) throw invalid('itemId', 'This item is finished: open it again first.');
};

/** Has the caller's own requests in this workspace take turns, so that what one counts stays so until it commits: a key of its own. */
const holdOwn = async (transaction: ProjectsTx, context: WorkspaceContext): Promise<void> => {
  const key = `projects:reminders:${context.workspaceId}:${context.userId}`;
  await transaction
    .selectNoFrom((builder) =>
      builder
        .fn('pg_advisory_xact_lock', [
          builder.fn('hashtextextended', [builder.val(key), builder.val(0)]),
        ])
        .as('lock'),
    )
    .execute();
};

const requireRoom = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  onItem: number,
): Promise<void> => {
  if (onItem >= ITEM_REMINDERS_PER_ITEM_MAX)
    throw limitReached('item', ITEM_REMINDERS_PER_ITEM_MAX);
  const own = await ownInWorkspace(transaction, context);
  if (own.filter(isAwake).length >= ITEM_REMINDERS_PER_WORKSPACE_MAX)
    throw limitReached('open', ITEM_REMINDERS_PER_WORKSPACE_MAX);
  if (own.length >= ITEM_REMINDERS_KEPT_MAX) throw limitReached('kept', ITEM_REMINDERS_KEPT_MAX);
};

/** What a set answers: the reminder, and whether this request made it (`201`) or found it there (`200`). */
export interface ReminderSet {
  readonly reminder: ItemReminder;
  readonly made: boolean;
}

/** The caller's reminder of the id a request names, on whichever item, or undefined. */
const ownOfId = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  id: string,
): Promise<ReminderRow | undefined> =>
  await transaction
    .selectFrom('work_item_reminders')
    .select(REMINDER_COLUMNS)
    .where('user_id', '=', context.userId)
    .where('workspace_id', '=', context.workspaceId)
    .where('id', '=', id)
    .executeTakeFirst();

export const setItemReminder = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  itemId: string,
  { id, ...asked }: SetItemReminderRequest,
): Promise<ReminderSet> => {
  const when = whenOf(asked);
  await holdOwn(transaction, context);
  const item = await remindedItem(transaction, context, itemId, true);
  const zone = await workspaceZone(transaction, context);
  const sameId = await ownOfId(transaction, context, id);
  if (sameId !== undefined && sameId.item_id !== item.id)
    throw invalid('id', 'This id names a reminder of yours on another item: use a new id.');
  const onItem = await ownOnItem(transaction, context, item.id);
  const there = sameId ?? onItem.find((row) => isFor(row, when));
  if (there !== undefined) return { reminder: reminderAnswer(there, item, zone), made: false };
  requireOpen(item);
  requireToCome(when, item, zone, clock.now());
  await requireRoom(transaction, context, onItem.length);
  const row = await transaction
    .insertInto('work_item_reminders')
    .values({
      id,
      workspace_id: context.workspaceId,
      user_id: context.userId,
      item_id: item.id,
      ...columnsOf(when),
      created_at: clock.now(),
    })
    .returning(REMINDER_COLUMNS)
    .executeTakeFirstOrThrow();
  return { reminder: reminderAnswer(row, item, zone), made: true };
};

export const changeItemReminder = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  itemId: string,
  reminderId: string,
  asked: ChangeItemReminderRequest,
): Promise<ItemReminder> => {
  const when = whenOf(asked);
  await holdOwn(transaction, context);
  const item = await remindedItem(transaction, context, itemId, true);
  const zone = await workspaceZone(transaction, context);
  const onItem = await ownOnItem(transaction, context, item.id);
  const before = named(onItem, reminderId);
  if (isFor(before, when)) return reminderAnswer(before, item, zone);
  if (onItem.some((row) => isFor(row, when)))
    throw invalid(when.field, 'You have a reminder for then on this item already.');
  requireOpen(item);
  requireToCome(when, item, zone, clock.now());
  const row = await transaction
    .updateTable('work_item_reminders')
    // Told for no date yet: what it was told for, it was told by the days it had.
    .set({ ...columnsOf(when), told_for: null })
    .where('user_id', '=', context.userId)
    .where('workspace_id', '=', context.workspaceId)
    .where('id', '=', before.id)
    .returning(REMINDER_COLUMNS)
    .executeTakeFirst();
  // Told while this waited for its row: one at a moment is gone once it is told (`item-reminder-tell.ts`).
  if (row === undefined) throw reminderNotFound();
  return reminderAnswer(row, item, zone);
};

export const removeItemReminder = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  itemId: string,
  reminderId: string,
): Promise<void> => {
  requireItemId(itemId);
  const onItem = await ownOnItem(transaction, context, itemId);
  // The item is asked for only where they have none on it: one of theirs is removed wherever its item is, the trash too.
  if (onItem.length === 0) await remindedItem(transaction, context, itemId);
  const own = named(onItem, reminderId);
  await transaction
    .deleteFrom('work_item_reminders')
    .where('user_id', '=', context.userId)
    .where('workspace_id', '=', context.workspaceId)
    .where('id', '=', own.id)
    .execute();
};
