/**
 * What the List answers whoever stands around it (`view-handle.ts`): to focus a row, to fold every group, to step from an item to
 * the next, to show an item made or moved elsewhere.
 */
import { useLayoutEffect, useRef } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import type { WindowedRowsHandle } from '../../../ui/windowed-rows';
import { isContainer } from '../project-work';
import { closedAbove, itemBeside } from './list-moves';
import type { ProjectWork, WorkActions } from './project-views';
import { everyGroup } from './group-lines';
import { LOOSE_FOLD } from './tree-lines';
import type { ListLines } from './use-list-lines';
import { useViewHandle } from './view-handle';

/** Gives the screen the List's handle, and gives back where each item is drawn now, for what runs after the render it was made in. */
export const useListHandle = ({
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
  useViewHandle(actions.view, {
    focusItem: (itemId) => {
      const at = indexOf.current.get(itemId);
      if (at !== undefined) handle.current?.focusRow(at);
    },
    // Fold every group, or open every one (spec §4.4): the groups of a grouped List; the plan's stages and its loose items.
    foldGroups: (shut) => {
      measure();
      // A sub-group's with its group's (D-542): opened, a group shows its items at once.
      const headings = groups === null ? null : everyGroup(groups);
      const count =
        headings?.length ??
        lines.filter((line) => line.kind === 'stage' || line.kind === 'group').length;
      if (headings !== null) {
        fold(
          headings.map((group) => group.line.fold),
          shut,
        );
      } else {
        for (const root of tree.roots)
          if (isContainer(work.project, root) && tree.children.has(root.id)) toggle(root.id, !shut);
        fold([LOOSE_FOLD], shut);
      }
      actions.say?.(
        t(shut ? 'projects.list.groupsFolded' : 'projects.list.groupsOpened', { count }),
      );
    },
    // The next or the previous row drawn, a stage's heading among them.
    stepItem: (itemId, by) => {
      const at = indexOf.current.get(itemId);
      return at === undefined ? null : itemBeside(lines, at, by);
    },
    showItem: (itemId, parentId) => {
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
    },
    // An item moved elsewhere is shown where it went: every branch above it opens (G0c CO-P7).
    revealItem: (itemId) => {
      const all = work.allItems ?? work.items;
      const parentId = all.find((each) => each.id === itemId)?.parentId ?? null;
      const closed = closedAbove(all, parentId, expanded);
      if (closed.length === 0) return;
      measure();
      for (const id of closed) toggle(id, true);
    },
  });
  return indexOf;
};
