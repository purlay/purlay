/**
 * The List's foot (D-445, spec §3.1): one row of totals under the rows, sticky at the frame's foot and inside the grid, so it
 * scrolls sideways with the columns it sums. Under Item how many items are shown; under every other column the calculation the
 * view keeps for it (F8, D-542, `calc-cell.tsx`), and where it keeps none, the column's own words: under Status the share done,
 * under Assignee how many people, under Due how many are late (nothing when none are), under Estimate the sum.
 */
import { memo } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import type { I18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { timeWords } from '../estimate';
import { CalcCell, type FootCalcs, type OwnWords } from './calc-cell';
import { ITEM_COLUMN, cellColumnsOf } from './list-columns';
import { PINNED_BOX, PINNED_ITEM, ROW_GRID } from './row-look';
import type { ListTotals } from './tree-lines';
import { TABLE_HEAD_ABOVE } from '../parts/table-frame';
import type { FootCellAttributes } from '../../../ui/windowed-rows';

const CELL = 'flex h-full min-w-0 items-center overflow-hidden whitespace-nowrap';

/** A column's own words of the foot; none for a column that has none. */
const ownWordsOf = (
  column: string,
  totals: ListTotals,
  { t, format }: Pick<I18n, 't' | 'format'>,
): OwnWords | undefined => {
  switch (column) {
    case 'status':
      // Words only: the Status column is too narrow for a bar and its words side by side.
      return {
        text: t('projects.list.groupDone', { share: format.percent(totals.doneShare) }),
        drawn: totals.items > 0,
      };
    case 'assignee':
      return {
        text: t('projects.list.footPeople', { count: totals.people }),
        drawn: totals.people > 0,
      };
    case 'due':
      return {
        text: t('projects.list.groupLate', { count: totals.overdue }),
        drawn: totals.overdue > 0,
        late: totals.overdue > 0,
      };
    case 'estimate': {
      const some = totals.estimateMinutes > 0;
      return { text: some ? timeWords(t, totals.estimateMinutes) : null, drawn: some };
    }
    default:
      return undefined;
  }
};

/** The row of totals (memoised): drawn again only when the totals or the columns change, never on a scroll. */
export const ListTotalsRow = memo(function ListTotalsRow({
  totals,
  columns,
  rowIndex,
  cell,
  calcs,
}: {
  readonly totals: ListTotals;
  /** The columns drawn, in their order, the box's first where there is one. */
  readonly columns: readonly string[];
  readonly rowIndex: number;
  /** A cell's share of the grid's tab stop (D-446): every cell but the box's is reached by the keys, as the head's are. */
  readonly cell: (column: string) => FootCellAttributes;
  /** What each column past Item says (`calc-cell.tsx`). */
  readonly calcs: FootCalcs;
}): React.JSX.Element {
  const i18n = useI18n();
  const { t } = i18n;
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
        const calculated = calcs.columns.get(column);
        if (calculated !== undefined)
          return (
            <CalcCell
              key={column}
              column={calculated}
              colIndex={at + 1}
              foot={calcs}
              own={ownWordsOf(column, totals, i18n)}
              cell={cell(column)}
            />
          );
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
                : // Under Item's head, at the rows' key (D-458).
                  cn(PINNED_ITEM, 'gap-1 pr-2 pl-8'),
            )}
          >
            {column === ITEM_COLUMN ? (
              <span className="truncate">
                {t('projects.list.footShown', { count: totals.items })}
              </span>
            ) : null}
          </div>
        );
      })}
    </div>
  );
});
