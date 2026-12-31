/** A branch or a group of the List opened or folded: its rows measured first, so they move (`use-row-motion.ts`). */
import { useCallback, useRef } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import type { WindowedRowsHandle } from '../../../ui/windowed-rows';
import type { GroupLine } from './group-lines';
import type { RowLine } from './list-moves';
import type { WorkActions } from './project-views';
import type { ListLines } from './use-list-lines';
import type { RowMotion } from './use-row-motion';

export interface ListFolds {
  /** Opens or closes a branch. */
  readonly open: (line: RowLine, to: boolean) => void;
  /** Folds or opens a group (D-445): kept on this device, its rows moving as a branch's do, and said politely. */
  readonly toggleGroup: (line: GroupLine, to: boolean) => void;
  /**
   * The same from a press on the heading's chevron or pill, which leaves the focus where it was (`group-head.tsx`), maybe on a
   * row the fold takes away: the heading takes it, as a press on the rest of its row gives it.
   */
  readonly foldFromHeading: (line: GroupLine, to: boolean) => void;
}

export const useListFolds = (
  { fold, toggle }: ListLines,
  { measure, rowsNow }: RowMotion,
  handle: React.RefObject<WindowedRowsHandle | null>,
  say: WorkActions['say'],
): ListFolds => {
  const { t } = useI18n();
  const latest = useRef({ fold, measure, say, t });
  latest.current = { fold, measure, say, t };
  const toggleGroup = useCallback((line: GroupLine, to: boolean): void => {
    if (line.expanded === to) return;
    const now = latest.current;
    now.measure();
    now.fold([line.fold], !to);
    now.say?.(
      now.t(to ? 'projects.list.groupOpened' : 'projects.list.groupFolded', { title: line.title }),
    );
  }, []);
  const foldFromHeading = useCallback(
    (line: GroupLine, to: boolean): void => {
      toggleGroup(line, to);
      const at = rowsNow.current.findIndex(
        (drawn) => drawn.kind === 'group' && drawn.fold === line.fold,
      );
      if (at >= 0) handle.current?.focusRow(at);
    },
    [toggleGroup],
  );
  return {
    open: (line, to): void => {
      if (!line.hasChildren || line.expanded === to) return;
      measure();
      toggle(line.item.id, to);
    },
    toggleGroup,
    foldFromHeading,
  };
};
