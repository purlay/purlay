/**
 * The rows' shared context (`RowContext`): its functions read the latest closures through a ref, so the context only changes with
 * the data every row draws alike — the project's shape, the people, the day, the rights. What one row shows of its own (its note,
 * its move back, its children) is given to that row, so a change of one item draws that row again and not the window's every row.
 */
import { useMemo, useRef } from 'react';
import { itemKeyOf, type SnapshotItem, type User } from '@purlay/types';
import { useWorkspace } from '../../shell/workspace';
import { useCopyItemLink } from '../parts/item-menu';
import { screenParentChange, useMoveUnder } from '../item-moves';
import type { StatusMove } from '../status-moves';
import { useWorkspaceDays } from '../workspace-days';
import type { ListDrag } from './manual-order';
import type { ProjectWork, WorkActions } from './project-views';
import type { RowContext } from './row-context';
import { addPlaceOf, type AddLines } from './use-add-lines';
import type { CellEditing } from './use-cell-editing';
import type { ListChoice } from './use-list-choice';
import type { ListColumns } from './use-list-columns';
import type { ListFolds } from './use-list-folds';
import type { ListLines } from './use-list-lines';
import type { RowMotion } from './use-row-motion';

/** The longest key's figures, from every item of the project (a filtered row's number counts), so a filter leaves the column as it was. */
const useKeyDigits = (work: ProjectWork): number =>
  useMemo(
    () =>
      String(
        (work.allItems ?? work.items).reduce((highest, item) => Math.max(highest, item.number), 0),
      ).length,
    [work.allItems, work.items],
  );

export const useRowContext = ({
  work,
  actions,
  itemsNow,
  grouping,
  me,
  reduced,
  order,
  people,
  list: { tree, expanded, toggle },
  columns: { hidden, columns, facesOnly, labelsFit, fieldColumns },
  adds,
  choice: { choose, chooseOnly },
  motion: { inner, measure },
  open,
  moveStatus,
  edits: { editable, cellEdit, fadeWhenTaken, conflict },
  askDelete,
}: {
  readonly work: ProjectWork;
  readonly actions: WorkActions;
  readonly itemsNow: () => readonly SnapshotItem[];
  readonly grouping: RowContext['grouping'];
  readonly me: string;
  readonly reduced: boolean;
  readonly order: ListDrag;
  readonly people: readonly User[];
  readonly list: ListLines;
  readonly columns: ListColumns;
  readonly adds: AddLines;
  readonly choice: ListChoice;
  readonly motion: RowMotion;
  readonly open: ListFolds['open'];
  readonly moveStatus: StatusMove;
  readonly edits: CellEditing;
  /** Asks before the chosen rows are deleted. */
  readonly askDelete: () => void;
}): RowContext => {
  const { workspace } = useWorkspace();
  const copyLink = useCopyItemLink(work.project.id);
  // The workspace's days, for Last edited: read here once, not in every drawn row.
  const { dayOf } = useWorkspaceDays();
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
  const { saidHere } = conflict;
  const now = {
    choose,
    open,
    measure,
    copyLink,
    work,
    moveUnder,
    moveStatus,
    addUnder,
    addTarget,
    saidHere,
  };
  const latest = useRef(now);
  latest.current = now;
  // What a row reads of the work, and nothing else, draws the rows again: its labels' names and tones among it (D-439).
  const rowWork = useMemo(
    (): ProjectWork => latest.current.work,
    [work.project, work.members, work.today, work.rights, work.labels, work.fields],
  );
  const keyDigits = useKeyDigits(work);
  return useMemo(
    (): RowContext => ({
      work: rowWork,
      actions,
      grouping,
      workspaceId: workspace.id,
      reduced,
      me,
      inner,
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
      keyOf: (item) => itemKeyOf(rowWork.project.key, item.number),
      keyDigits,
      askDelete: (id): void => {
        chooseOnly([id]);
        askDelete();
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
      itemsNow,
      order,
      hidden,
      columns,
      facesOnly,
      labelsFit,
      dayOf,
      editable,
      cellEdit,
      fieldColumns,
      people,
    }),
    [
      rowWork,
      actions,
      grouping,
      workspace.id,
      reduced,
      me,
      order,
      hidden,
      columns,
      facesOnly,
      labelsFit,
      keyDigits,
      dayOf,
      editable,
      cellEdit,
      fadeWhenTaken,
      fieldColumns,
      people,
    ],
  );
};
