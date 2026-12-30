/**
 * A person's reminders on work items, read (D-522): those on one item, and those over the workspace. Setting, changing and removing
 * one is `item-reminder-changes.ts`'.
 *
 * - **Whose.** The caller's alone. Every statement names `context.userId` and no request names a person, so nobody reads another's, a
 *   lead and an administrator included, and no answer says that there is one. A guest let into projects keeps theirs as a member does.
 * - **When one is told** is worked out as it is read, from the item's due date and the workspace's zone (`momentBeforeDue`): nothing
 *   is written where a date is changed.
 * - **What sleeps.** One on a finished item, or in an archived project, is told at no time; opened or restored, the item has it again.
 *   One on an item in the trash sleeps too, and says nothing of the item. None of these counts towards the limit on open items; the list
 *   over the workspace gives them apart, for their person to remove.
 * - **Rows read.** A person keeps at most `ITEM_REMINDERS_KEPT_MAX` in a workspace. They are read by the key, then the items they name
 *   by their ids: two statements of one table each, so no join of them can go over every item once for every reminder (D-366).
 */
import {
  ITEM_REMINDERS_KEPT_MAX,
  ITEM_REMINDERS_PER_WORKSPACE_MAX,
  momentBeforeDue,
  type ItemReminder,
  type ItemReminders,
  type MyItemReminders,
  type MyItemRemindersQuery,
} from '@purlay/types';
import type { WorkspaceContext } from '../../platform/tenancy';
import { dayOf } from './dates';
import { itemNotFound, requireItemId } from './item-row';
import { workspaceZone } from './item-template-ground';
import { liveItems } from './live-items';
import type { ProjectsDb } from './schema';

export const REMINDER_COLUMNS = [
  'id',
  'item_id',
  'remind_at',
  'days_before',
  'told_for',
  'created_at',
] as const;

export interface ReminderRow {
  readonly id: string;
  readonly item_id: string;
  readonly remind_at: Date | null;
  readonly days_before: number | null;
  readonly told_for: Date | null;
  readonly created_at: Date;
}

const ITEM_COLUMNS = ['id', 'title', 'number', 'project_id', 'state', 'due_on'] as const;

/** An item as a reminder on it asks: whether it is work still to be done, and its due date. */
export interface RemindedItem {
  readonly id: string;
  readonly title: string;
  readonly number: number | null;
  readonly projectId: string | null;
  /** Open, and in no archived project. */
  readonly awake: boolean;
  readonly dueOn: string | null;
}

/** Of these projects, those that are archived. */
const archivedAmong = async (
  executor: ProjectsDb,
  projectIds: readonly (string | null)[],
): Promise<ReadonlySet<string>> => {
  const named = [...new Set(projectIds)].filter((id): id is string => id !== null);
  if (named.length === 0) return new Set();
  const archived = await executor
    .selectFrom('projects')
    .select('id')
    .where('id', 'in', named)
    .where('archived_at', 'is not', null)
    .execute();
  return new Set(archived.map(({ id }) => id));
};

/** The items of the workspace in use among these, by id. `held` for a write: for key share, so none is deleted for good meanwhile. */
export const itemsNamed = async (
  executor: ProjectsDb,
  context: Pick<WorkspaceContext, 'workspaceId'>,
  itemIds: readonly string[],
  held: boolean,
): Promise<ReadonlyMap<string, RemindedItem>> => {
  if (itemIds.length === 0) return new Map();
  const found = executor
    .selectFrom(liveItems())
    .select(ITEM_COLUMNS)
    .where('work_items.id', 'in', itemIds)
    .where('work_items.workspace_id', '=', context.workspaceId);
  const items = await (held ? found.forKeyShare() : found).execute();
  const archived = await archivedAmong(
    executor,
    items.map((item) => item.project_id),
  );
  return new Map(
    items.map((item) => [
      item.id,
      {
        id: item.id,
        title: item.title,
        number: item.number,
        projectId: item.project_id,
        awake:
          item.state === 'open' && (item.project_id === null || !archived.has(item.project_id)),
        dueOn: dayOf(item.due_on),
      },
    ]),
  );
};

