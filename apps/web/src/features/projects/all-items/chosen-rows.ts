/**
 * Choosing rows in the list over every project (#2386), by the one rule of every list (`parts/row-choice.ts`): a box, Shift for
 * a range, the keys, a finger held on a phone (D-415), and the head's box for every row.
 *
 * **"Every row" is every row read so far.** The list is read a page at a time (D-550), and what is not read is not chosen: the
 * head's box names the number while there is more, and choosing them so says that the rest is not among them.
 */
import { useCallback, useMemo, useRef } from 'react';
import type { WorkItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { useAnnounce } from '../../../ui/announcer';
import type { WindowedRowsHandle } from '../../../ui/windowed-rows';
import { usePhone } from '../../shell/narrow';
import { chooseAllOf, type ChooseAll } from '../my-work/my-work-columns';
import { useFollowFocus } from '../my-work/use-follow-focus';
import { useKeptPlace } from '../parts/kept-place';
import { useLeftWords } from '../parts/left-words';
import { chosenShown, useRowChoice, useRowReturn } from '../parts/row-choice';
import type { RowKeyRuns } from '../parts/row-keys';
import { useWorkToast } from '../parts/work-toast';
import { useCanEditProjects } from '../projects-api';
import { useRowHold, type RowHold } from '../views/row-hold';
import type { DrawnView } from '../views/view-handle';

/** What a row's pointer and keys do. */
export interface ItemRowRuns extends RowKeyRuns {
  /** A press on the row: it opens, or on a phone with rows chosen it is one more of them. */
  readonly press: (item: WorkItem) => void;
  readonly focused: (itemId: string) => void;
  readonly focusRow: (itemId: string) => void;
  readonly hold: RowHold;
}

export interface ChosenRows {
  /** Whether rows are chosen here at all: a guest reads, and the bar would have nothing for them (D-556). */
  readonly choosable: boolean;
  readonly handle: React.RefObject<WindowedRowsHandle | null>;
  /** The rows chosen and shown: one a filter leaves out is acted on by nothing. */
  readonly chosen: ReadonlySet<string>;
  readonly runs: ItemRowRuns;
  /** The head's box, and its name. */
  readonly head: (ChooseAll & { readonly label: string }) | null;
  readonly view: DrawnView;
  readonly letGo: (itemIds: Iterable<string>) => void;
  /** Lets them all go, the focus back to the row it was on. */
  readonly clear: () => void;
}

export const useChosenRows = ({
  items,
  whole,
  heldNow,
  nameOf,
  onOpen,
}: {
  readonly items: readonly WorkItem[];
  /** Whether every page is read. */
  readonly whole: boolean;
  /** The items as they are held, once the list is drawn no more. */
  readonly heldNow: () => readonly WorkItem[];
  /** The item in a sentence: its key, or its title in quotes. */
  readonly nameOf: (item: WorkItem) => string;
  readonly onOpen: (itemId: string) => void;
}): ChosenRows => {
  const { t } = useI18n();
  const phone = usePhone();
  const choosable = useCanEditProjects();
  const announce = useAnnounce();
  const { show } = useWorkToast();
  const handle = useRef<WindowedRowsHandle>(null);
  const order = useMemo(() => items.map((item) => item.id), [items]);
  const choice = useRowChoice(() => order);
  const chosen = useMemo(() => chosenShown(choice.chosen, order), [choice.chosen, order]);
  const returns = useRowReturn(chosen, () => order[0]);
  const { focusItem } = useFollowFocus(
    handle,
    useCallback((itemId: string) => order.indexOf(itemId), [order]),
  );
  const say = useCallback(
    (words: string): void => {
      announce('polite', words);
    },
    [announce],
  );
  const left = useLeftWords(
    items,
    (item) => t('projects.mine.leftList', { key: nameOf(item) }),
    heldNow,
  );
  useKeptPlace({
    drawn: useMemo(() => [order], [order]),
    chosen,
    focusItem,
    say,
    onGone: () => undefined,
    ...left,
  });
  // An item that left while the finger was down is not chosen when the half second ends.
  const hold = useRowHold(phone && choosable, (itemId) => {
    if (order.includes(itemId)) choice.choose(itemId);
  });
  const chooseAll = (): void => {
    choice.chooseOnly(order);
    if (whole) return;
    show({
      tag: 'all-items:chosen',
      glyph: 'check',
      message: t('projects.allItems.choseRead', { count: order.length }),
      detail: t('projects.allItems.choseReadMore'),
    });
  };
  const all = chooseAllOf(chosen, order, choice);
  const runs: ItemRowRuns = {
    hold,
    open: (item): void => {
      onOpen(item.id);
    },
    press: (item): void => {
      if (hold.consumeClick()) return;
      if (phone && chosen.size > 0) choice.choose(item.id);
      else onOpen(item.id);
    },
    choose: choosable ? choice.choose : null,
    chooseAll,
    extend: (itemId, step): void => {
      const to = order[order.indexOf(itemId) + step];
      if (to === undefined) return;
      choice.extend(itemId, to);
      focusItem(to);
    },
    letAllGo: (): boolean => {
      choice.clear();
      return chosen.size > 0;
    },
    menuUnder: null,
    focused: returns.focusedOn,
    focusRow: focusItem,
  };
  return {
    choosable,
    handle,
    chosen,
    runs,
    head:
      choosable && order.length > 0
        ? {
            chosen: all.chosen,
            onToggle: all.chosen === 'all' ? choice.clear : chooseAll,
            label: whole
              ? t('projects.list.selectAll')
              : t('projects.allItems.selectRead', { count: order.length }),
          }
        : null,
    view: useMemo(() => ({ current: { focusItem } }), [focusItem]),
    letGo: choice.letGo,
    clear: (): void => {
      const back = returns.backTo();
      choice.clear();
      if (back !== undefined) focusItem(back);
    },
  };
};
