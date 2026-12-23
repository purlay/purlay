/** What a row asks of the List: functions that read the latest closures through a ref, so they draw no row again (D-366). */
import { useMemo, useRef } from 'react';
import type { SnapshotItem } from '@purlay/types';
import { screenParentChange, useMoveUnder } from '../item-moves';
import { useCopyItemLink } from '../parts/item-menu';
import type { StatusMove } from '../status-moves';
import type { ProjectWork, WorkActions } from './project-views';
import type { RowActs } from './row-context';
import { addPlaceOf, type AddLines } from './use-add-lines';
import type { CellEditing } from './use-cell-editing';
import type { ListChoice } from './use-list-choice';
import type { ListFolds } from './use-list-folds';
import type { ListLines } from './use-list-lines';
import type { RowMotion } from './use-row-motion';

export const useRowActs = ({
  work,
  actions,
  list: { tree, expanded, toggle },
  adds,
  choice: { choose, chooseOnly },
  motion: { measure },
  open,
  moveStatus,
  edits: {
    fadeWhenTaken,
    conflict: { saidHere },
  },
  askDelete,
}: {
  readonly work: ProjectWork;
  readonly actions: WorkActions;
  readonly list: ListLines;
  readonly adds: AddLines;
  readonly choice: ListChoice;
  readonly motion: RowMotion;
  readonly open: ListFolds['open'];
  readonly moveStatus: StatusMove;
  readonly edits: CellEditing;
  /** Asks before the chosen rows are deleted. */
  readonly askDelete: () => void;
}): RowActs => {
  const copyLink = useCopyItemLink(work.project.id);
  const moveUnder = useMoveUnder(work, actions, screenParentChange(actions));
  const addTarget = (item: SnapshotItem): SnapshotItem | undefined => addPlaceOf(item, work, tree);
  /** A row's quick add: an add line under where the new item goes, its branch opened to show it land. */
  const addUnder = (item: SnapshotItem): void => {
    const parent = addTarget(item);
    if (parent === undefined) return;
    if (!expanded.has(parent.id)) {
      measure();
      toggle(parent.id, true);
    }
    adds.openUnder(parent.id, item.id);
  };
  const now = {
    choose,
    chooseOnly,
    askDelete,
    open,
    measure,
    copyLink,
    moveUnder,
    moveStatus,
    addUnder,
    addTarget,
    saidHere,
  };
  const latest = useRef(now);
  latest.current = now;
  return useMemo(
    (): RowActs => ({
      choose: (id, range): void => {
        latest.current.choose(id, range);
      },
      open: (line, to): void => {
        latest.current.open(line, to);
      },
      measure: (): void => {
        latest.current.measure();
      },
      copyLink: (item): void => {
        latest.current.copyLink(item.id);
      },
      askDelete: (id): void => {
        latest.current.chooseOnly([id]);
        latest.current.askDelete();
      },
      moveUnder: (item, parent): void => {
        latest.current.moveUnder(item, parent);
      },
      moveStatus: (item, to, seen): void => {
        latest.current.moveStatus(
          item,
          to,
          fadeWhenTaken(item.id, 'status'),
          seen,
          latest.current.saidHere(item.id, 'status', { statusId: to.id, state: to.category }),
        );
      },
      addUnder: (item): void => {
        latest.current.addUnder(item);
      },
      canAddUnder: (item) => latest.current.addTarget(item) !== undefined,
    }),
    [fadeWhenTaken],
  );
};
