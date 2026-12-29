/**
 * One change of the chosen rows at a time, for every bar of chosen rows (`selection-bar.tsx`): the List's, the Board's and My
 * work's.
 *
 * - **While it runs the bar's actions wait**: a second press would send the same items again, as they were read before.
 * - **What it could not do stays chosen**, said on the bar with Retry, which sends the same change for those of them still
 *   chosen, read as the list holds them then, and for no row chosen since.
 */
import { useRef, useState } from 'react';
import type { CountKey } from '../../../i18n/types';
import type { BarFailure } from './selection-bar';

/** What a change left undone, by id, and what the bar says of it. */
export interface Undone {
  readonly ids: readonly string[];
  /** Whether an answer was lost for some of them, which may be done all the same. */
  readonly unsure: boolean;
}

/** What is said of those left: they were not done, or nobody knows. */
const LEFT_WORDS = {
  change: { known: 'projects.bulk.failedLeft', unsure: 'projects.bulk.unsureLeft' },
  delete: { known: 'projects.bulk.notDeletedLeft', unsure: 'projects.bulk.unsureDeletedLeft' },
} as const satisfies Record<string, Record<string, CountKey>>;

type Change<Item> = (items: readonly Item[]) => Promise<Undone>;

interface Left<Item> {
  readonly ids: ReadonlySet<string>;
  readonly change: Change<Item>;
  readonly doing: keyof typeof LEFT_WORDS;
  readonly unsure: boolean;
}

export interface ChosenRun<Item> {
  /** Runs a change of the chosen items, unless one is on its way. */
  readonly run: (change: Change<Item>, doing?: keyof typeof LEFT_WORDS) => Promise<void>;
  readonly waiting: boolean;
  readonly failure: BarFailure | null;
}

export const useChosenRun = <Item extends { readonly id: string }>({
  items,
  onSettled,
}: {
  /** The chosen items, in the order drawn, as the list holds them now. */
  readonly items: readonly Item[];
  readonly onSettled: (
    sent: readonly string[],
    undone: readonly string[],
    /** Whether the focus was on the bar when the change began: the rows it changed may leave, and the bar with them. */
    hadFocus: boolean,
  ) => void;
}): ChosenRun<Item> => {
  const [left, setLeft] = useState<Left<Item> | null>(null);
  const [waiting, setWaiting] = useState(false);
  // Known at once, where `waiting` is drawn a moment later: a double press is one change.
  const isRunning = useRef(false);
  // Let go by the person: the same rows chosen again later are not the old change's.
  if (left !== null && items.length === 0) setLeft(null);
  const undone = left === null ? [] : items.filter((each) => left.ids.has(each.id));

  const send = async (
    chosen: readonly Item[],
    change: Change<Item>,
    doing: keyof typeof LEFT_WORDS,
  ): Promise<void> => {
    if (isRunning.current) return;
    isRunning.current = true;
    const hadFocus = (document.activeElement?.closest('[data-selection-bar]') ?? null) !== null;
    setLeft(null);
    setWaiting(true);
    try {
      const { ids, unsure } = await change(chosen);
      onSettled(
        chosen.map((each) => each.id),
        ids,
        hadFocus,
      );
      setLeft(ids.length === 0 ? null : { ids: new Set(ids), change, doing, unsure });
    } finally {
      isRunning.current = false;
      setWaiting(false);
    }
  };

  return {
    run: (change, doing = 'change') => send(items, change, doing),
    waiting,
    failure:
      left === null || undone.length === 0
        ? null
        : {
            count: undone.length,
            words: LEFT_WORDS[left.doing][left.unsure ? 'unsure' : 'known'],
            onRetry: (): void => {
              void send(undone, left.change, left.doing);
            },
          },
  };
};
