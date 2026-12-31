/**
 * The row of totals under the List's rows, at a desk (D-445): the grid's last row, sticky at its foot, its cells reached by the
 * keys as the head's are (D-446).
 */
import { useCallback, useMemo, useRef } from 'react';
import type { SnapshotItem } from '@purlay/types';
import type { WindowedRowsProps } from '../../../ui/windowed-rows';
import { isWork } from '../project-work';
import type { FootCalcs } from './calc-cell';
import { countedOn, type CountedSummaries } from './calc-tally';
import { ITEM_COLUMN } from './list-columns';
import { ListTotalsRow } from './list-totals';
import type { ProjectWork, WorkActions, WorkView } from './project-views';
import { listTotalsOf, type CountedTotals } from './tree-lines';
import { useCalcColumns } from './use-calc-columns';
import type { ListColumns } from './use-list-columns';

type Foot = NonNullable<WindowedRowsProps<never>['foot']>;

/**
 * What the bottom row draws under its columns: their summaries, counted on from the last count on every change of the items
 * (#1966), and one object while nothing it holds changes, so the memoised row is not drawn again for a change that says
 * nothing new under them.
 */
const useFootCalcs = (
  work: ProjectWork,
  view: WorkView,
  calcsBy: FootCalcs['calcsBy'],
  { columns, fieldColumns }: ListColumns,
): FootCalcs => {
  const { project, items, labels } = work;
  const calcColumns = useCalcColumns(columns, fieldColumns, labels, view.calcs);
  const kept = useRef<CountedSummaries | null>(null);
  const summaries = useMemo(() => {
    kept.current = countedOn(kept.current, { project, items }, calcColumns);
    return kept.current.summaries;
  }, [project, items, calcColumns]);
  const shown = useRef<{ readonly project: typeof project; readonly items: typeof items }>({
    project,
    items,
  });
  shown.current = { project, items };
  const shownWork = useCallback(
    (): readonly SnapshotItem[] =>
      shown.current.items.filter((item) => isWork(shown.current.project, item)),
    [],
  );
  return useMemo(
    (): FootCalcs => ({
      columns: new Map(calcColumns.map((column) => [column.key, column])),
      summaries,
      calcs: view.calcs,
      calcsBy,
      shownWork,
    }),
    [calcColumns, summaries, view.calcs, calcsBy, shownWork],
  );
};

export const useListFoot = (
  work: ProjectWork,
  view: WorkView,
  actions: WorkActions,
  listColumns: ListColumns,
  height: number,
): Foot | undefined => {
  const { columns, cellColumns } = listColumns;
  // What the List's foot says of the work shown (D-445): counted from the last count on a change, where only the changed rows
  // are weighed again (#1966).
  const kept = useRef<CountedTotals | null>(null);
  const totals = useMemo(() => {
    kept.current = listTotalsOf(kept.current, {
      project: work.project,
      items: work.items,
      today: work.today,
    });
    return kept.current.totals;
  }, [work.project, work.items, work.today]);
  // What it says under each column past Item (F8, D-542), counted on the same way.
  const calcs = useFootCalcs(work, view, actions.calcsBy, listColumns);
  return useMemo(
    (): Foot | undefined =>
      columns === null || cellColumns === null
        ? undefined
        : {
            height,
            columns: cellColumns,
            landing: ITEM_COLUMN,
            render: (rowIndex, cell) => (
              <ListTotalsRow
                totals={totals}
                columns={columns}
                rowIndex={rowIndex}
                cell={cell}
                calcs={calcs}
              />
            ),
          },
    [columns, cellColumns, height, totals, calcs],
  );
};
