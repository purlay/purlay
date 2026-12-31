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
 * This file puts the List together. What it does is in the hooks beside it, one a concern (`use-list-lines.ts`,
 * `use-list-choice.ts`, `use-cell-editing.ts`, …), and what it draws in `list-grid.tsx` and `list-rows.tsx`. React runs effects
 * in the order their hooks are called, and the List counts on it: rows are measured and moved before an edit's end places the
 * focus, and that before a row that is gone hands it on (`useKeptPlace`). Move a call only with that in mind.
 *
 * Not drawn, for want of data (M4): the Logged / est. column, the Blocked chip, the timer among the quick actions.
 */
import { useCallback, useMemo, useRef } from 'react';
import { itemKeyOf, type SnapshotItem, type User } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import type { Translate } from '../../../i18n/types';
import { cn } from '../../../ui/cn';
import { useReducedMotion } from '../../../ui/reduced-motion';
import type { WindowedRowsHandle } from '../../../ui/windowed-rows';
import { useSession } from '../../session/session';
import { usePhone } from '../../shell/narrow';
import { useSingleKeys } from '../../shortcuts/single-keys-context';
import { useProjectViewActions } from '../palette-places';
import { useItemContextMenu } from '../parts/item-context-menu';
import { useKeptPlace } from '../parts/kept-place';
import { useProjectLeftWords } from '../parts/left-words';
import { SHEET_HEIGHT } from '../parts/selection-bar';
import { TABLE_FRAME } from '../parts/table-frame';
import { fieldPeople, knownPeople } from '../projects-api';
import { useStatusMove } from '../status-moves';
import { useDeleteItem } from '../use-delete-item';
import { BulkBar } from './bulk-bar';
import { useChosenChanges } from './chosen-changes';
import { useChosenKeys } from './chosen-keys';
import type { ChosenSubject } from './chosen-menu';
import { CloseStageDialog } from './close-stage-dialog';
import { ListContextMenu } from './list-context-menu';
import { ListGrid } from './list-grid';
import { rowAfterGone } from './list-moves';
import { useListRefusalToasts } from './list-refusal-toasts';
import type { ListRowParts } from './list-row-parts';
import { DraggedCopy } from './list-rows';
import { listDrag } from './manual-order';
import type { ProjectViewProps, ProjectWork } from './project-views';
import { chainAddress } from './sort-chain';
import { headingsOf } from './sticky-group';
import { drawnOrderOf } from './tree-lines';
import { useAddLines } from './use-add-lines';
import { useCellEditing } from './use-cell-editing';
import { useFocusBack } from './use-focus-back';
import { useHeldHeading } from './use-held-heading';
import { useLineHeights } from './use-line-heights';
import { useListChoice } from './use-list-choice';
import { useListColumns, useMeasuredFrame } from './use-list-columns';
import { useListFolds } from './use-list-folds';
import { useListFoot } from './use-list-foot';
import { useListHandle } from './use-list-handle';
import { useGroupingSaid, useListLines, type ListLines } from './use-list-lines';
import { useListCarry, useReorderByKey } from './use-list-reorder';
import { useRowActs } from './use-row-acts';
import { useRowContext } from './use-row-context';
import { useNewRowTint, useRowMotion } from './use-row-motion';
import { useStageClose } from './use-stage-close';
import { DEFAULT_DENSITY } from './view-state';

/** Nobody a person's field may name: one list, so a List without members draws no row again for a new empty one. */
const NO_PEOPLE: readonly User[] = [];

/**
 * What is said as the focus moves on from rows a change took out of what the filters show (D-446), the person's or someone
 * else's. A row folded away, or an item gone from the project, is not said.
 */
const leftWordsOf = (
  t: Translate,
  work: ProjectWork,
  { tree }: ListLines,
  itemIds: readonly string[],
): string | null => {
  const all = new Map((work.allItems ?? work.items).map((item) => [item.id, item]));
  const filtered = itemIds.filter((id) => !tree.byId.has(id) && all.has(id));
  if (filtered.length === 0 || filtered.length !== itemIds.length) return null;
  const item = filtered.length === 1 ? all.get(filtered[0] ?? '') : undefined;
  return item !== undefined
    ? t('projects.list.leftView', { key: itemKeyOf(work.project.key, item.number) })
    : t('projects.list.leftViewMany', { count: filtered.length });
};

