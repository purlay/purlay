/**
 * The person's reminders on one item, read and written (D-522). No frame tells another device of theirs, so they are read again as
 * they are shown and looked at again; and after every write whatever became of it, since a lost answer may have been a yes.
 */
import { useEffect, useRef } from 'react';
import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import {
  ITEM_REMINDERS_KEPT_MAX,
  ITEM_REMINDERS_PER_ITEM_MAX,
  ITEM_REMINDERS_PER_WORKSPACE_MAX,
  messageId,
  type ItemReminder,
  type ItemReminders,
  type MyItemReminder,
  type MyItemReminders,
} from '@purlay/types';
import { isApiError } from '../../../data/errors';
import { codeOf } from '../../../data/failure';
import { keys } from '../../../data/keys';
import { useI18n } from '../../../i18n/i18n-provider';
import { systemClock } from '../../../system-clock';
import { useWorkspace } from '../../shell/workspace';
import { useDescribeWorkFailure, useProjectsApi } from '../projects-api';
import { useRefetchOnWindowFocus } from '../../../data/use-refetch-on-window-focus';
import { useViewerDay } from '../today';
import type { When } from './reminder-choices';
import type { RemindedItem, Saying } from './reminder-words';

/** The person's clock and words, drawn again as their day turns: tomorrow is said as today from then on. */
export const useSaying = (): Saying => {
  const { t, locale, format } = useI18n();
  useViewerDay();
  return { t, locale, format, now: systemClock.now() };
};

/**
 * What the server last said, asked again after every change of the item it answered, as the person's day turns, and as the page is looked
 * at again. The server alone knows when each comes. A change on its way is waited for, since before it the answer is of what the item was;
 * of two in a row each is followed by a read, so the last read is after the last. Where there is none, no change of the item makes one.
 */
export const useItemReminders = ({
  id,
  updatedAt,
  archived,
}: RemindedItem): UseQueryResult<readonly ItemReminder[]> => {
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  const read = useQuery({
    queryKey: keys.itemReminders(workspace.id, id),
    queryFn: ({ signal }) => api.itemReminders(workspace.id, id, signal),
    select: ({ reminders }) => reminders,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
  });
  const { data, refetch } = read;
  useRefetchOnWindowFocus(refetch);
  const now = `${updatedAt} ${String(archived)} ${useViewerDay()}`;
  const readFor = useRef(now);
  useEffect(() => {
    if (readFor.current === now) return;
    readFor.current = now;
    if (data?.length !== 0) void refetch();
  }, [now, data, refetch]);
  return read;
};

type SetAnswer =
  | { readonly kind: 'set'; readonly reminder: ItemReminder }
  | { readonly kind: 'refused'; readonly words: string };

/** Which of the person's reminders are listed: on open items, or on those that are finished, archived or in the trash. */
export type ListedItems = 'open' | 'finished';

export const useMyItemReminders = (
  items: ListedItems,
): UseQueryResult<readonly MyItemReminder[]> => {
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  const read = useQuery({
    queryKey: keys.myItemReminders(workspace.id, items),
    queryFn: ({ signal }) => api.myItemReminders(workspace.id, items, signal),
    select: ({ reminders }) => reminders,
    refetchOnWindowFocus: 'always',
    // Not kept once it is not shown: any item changed since makes it an old answer, and it would be drawn as the one of now.
    gcTime: 0,
  });
  useRefetchOnWindowFocus(read.refetch);
  return read;
};

export interface ReminderWrites {
  readonly set: (when: When) => Promise<SetAnswer>;
  /** What was refused, or null once it is gone. */
  readonly remove: (reminder: ItemReminder) => Promise<string | null>;
}

const without = <T extends { readonly reminders: readonly { readonly id: string }[] }>(
  held: T | undefined,
  reminderId: string,
): T | undefined =>
  held === undefined
    ? undefined
    : { ...held, reminders: held.reminders.filter(({ id }) => id !== reminderId) };

const LIMIT = {
  item: { words: 'projects.itemReminders.limit.item', max: ITEM_REMINDERS_PER_ITEM_MAX },
  open: { words: 'projects.itemReminders.limit.open', max: ITEM_REMINDERS_PER_WORKSPACE_MAX },
  kept: { words: 'projects.itemReminders.limit.kept', max: ITEM_REMINDERS_KEPT_MAX },
} as const;

