/**
 * The row of totals under the List's rows, at a desk (D-445): the grid's last row, sticky at its foot, its cells reached by the
 * keys as the head's are (D-446).
 */
import { useMemo, useRef } from 'react';
import type { WindowedRowsProps } from '../../../ui/windowed-rows';
import { useFieldTotals } from '../fields/use-field-totals';
import { ITEM_COLUMN } from './list-columns';
import { ListTotalsRow } from './list-totals';
import type { ProjectWork, WorkActions, WorkView } from './project-views';
import { listTotalsOf, type CountedTotals } from './tree-lines';
import type { ListColumns } from './use-list-columns';

type Foot = NonNullable<WindowedRowsProps<never>['foot']>;

export const useListFoot = (
  work: ProjectWork,
  view: WorkView,
  actions: WorkActions,
  { columns, cellColumns, fieldColumns }: ListColumns,
  height: number,
): Foot | undefined => {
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
  // What it says under each of the project's fields (F8), counted on the same way.
  const fieldTotals = useFieldTotals(work, fieldColumns, view.calcs, actions.calcsBy);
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
                fields={fieldTotals}
              />
            ),
          },
    [columns, cellColumns, height, totals, fieldTotals],
  );
};