/** One item of the workspace in use; another is not there. */
export const remindedItem = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  itemId: string,
  held = false,
): Promise<RemindedItem> => {
  requireItemId(itemId);
  const [item] = (await itemsNamed(executor, context, [itemId], held)).values();
  if (item === undefined) throw itemNotFound();
  return item;
};

/** When the reminder is told as the item stands, or null while it sleeps (`ItemReminder.tellsAt`). */
export const toldAt = (row: ReminderRow, item: RemindedItem | null, zone: string): Date | null => {
  if (item?.awake !== true) return null;
  if (row.days_before === null) return row.remind_at;
  if (item.dueOn === null || dayOf(row.told_for) === item.dueOn) return null;
  return momentBeforeDue(zone, item.dueOn, row.days_before);
};

export const reminderAnswer = (
  row: ReminderRow,
  item: RemindedItem | null,
  zone: string,
): ItemReminder => ({
  id: row.id,
  itemId: row.item_id,
  remindAt: row.remind_at?.toISOString() ?? null,
  daysBefore: row.days_before,
  tellsAt: toldAt(row, item, zone)?.toISOString() ?? null,
  createdAt: row.created_at.toISOString(),
});

/** The soonest first, those that sleep last, and then as they were set. */
const bySoonest = (one: ItemReminder, other: ItemReminder): number => {
  const at = (reminder: ItemReminder): number =>
    reminder.tellsAt === null ? Number.POSITIVE_INFINITY : Date.parse(reminder.tellsAt);
  const [first, second] = [at(one), at(other)];
  if (first !== second) return first < second ? -1 : 1;
  return one.createdAt.localeCompare(other.createdAt) || one.id.localeCompare(other.id);
};

/** The caller's own on one item: at most `ITEM_REMINDERS_PER_ITEM_MAX`. */
export const ownOnItem = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  itemId: string,
): Promise<readonly ReminderRow[]> =>
  await executor
    .selectFrom('work_item_reminders')
    .select(REMINDER_COLUMNS)
    .where('item_id', '=', itemId)
    .where('user_id', '=', context.userId)
    .where('workspace_id', '=', context.workspaceId)
    .execute();

export const itemReminders = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  itemId: string,
): Promise<ItemReminders> => {
  const item = await remindedItem(executor, context, itemId);
  const rows = await ownOnItem(executor, context, item.id);
  const zone = await workspaceZone(executor, context);
  return {
    itemId: item.id,
    reminders: rows.map((row) => reminderAnswer(row, item, zone)).toSorted(bySoonest),
  };
};

/** One of the caller's, and its item: null for one in the trash, of which nothing is said. */
interface Own {
  readonly row: ReminderRow;
  readonly item: RemindedItem | null;
}

export const isAwake = ({ item }: Own): boolean => item?.awake === true;

/** All the caller keeps in the workspace, at most `ITEM_REMINDERS_KEPT_MAX`. */
export const ownInWorkspace = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
): Promise<readonly Own[]> => {
  const rows = await executor
    .selectFrom('work_item_reminders')
    .select(REMINDER_COLUMNS)
    .where('user_id', '=', context.userId)
    .where('workspace_id', '=', context.workspaceId)
    .limit(ITEM_REMINDERS_KEPT_MAX)
    .execute();
  const items = await itemsNamed(
    executor,
    context,
    [...new Set(rows.map((row) => row.item_id))],
    false,
  );
  return rows.map((row) => ({ row, item: items.get(row.item_id) ?? null }));
};

/**
 * The caller's own over the workspace, on the open items or on the others. There may be more than are answered: items opened again and
 * projects restored may pass the limit, which is asked as one is set. The soonest are answered, or those set the longest ago.
 */
export const myItemReminders = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  { items = 'open' }: MyItemRemindersQuery,
): Promise<MyItemReminders> => {
  const own = await ownInWorkspace(executor, context);
  const zone = await workspaceZone(executor, context);
  return {
    reminders: own
      .filter((each) => isAwake(each) === (items === 'open'))
      .map(({ row, item }) => ({
        ...reminderAnswer(row, item, zone),
        item: item && {
          title: item.title,
          projectId: item.projectId,
          number: item.number,
          dueOn: item.dueOn,
        },
      }))
      .toSorted(bySoonest)
      .slice(0, ITEM_REMINDERS_PER_WORKSPACE_MAX),
  };
};
