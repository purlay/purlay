/**
 * What the screen asks of the List from outside it (`WorkActions`): to focus a row, to fold every group, to step from an item to
 * the next, to show an item made or moved elsewhere. The List fills these once it is drawn.
 */
import { useLayoutEffect, useRef } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import type { WindowedRowsHandle } from '../../../ui/windowed-rows';
import { isContainer } from '../project-work';
import { closedAbove, itemBeside } from './list-moves';
import type { ProjectWork, WorkActions } from './project-views';
import { LOOSE_FOLD } from './tree-lines';
import type { ListLines } from './use-list-lines';

/** Fills the screen's handles, and gives back where each item is drawn now, for what runs after the render it was made in. */
export const useListHandles = ({
  work,
  actions,
  list,
  handle,
  measure,
}: {
  readonly work: ProjectWork;
  readonly actions: WorkActions;
  readonly list: ListLines;
  readonly handle: React.RefObject<WindowedRowsHandle | null>;
  readonly measure: () => void;
}): React.RefObject<ReadonlyMap<string, number>> => {
  const { t } = useI18n();
  const { tree, groups, expanded, toggle, fold, lines, index } = list;
  const scrollWhenDrawn = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (scrollWhenDrawn.current === null) return;
    const at = index.get(scrollWhenDrawn.current);
    if (at !== undefined) {
      handle.current?.showRow(at);
      scrollWhenDrawn.current = null;
    }
  }, [index]);
  const indexOf = useRef<ReadonlyMap<string, number>>(index);
  indexOf.current = index;
  // Set once the view is drawn: focus a row as the panel closes, and unfold down to an item that moved (G0c CO-P7).
  useLayoutEffect(() => {
    actions.focusItem.current = (itemId): void => {
      const at = indexOf.current.get(itemId);
      if (at !== undefined) handle.current?.focusRow(at);
    };
    if (actions.foldGroups !== undefined) {
      // Fold every group, or open every one (spec §4.4): the groups of a grouped List; the plan's stages and its loose items.
      actions.foldGroups.current = (shut): void => {
        measure();
        const count =
          groups?.length ??
          lines.filter((line) => line.kind === 'stage' || line.kind === 'group').length;
        if (groups !== null) {
          fold(
            groups.map((group) => group.line.fold),
            shut,
          );
        } else {
          for (const root of tree.roots)
            if (isContainer(work.project, root) && tree.children.has(root.id))
              toggle(root.id, !shut);
          fold([LOOSE_FOLD], shut);
        }
        actions.say?.(
          t(shut ? 'projects.list.groupsFolded' : 'projects.list.groupsOpened', { count }),
        );
      };
    }
    if (actions.stepItem !== undefined) {
      // J and K in the panel: the next or the previous row drawn, a stage's heading among them.
      actions.stepItem.current = (itemId, by): string | null => {
        const at = indexOf.current.get(itemId);
        return at === undefined ? null : itemBeside(lines, at, by);
      };
    }
    if (actions.showItem !== undefined) {
      actions.showItem.current = (itemId, parentId): void => {
        // Its branch opened from the parent it was made under: the item itself may not be drawn yet.
        const closed = closedAbove(work.allItems ?? work.items, parentId, expanded);
        if (closed.length > 0) {
          measure();
          for (const id of closed) toggle(id, true);
        }
        // A folded branch gains its rows on the next render. Keep focus in the add line.
        const at = indexOf.current.get(itemId);
        if (at === undefined) scrollWhenDrawn.current = itemId;
        else handle.current?.showRow(at);
      };
    }
    if (actions.revealItem === undefined) return;
    // An item moved elsewhere is shown where it went: every branch above it opens.
    actions.revealItem.current = (itemId): void => {
      const all = work.allItems ?? work.items;
      const parentId = all.find((each) => each.id === itemId)?.parentId ?? null;
      const closed = closedAbove(all, parentId, expanded);
      if (closed.length === 0) return;
      measure();
      for (const id of closed) toggle(id, true);
    };
  });
  return indexOf;
};
