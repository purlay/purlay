/**
 * A project's List (design §6.17, §6.25; D-366), as the approved design draws it (2026-11-30): its stages as headings with
 * their progress, due date and lateness, their tasks and sub-tasks beneath them, indented with guides, each parent opened
 * and closed (kept per project on this device) — or grouped across levels by status or assignee; sorted by due, start,
 * creation, title or what is left. Derived in the browser from the snapshot, drawn in windows, so 5 000 items scroll as 50 do.
 *
 * - **The keyboard walks the tree** (`UX.md` §7, the tree pattern): ↑ ↓ move between visible rows, → opens a parent or goes
 *   to its first child, ← closes it or goes to its parent, Enter opens the item in the panel.
 * - **Rows that change place move** (FLIP, `ui/flip.ts`): re-sorted, regrouped, a branch opened or closed, only the rows in
 *   the window, on `transform`; under reduced motion they jump.
 * - **Selection**: a row's checkbox (shown on hover, on focus, and while anything is chosen) chooses it; the bar at the foot
 *   changes the status or the assignee of every chosen item, or deletes them after asking.
 * - **Each stage adds in place**: its last line adds an item to it; Close stage asks the server, whose refusal is said under it.
 *
 * Not drawn, for want of data (M4): the Logged / est. column, the Blocked chip, the timer among the quick actions.
 */
import { startTransition, useCallback, useMemo, useRef, useState } from 'react';
import { itemKeyOf, type SnapshotItem, type SortKey, type User } from '@purlay/types';
import { cssVar } from '@purlay/tokens';
import { knownPeople } from '../projects-api';

import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { useReducedMotion } from '../../../ui/reduced-motion';
import { itemKeyFrom, pressOf } from '../keys';
import { useSingleKeys } from '../../shortcuts/single-keys-context';
import { useStatusMove } from '../status-moves';
import { isMenuKey } from '../../../ui/menu';
import { useItemContextMenu } from '../parts/item-context-menu';
import { useKeptPlace } from '../parts/kept-place';
import { useWorkToast } from '../parts/work-toast';
import { FieldHeads } from '../fields/field-heads';
import { AddFieldHead } from '../fields/field-menus';
import { useFieldTotals } from '../fields/use-field-totals';
import {
  WindowedRows,
  type FootCellAttributes,
  type WindowedHead,
  type WindowedRowsHandle,
} from '../../../ui/windowed-rows';
import { CELL_ATTRIBUTE, cellColumnOf, ownRowOf } from '../../../ui/grid-focus';
import { useSession } from '../../session/session';
import { WorkIconButton } from '../parts/work-button';
import { WorkGlyph } from '../parts/work-glyph';
import { addContainerWords, stageType } from '../project-work';
import { blockedProps } from '../blocking';
import { BlockedTip } from '../parts/blocked-chip';
import type { ProjectViewProps, ProjectWork } from './project-views';
import { NoteLine } from './cell-conflict';
import { RefusalActions } from './row-parts';
import { CloseStageDialog } from './close-stage-dialog';
import { BulkBar } from './bulk-bar';
import { BulkDeleteDialog, useBulkDelete } from './bulk-delete';
import { chosenSubject, type ChosenSubject } from './chosen-menu';
import { ListContextMenu } from './list-context-menu';
import { useProjectViewActions } from '../palette-places';
import { SHEET_HEIGHT } from '../parts/selection-bar';
import { StageCell } from './stage-cell';
import { GroupCell, groupSpoken } from './group-head';
import { ListTotalsRow } from './list-totals';
import { rowAfterGone, treeStep } from './list-moves';
import { useListRefusalToasts } from './list-refusal-toasts';
import { headingAt, headingsOf } from './sticky-group';
import { DEFAULT_DENSITY } from './view-state';
import { TABLE_FRAME, TABLE_HEAD } from '../parts/table-frame';
import { ADD_FIELD, ITEM_COLUMN } from './list-columns';
import { useListColumns, useMeasuredFrame } from './use-list-columns';
import { AddItem } from './tree-add-item';
import {
  drawnOrderOf,
  keyOfLine,
  listTotalsOf,
  stageCount,
  type CountedTotals,
} from './tree-lines';
import { useAddLines } from './use-add-lines';
import { useCellEditing } from './use-cell-editing';
import { useFocusBack } from './use-focus-back';
import { useLineHeights } from './use-line-heights';
import { useListChoice } from './use-list-choice';
import { useListFolds } from './use-list-folds';
import { useListHandles } from './use-list-handles';
import { useGroupingSaid, useListLines } from './use-list-lines';
import { useListCarry, useReorderByKey } from './use-list-reorder';
import { useRowContext } from './use-row-context';
import { useNewRowTint, useRowMotion } from './use-row-motion';
import { useStageClose } from './use-stage-close';
import { listDrag } from './manual-order';
import type { ListDragState } from './list-drag';
import { ColumnHeads } from './column-head';
import { chainAddress, headSort } from './sort-chain';
import {
  LiftedRow,
  NO_ITEMS,
  RowBody,
  PINNED_BOX,
  ROW_GRID,
  SPANNING,
  chooseBoxClasses,
} from './tree-row';
import { usePhone } from '../../shell/narrow';
import { editsOnClick, isEditableColumn } from './cell-edit';
import { inCellEditor } from './cell-editor';

/** Nobody a person's field may name: one list, so a List without members draws no row again for a new empty one. */
const NO_PEOPLE: readonly User[] = [];

/** The row left in its place while it is carried: faint, so the List keeps its shape (as the Board's card and My work's row). */
const LEFT_BEHIND = cssVar('opacity-carried');
/** The carried copy, as drawn: a little see-through, turned a little. */
const LIFTED_OPACITY = 0.96;
const LIFTED_TURN = 'rotate(-0.6deg)';

