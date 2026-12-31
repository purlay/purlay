/** How an item of the assigned work is moved: its placement sent and said, a step of Alt+↑/↓, and a row let go of a drag. */
import { useCallback, useMemo } from 'react';
import type { WorkItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkToast } from '../parts/work-toast';
import type { ItemView } from '../views/view-handle';
import { useMyWorkMoves, type MyWorkMoves } from './my-work-data';
import type { DropTarget } from './my-work-drag';
import type { Folds, Line } from './my-work-lines';
import { dropMove, sectionOf, sectionsOf, stepMove } from './model';
import type { AssignedItems } from './use-assigned-items';
import type { RowFlip } from './use-row-flip';

interface Given {
  readonly items: AssignedItems;
  readonly flip: RowFlip;
  readonly lines: readonly Line[];
  readonly folds: Folds;
  readonly focus: ItemView;
  readonly say: (words: string) => void;
}

export interface AssignedMoves {
  readonly moves: MyWorkMoves;
  readonly stepFrom: (item: WorkItem, step: 'up' | 'down') => void;
  readonly dropped: (itemId: string, target: DropTarget, copy: DOMRect | null) => void;
}

export const useAssignedMoves = ({
  items: { byId, nameOf, sectionWords },
  flip: { drawnData, arriving },
  lines,
  folds,
  focus,
  say,
}: Given): AssignedMoves => {
  const { t, format } = useI18n();
  const { show } = useWorkToast();
  const announce = useCallback(
    (itemId: string): void => {
      // Read once the move is drawn, from the data as it is then.
      queueMicrotask(() => {
        const item = byId.get(itemId);
        const now = drawnData.current;
        if (item === undefined) return;
        const section = sectionOf(now, itemId);
        const rows = sectionsOf(now)[section];
        say(
          t('projects.mine.movedAt', {
            key: nameOf(item),
            section: sectionWords(section),
            place: format.number(rows.findIndex((each) => each.id === itemId) + 1),
            count: rows.length,
          }),
        );
      });
    },
    [byId, t, nameOf, sectionWords, format, drawnData, say],
  );
  const moves = useMyWorkMoves(
    useMemo(
      () => ({
        name: (itemId: string): string => {
          const item = byId.get(itemId);
          return item === undefined ? '' : nameOf(item);
        },
        section: sectionWords,
        announce,
      }),
      [byId, nameOf, sectionWords, announce],
    ),
  );
  const { move } = moves;

  const stepFrom = (item: WorkItem, step: 'up' | 'down'): void => {
    const placed = stepMove(drawnData.current, item.id, step);
    if (placed === null) return;
    if (placed.kind === 'refused') {
      say(t('projects.mine.planNoOrder'));
      show({ glyph: 'info', message: t('projects.mine.planNoOrder'), tag: 'mine:step' });
      return;
    }
    // A step into a collapsed section opens it, so the item stays in sight with the focus.
    if (placed.kind === 'place' && folds.collapsed.has(placed.request.section))
      folds.setShut(placed.request.section, false);
    move(placed);
    focus.focusItem(item.id);
  };

  const dropped = (itemId: string, target: DropTarget, copy: DOMRect | null): void => {
    // The slot is among the rows drawn, which a search narrows: it is the place right after the row drawn above it.
    const drawn = lines.flatMap((line) =>
      line.kind === 'item' && line.section === target.section && line.item.id !== itemId
        ? [line.item.id]
        : [],
    );
    const above = target.index === 0 ? undefined : drawn[target.index - 1];
    const all = sectionsOf(drawnData.current)
      [target.section].filter((each) => each.id !== itemId)
      .map((each) => each.id);
    const index = above === undefined ? 0 : all.indexOf(above) + 1;
    const placed = dropMove(drawnData.current, itemId, target.section, index);
    if (placed === null) return;
    if (copy !== null) arriving.current = { itemId, box: copy };
    move(placed);
  };

  return { moves, stepFrom, dropped };
};
