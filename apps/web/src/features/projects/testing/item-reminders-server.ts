/** A person's reminders on one item as the server keeps them (D-522), for the tests of the window and the line that show them. */
import {
  ITEM_REMINDERS_PER_ITEM_MAX,
  momentBeforeDue,
  type ItemReminder,
  type MyItemReminder,
  type SetItemReminderRequest,
} from '@purlay/types';
import type { ItemRemindersApi } from '../../../data/endpoints/projects-item-reminders';
import { ApiError } from '../../../data/errors';
import { systemClock } from '../../../system-clock';
import { PROJECT, id } from './project-world';

/** Tadilat firması seçimi. */
export const REMINDED = id(4);

type Call = keyof ItemRemindersApi;

export const aReminder = (over: Partial<ItemReminder> = {}): ItemReminder => ({
  id: id(950),
  itemId: REMINDED,
  remindAt: '2027-01-02T09:00:00.000Z',
  daysBefore: null,
  tellsAt: '2027-01-02T09:00:00.000Z',
  createdAt: '2026-12-30T08:00:00.000Z',
  ...over,
});

/** A reminder and, where a test lists them all, the item it is of; the tests' own item where none is given. */
type Listed = ItemReminder & Partial<Pick<MyItemReminder, 'item'>>;

export interface ItemRemindersServer {
  readonly api: ItemRemindersApi;
  readonly now: () => readonly ItemReminder[];
  /** What another device of the person's did, or the worker. */
  readonly elsewhere: (reminders: readonly Listed[]) => void;
  readonly asked: SetItemReminderRequest[];
  readonly removed: string[];
}

/** `refuse` is asked before the work: what it gives is what the request fails with. `lose` is asked after: true loses the answer. */
export const itemRemindersServer = (
  first: readonly Listed[] = [],
  {
    dueOn = null,
    finished = [],
    title = 'Tadilat firması seçimi',
    refuse = (): null => null,
    lose = (): boolean => false,
  }: {
    readonly dueOn?: string | null;
    /** Those the list gives on items that are not open. */
    readonly finished?: readonly MyItemReminder[];
    readonly title?: string;
    readonly refuse?: (call: Call, times: number) => Error | null;
    readonly lose?: (call: Call, times: number) => boolean;
  } = {},
): ItemRemindersServer => {
  let reminders = first;
  let onFinished = finished;
  const times = new Map<Call, number>();
  const asked: SetItemReminderRequest[] = [];
  const removed: string[] = [];
  const answer = async <T>(call: Call, work: () => T): Promise<T> => {
    await Promise.resolve();
    const time = (times.get(call) ?? 0) + 1;
    times.set(call, time);
    const failure = refuse(call, time);
    if (failure !== null) throw failure;
    const done = work();
    if (lose(call, time)) throw new ApiError(0, 'NETWORK', 'Lost.');
    return done;
  };
  return {
    now: () => reminders,
    elsewhere: (next): void => {
      reminders = next;
    },
    asked,
    removed,
    api: {
      itemReminders: (_workspace, itemId) =>
        answer('itemReminders', () => ({
          itemId,
          reminders: reminders.filter((each) => each.itemId === itemId),
        })),
      setItemReminder: (_workspace, itemId, input): Promise<ItemReminder> => {
        asked.push(input);
        return answer('setItemReminder', () => {
          const { remindAt = null, daysBefore = null } = input;
          const there = reminders.find(
            (each) =>
              each.id === input.id ||
              (each.remindAt === remindAt && each.daysBefore === daysBefore),
          );
          if (there !== undefined) return there;
          if (reminders.length >= ITEM_REMINDERS_PER_ITEM_MAX)
            throw new ApiError(409, 'ITEM_REMINDERS_LIMIT', 'Full.');
          const tellsAt =
            daysBefore === null || dueOn === null
              ? remindAt
              : momentBeforeDue('UTC', dueOn, daysBefore).toISOString();
          const createdAt = systemClock.now().toISOString();
          const made = { id: input.id, itemId, remindAt, daysBefore, tellsAt, createdAt };
          reminders = [...reminders, made];
          return made;
        });
      },
      removeItemReminder: (_workspace, _item, reminderId): Promise<void> => {
        removed.push(reminderId);
        return answer('removeItemReminder', () => {
          onFinished = onFinished.filter((each) => each.id !== reminderId);
          if (
            !reminders.some((each) => each.id === reminderId) &&
            !finished.some((each) => each.id === reminderId)
          )
            throw new ApiError(404, 'ITEM_REMINDER_NOT_FOUND', 'Gone.');
          reminders = reminders.filter((each) => each.id !== reminderId);
        });
      },
      myItemReminders: (_workspace, items) =>
        answer('myItemReminders', () => ({
          reminders:
            items === 'finished'
              ? [...onFinished]
              : reminders.map((each) => ({
                  item: { title, projectId: PROJECT.id, number: 4, dueOn },
                  ...each,
                })),
        })),
    },
  };
};
