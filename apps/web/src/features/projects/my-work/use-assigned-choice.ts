/**
 * The rows of the assigned work chosen for the bar, and the focus as they or the list change. Only those drawn are acted on: a
 * row searched or folded away never is, and the count says what a change will reach.
 */
import { useCallback, useLayoutEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { WorkItem } from '@purlay/types';
import { keys } from '../../../data/keys';
import { useI18n } from '../../../i18n/i18n-provider';
import { useAnnounce } from '../../../ui/announcer';
import type { WindowedRowsHandle } from '../../../ui/windowed-rows';
import { useWorkspace } from '../../shell/workspace';
import { useKeptPlace } from '../parts/kept-place';
import { useLeftWords } from '../parts/left-words';
import { chosenShown, useRowChoice, useRowReturn, type RowChoice } from '../parts/row-choice';
import type { ItemView } from '../views/view-handle';
import { settledOf } from './my-work-bar';
import type { Line } from './my-work-lines';
import type { SectionKey } from './model';
import type { MyWorkRead } from './my-work-read';
import { useFollowFocus } from './use-follow-focus';

interface Given {
  readonly items: readonly WorkItem[];
  readonly byId: ReadonlyMap<string, WorkItem>;
  readonly lines: readonly Line[];
  readonly handle: React.RefObject<WindowedRowsHandle | null>;
  readonly nameOf: (item: WorkItem) => string;
  readonly say: React.Dispatch<React.SetStateAction<string>>;
  readonly dismissMenu: () => void;
}

export interface AssignedChoice extends Pick<
  RowChoice,
  'choose' | 'chooseOnly' | 'clear' | 'letGo'
> {
  /** The items drawn, by id, in their order. */
  readonly order: readonly string[];
  readonly chosen: ReadonlySet<string>;
  readonly chosenItems: readonly WorkItem[];
  readonly focus: ItemView;
  /** Ctrl or ⌘ A: every row of a section drawn. */
  readonly chooseSection: (section: SectionKey) => void;
  /** Shift+↑/↓ on a row: the focus to the next item's row that way, past headings and add lines, the range grown to it. */
  readonly extendFrom: (itemId: string, step: 1 | -1) => void;
  readonly focusedOn: (itemId: string) => void;
  /** A change made from the bar ended. */
  readonly settled: (sent: readonly string[], failed: readonly string[], hadFocus: boolean) => void;
  /** Clear or Escape on the bar. */
  readonly clearFromBar: () => void;
}

/**
 * Where the focus goes when a change of the chosen rows lets them all go from the bar it was on: the line the first of them
 * was drawn at, or the last line, never the page.
 */
const useLineRefocus = (
  lines: readonly Line[],
  handle: React.RefObject<WindowedRowsHandle | null>,
): ((at: number) => void) => {
  const [refocusAt, setRefocusAt] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (refocusAt === null) return;
    setRefocusAt(null);
    // The nearest row of an item from there, down then up; a list with none left takes the line itself.
    const from = Math.min(refocusAt, lines.length - 1);
    const below = lines.findIndex((line, at) => at >= from && line.kind === 'item');
    const above = lines.findLastIndex((line, at) => at < from && line.kind === 'item');
    handle.current?.focusRow(below !== -1 ? below : above !== -1 ? above : from);
  }, [refocusAt, lines, handle]);
  return setRefocusAt;
};

/** An item gone from under its open menu, its sheet or the bar's: the focus to the row beside it, never to the page (#1812). */
const useKeptRow = ({
  items,
  nameOf,
  say,
  dismissMenu,
  order,
  chosen,
  focus,
}: Pick<Given, 'items' | 'nameOf' | 'say' | 'dismissMenu'> & {
  readonly order: readonly string[];
  readonly chosen: ReadonlySet<string>;
  readonly focus: ItemView;
}): void => {
  const { t } = useI18n();
  const announce = useAnnounce();
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  const drawn = useMemo(() => [order], [order]);
  // The read holds the open work alone: it does not say whether an item was deleted, given to someone else or finished, which
  // Done lately may show, so the words are true of each.
  const left = useLeftWords(
    items,
    (item) => t('projects.mine.leftOpen', { key: nameOf(item) }),
    () => client.getQueryData<MyWorkRead>(keys.myWork(workspace.id))?.items ?? [],
  );
  useKeptPlace({
    drawn,
    chosen,
    focusItem: focus.focusItem,
    say: (words) => {
      // The same words again are said again: a line that does not change is not read anew.
      say((was) => (was === words ? `${words}\u00a0` : words));
    },
    sayLast: (words) => {
      announce('polite', words);
    },
    onGone: dismissMenu,
    ...left,
  });
};

export const useAssignedChoice = (given: Given): AssignedChoice => {
  const { byId, lines, handle } = given;
  const order = useMemo(
    () => lines.flatMap((line) => (line.kind === 'item' ? [line.item.id] : [])),
    [lines],
  );
  const { choose, extend, chooseOnly, clear, letGo, chosen: held } = useRowChoice(() => order);
  const chosen = useMemo(() => chosenShown(held, order), [held, order]);
  const chosenItems = useMemo(
    () => [...chosen].flatMap((itemId) => byId.get(itemId) ?? []),
    [chosen, byId],
  );
  const returns = useRowReturn(chosen, () => order[0]);
  const refocus = useLineRefocus(lines, handle);
  const focus = useFollowFocus(
    handle,
    useCallback(
      (itemId: string) =>
        lines.findIndex((line) => line.kind === 'item' && line.item.id === itemId),
      [lines],
    ),
  );
  useKeptRow({ ...given, order, chosen, focus });
  return {
    choose,
    chooseOnly,
    clear,
    letGo,
    order,
    chosen,
    chosenItems,
    focus,
    chooseSection: (section): void => {
      chooseOnly(
        lines.flatMap((line) =>
          line.kind === 'item' && line.section === section ? [line.item.id] : [],
        ),
      );
    },
    extendFrom: (itemId, step): void => {
      const to = order[order.indexOf(itemId) + step];
      if (to === undefined) return;
      extend(itemId, to);
      focus.focusItem(to);
    },
    focusedOn: returns.focusedOn,
    settled: (sent, failed, hadFocus): void => {
      const { changed, refocus: lost } = settledOf(chosen, sent, failed, hadFocus);
      if (lost) {
        const first = lines.findIndex(
          (line) => line.kind === 'item' && sent.includes(line.item.id),
        );
        refocus(Math.max(first, 0));
      }
      letGo(changed);
    },
    clearFromBar: (): void => {
      const back = returns.backTo();
      clear();
      if (back !== undefined) focus.focusItem(back);
    },
  };
};
