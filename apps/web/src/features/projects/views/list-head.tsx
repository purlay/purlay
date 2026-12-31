/**
 * The List's head row (D-429): row 1 of the grid, a column head per column drawn. Each head takes the focus from the keyboard; the
 * box's head gives it to the box it holds. A column that sorts sorts from its head (D-432): a click or Enter alone, Shift with
 * either adding it to the chain.
 */
import type { SortKey } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import type { HeadCellAttributes } from '../../../ui/windowed-rows';
import { AddFieldHead } from '../fields/field-menus';
import { TABLE_HEAD } from '../parts/table-frame';
import { WorkGlyph } from '../parts/work-glyph';
import { useWorkToast } from '../parts/work-toast';
import { ColumnHeads } from './column-head';
import { headColumnOf } from './head-column';
import { ADD_FIELD, keptColumns, type ListColumnsState } from './list-columns';
import type { ProjectViewProps } from './project-views';
import { PINNED_BOX, ROW_GRID, chooseBoxClasses } from './row-look';
import { headSort } from './sort-chain';
import type { ListChoice } from './use-list-choice';
import type { ListColumns } from './use-list-columns';

type HeadCell = (column: string) => HeadCellAttributes;

/** Every row shown chosen, or let go: empty, mixed while some are, checked (addendum Q2). */
const ChooseAllBox = ({
  cell,
  choice: { allChosen, selected, clear, chooseAll },
}: {
  readonly cell: HeadCell;
  readonly choice: ListChoice;
}): React.JSX.Element => {
  const { t } = useI18n();
  const some = selected.size > 0;
  return (
    <button
      type="button"
      role="checkbox"
      {...cell('check')}
      aria-checked={allChosen ? true : some ? 'mixed' : false}
      aria-label={t('projects.list.selectAll')}
      onClick={() => {
        if (allChosen) clear();
        else chooseAll();
      }}
      className={chooseBoxClasses(some)}
    >
      {allChosen ? (
        <WorkGlyph name="check" size="xs" />
      ) : some ? (
        <span aria-hidden="true" className="block h-0-5 w-2 rounded-pill bg-current" />
      ) : null}
    </button>
  );
};

export const ListHeadRow = ({
  drawn,
  boxDrawn,
  cell,
  view,
  actions,
  columns,
  choice,
  listBox,
  labelled,
}: {
  /** The columns drawn, in order. */
  readonly drawn: readonly string[];
  /** Whether the box that chooses every row is drawn: rows can be chosen, and there is one. */
  readonly boxDrawn: boolean;
  readonly cell: HeadCell;
  readonly view: ProjectViewProps['view'];
  readonly actions: ProjectViewProps['actions'];
  readonly columns: ListColumns;
  readonly choice: ListChoice;
  readonly listBox: React.RefObject<HTMLDivElement | null>;
  /** Whether the project has labels. */
  readonly labelled: boolean;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { show } = useWorkToast();
  const { sortBy, columnsBy } = actions;
  // The heads move the fields among the columns; the view keeps only those that left the place they stand in by themselves.
  const keepColumns = (next: ListColumnsState, words: string): void => {
    columnsBy?.(keptColumns(next, [...columns.fieldColumns.keys()]), words);
  };
  // What the "+" offers back: none where the columns cannot change here.
  const hiddenColumns =
    columnsBy === undefined
      ? []
      : columns.headColumns.order
          .filter((key) => columns.hidden.has(key))
          .flatMap((key) => {
            const head = headColumnOf(t, columns.fieldColumns, key);
            return head === undefined ? [] : [{ key, label: head.label, glyph: head.glyph }];
          });
  const showColumn = (key: string): void => {
    const next = columns.headColumns.hidden.filter((each) => each !== key);
    const name = hiddenColumns.find((column) => column.key === key)?.label ?? key;
    keepColumns(
      { ...columns.headColumns, hidden: next },
      t('projects.toolbar.fieldsShown', { name }),
    );
  };
  const sortFromHead = (key: SortKey, add: boolean): void => {
    if (sortBy === undefined) return;
    const asked = headSort(view.sort, key, add);
    if ('full' in asked) {
      // Tagged, so asking again replaces the toast rather than stacking copies of it.
      show({ message: t('projects.list.sortFull'), tag: 'sort-full' });
      return;
    }
    sortBy(asked.chain);
  };
  return (
    <div
      role="row"
      aria-rowindex={1}
      style={ROW_GRID}
      className={cn(
        'grid h-full items-stretch text-fine-loose font-medium whitespace-nowrap text-ink-secondary transition-shadow duration-hover ease-standard [[data-scrolled]>&]:shadow-card',
        TABLE_HEAD,
      )}
    >
      {drawn.map((column, at) =>
        column !== 'check' ? null : (
          <div
            key={column}
            role="columnheader"
            aria-colindex={at + 1}
            className={cn('flex h-full items-center bg-table-head px-2', PINNED_BOX)}
          >
            {boxDrawn ? <ChooseAllBox cell={cell} choice={choice} /> : null}
          </div>
        ),
      )}
      {/* Item and the columns after it, the project's fields among them: each sorts, resizes, moves and opens its menu (D-432, D-440). */}
      <ColumnHeads
        drawn={columns.tracks ?? drawn}
        columns={columns.headColumns}
        frame={columns.frame}
        own={columns.ownWidths}
        frameElement={listBox}
        cell={cell}
        facesOnly={columns.facesOnly}
        chain={view.sort}
        onSortHead={sortBy === undefined ? undefined : sortFromHead}
        sortBy={sortBy}
        fields={columns.fieldColumns}
        pinnedWidth={columns.layout?.pinnedWidth ?? 0}
        columnsBy={columnsBy === undefined ? undefined : keepColumns}
        say={actions.say}
        asks={{
          grouping: view.grouping,
          groupBy: actions.groupBy,
          filterBy: actions.filterBy,
          labelled,
        }}
      />
      <AddFieldHead
        cell={cell(ADD_FIELD)}
        colIndex={drawn.length + 1}
        hidden={hiddenColumns}
        onShow={showColumn}
      />
    </div>
  );
};