/**
 * The cues that the columns go on past an edge (D-433): the columns fade into the table's surface at the right edge while any
 * column lies past it (macOS hides the scrollbar; a shadow cast on the dark page said nothing there), and a soft shadow
 * is cast from the pinned Item's edge while columns have gone under it. Each fades in and out with the scroll. Forced colours drop
 * both; Windows, the one system with them, then draws its scrollbar, which says it.
 */
/**
 * A strip inside the frame's right edge, from clear to the table's surface, over the columns that are cut there. It stops short of
 * the scrollbars where they take room (`--list-bar-x`, `--list-bar-y`, measured with the frame), so it never covers one.
 */
const EDGE_CUE_MORE =
  'pointer-events-none absolute top-0 z-raised w-8 opacity-0 edge-fade-end transition-opacity duration-hover ease-standard [[data-more-x]~&]:opacity-100';
const EDGE_CUE_MORE_STYLE: React.CSSProperties = {
  right: 'var(--list-bar-x, 0px)',
  bottom: 'var(--list-bar-y, 0px)',
};
/** A box from the pinned Item's edge on, which clips a strip just before it to the shadow it casts in. */
const EDGE_CUE_UNDER =
  'pointer-events-none absolute inset-y-0 z-raised w-8 overflow-clip opacity-0 transition-opacity duration-hover ease-standard [[data-scrolled-x]~&]:opacity-100';
const EDGE_CUE_UNDER_LINE = 'absolute inset-y-0 right-full w-6 shadow-float';