/** Those that come, the soonest first, then those that do not in the order they were set: as the server lists them. */
const inOrder = (one: ItemReminder, other: ItemReminder): number => {
  if (one.tellsAt === other.tellsAt) return one.createdAt < other.createdAt ? -1 : 1;
  if (one.tellsAt === null || other.tellsAt === null) return one.tellsAt === null ? 1 : -1;
  return one.tellsAt < other.tellsAt ? -1 : 1;
};

const withOne = (
  held: ItemReminders | undefined,
  reminder: ItemReminder,
): ItemReminders | undefined =>
  held === undefined
    ? undefined
    : {
        ...held,
        reminders: [...held.reminders.filter(({ id }) => id !== reminder.id), reminder].sort(
          inOrder,
        ),
      };

/** After every write, whatever became of it: the item's own and the list of them all are read again. */
const useReadAgain = (): ((itemId: string) => void) => {
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  return (itemId) => {
    void client.invalidateQueries({
      queryKey: keys.itemReminders(workspace.id, itemId),
      exact: true,
    });
    void client.invalidateQueries({ queryKey: keys.myItemReminders(workspace.id) });
  };
};

/** Takes one away, from its item's own list and from the list of them all: what was refused, or null once it is gone. */
export const useRemoveReminder = (): ReminderWrites['remove'] => {
  const { t } = useI18n();
  const api = useProjectsApi();
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  const describe = useDescribeWorkFailure();
  const readAgain = useReadAgain();
  return async ({ id, itemId }) => {
    const ofItem = keys.itemReminders(workspace.id, itemId);
    try {
      await api.removeItemReminder(workspace.id, itemId, id);
    } catch (failure) {
      // Told or taken away meanwhile: it is gone, as was asked for.
      if (codeOf(failure) !== 'ITEM_REMINDER_NOT_FOUND')
        return `${t('projects.itemReminders.failed.removed')} ${describe(failure)}`;
    } finally {
      readAgain(itemId);
    }
    client.setQueryData<ItemReminders>(ofItem, (held) => without(held, id));
    client.setQueriesData<MyItemReminders>(
      { queryKey: keys.myItemReminders(workspace.id) },
      (held) => without(held, id),
    );
    return null;
  };
};

export const useReminderWrites = (itemId: string): ReminderWrites => {
  const { t } = useI18n();
  const api = useProjectsApi();
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  const describe = useDescribeWorkFailure();
  const remove = useRemoveReminder();
  const readAgain = useReadAgain();
  // One id for as long as the same moment is asked for: asked again after a lost answer, it finds the one it made.
  const asked = useRef<{ readonly when: string; readonly id: string } | null>(null);

  const key = keys.itemReminders(workspace.id, itemId);
  const idFor = (when: When): string => {
    const words = JSON.stringify(when);
    if (asked.current?.when !== words)
      asked.current = { when: words, id: messageId(systemClock.now()) };
    return asked.current.id;
  };
  const refusalWords = (failure: unknown): string => {
    if (isApiError(failure)) {
      if (failure.reminderLimit !== null) {
        const { words, max } = LIMIT[failure.reminderLimit];
        return t(words, { max });
      }
      if (failure.fields['itemId'] !== undefined) return t('projects.itemReminders.finished');
      if (failure.fields['remindAt'] !== undefined || failure.fields['daysBefore'] !== undefined)
        return t('projects.itemReminders.failed.moment');
    }
    return `${t('projects.itemReminders.failed.set')} ${describe(failure)}`;
  };

  return {
    set: async (when): Promise<SetAnswer> => {
      try {
        const reminder = await api.setItemReminder(workspace.id, itemId, {
          id: idFor(when),
          ...when,
        });
        asked.current = null;
        // The answer is enough to show it, whatever becomes of the reading after it.
        client.setQueryData<ItemReminders>(key, (held) => withOne(held, reminder));
        return { kind: 'set', reminder };
      } catch (failure) {
        return { kind: 'refused', words: refusalWords(failure) };
      } finally {
        readAgain(itemId);
      }
    },
    remove,
  };
};