const TreeView = ({ work, view, actions, label }: ProjectViewProps): React.JSX.Element => {
  const { t } = useI18n();
  const { user } = useSession();
  const { allowed } = useSingleKeys();
  const reduced = useReducedMotion();
  const phone = usePhone();
  // Whether the List shows its manual order: what a drag, Move up and Move down, and Alt+↑/↓ all ask (addendum A4, G9.6 W2).
  const order = listDrag({
    sort: view.sort,
    grouping: view.grouping,
    narrowed: work.allItems !== undefined && work.items !== work.allItems,
    edit: work.rights.edit && !work.noProject,
  });
  const listColumns = useListColumns(view, work.fields, phone);
  const { fieldColumns, columns } = listColumns;
  // Everyone a person's field may name: the members, and the people the project tells a guest of.
  const people = useMemo(
    () => knownPeople(work.members, work.project.people) ?? NO_PEOPLE,
    [work.members, work.project.people],
  );
  // Who a person field's value is named from, those who have left among them; its picker offers from `people` alone.
  const valuePeople = useMemo(
    () => fieldPeople(work.members, work.project) ?? NO_PEOPLE,
    [work.members, work.project],
  );
  const adds = useAddLines();
  const list = useListLines({ work, view, actions, me: user.id, addingUnder: adds.under });
  const { tree, treeLines, lines } = list;
  useGroupingSaid(view.grouping, list, work.fields, actions.say);
  // Whether a phone's List holds a row that opens: only then do its rows keep a chevron's room, so a flat List's cards start
  // on one edge (D-458). Not read at a desk, whose rows always keep it.
  const nested = useMemo(
    () => phone && treeLines.some((line) => line.kind === 'item' && line.hasChildren),
    [phone, treeLines],
  );
  const heights = useLineHeights({
    phone,
    density: view.density ?? DEFAULT_DENSITY,
    notes: work.notes,
    addingTo: adds.stages,
  });

  const handle = useRef<WindowedRowsHandle>(null);
  const choice = useListChoice({ list, handle, edit: work.rights.edit, phone });
  const { selected, choosing } = choice;
  const motion = useRowMotion(`${view.grouping ?? ''}:${chainAddress(view.sort) ?? ''}`, reduced);
  const { inner, measure } = motion;
  useListRefusalToasts(work, actions, inner);
  const indexOf = useListHandle({ work, actions, list, handle, measure });
  const folds = useListFolds(list, motion, handle, actions.say);
  const { open, toggleGroup } = folds;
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
    list,
    open,
    measure,
    openStageLine: adds.openStage,
  });
  const rowOf = (itemId: string): HTMLElement | undefined => inner.current.get(itemId);
  const moveStatus = useStatusMove(work, actions, actions.change, rowOf);
  // The List's own box: its rows, measured and dragged, and the tab stop a gone conflict hands the focus to.
  const listBox = useRef<HTMLDivElement>(null);
  const focusBack = useFocusBack(list.index, handle);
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
  const deleteItem = useDeleteItem(work, actions.view);
  const chosenChanges = useChosenChanges({
    work,
    actions,
    choice,
    // With none of them drawn any more, the place the menu or the bar kept takes the focus (`useKeptPlace`).
    focusAfter: () => rowAfterGone(lines, selected)?.item.id,
  });
  const acts = useRowActs({
    work,
    actions,
    list,
    adds,
    choice,
    motion,
    open,
    moveStatus,
    edits,
    deleteItem,
  });
  const rowContext = useRowContext({
    work,
    actions,
    acts,
    grouping: view.grouping,
    reduced,
    order,
    people,
    valuePeople,
    inner,
    itemsNow,
    columns: listColumns,
    edits,
  });
  // One context menu for the whole List, opened for the row asked (D-417).
  const menu = useItemContextMenu<ChosenSubject>();
  // An item gone from under its open menu, the bar's or a picker's: the focus to the row beside it, never to the page (#1812).
  const { leftWords, leftWithView } = useProjectLeftWords(work);
  useKeptPlace({
    drawn: drawnOrderOf(lines, list.index),
    chosen: selected,
    focusItem: (itemId) => {
      actions.view.current?.focusItem(itemId);
    },
    say: (words) => {
      actions.say?.(words);
    },
    onGone: menu.dismiss,
    // Outside the filters now, the person's own change is said too: the key pressed on the row says nothing else (D-446).
    leftWords: (itemIds) => leftWordsOf(t, work, list, itemIds) ?? leftWords(itemIds),
    leftWithView,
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
    onDelete: rowContext.deleteItem,
    changes: chosenChanges,
    placeOf: rowOf,
  });

  const chosenKeys = useChosenKeys({ work, me: user.id, selected, changes: chosenChanges });

  useMeasuredFrame(listBox, phone, listColumns.setFrame);
  // Before the carry on purpose: a new row is tinted before a drag's end places the focus; the drag's own effects are passive, so
  // they run after both either way.
  useNewRowTint(work.allItems ?? work.items, inner, user.id, reduced);
  const { drag, carrying, shown } = useListCarry({
    work,
    actions,
    itemsNow,
    lines,
    heightOf: heights.heightOf,
    enabled: order === 'ready' && !phone,
    listBox,
    handle,
    indexOf,
    motion,
    reduced,
  });
  // The heading each line sits under: ← from an item under a group goes to it, and the held heading is read from it.
  const headings = useMemo(() => headingsOf(shown), [shown]);
  const foot = useListFoot(work, view, actions, listColumns, heights.head);
  const heldHeading = useHeldHeading({
    shown,
    work,
    columns,
    list,
    toggleGroup,
    stageActions: stages.stageActions,
    handle,
    indexOf,
  });
  const parts: ListRowParts = {
    work,
    view,
    actions,
    phone,
    span: columns?.length,
    handle,
    list,
    shown,
    headings,
    heights,
    adds,
    choice,
    motion,
    folds,
    stages,
    edits,
    focusBack,
    menu,
    drag,
    reorderByKey,
    moveStatus,
    singleKeys: allowed,
    chosenKeys,
    ctx: rowContext,
  };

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
      <ListGrid
        label={label}
        parts={parts}
        columns={listColumns}
        listBox={listBox}
        indexOf={indexOf}
        nested={nested}
        foot={foot}
        heldHeading={heldHeading}
      />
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
          changes={chosenChanges}
        />
      )}
      {chosenKeys.picker}
      {choosing && (
        <BulkBar
          work={work}
          actions={actions}
          selected={selected}
          chosen={chosenChanges}
          sort={view.sort}
          above={foot?.height}
          beside={view.openId !== null}
          onClear={() => {
            // The bar goes with the choice: the focus goes back to the chosen row it was last on, else to the first row.
            const back = choice.backTo();
            choice.clear();
            if (back !== undefined) actions.view.current?.focusItem(back);
          }}
        />
      )}
      {stages.dialog === null ? null : <CloseStageDialog {...stages.dialog} />}
    </div>
  );
};

export default TreeView;