const TreeView = ({ work, view, actions, label }: ProjectViewProps): React.JSX.Element => {
  const { t, locale, format } = useI18n();
  const { user } = useSession();
  const { show } = useWorkToast();
  const { allowed } = useSingleKeys();
  const reduced = useReducedMotion();
  const density = view.density ?? DEFAULT_DENSITY;
  const phone = usePhone();
  // Whether the List shows its manual order: what a drag, Move up and Move down, and Alt+↑/↓ all ask (addendum A4, G9.6 W2).
  const order = listDrag({
    sort: view.sort,
    grouping: view.grouping,
    narrowed: work.allItems !== undefined && work.items !== work.allItems,
    edit: work.rights.edit && work.noProject === undefined,
  });
  const listColumns = useListColumns(view, work.fields, phone);
  const {
    fieldColumns,
    shownFields,
    columns,
    cellColumns,
    headColumns,
    facesOnly,
    frame,
    setFrame,
    addsField,
    tracks,
    ownWidths,
    layout,
  } = listColumns;
  // Everyone a person's field may name: the members, and the people the project tells a guest of.
  const people = useMemo(
    () => knownPeople(work.members, work.project.people) ?? NO_PEOPLE,
    [work.members, work.project.people],
  );
  const adds = useAddLines();
  const list = useListLines({ work, view, actions, me: user.id, addingUnder: adds.under });
  const { tree, filteredProgress, treeLines, lines } = list;
  const lineIndex = list.index;
  // What the List's foot says of the work shown (D-445): counted from the last count on a change, where only the changed rows
  // are weighed again (#1966).
  const totalsKept = useRef<CountedTotals | null>(null);
  const totals = useMemo(() => {
    totalsKept.current = listTotalsOf(totalsKept.current, {
      project: work.project,
      items: work.items,
      today: work.today,
    });
    return totalsKept.current.totals;
  }, [work.project, work.items, work.today]);
  // What it says under each of the project's fields (F8), counted on the same way.
  const fieldTotals = useFieldTotals(work, fieldColumns, view.calcs, actions.calcsBy);
  useGroupingSaid(view.grouping, list, work.fields, actions.say);
  // Whether a phone's List holds a row that opens: only then do its rows keep a chevron's room, so a flat List's cards start
  // on one edge (D-458). Not read at a desk, whose rows always keep it.
  const nested = useMemo(
    () => phone && treeLines.some((line) => line.kind === 'item' && line.hasChildren),
    [phone, treeLines],
  );
  // The List's first line, by key: its heading sits closer to the head row (a string, so the window's heights are not reworked on
  // every change of the lines).
  const firstKey = lines[0] === undefined ? null : keyOfLine(lines[0]);
  const heights = useLineHeights({ phone, density, notes: work.notes, addingTo: adds.stages });
  const { heightOf, saidFor } = heights;

  const handle = useRef<WindowedRowsHandle>(null);
  const choice = useListChoice({ list, handle, edit: work.rights.edit, phone });
  const { selected, choosing, allChosen, choose, chooseAll, hold } = choice;
  const motion = useRowMotion(`${view.grouping ?? ''}:${chainAddress(view.sort) ?? ''}`, reduced);
  const { inner, measure, innerBox } = motion;
  useListRefusalToasts(work, actions, inner);
  const indexOf = useListHandles({ work, actions, list, handle, measure });
  const { open, toggleGroup, foldFromHeading } = useListFolds(list, motion, handle, actions.say);
  /** An item as the tree holds it now: a row's line may be older than a change of it that moved nothing. */
  const rowNow = (item: SnapshotItem): SnapshotItem => tree.byId.get(item.id) ?? item;
  const reorderByKey = useReorderByKey(work, actions, order, motion);
  // The project's items as they are when it is asked: a toast's Undo runs long after the drawing that offered it.
  const workNow = useRef(work);
  workNow.current = work;
  const itemsNow = useCallback(
    (): readonly SnapshotItem[] => workNow.current.allItems ?? workNow.current.items,
    [],
  );
  const stages = useStageClose({
    work,
    actions,
    itemsNow,
    list,
    open,
    measure,
    openStageLine: adds.openStage,
  });
  const { stageActions } = stages;
  const container = stageType(work.project);
  const addStageLabel = container === undefined ? '' : addContainerWords(t, locale, container);
  const moveStatus = useStatusMove(work, actions, actions.change, (itemId) =>
    inner.current.get(itemId),
  );
  // The List's own box: its rows, measured and dragged, and the tab stop a gone conflict hands the focus to.
  const listBox = useRef<HTMLDivElement>(null);
  const focusBack = useFocusBack(lineIndex, handle);
  const edits = useCellEditing({
    work,
    actions,
    list,
    columns,
    fieldColumns,
    people,
    inner,
    listBox,
    itemsNow,
    focusBack,
  });
  const { editable, editing, startEdit, toggleTick } = edits;
  /** A row's refusal line answered from one of its buttons: the focus goes to the item's row, never the page's body. */
  const answerLine =
    (itemId: string, answer: () => void): (() => void) =>
    (): void => {
      focusBack({ itemId, then: 'row' });
      answer();
    };
  const [deleting, setDeleting] = useState(false);
  const rowContext = useRowContext({
    work,
    actions,
    itemsNow,
    grouping: view.grouping,
    me: user.id,
    reduced,
    order,
    people,
    list,
    columns: listColumns,
    adds,
    choice,
    motion,
    open,
    moveStatus,
    edits,
    askDelete: () => {
      setDeleting(true);
    },
  });
  const deleteMany = useBulkDelete(work);
  // One context menu for the whole List, opened for the row asked (D-417).
  const menu = useItemContextMenu<ChosenSubject>();
  // An item gone from under its open menu, the bar's or a picker's: the focus to the row beside it, never to the page (#1812).
  useKeptPlace({
    drawn: drawnOrderOf(lines, lineIndex),
    chosen: selected,
    focusItem: (itemId) => {
      actions.focusItem.current?.(itemId);
    },
    say: (words) => {
      actions.say?.(words);
    },
    onGone: menu.dismiss,
    // The focused row a change took out of what the filters show (D-446), the person's or someone else's: said as the focus
    // moves on. A row folded away, or an item gone from the project, is not.
    leftWords: (itemIds) => {
      const all = new Map((work.allItems ?? work.items).map((item) => [item.id, item]));
      const filtered = itemIds.filter((id) => !tree.byId.has(id) && all.has(id));
      if (filtered.length === 0 || filtered.length !== itemIds.length) return null;
      const item = filtered.length === 1 ? all.get(filtered[0] ?? '') : undefined;
      return item !== undefined
        ? t('projects.list.leftView', { key: itemKeyOf(work.project.key, item.number) })
        : t('projects.list.leftViewMany', { count: filtered.length });
    },
  });
  // The palette offers what this menu does: for the row in focus, the rows chosen, or a row named by its key (D-420).
  useProjectViewActions({
    place: 'row',
    work,
    actions,
    me: user.id,
    order,
    all: rowContext.itemsNow,
    chosen: selected,
    moveUnder: rowContext.moveUnder,
    askDelete: (item) => {
      rowContext.askDelete(item.id);
    },
    onDeleteChosen: () => {
      setDeleting(true);
    },
  });

  useMeasuredFrame(listBox, phone, setFrame);
  const blockedEntryOf = (itemId: string): ReturnType<typeof work.blockedBy.get> =>
    work.blockedBy.get(itemId);
  useNewRowTint(work.allItems ?? work.items, inner, user.id, reduced);
  const { drag, carrying, shown } = useListCarry({
    work,
    actions,
    itemsNow,
    lines,
    heightOf,
    enabled: order === 'ready' && !phone,
    listBox,
    handle,
    indexOf,
    motion,
    reduced,
  });
  // The heading each line sits under: ← from an item under a group goes to it, and the held heading is read from it.
  const headings = useMemo(() => headingsOf(shown), [shown]);

  /**
   * The head row (D-429): row 1 of the grid, a column head per column drawn. Each head takes the focus from the keyboard; the
   * box's head gives it to the box it holds. A column that sorts sorts from its head (D-432): a click or Enter alone, Shift
   * with either adding it to the chain.
   */
  const sortBy = actions.sortBy;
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
  // The row of totals under the rows, at a desk (D-445): the grid's last row, sticky at its foot, its cells reached by the keys
  // as the head's are (D-446).
  const foot = useMemo(
    () =>
      columns === null || cellColumns === null
        ? undefined
        : {
            height: heights.head,
            columns: cellColumns,
            landing: ITEM_COLUMN,
            render: (
              rowIndex: number,
              cell: (column: string) => FootCellAttributes,
            ): React.ReactNode => (
              <ListTotalsRow
                totals={totals}
                columns={columns}
                rowIndex={rowIndex}
                cell={cell}
                fields={fieldTotals}
              />
            ),
          },
    [columns, cellColumns, heights.head, totals, fieldTotals],
  );
  // The held heading's chevron folds its group or stage, and brings its heading back into sight, where the fold leaves it.
  const showHeading = useCallback((key: string): void => {
    const at = indexOf.current.get(key);
    if (at !== undefined) handle.current?.showRow(at);
  }, []);
  /**
   * The copy of the heading at `index` held under the column heads while its rows scroll (`sticky-group.tsx`). The same
   * function while the lines stay, so the grid draws the copy again only when the heading it holds changes.
   */
  const heldHeading = useCallback(
    (index: number): React.ReactNode => {
      const line = shown[index];
      if (line?.kind === 'group')
        return (
          <GroupCell
            held
            line={line}
            work={work}
            span={columns?.length}
            band
            first={false}
            airy
            onToggle={(group, to) => {
              // Focus in the List may sit in a row the fold takes away: it goes to the heading's own row instead.
              const focusInList =
                (document.activeElement?.closest('[role="treegrid"]') ?? null) !== null;
              toggleGroup(group, to);
              if (to) return;
              if (focusInList) handle.current?.focusRow(index);
              else handle.current?.showRow(index);
            }}
          />
        );
      if (line?.kind !== 'stage') return null;
      const count = filteredProgress?.get(line.item.id) ?? stageCount(tree, line.item.id);
      return (
        <StageCell
          held
          line={line}
          total={count.total}
          done={count.done}
          share={count.share}
          estimateMinutes={count.estimateMinutes}
          band
          today={work.today}
          edit={false}
          containers={false}
          canClose={false}
          canReopen={false}
          noun={null}
          stop={-1}
          span={columns?.length}
          actions={{
            ...stageActions,
            toggle: (stage, to) => {
              // As a held group's chevron does: the focus, if in the List, goes to the stage's own heading.
              const focusInList =
                (document.activeElement?.closest('[role="treegrid"]') ?? null) !== null;
              stageActions.toggle(stage, to);
              if (to) return;
              if (focusInList) handle.current?.focusRow(index);
              else showHeading(stage.item.id);
            },
          }}
          airy
        />
      );
    },
    [shown, work, columns, filteredProgress, tree, toggleGroup, stageActions, showHeading],
  );
  // The box's head is drawn only where rows can be chosen and there is an item to choose.
  const boxDrawn = work.rights.edit && lines.some((line) => line.kind === 'item');
  const listHead = (shown: readonly string[]): WindowedHead => ({
    height: heights.head,
    landing: 'title',
    columns: [
      ...(boxDrawn ? shown : shown.filter((column) => column !== 'check')),
      ...(addsField ? [ADD_FIELD] : []),
    ],
    render: (cell) => (
      <div
        role="row"
        aria-rowindex={1}
        style={ROW_GRID}
        className={cn(
          'grid h-full items-stretch text-fine-loose font-medium whitespace-nowrap text-ink-secondary transition-shadow duration-hover ease-standard [[data-scrolled]>&]:shadow-card',
          TABLE_HEAD,
        )}
      >
        {shown.map((column, at) => {
          if (column !== 'check') return null;
          return (
            <div
              key={column}
              role="columnheader"
              aria-colindex={at + 1}
              className={cn('flex h-full items-center bg-table-head px-2', PINNED_BOX)}
            >
              {/* Every row shown chosen, or let go: empty, mixed while some are, checked (addendum Q2). */}
              {!boxDrawn ? null : (
                <button
                  type="button"
                  role="checkbox"
                  {...cell(column)}
                  aria-checked={allChosen ? true : selected.size > 0 ? 'mixed' : false}
                  aria-label={t('projects.list.selectAll')}
                  onClick={() => {
                    if (allChosen) choice.clear();
                    else chooseAll();
                  }}
                  className={chooseBoxClasses(selected.size > 0)}
                >
                  {allChosen ? (
                    <WorkGlyph name="check" size="xs" />
                  ) : selected.size > 0 ? (
                    <span aria-hidden="true" className="block h-0-5 w-2 rounded-pill bg-current" />
                  ) : null}
                </button>
              )}
            </div>
          );
        })}
        {/* Item and the columns after it: each sorts, resizes, moves and opens its menu (D-432, D-440). */}
        <ColumnHeads
          drawn={tracks ?? shown}
          columns={headColumns}
          frame={frame}
          own={ownWidths}
          frameElement={listBox}
          cell={cell}
          facesOnly={facesOnly}
          chain={view.sort}
          onSortHead={sortBy === undefined ? undefined : sortFromHead}
          sortBy={sortBy}
          columnsBy={actions.columnsBy}
          say={actions.say}
          grouping={view.grouping}
          groupBy={actions.groupBy}
        />
        <FieldHeads
          fields={shownFields}
          firstColIndex={shown.length - shownFields.length + 1}
          cell={cell}
        />
        <AddFieldHead cell={cell(ADD_FIELD)} colIndex={shown.length + 1} />
      </div>
    ),
  });

  return (
    // As tall as the List and never taller than the room under the toolbar (D-449): a short List ends under its totals, a long
    // one scrolls inside it. A phone's bar is a sheet over the page's foot, so a long List ends above it while it is up. A
    // phone's List has no head and no totals, so with no line to show its frame would be a bare edge: it is not drawn.
    <div
      className={cn(
        TABLE_FRAME,
        'relative flex min-h-0 flex-col',
        phone && shown.length === 0 && 'hidden',
      )}
      style={phone && choosing ? { marginBottom: SHEET_HEIGHT } : undefined}
    >
      <div
        ref={listBox}
        data-list-frame=""
        data-choosing={choosing ? '' : undefined}
        // Where some row of a phone's List opens, every row keeps a chevron's room before its title (`tree-row.tsx`, D-458).
        data-nested={nested ? '' : undefined}
        // The columns as one CSS value and the frame's width (D-433): a width changed is drawn by CSS, no row drawn again.
        data-pinned={layout?.pinned === true ? '' : undefined}
        style={
          layout === null
            ? undefined
            : {
                ['--cols' as string]: layout.template,
                ['--list-frame' as string]: `${String(frame)}px`,
              }
        }
        className={cn(
          'relative flex min-h-0 flex-col',
          // While a row is carried the rows under it do not answer the pointer: no hover, no quick actions under the copy.
          drag.state !== null && 'cursor-grabbing select-none *:pointer-events-none',
        )}
      >
        <BlockedTip root={listBox} entryOf={blockedEntryOf} />
        <WindowedRows
          // A tree grid in every grouping: a group's head is a row whose items sit a level under it (D-429).
          role="treegrid"
          label={label}
          multiselectable={work.rights.edit ? true : undefined}
          colCount={columns?.length}
          minWidth={layout?.width}
          pinnedWidth={layout?.pinned === true ? layout.pinnedWidth : undefined}
          {...(columns === null ? {} : { head: listHead(columns) })}
          // Over the rows' foot, the bar of the chosen rows: a row the keys reach stays clear of it.
          insetBottom={choosing && !phone ? heights.bulkBar : 0}
          foot={foot}
          stuck={
            columns === null
              ? undefined
              : {
                  height: heights.heading,
                  headOf: (index) => headingAt(headings, index),
                  render: heldHeading,
                }
          }
          rows={shown}
          rowHeight={heights.rowHeight}
          heightOf={heightOf}
          flowWhenShort={phone}
          fit
          handle={handle}
          rowKey={keyOfLine}
          // An item's row has cells to walk at a desk; a heading, an add line and a carried row's place have none.
          cellsOf={(drawn) => (drawn.kind === 'item' ? cellColumns : null)}
          moveFrom={(key, at) => {
            const { to, turn } = treeStep(key, at, {
              lines: shown,
              headings,
              grouped: view.grouping !== null,
              hasCells: cellColumns !== null,
              index: indexOf.current,
            });
            if (turn?.line.kind === 'group') toggleGroup(turn.line, turn.open);
            else if (turn !== undefined) open(turn.line, turn.open);
            return to;
          }}
          renderRow={(drawn, attributes, index, stopCell) => {
            // A carried row's place is that row, faint and inert, its branch folded, with the drop line on its top edge: kept
            // by the row's key, it becomes the row again on a drop. Not a row to assistive technology, and no tab stop.
            const place = drawn.kind === 'place';
            const line = place ? drawn.line : drawn;
            const placed = place
              ? ({
                  'aria-rowindex': undefined,
                  'aria-hidden': true,
                  tabIndex: -1,
                  inert: true,
                  style: { ...attributes.style, opacity: LEFT_BEHIND },
                } as const)
              : {};
            const dropLine = place ? (
              // Where the carried row lands: a 2px line in the focus colour across the title column (addendum A4).
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-0 right-0 left-11 h-0-5 -translate-y-1/2 rounded-pill bg-focus-ring drop-line-forced"
              />
            ) : null;
            if (line.kind === 'group') {
              return (
                <div
                  {...attributes}
                  role="row"
                  aria-level={1}
                  // Its items are a level under it, shown or folded (D-445).
                  aria-expanded={line.expanded}
                  aria-label={groupSpoken(line, t, format.percent)}
                  data-group-row={line.fold}
                  onClick={() => {
                    toggleGroup(line, !line.expanded);
                    // A click anywhere on the heading leaves the focus on it, so the arrows go on from there.
                    handle.current?.focusRow(index);
                  }}
                  onKeyDown={(event) => {
                    // Enter folds and opens a group's heading, as ← and → do (spec §5).
                    if (event.target !== event.currentTarget || event.key !== 'Enter') return;
                    event.preventDefault();
                    toggleGroup(line, !line.expanded);
                  }}
                  className={cn(
                    attributes.className,
                    'cursor-default focus-visible:-outline-offset-focus',
                  )}
                >
                  <GroupCell
                    line={line}
                    work={work}
                    span={columns?.length}
                    band={!phone}
                    first={!phone && keyOfLine(line) === firstKey}
                    airy={density !== 'compact'}
                    onToggle={foldFromHeading}
                    boxRef={innerBox(line.key)}
                  />
                </div>
              );
            }
            if (line.kind === 'note') {
              const itemId = line.item.id;
              const { conflict: asked } = line;
              const asks = asked !== undefined && edits.conflict.asks === itemId;
              return (
                <div
                  {...attributes}
                  role="row"
                  // The line asking takes the focus as its dialog opens, in the commit that draws it: the stop and the window
                  // follow as a transition, so the dialog's frame is not held for a third drawing of the List (D-369, D-458).
                  // Its scroll clear of the head and the foot is still made at once.
                  onFocus={(event) => {
                    if (!asks) {
                      attributes.onFocus(event);
                      return;
                    }
                    startTransition(() => {
                      attributes.onFocus(event);
                    });
                  }}
                  // → enters the line's buttons, as it enters an item's cells; ← or Escape gives the row back (D-446, D-458).
                  onKeyDown={(event) => {
                    if (event.target !== event.currentTarget || event.key !== 'ArrowRight') return;
                    const first = event.currentTarget.querySelector<HTMLElement>('button');
                    if (first === null) return;
                    event.preventDefault();
                    first.focus();
                  }}
                  className={cn(attributes.className, 'focus-visible:-outline-offset-focus')}
                >
                  <div
                    ref={innerBox(line.key)}
                    role="gridcell"
                    aria-colspan={columns?.length}
                    style={columns === null ? undefined : SPANNING}
                  >
                    {asked === undefined ? (
                      <NoteLine
                        kind="changed"
                        words={line.words}
                        onHeight={saidFor(line.key)}
                        onDone={answerLine(itemId, () => {
                          actions.dismissNote(itemId);
                        })}
                      />
                    ) : (
                      <NoteLine
                        kind="conflict"
                        words={asked.words}
                        asking={asks}
                        onHeight={saidFor(line.key)}
                        onKeep={(how) => {
                          edits.conflict.answer(itemId, how, () => {
                            actions.dismissNote(itemId);
                          });
                        }}
                        onUseMine={() => {
                          edits.conflict.answer(itemId, 'key', asked.useMine);
                        }}
                      />
                    )}
                  </div>
                </div>
              );
            }
            if (line.kind === 'refusal') {
              return (
                <div
                  {...attributes}
                  role="row"
                  className={cn(attributes.className, 'focus-visible:-outline-offset-focus')}
                >
                  <div
                    ref={innerBox(line.key)}
                    role="gridcell"
                    aria-colspan={columns?.length}
                    style={columns === null ? undefined : SPANNING}
                    className="h-full pt-2 pb-1 pl-2"
                  >
                    <div
                      {...(line.blocked === undefined
                        ? { role: 'alert' }
                        : { 'data-refusal-line': line.stage.id })}
                      className="flex items-start gap-2 rounded-row bg-pill-red-bg px-3 py-2 text-note text-pill-red-ink max-phone:flex-wrap"
                    >
                      <WorkGlyph name="lock" className="mt-hair" />
                      <div className="min-w-0 flex-1">
                        <b className="font-semibold">{line.words}</b>
                        {line.more === undefined ? null : (
                          <div className="text-ink-secondary">{line.more}</div>
                        )}
                      </div>
                      {line.blocked === undefined ? null : (
                        <RefusalActions
                          itemId={line.stage.id}
                          refusal={line.blocked}
                          actions={actions}
                        />
                      )}
                      <WorkIconButton
                        glyph="close"
                        size="sm"
                        label={t('common.close')}
                        className="text-pill-red-ink hover:bg-refusal-hover hover:text-pill-red-ink"
                        onClick={answerLine(line.stage.id, () => {
                          actions.dismissNote(line.stage.id);
                        })}
                      />
                    </div>
                  </div>
                </div>
              );
            }
            if (line.kind === 'add-stage') {
              const addStage = actions.addContainer;
              return (
                <div
                  {...attributes}
                  role="row"
                  onKeyDown={(event) => {
                    if (event.target !== event.currentTarget || event.key !== 'Enter') return;
                    event.preventDefault();
                    addStage?.();
                  }}
                  className={cn(attributes.className, 'focus-visible:-outline-offset-focus')}
                >
                  <div
                    ref={innerBox(line.key)}
                    role="gridcell"
                    aria-colspan={columns?.length}
                    style={columns === null ? undefined : SPANNING}
                    className="h-full"
                  >
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => {
                        addStage?.();
                      }}
                      className="flex h-full w-full items-center gap-2 border-b-hairline border-table-divider max-phone:min-h-touch pl-2 text-left text-control font-normal text-ink-tertiary transition-colors duration-hover ease-standard hover:bg-table-hover hover:text-accent-text"
                    >
                      <WorkGlyph name="flag" />
                      {addStageLabel}
                    </button>
                  </div>
                </div>
              );
            }
            if (line.kind === 'add' && line.depth !== undefined) {
              // The line a row's quick add opened: drawn only while it is typed in.
              const parentId = line.stage.id;
              return (
                <div
                  {...attributes}
                  role="row"
                  className={cn(attributes.className, 'focus-visible:-outline-offset-focus')}
                >
                  <div
                    ref={innerBox(line.key)}
                    role="gridcell"
                    aria-colspan={columns?.length}
                    style={columns === null ? undefined : SPANNING}
                    className="h-full"
                  >
                    <AddItem
                      target={{ parent: line.stage, projectId: work.project.id }}
                      depth={line.depth}
                      glyph={false}
                      onSaid={saidFor(line.key)}
                      onClose={(how) => {
                        const from =
                          adds.under.find((under) => under.parentId === parentId)?.from ?? parentId;
                        adds.closeUnder(parentId);
                        // Cancelled from the keyboard: back to the row whose quick add opened it. Left: the focus is where
                        // it went.
                        const at = lineIndex.get(from);
                        if (how === 'cancel' && at !== undefined) handle.current?.focusRow(at);
                      }}
                    />
                  </div>
                </div>
              );
            }
            if (line.kind === 'add') {
              const editing = adds.stages.has(line.stage.id);
              return (
                <div
                  {...attributes}
                  role="row"
                  onKeyDown={(event) => {
                    if (event.target !== event.currentTarget || event.key !== 'Enter') return;
                    event.preventDefault();
                    adds.openStage(line.stage.id);
                  }}
                  className={cn(attributes.className, 'focus-visible:-outline-offset-focus')}
                >
                  <div
                    ref={innerBox(line.key)}
                    role="gridcell"
                    aria-colspan={columns?.length}
                    style={columns === null ? undefined : SPANNING}
                    className="h-full"
                  >
                    {editing ? (
                      <AddItem
                        target={{ parent: line.stage, projectId: work.project.id }}
                        depth={1}
                        glyph={false}
                        onSaid={saidFor(line.key)}
                        onClose={(how) => {
                          adds.closeStage(line.stage.id);
                          // Cancelled from the keyboard: back to the line it was opened from, so the keyboard carries on
                          // from where it was. Left for somewhere else: the focus stays where the person put it.
                          const at = shown.indexOf(line);
                          if (how === 'cancel' && at !== -1) handle.current?.focusRow(at);
                        }}
                      />
                    ) : (
                      <button
                        type="button"
                        tabIndex={-1}
                        onClick={() => {
                          adds.openStage(line.stage.id);
                        }}
                        className="flex h-full w-full items-center gap-2 border-b-hairline border-table-divider max-phone:min-h-touch pl-11 text-left text-control font-normal text-ink-tertiary transition-colors duration-hover ease-standard hover:bg-table-hover hover:text-accent-text"
                      >
                        <WorkGlyph name="plus" />
                        {t('projects.list.addTo', { stage: line.stage.title })}
                      </button>
                    )}
                  </div>
                </div>
              );
            }
            if (line.kind === 'stage') {
              const { item } = line;
              const count = filteredProgress?.get(item.id) ?? stageCount(tree, item.id);
              return (
                <div
                  {...attributes}
                  role="row"
                  aria-level={1}
                  aria-expanded={line.hasChildren ? line.expanded : undefined}
                  aria-current={view.openId === item.id ? 'true' : undefined}
                  data-stage-row=""
                  {...placed}
                  onPointerDown={(event) => {
                    if (work.rights.containers) drag.pointerDown(event, item);
                  }}
                  onClickCapture={(event) => {
                    // The end of a drag is not a click on the heading's controls.
                    if (drag.consumeClick()) event.stopPropagation();
                  }}
                  onKeyDown={(event) => {
                    if (
                      event.target instanceof Node &&
                      event.currentTarget.contains(event.target) &&
                      reorderByKey(event, item, work.rights.containers)
                    )
                      return;
                    if (event.target !== event.currentTarget) return;
                    // Enter on a stage's heading opens the stage in the panel, as on any item's row.
                    if (event.key !== 'Enter') return;
                    event.preventDefault();
                    actions.open(item.id);
                  }}
                  className={cn(attributes.className, 'group focus-visible:-outline-offset-focus')}
                >
                  <StageCell
                    inner={inner}
                    line={line}
                    total={count.total}
                    done={count.done}
                    share={count.share}
                    estimateMinutes={count.estimateMinutes}
                    band={!phone}
                    today={work.today}
                    edit={work.rights.edit}
                    containers={work.rights.containers}
                    canClose={stages.canClose}
                    canReopen={stages.canReopen}
                    noun={stages.noun}
                    stop={attributes.tabIndex}
                    span={columns?.length}
                    actions={stageActions}
                    first={!phone && keyOfLine(line) === firstKey}
                    airy={density !== 'compact'}
                  />
                  {dropLine}
                </div>
              );
            }
            const { item } = line;
            const opened = view.openId === item.id;
            const isChosen = selected.has(item.id);
            const stop = attributes.tabIndex;
            return (
              <div
                {...attributes}
                role="row"
                // Under a group's heading — every heading when grouped, the plan's loose items' too — an item sits a level
                // below it; under a stage it is a level below already.
                aria-level={
                  shown[headingAt(headings, index) ?? -1]?.kind === 'group'
                    ? line.level + 1
                    : line.level
                }
                aria-expanded={line.hasChildren ? line.expanded : undefined}
                // Selected is chosen (D-416), where rows can be chosen; the row open in the panel is the current one.
                aria-selected={work.rights.edit ? isChosen : undefined}
                aria-current={opened ? 'true' : undefined}
                onFocus={(event) => {
                  // The list's own: the row with the tab stop.
                  attributes.onFocus(event);
                  if (ownRowOf(event.target) === event.currentTarget) choice.focusedOn(item.id);
                }}
                data-item-row=""
                data-item-id={item.id}
                // The row whose context menu is open stays marked while the pointer is in the menu (`tree-row.tsx`).
                data-menu-for={
                  menu.target?.open === true && menu.target.subject.itemId === item.id
                    ? ''
                    : undefined
                }
                onPointerDown={(event) => {
                  menu.pointerDown(event);
                  // Carried only from its grip: a press on a cell is a click, which edits it (D-448).
                  if (
                    event.target instanceof Element &&
                    event.target.closest('[data-drag-handle]') !== null
                  )
                    drag.pointerDown(event, rowNow(item));
                  hold.pointerDown(event, item.id);
                }}
                onPointerMove={hold.pointerMove}
                onPointerUp={hold.letGo}
                onPointerCancel={hold.letGo}
                onContextMenu={(event) => {
                  hold.contextMenu(event);
                  menu.contextMenu(event, chosenSubject(item.id, selected));
                }}
                onClick={(event) => {
                  // A choice in the row's menus is drawn elsewhere in the page but bubbles here: not a click on the row.
                  if (!event.currentTarget.contains(event.target as Node)) return;
                  // The end of a drag, or of a hold that chose the row, is not a click on the row.
                  if (drag.consumeClick() || hold.consumeClick()) return;
                  // With rows chosen, a tap on a phone chooses one more (or lets it go), as My work's does.
                  if (phone && choosing) {
                    choose(item.id);
                    return;
                  }
                  // A plain click on a cell this person edits in place edits it; the title's opens the item, and a double
                  // click edits it (spec §4.5, D-448).
                  const column =
                    event.target instanceof Element
                      ? (event.target
                          .closest(`[${CELL_ATTRIBUTE}]`)
                          ?.getAttribute(CELL_ATTRIBUTE) ?? null)
                      : null;
                  if (
                    isEditableColumn(column) &&
                    editsOnClick(column) &&
                    editable.includes(column) &&
                    !event.shiftKey &&
                    !event.metaKey &&
                    !event.ctrlKey &&
                    !event.altKey
                  ) {
                    startEdit(item.id, column);
                    return;
                  }
                  actions.open(item.id);
                }}
                onDoubleClick={(event) => {
                  if (!(event.target instanceof Element) || inCellEditor(event.target)) return;
                  if (event.target.closest(`[${CELL_ATTRIBUTE}="title"]`) === null) return;
                  if (event.target.closest('button') !== null) return;
                  startEdit(item.id, 'title');
                }}
                onKeyDown={(event) => {
                  // A key typed in a cell's editor is the editor's alone (D-448): it never moves, chooses or opens the row.
                  if (inCellEditor(event.target)) return;
                  // From the row's box, where a click leaves the focus, Escape lets the chosen rows go too (r3 S3).
                  if (
                    event.key === 'Escape' &&
                    selected.size > 0 &&
                    event.target instanceof HTMLElement &&
                    event.target.getAttribute('role') === 'checkbox' &&
                    event.currentTarget.contains(event.target)
                  ) {
                    event.preventDefault();
                    choice.clear();
                    // The box fades with nothing chosen: the focus goes to its row, where the keyboard goes on.
                    event.currentTarget.focus();
                    return;
                  }
                  // Alt+↑ / Alt+↓ are the row's from any control of it (its box, a button), never from a menu it opened, which is
                  // drawn elsewhere in the page: chat's same chord must not take the page away (addendum A5).
                  if (
                    event.target instanceof Node &&
                    event.currentTarget.contains(event.target) &&
                    reorderByKey(event, rowNow(item), true)
                  )
                    return;
                  // The row's keys work the same from any of its cells (D-446); a key on a control in it is the control's.
                  if (ownRowOf(event.target) !== event.currentTarget) return;
                  if (work.rights.edit && choice.extendByKey(event, item.id)) return;
                  if (
                    (event.key === 'Enter' || event.key === 'F2') &&
                    !event.altKey &&
                    !event.ctrlKey &&
                    !event.metaKey
                  ) {
                    // A cell this person edits in place opens its editor (D-448); any other opens the item in the panel.
                    event.preventDefault();
                    const column = cellColumnOf(event.target);
                    if (isEditableColumn(column) && editable.includes(column))
                      startEdit(item.id, column);
                    else actions.open(item.id);
                  } else if (
                    editable.includes('due') &&
                    itemKeyFrom(pressOf(event), 'row', allowed)?.kind === 'due'
                  ) {
                    // D opens the due date's day picker in its cell, from the row or any of its cells (spec §5); where the
                    // column is not edited here, the screen's D opens it in the panel, as it did.
                    event.preventDefault();
                    startEdit(item.id, 'due');
                  } else if (isMenuKey(event)) {
                    event.preventDefault();
                    menu.openUnder(event.currentTarget, chosenSubject(item.id, selected));
                  } else if (
                    event.key === ' ' &&
                    !event.shiftKey &&
                    toggleTick(item.id, cellColumnOf(event.target) ?? '')
                  ) {
                    // Space on a checkbox field's cell ticks it, as on any checkbox (D-457); on any other cell it chooses the
                    // row (D-446).
                    event.preventDefault();
                  } else if (event.key === ' ' && work.rights.edit) {
                    event.preventDefault();
                    choose(item.id, event.shiftKey);
                  } else if (
                    event.key.toLowerCase() === 'a' &&
                    (event.metaKey || event.ctrlKey) &&
                    !event.altKey &&
                    work.rights.edit
                  ) {
                    event.preventDefault();
                    chooseAll();
                  } else if (event.key === 'Escape' && selected.size > 0) {
                    // The chosen rows go first; a second Escape is the page's again.
                    event.preventDefault();
                    choice.clear();
                  } else {
                    // A number sets the row's status, as its menu shows and as a card's does (`keys.ts`).
                    const asked = itemKeyFrom(pressOf(event), 'row', allowed);
                    const to =
                      asked?.kind === 'status' && work.rights.edit
                        ? work.project.statuses[asked.index]
                        : undefined;
                    if (to === undefined) return;
                    event.preventDefault();
                    const now = rowNow(item);
                    if (now.statusId === to.id) return;
                    if (view.grouping === 'status') measure();
                    moveStatus(now, to);
                  }
                }}
                className={cn(
                  attributes.className,
                  // A held finger chooses the row on a phone: it selects no words on the way. A row is carried from its grip
                  // alone, which says so under the pointer (D-448).
                  'group cursor-default focus-visible:-outline-offset-focus max-phone:select-none',
                )}
                {...placed}
              >
                <RowBody
                  line={line}
                  under={tree.children.get(item.id) ?? NO_ITEMS}
                  noted={work.notes.get(item.id)}
                  movingBack={work.movingBack.has(item.id)}
                  opened={opened}
                  isChosen={isChosen}
                  stop={stop}
                  stopCell={stopCell}
                  editing={editing?.itemId === item.id ? editing.column : null}
                  {...blockedProps(work, item.id)}
                  ctx={rowContext}
                />
                {dropLine}
              </div>
            );
          }}
        />
        {layout === null ? null : (
          <>
            <span
              aria-hidden
              data-edge-cue="more"
              className={EDGE_CUE_MORE}
              style={EDGE_CUE_MORE_STYLE}
            />
            {layout.pinned ? (
              <span
                aria-hidden
                data-edge-cue="under"
                className={EDGE_CUE_UNDER}
                style={{ left: layout.pinnedWidth }}
              >
                <span className={EDGE_CUE_UNDER_LINE} />
              </span>
            ) : null}
          </>
        )}
      </div>
      {carrying === null ? null : (
        <DraggedCopy
          state={carrying}
          lifted={drag.lifted}
          reduced={reduced}
          item={tree.byId.get(carrying.itemId)}
          work={work}
        />
      )}
      {menu.target === null ? null : (
        <ListContextMenu
          menu={menu}
          target={menu.target}
          work={work}
          ctx={rowContext}
          onDeleteChosen={() => {
            setDeleting(true);
          }}
        />
      )}
      {choosing && (
        <BulkBar
          work={work}
          actions={actions}
          selected={selected}
          above={foot?.height}
          onClear={() => {
            // The bar goes with the choice: the focus goes back to the chosen row it was last on, else to the first row.
            const back = choice.backTo();
            choice.clear();
            if (back !== undefined) actions.focusItem.current?.(back);
          }}
          onDelete={() => {
            setDeleting(true);
          }}
        />
      )}
      {stages.dialog === null ? null : <CloseStageDialog {...stages.dialog} />}
      <BulkDeleteDialog
        work={work}
        chosen={selected}
        open={deleting}
        onOpenChange={setDeleting}
        onConfirm={() => {
          // With none of them drawn any more, the place the question kept takes the focus (`useKeptPlace`).
          const next = rowAfterGone(lines, selected);
          void deleteMany(selected).then(() => {
            choice.clear();
            if (next !== undefined) actions.focusItem.current?.(next.item.id);
          });
        }}
      />
    </div>
  );
};

/** The carried row under the pointer: placed by the drag as the pointer moves, turned a little unless motion is reduced. */
const DraggedCopy = ({
  state,
  lifted,
  reduced,
  item,
  work,
}: {
  readonly state: ListDragState;
  readonly lifted: React.RefObject<HTMLDivElement | null>;
  readonly reduced: boolean;
  readonly item: SnapshotItem | undefined;
  readonly work: ProjectWork;
}): React.JSX.Element | null =>
  item === undefined ? null : (
    <div
      ref={lifted}
      aria-hidden="true"
      className="pointer-events-none fixed top-0 left-0 z-popover"
      style={{
        width: state.width,
        opacity: LIFTED_OPACITY,
        transform: `translate(${String(state.left)}px, ${String(state.top)}px)`,
      }}
    >
      <div style={reduced ? {} : { transform: LIFTED_TURN }}>
        <LiftedRow item={item} itemKey={itemKeyOf(work.project.key, item.number)} work={work} />
      </div>
    </div>
  );

export default TreeView;
