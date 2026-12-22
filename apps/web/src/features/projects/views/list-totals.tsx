/**
 * The List's foot (D-445, spec §3.1): one row of totals under the rows, sticky at the frame's foot and inside the grid, so it
 * scrolls sideways with the columns it sums. Under Item how many items are shown, under Status the share done, under Assignee
 * how many people, under Due how many are late (nothing when none are), under Estimate the sum; under each of the project's
 * fields the calculation the view keeps for it (F8, `field-total.tsx`); every other column is empty.
 */
import { memo } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { timeWords } from '../estimate';
import { FieldTotalCell, type FieldTotals } from '../fields/field-total';
import { ITEM_COLUMN, cellColumnsOf, columnOf } from './list-columns';
import type { ListTotals } from './tree-lines';
import { PINNED_BOX, PINNED_ITEM, ROW_GRID } from './tree-row';
import { TABLE_HEAD_ABOVE } from '../parts/table-frame';
import type { FootCellAttributes } from '../../../ui/windowed-rows';

const CELL = 'flex h-full min-w-0 items-center overflow-hidden whitespace-nowrap';

/** One column's total, or nothing for a column that sums to nothing. */
const Total = ({
  column,
  totals,
}: {
  readonly column: string;
  readonly totals: ListTotals;
}): React.ReactNode => {
  const { t, format } = useI18n();
  switch (column) {
    case ITEM_COLUMN:
      return (
        <span className="truncate">{t('projects.list.footShown', { count: totals.items })}</span>
      );
    case 'status':
      // Words only: the Status column is too narrow for a bar and its words side by side.
      return totals.items === 0 ? null : (
        <span className="truncate">
          {t('projects.list.groupDone', { share: format.percent(totals.doneShare) })}
        </span>
      );
    case 'assignee':
      return totals.people === 0 ? null : (
        <span className="truncate">{t('projects.list.footPeople', { count: totals.people })}</span>
      );
    case 'due':
      return totals.overdue === 0 ? null : (
        <span className="truncate font-medium text-pill-red-ink">
          {t('projects.list.groupLate', { count: totals.overdue })}
        </span>
      );
    case 'estimate':
      return totals.estimateMinutes === 0 ? null : (
        <span className="truncate">{timeWords(t, totals.estimateMinutes)}</span>
      );
    default:
      return null;
  }
};

/** The row of totals (memoised): drawn again only when the totals or the columns change, never on a scroll. */
export const ListTotalsRow = memo(function ListTotalsRow({
  totals,
  columns,
  rowIndex,
  cell,
  fields,
}: {
  readonly totals: ListTotals;
  /** The columns drawn, in their order, the box's first where there is one. */
  readonly columns: readonly string[];
  readonly rowIndex: number;
  /** A cell's share of the grid's tab stop (D-446): every cell but the box's is reached by the keys, as the head's are. */
  readonly cell: (column: string) => FootCellAttributes;
  /** The project's fields' columns and what each says under them (F8, `field-total.tsx`). */
  readonly fields: FieldTotals;
}): React.JSX.Element {
  const { t } = useI18n();
  const walked = cellColumnsOf(columns);
  return (
    <div
      role="row"
      aria-rowindex={rowIndex}
      aria-label={t('projects.list.footLabel')}
      data-list-totals=""
      style={ROW_GRID}
      className={cn(
        // In the cells' voice (D-458): 13/400 in the secondary ink, the late ones red.
        'grid h-full items-stretch text-control font-normal text-ink-secondary tabular-nums',
        TABLE_HEAD_ABOVE,
      )}
    >
      {columns.map((column, at) => {
        const own = fields.columns.get(column);
        if (own !== undefined)
          return (
            <FieldTotalCell
              key={column}
              column={column}
              colIndex={at + 1}
              field={own.field}
              fields={fields}
              cell={cell(column)}
            />
          );
        const end = columnOf(column)?.end === true;
        return (
          <div
            key={column}
            role="gridcell"
            aria-colindex={at + 1}
            data-total={column}
            {...(walked.includes(column) ? cell(column) : {})}
            className={cn(
              CELL,
              column === 'check'
                ? PINNED_BOX
                : column === ITEM_COLUMN
                  ? // Under Item's head, at the rows' key (D-458).
                    cn(PINNED_ITEM, 'gap-1 pr-2 pl-8')
                  : end
                    ? 'justify-end pr-4 pl-2'
                    : 'gap-1-5 px-2',
            )}
          >
            <Total column={column} totals={totals} />
          </div>
        );
      })}
    </div>
  );
});
