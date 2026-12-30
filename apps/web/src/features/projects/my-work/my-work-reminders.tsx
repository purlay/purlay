/** My work's two windows for reminders (D-522): all of the person's, from the head, and Remind me on a row's item. */
import { Suspense, lazy, useCallback, useState } from 'react';
import type { WorkItem } from '@purlay/types';
import { useOpenItem } from '../open-item';
import { remindedItem } from '../item-reminders/reminder-words';

const MyRemindersDialog = lazy(() => import('../item-reminders/my-reminders-dialog'));
const RemindDialog = lazy(() => import('../item-reminders/remind-dialog'));

/** The work listed is open and of projects in use: an archived one's is not in My work. */
const IN_USE = { archivedAt: null };

const NO_WORK: readonly WorkItem[] = [];

export interface MyReminders {
  readonly list: () => void;
  readonly remind: (item: WorkItem) => void;
  readonly windows: React.ReactNode;
}

const Remind = ({
  itemId,
  items,
  onClose,
}: {
  readonly itemId: string;
  readonly items: readonly WorkItem[];
  readonly onClose: () => void;
}): React.JSX.Element | null => {
  const item = useOpenItem(items, itemId, onClose);
  return item === undefined ? null : (
    <RemindDialog item={remindedItem(item, IN_USE)} onClose={onClose} />
  );
};

type Shown = { readonly window: 'list' } | { readonly window: 'remind'; readonly itemId: string };

/** `work` is My work's as it is now, undefined until it is read: the window of an item follows what becomes of it. */
export const useMyReminders = (
  work: { readonly items: readonly WorkItem[] } | undefined,
): MyReminders => {
  const [shown, setShown] = useState<Shown | null>(null);
  const close = useCallback((): void => {
    setShown(null);
  }, []);
  return {
    list: (): void => {
      setShown({ window: 'list' });
    },
    // The same function at every drawing: the rows' actions are held by it.
    remind: useCallback(({ id }) => {
      setShown({ window: 'remind', itemId: id });
    }, []),
    windows:
      shown === null ? null : (
        <Suspense fallback={null}>
          {shown.window === 'list' ? (
            <MyRemindersDialog onClose={close} />
          ) : (
            <Remind itemId={shown.itemId} items={work?.items ?? NO_WORK} onClose={close} />
          )}
        </Suspense>
      ),
  };
};
