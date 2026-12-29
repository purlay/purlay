/**
 * One change of the chosen rows at a time, for every bar of chosen rows (`selection-bar.tsx`): the List's, the Board's and My
 * work's.
 *
 * - **While it runs the bar's actions wait**: a second press would send the same items again, as they were read before. Retry
 *   waits with them where it was pressed, so the focus stays on it.
 * - **What it could not do stays chosen**, said on the bar with Retry, which sends the same change for those of them still
 *   chosen, read as the list holds them then, and for no row chosen since.
 */
import { useRef, useState } from 'react';
import type { CountKey } from '../../../i18n/types';
import type { BarFailure, BarWait } from './selection-said';

/** What a change left undone, by id, and what the bar says of it. */
export interface Undone {
  readonly ids: readonly string[];
  /** Whether an answer was lost for some of them, which may be done all the same. */
  readonly unsure: boolean;
}

/** What is said of the items while it runs, and of those left: they were not done, or nobody knows. */
const WORDS = {
  change: {
    running: 'projects.bulk.changing',
    known: 'projects.bulk.failedLeft',
    unsure: 'projects.bulk.unknownLeft',
  },
  delete: {
    running: 'projects.bulk.deleting',
    known: 'projects.bulk.notDeletedLeft',
    unsure: 'projects.bulk.unknownLeft',
  },
} as const satisfies Record<string, Record<string, CountKey>>;

type Change<Item> = (items: readonly Item[]) => Promise<Undone>;

interface Left<Item> {
  readonly ids: ReadonlySet<string>;
  readonly change: Change<Item>;
  readonly doing: keyof typeof WORDS;
  readonly unsure: boolean;
}

export interface ChosenRun<Item> {
  /** Runs a change of the chosen items, unless one is on its way. */
  readonly run: (change: Change<Item>, doing?: keyof typeof WORDS) => Promise<void>;
  /** The change on its way. */
  readonly waiting: BarWait | null;
  readonly failure: BarFailure | null;
  /** The items `failure` is of. */
  readonly undone: readonly string[];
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
  const [waiting, setWaiting] = useState<BarWait | null>(null);
  // Known at once, where `waiting` is drawn a moment later: a double press is one change.
  const isRunning = useRef(false);
  // Let go by the person: the same rows chosen again later are not the old change's.
  if (left !== null && waiting === null && items.length === 0) setLeft(null);
  const undone = left === null ? [] : items.filter((each) => left.ids.has(each.id));

  const send = async (
    chosen: readonly Item[],
    change: Change<Item>,
    doing: keyof typeof WORDS,
  ): Promise<void> => {
    if (isRunning.current) return;
    isRunning.current = true;
    const hadFocus = (document.activeElement?.closest('[data-selection-bar]') ?? null) !== null;
    setWaiting({ count: chosen.length, words: WORDS[doing].running });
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
      setWaiting(null);
    }
  };

  return {
    run: (change, doing = 'change') => send(items, change, doing),
    waiting,
    undone: undone.map((each) => each.id),
    failure:
      // While a change runs its items may leave the list, and Retry stays all the same.
      left === null || (undone.length === 0 && waiting === null)
        ? null
        : {
            count: undone.length === 0 ? left.ids.size : undone.length,
            words: WORDS[left.doing][left.unsure ? 'unsure' : 'known'],
            onRetry: (): void => {
              void send(undone, left.change, left.doing);
            },
          },
  };
};
