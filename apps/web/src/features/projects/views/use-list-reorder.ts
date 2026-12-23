/**
 * The List's manual order (design §6.28, addendum A4): a row carried among its siblings by its grip, or stepped by Alt+↑ and
 * Alt+↓. What an order is, and what a step or a drop sends, is `manual-order.ts`'s; the carrying itself `list-drag.ts`'s.
 */
import { useLayoutEffect, useMemo, useRef } from 'react';
import { itemKeyOf, type SnapshotItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import type { WindowedRowsHandle } from '../../../ui/windowed-rows';
import { pressOf } from '../keys';
import { useWorkToast } from '../parts/work-toast';
import { isContainer } from '../project-work';
import { useListDrag, type ListDragState } from './list-drag';
import {
  placeAfter,
  reorderKeyFrom,
  siblingBefore,
  stepItem,
  stepRefusal,
  type ListDrag,
} from './manual-order';
import type { ProjectWork, WorkActions } from './project-views';
import { carriedLines, type Line } from './tree-lines';
import { usePlaceFade, type RowMotion } from './use-row-motion';

export type Drag = ReturnType<typeof useListDrag>;

export interface ListCarry {
  readonly drag: Drag;
  /** The drag drawn now: none once the List's own lines changed under it. */
  readonly carrying: ListDragState | null;
  /** The lines drawn: the List's own, or with the carried row's place among them. */
  readonly shown: readonly Line[];
}

/** A row dragged among its siblings: offered as the Sort menu says, one change and one Undo for a drop. */
export const useListCarry = ({
  work,
  actions,
  itemsNow,
  lines,
  heightOf,
  enabled,
  listBox,
  handle,
  indexOf,
  motion: { inner, rowsNow, measure, measureFrom },
  reduced,
}: {
  readonly work: ProjectWork;
  readonly actions: WorkActions;
  readonly itemsNow: () => readonly SnapshotItem[];
  readonly lines: readonly Line[];
  readonly heightOf: (line: Line) => number;
  readonly enabled: boolean;
  readonly listBox: React.RefObject<HTMLElement | null>;
  readonly handle: React.RefObject<WindowedRowsHandle | null>;
  /** Where each item is drawn now. */
  readonly indexOf: React.RefObject<ReadonlyMap<string, number>>;
  readonly motion: RowMotion;
  readonly reduced: boolean;
}): ListCarry => {
  const { t } = useI18n();
  const { show } = useWorkToast();
  const drag = useListDrag({
    enabled,
    box: listBox,
    lines,
    heightOf,
    allItems: work.allItems ?? work.items,
    isContainer: (item) => isContainer(work.project, item),
    beforeShift: (copy) => {
      const carried = drag.state?.itemId;
      if (carried === undefined) measure();
      else measureFrom(carried, copy);
    },
    onDrop: (item, after) => {
      const all = itemsNow();
      // Where it was, for its Undo: after the sibling it followed.
      const before = siblingBefore(all, item);
      const place = placeAfter(all, item.id, item.parentId, after);
      actions.change(item, place.rank === null ? {} : { rank: place.rank }, { after }, (end) => {
        if (end !== 'accepted') return;
        show({
          glyph: 'check',
          message: t('projects.list.reordered', { key: itemKeyOf(work.project.key, item.number) }),
          actionLabel: t('projects.board.undo'),
          onAction: (): void => {
            const now = itemsNow();
            const moved = now.find((each) => each.id === item.id);
            if (moved === undefined) return;
            const back = placeAfter(now, item.id, item.parentId, before);
            // The sibling it followed has left: there is no place to put it back to, and "first" would be a new move.
            if (back.after === undefined) return;
            measure();
            actions.change(moved, back.rank === null ? {} : { rank: back.rank }, {
              after: back.after,
            });
          },
        });
      });
      // With a key known the row is shown in its new place at once; without one the server places it and the rows go back.
      return place.rank === null ? 'asked' : 'at-once';
    },
  });
  // While a row is carried the List draws its place among the rows, its block taken out (`carriedLines`); once the List's own
  // lines change (a drop shown, a read of the items) they are drawn again, the rows measured first so they move from where
  // they were drawn, and a dropped row from its copy.
  const carrying = drag.state !== null && drag.state.lines === lines ? drag.state : null;
  const shown = useMemo(
    () => (carrying === null ? lines : carriedLines(lines, carrying.block, carrying.gap)),
    [lines, carrying],
  );
  const settled = useRef<ListDragState | null>(null);
  if (drag.state !== null && carrying === null && settled.current !== drag.state) {
    settled.current = drag.state;
    measureFrom(
      drag.state.itemId,
      drag.state.dropped ? (drag.lifted.current?.getBoundingClientRect() ?? null) : null,
    );
  }
  rowsNow.current = shown;
  // The focus a carried row had comes back to it once the drag is over: its place was inert while it was carried.
  const lastDrag = useRef<ListDragState | null>(null);
  useLayoutEffect(() => {
    const was = lastDrag.current;
    lastDrag.current = drag.state;
    if (was === null || drag.state !== null || !was.focused) return;
    const at = indexOf.current.get(was.itemId);
    if (at !== undefined) handle.current?.focusRow(at);
  });
  usePlaceFade(carrying, inner, reduced);
  return { drag, carrying, shown };
};

/** Whether the press was a step, taken whether or not it moved the row. `governs`: whether this person may order that row. */
export type ReorderByKey = (
  event: React.KeyboardEvent,
  item: SnapshotItem,
  governs: boolean,
) => boolean;

/**
 * Alt+↑ / Alt+↓ on a focused row (Option on macOS): its place among its siblings (design §6.28), the row keeping the focus.
 * Taken here, by the row, and kept from the page: the same chord elsewhere is chat's next unread conversation.
 */
export const useReorderByKey = (
  work: ProjectWork,
  actions: WorkActions,
  order: ListDrag,
  { measure, forget }: RowMotion,
): ReorderByKey => {
  const { t } = useI18n();
  const { show } = useWorkToast();
  return (event, item, governs): boolean => {
    const step = reorderKeyFrom(pressOf(event), 'row');
    if (step === null) return false;
    event.preventDefault();
    event.stopPropagation();
    if (!work.rights.edit || !governs || work.noProject !== undefined) return true;
    // Sorted, grouped or narrowed, the step would change an order nobody sees: nothing is sent, and the reason is said.
    const refusal = stepRefusal(order);
    if (refusal !== null) {
      // One toast however long the chord is held: each repeat replaces it.
      show({ message: t(refusal), tag: 'step-refused' });
      return true;
    }
    // The two rows trade places by the List's FLIP, as a drag's do; at the edge nothing moves, and nothing is kept measured.
    measure();
    if (!stepItem(actions.change, work.allItems ?? work.items, item, step)) forget();
    return true;
  };
};
