/**
 * The rows' shared context (`RowContext`): it only changes with the data every row draws alike — the project's shape, the people,
 * the day, the rights; what a row asks of the List is the same from drawing to drawing (`use-row-acts.ts`). What one row shows of
 * its own (its note, its move back, its children) is given to that row, so a change of one item draws that row again and not the
 * window's every row.
 */
import { useMemo, useRef } from 'react';
import { itemKeyOf } from '@purlay/types';
import { useSession } from '../../session/session';
import { useWorkspace } from '../../shell/workspace';
import { useWorkspaceDays } from '../workspace-days';
import type { ProjectWork } from './project-views';
import type { RowActs, RowContext } from './row-context';
import type { CellEditing } from './use-cell-editing';
import type { ListColumns } from './use-list-columns';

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
  acts,
  grouping,
  reduced,
  order,
  people,
  valuePeople,
  inner,
  itemsNow,
  columns: { hidden, columns, facesOnly, labelsFit, fieldColumns, choiceWidths },
  edits: { editable, cellEdit },
}: Pick<
  RowContext,
  | 'work'
  | 'actions'
  | 'grouping'
  | 'reduced'
  | 'order'
  | 'people'
  | 'valuePeople'
  | 'inner'
  | 'itemsNow'
> & {
  readonly acts: RowActs;
  readonly columns: ListColumns;
  readonly edits: CellEditing;
}): RowContext => {
  const { workspace } = useWorkspace();
  const { user } = useSession();
  // The workspace's days, for Last edited: read here once, not in every drawn row.
  const { dayOf } = useWorkspaceDays();
  const latest = useRef(work);
  latest.current = work;
  // What a row reads of the work, and nothing else, draws the rows again: its labels' names and tones among it (D-439).
  const rowWork = useMemo(
    (): ProjectWork => latest.current,
    [work.project, work.members, work.today, work.rights, work.labels, work.fields],
  );
  const keyDigits = useKeyDigits(work);
  return useMemo(
    (): RowContext => ({
      ...acts,
      work: rowWork,
      actions,
      grouping,
      workspaceId: workspace.id,
      reduced,
      me: user.id,
      inner,
      keyOf: (item) => itemKeyOf(rowWork.project.key, item.number),
      keyDigits,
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
      choiceWidths,
      people,
      valuePeople,
    }),
    [
      acts,
      rowWork,
      actions,
      grouping,
      workspace.id,
      reduced,
      user.id,
      order,
      hidden,
      columns,
      facesOnly,
      labelsFit,
      keyDigits,
      dayOf,
      editable,
      cellEdit,
      fieldColumns,
      choiceWidths,
      people,
      valuePeople,
    ],
  );
};
