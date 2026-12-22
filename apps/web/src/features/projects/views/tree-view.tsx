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
import {
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  WORK_ITEM_DEPTH_MAX,
  buildTree,
  fieldOfRef,
  itemKeyOf,
  type ItemTree,
  type SnapshotItem,
  type SortContext,
  type SortKey,
  type User,
  isFieldRef,
  updateTree,
} from '@purlay/types';
import { cssVar } from '@purlay/tokens';
import { knownPeople } from '../projects-api';
import { type FieldColumns } from '../fields/field-cell';
import { placeKey, withShown, type ShownFields } from '../fields/field-values';

import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { captureBoxes, layoutMotion, playFlip, type Boxes } from '../../../ui/flip';
import { parseDuration } from '../../../ui/motion';
import { useReducedMotion } from '../../../ui/reduced-motion';
import { screenParentChange, useMoveUnder } from '../item-moves';
import { itemKeyFrom, pressOf } from '../keys';
import { useSingleKeys } from '../../shortcuts/single-keys-context';
import { useStatusMove } from '../status-moves';
import { isMenuKey } from '../../../ui/menu';
import { useItemContextMenu } from '../parts/item-context-menu';
import { useKeptPlace } from '../parts/kept-place';
import { useCopyItemLink } from '../parts/item-menu';
import { useWorkToast } from '../parts/work-toast';
import { FieldHeads } from '../fields/field-heads';
import { AddFieldHead } from '../fields/field-menus';
import { fieldColumnOf, fieldColumnWidth } from '../fields/field-text';
import { useFieldManagement } from '../fields/field-management';
import { useFieldTotals } from '../fields/use-field-totals';
import {
  WindowedRows,
  type FootCellAttributes,
  type WindowedHead,
  type WindowedRowsHandle,
} from '../../../ui/windowed-rows';
import { CELL_ATTRIBUTE, cellColumnOf, ownRowOf } from '../../../ui/grid-focus';
import { useSession } from '../../session/session';
import { useWorkspace } from '../../shell/workspace';
import { useRowChoice } from '../parts/row-choice';
import { WorkIconButton } from '../parts/work-button';
import { WorkGlyph } from '../parts/work-glyph';
import {
  addContainerWords,
  noContainerWords,
  isContainer,
  stageProgress,
  stageType,
  useExpanded,
  useFolds,
} from '../project-work';
import { rowChangesBetween } from '../project-store';
import { blockedProps } from '../blocking';
import { BlockedTip } from '../parts/blocked-chip';
import type {
  ChangeEnd,
  ConflictSaid,
  ItemChange,
  ProjectViewProps,
  ProjectWork,
  SaidByView,
} from './project-views';
import { conflictWords, NoteLine, type ConflictEnd } from './cell-conflict';
import { RefusalActions, refusalToastAction, textLinePixels, tokenPixels } from './row-parts';
import { CloseStageDialog } from './close-stage-dialog';
import { BulkBar } from './bulk-bar';
import { BulkDeleteDialog, useBulkDelete } from './bulk-delete';
import { chosenSubject, type ChosenSubject } from './chosen-menu';
import { ListContextMenu } from './list-context-menu';
import { useProjectViewActions } from '../palette-places';
import { SHEET_HEIGHT, barRoomPixels } from '../parts/selection-bar';
import { StageCell, type StageActions } from './stage-cell';
import { GroupCell, groupSpoken } from './group-head';
import { ListTotalsRow } from './list-totals';
import { headingAt, headingsOf } from './sticky-group';
import { DEFAULT_DENSITY } from './view-state';
import { TABLE_FRAME, TABLE_HEAD } from '../parts/table-frame';
import { DEFAULT_HIDDEN_SET } from '../parts/view-fields';
import {
  ADD_FIELD,
  ADD_FIELD_TRACK,
  cellColumnsOf,
  columnOrder,
  columnTemplate,
  drawnColumns,
  ITEM_COLUMN,
  LABELS_COLUMN,
  labelChipsFit,
  widthOf,
  NO_WIDTHS,
  PERSON_COLUMNS,
  type ListColumnsState,
  type OwnWidths,
} from './list-columns';
import { useWorkspaceDays } from '../workspace-days';
import { AddItem } from './tree-add-item';
import {
  LOOSE_FOLD,
  carriedLines,
  drawnOrderOf,
  goneNoteKeys,
  groupedLines,
  groupsOf,
  inPlanOrder,
  isNoteLineKey,
  keyOfLine,
  linesOf,
  listTotalsOf,
  notedLines,
  patchedLines,
  stageCount,
  withAddUnder,
  type CountedTotals,
  type Drawn,
  type GroupLine,
  type GroupWords,
  type Line,
} from './tree-lines';
import {
  listDrag,
  placeAfter,
  reorderKeyFrom,
  siblingBefore,
  stepItem,
  stepRefusal,
} from './manual-order';
import { useListDrag, type ListDragState } from './list-drag';
import { ColumnHeads } from './column-head';
import { chainAddress, headSort } from './sort-chain';
import { useSortContext } from './sort-context';
import { useRowHold } from './row-hold';
import { useRevealed } from './revealed';
import {
  LiftedRow,
  NO_ITEMS,
  RowBody,
  PINNED_BOX,
  ROW_GRID,
  SPANNING,
  chooseBoxClasses,
  type CellEdits,
  type RowContext,
} from './tree-row';
import { usePhone } from '../../shell/narrow';
import { codeOf, failureKey } from '../../../data/failure';
import {
  editableColumnsOf,
  editsOnClick,
  isChosenColumn,
  isEditableColumn,
  itemLineFrom,
  tabStep,
  type CellSave,
  type EditableColumn,
  type EditEnd,
} from './cell-edit';
import { inCellEditor, isOnCell } from './cell-editor';
import { fieldSave, isValueSave, valueSave } from './cell-saves';
import { fadeSaved } from './saved-fade';
import { useAssigneeMove } from './assignee-move';

/** Nobody a person's field may name: one list, so a List without members draws no row again for a new empty one. */
const NO_PEOPLE: readonly User[] = [];

/** How many changes of a stage's close go at once, and how often a batch may start: the server's ten writes a second. */
const WRITES_PER_BATCH = 10;
const BATCH_EVERY_MS = 1_000;

/** At most this many items, a project never opened here starts with its top level open. */
const OPEN_AT_FIRST_UP_TO = 300;
/** The row left in its place while it is carried: faint, so the List keeps its shape (as the Board's card and My work's row). */
const LEFT_BEHIND = cssVar('opacity-carried');
/** How long rows measured before a change wait for it to be drawn: longer, and the move would start from where they no longer are. */
const FLIP_KEPT_MS = 1_000;
/** How long a new row's tint shows, fading as it goes (addendum Q8, left menu spec §11). */
const NEW_ROW_TINT_MS = 1_200;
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

/** The width at or under which a person's column draws the face alone (spec §3.2). */
const FACES_ONLY_WIDTH = 64;

const TreeView = ({ work, view, actions, label }: ProjectViewProps): React.JSX.Element => {
  const { t, locale, format } = useI18n();
  const { workspace } = useWorkspace();
  const { user } = useSession();
  const { show } = useWorkToast();
  const { allowed } = useSingleKeys();
  const copyLink = useCopyItemLink(work.project.id);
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
  const collator = useMemo(() => new Intl.Collator(locale), [locale]);
  // What the sort reads besides the items: names in the screen's language, the statuses' order (D-432).
  const sortContext = useSortContext(collator, work.project.statuses, work.members, work.fields);
  // The columns the view hides (notion-gap #1) and the order it draws the rest in (D-433): the head and every row leave the
  // hidden ones out, so the grid's count of columns and each cell's place say what is drawn (D-429). A narrower frame keeps
  // every column at its width and scrolls sideways, Item pinned (spec §3.4).
  const hidden = view.hidden ?? DEFAULT_HIDDEN_SET;
  // The project's own fields, each a column after the List's, in the project's order (D-457); the view hides any it names (F6).
  const fieldColumns = useMemo(
    (): FieldColumns =>
      new Map(work.fields.map((field, place) => [fieldColumnOf(field), { field, place }])),
    [work.fields],
  );
  // Everyone a person's field may name: the members, and the people the project tells a guest of.
  const people = useMemo(
    () => knownPeople(work.members, work.project.people) ?? NO_PEOPLE,
    [work.members, work.project.people],
  );
  // A phone's row is a title and a line under it, no table of columns: it has no head, and its cells name no column. Its card
  // shows no field; the panel does.
  const shownFields = useMemo(
    () => work.fields.filter((field) => !hidden.has(fieldColumnOf(field))),
    [work.fields, hidden],
  );
  const columns = useMemo(
    () =>
      phone
        ? null
        : [...drawnColumns(columnOrder(view.order), hidden), ...shownFields.map(fieldColumnOf)],
    [phone, hidden, view.order, shownFields],
  );
  // The columns whose cells the keys walk in an item's row (D-446); none on a phone.
  const cellColumns = useMemo(() => (columns === null ? null : cellColumnsOf(columns)), [columns]);
  const widths = view.widths ?? NO_WIDTHS;
  // The columns as the heads change them (D-440): the same object while the view says the same.
  const headColumns = useMemo(
    (): ListColumnsState => ({
      hidden: [...hidden].toSorted(),
      order: columnOrder(view.order),
      widths,
    }),
    [hidden, view.order, widths],
  );
  // A person's column narrowed to 64 px or less shows faces alone (spec §3.2): known from the view's widths, not measured.
  const facesOnly = useMemo(
    (): ReadonlySet<string> =>
      new Set(PERSON_COLUMNS.filter((column) => widthOf(widths, column) <= FACES_ONLY_WIDTH)),
    [widths],
  );
  // How many label chips a row's Labels cell draws before "+n": known from the column's width, as the faces are.
  const labelsFit = labelChipsFit(widthOf(widths, LABELS_COLUMN));
  // The List's frame, as wide as it is drawn: the columns are pinned and capped against it (`columnTemplate`).
  const [frame, setFrame] = useState(0);
  // The "+" that adds a field is a track after the last column, for who may add one (D-457); the columns are counted with it.
  const addsField = useFieldManagement()?.canManage === true;
  // The tracks the grid draws: the columns, and the "+" after them; a field's width is its own, by its kind and name.
  const tracks = useMemo(
    () => (columns === null ? null : addsField ? [...columns, ADD_FIELD] : columns),
    [columns, addsField],
  );
  const ownWidths = useMemo(
    (): OwnWidths =>
      new Map([
        ...[...fieldColumns].map(([key, { field }]) => [key, fieldColumnWidth(field)] as const),
        [ADD_FIELD, ADD_FIELD_TRACK],
      ]),
    [fieldColumns],
  );
  const layout = useMemo(
    () => (tracks === null ? null : columnTemplate(tracks, widths, frame, ownWidths)),
    [tracks, widths, frame, ownWidths],
  );
  // The workspace's days, for Last edited: read here once, not in every drawn row.
  const { dayOf } = useWorkspaceDays();
  // The tree after a change is the last one with the changed items swapped in, where nothing moved (`updateTree`): a status
  // change at 5 000 items sorts nothing again. Kept beside the items it was built from, for the next change to compare with.
  const built = useRef<{
    readonly items: readonly SnapshotItem[];
    readonly sort: typeof view.sort;
    readonly context: SortContext;
    readonly tree: ItemTree;
  } | null>(null);
  const tree = useMemo(() => {
    const was = built.current;
    const next =
      was !== null && was.sort === view.sort && was.context === sortContext
        ? updateTree(
            was,
            work.items,
            view.sort,
            sortContext,
            rowChangesBetween(was.items, work.items),
          )
        : buildTree(work.items, view.sort, sortContext);
    built.current = { items: work.items, sort: view.sort, context: sortContext, tree: next };
    // Under manual order the stages are where people put them (design §6.28); under any other sort, in the plan's order.
    return view.sort.length === 0
      ? next
      : inPlanOrder(next, (item) => isContainer(work.project, item));
  }, [work.items, view.sort, sortContext, work.project]);
  // A stage's numbers count every item of the project, so a search or a filter never makes a stage read as one with nothing
  // done (G0 minor 3); with nothing filtered the tree holds them all and is counted as it is drawn.
  const filteredProgress = useMemo(
    () =>
      work.allItems === undefined || work.items === work.allItems
        ? null
        : stageProgress(work.project, work.allItems),
    [work.items, work.allItems, work.project],
  );
  const stored = useExpanded(work.project.id, () =>
    work.items.length > OPEN_AT_FIRST_UP_TO
      ? []
      : tree.roots.filter((root) => tree.children.has(root.id)).map((root) => root.id),
  );
  // While a search or a filter narrows the List, what it found is shown inside folded branches too; hiding the finished alone
  // keeps the person's folds.
  const { expanded, toggle } = useRevealed(
    stored,
    tree,
    work.finding === true && work.allItems !== undefined && work.items !== work.allItems,
  );
  // The groups folded on this device, per person, project and grouping (D-445); the plan's are its heading of loose items.
  const { folded, fold } = useFolds(user.id, work.project.id, view.grouping ?? 'plan');
  // What a group's heading is titled with, in the screen's language: made once a language.
  const groupWords = useMemo(
    (): GroupWords => ({
      nobody: t('projects.items.nobody'),
      noStage: noContainerWords(t, locale, stageType(work.project)),
      noPriority: t('projects.priority.none'),
      noDue: t('projects.list.due.none'),
      noLabel: t('projects.work.group.noLabel'),
      empty: t('projects.fields.value.none'),
      yes: t('projects.fields.value.yes'),
      no: t('projects.fields.value.no'),
      former: t('projects.picker.former'),
      priority: {
        urgent: t('projects.priority.urgent'),
        high: t('projects.priority.high'),
        medium: t('projects.priority.medium'),
        low: t('projects.priority.low'),
      },
      due: {
        overdue: t('projects.list.due.overdue'),
        today: t('projects.list.due.today'),
        this_week: t('projects.list.due.thisWeek'),
        next_week: t('projects.list.due.nextWeek'),
        later: t('projects.list.due.later'),
        earlier: t('projects.list.due.earlier'),
      },
    }),
    [t, locale, work.project],
  );
  // A grouped List's groups before any is folded: grouped and sorted again only when the items, the grouping or the sort
  // change, so a fold at 5 000 items draws the lines again from them and sorts nothing (D-445).
  const groups = useMemo(
    () =>
      view.grouping === null
        ? null
        : groupsOf(
            {
              project: work.project,
              items: work.items,
              members: work.members,
              today: work.today,
              labels: work.labels,
              fields: work.fields,
            },
            view.grouping,
            view.sort,
            tree,
            sortContext,
            groupWords,
            user.id,
          ),
    [
      view.grouping,
      view.sort,
      work.project,
      work.items,
      work.members,
      work.today,
      work.labels,
      work.fields,
      tree,
      sortContext,
      groupWords,
      user.id,
    ],
  );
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
  // The rows, drawn again only from what they are drawn from: an item opened in the panel leaves them as they were, a change of
  // a few items that moves nothing swaps those rows in (`patchedLines`), and a note puts its line in under its row alone
  // (`notedLines`, D-458) — 5 000 rows are not walked again for one status or one conflict (D-369).
  const drawn = useRef<Drawn | null>(null);
  const { lines: treeLines, index: treeIndex } = useMemo(() => {
    const shape = [
      view.grouping,
      view.sort,
      work.project,
      work.members,
      work.rights,
      work.today,
      actions.addContainer === undefined,
      sortContext,
      t,
      user.id,
      folded,
      groups,
    ];
    const was = drawn.current;
    const sameShape =
      was !== null &&
      was.expanded === expanded &&
      was.shape.length === shape.length &&
      was.shape.every((each, at) => each === shape[at]);
    if (sameShape && was.tree === tree && was.notes === work.notes) return was;
    const patched = !sameShape
      ? null
      : was.tree === tree
        ? was.lines
        : patchedLines(was, tree, work.items, work, view, rowChangesBetween(was.items, work.items));
    if (patched !== null && was !== null) {
      const noted = notedLines(patched, was.index, was.notes, work.notes);
      drawn.current = { tree, items: work.items, expanded, shape, notes: work.notes, ...noted };
      return drawn.current;
    }
    const next =
      groups === null
        ? linesOf(
            work,
            {
              grouping: view.grouping,
              sort: view.sort,
              addStage: actions.addContainer !== undefined,
            },
            tree,
            expanded,
            sortContext,
            groupWords,
            work.rights.edit,
            user.id,
            folded,
          )
        : groupedLines(groups, folded, work);
    const index = new Map(
      next.flatMap((line, at) =>
        line.kind === 'item' || line.kind === 'stage' ? [[line.item.id, at] as const] : [],
      ),
    );
    drawn.current = {
      tree,
      items: work.items,
      expanded,
      shape,
      notes: work.notes,
      lines: next,
      index,
    };
    return drawn.current;
  }, [work, view, actions, tree, expanded, sortContext, t, user.id, folded, groups, groupWords]);
  // The items a row's quick add opened an add line under (owner, after v0.10.0), each drawn after its branch. `from` is the row
  // whose quick add opened it, where Escape gives the focus back. A line closes itself (D-383): opening another never takes
  // away one whose title is still on its way, so a refused title always has its line to come back to.
  const [addingUnder, setAddingUnder] = useState<
    readonly { readonly parentId: string; readonly from: string }[]
  >([]);
  const { lines, index: lineIndex } = useMemo(
    () =>
      addingUnder.reduce<{
        readonly lines: readonly Line[];
        readonly index: ReadonlyMap<string, number>;
      }>((drawnSoFar, under) => withAddUnder(drawnSoFar.lines, drawnSoFar.index, under.parentId), {
        lines: treeLines,
        index: treeIndex,
      }),
    [treeLines, treeIndex, addingUnder],
  );
  // A new grouping is said politely with how many groups it makes (spec §11), from the Group menu and a column's menu alike. Said
  // on the next frame: a line said while the grouping is drawn would draw the whole screen twice before it is seen (D-445).
  // Read when it is said, not counted on every render.
  const grouped = useRef({ groups, lines: treeLines, say: actions.say, t, fields: work.fields });
  grouped.current = { groups, lines: treeLines, say: actions.say, t, fields: work.fields };
  const groupedAs = useRef(view.grouping);
  useEffect(() => {
    if (groupedAs.current === view.grouping) return;
    groupedAs.current = view.grouping;
    const grouping = view.grouping;
    const frame = requestAnimationFrame(() => {
      const { groups: made, lines: drawn, say, t: words, fields } = grouped.current;
      const count =
        made?.length ??
        drawn.filter((line) => line.kind === 'stage' || line.kind === 'group').length;
      const name =
        grouping === null
          ? words('projects.toolbar.groupStage')
          : isFieldRef(grouping)
            ? (fieldOfRef(fields, grouping)?.name ?? words('projects.work.field.fields'))
            : words(`projects.work.group.${grouping}`);
      say?.(words('projects.list.grouped', { grouping: name, count }));
    });
    return (): void => {
      cancelAnimationFrame(frame);
    };
  }, [view.grouping]);
  // Whether a phone's List holds a row that opens: only then do its rows keep a chevron's room, so a flat List's cards start
  // on one edge (D-458). Not read at a desk, whose rows always keep it.
  const nested = useMemo(
    () => phone && treeLines.some((line) => line.kind === 'item' && line.hasChildren),
    [phone, treeLines],
  );
  // The List's first line, by key: its heading sits closer to the head row (a string, so the window's heights are not reworked on
  // every change of the lines).
  const firstKey = lines[0] === undefined ? null : keyOfLine(lines[0]);
  // The heights are the tokens', read once: the window's arithmetic needs them in pixels (design §3, sizes row/stage/refusal).
  const sizes = useMemo(
    () => ({
      row: tokenPixels('--size-row-comfortable'),
      medium: tokenPixels('--size-row-medium'),
      // The head row of column heads (`h-9`), sticky over the rows inside the scroller.
      head: tokenPixels('--space-9'),
      compact: tokenPixels('--size-row-compact'),
      // Two lines of title at most, then its date and face (G0c UX-H2): a longer title is cut, never drawn over the next row.
      phoneRow: tokenPixels('--size-row-phone'),
      // At a desk every heading is a white row 48 tall at every density, a step over the standard row (D-445, D-458).
      heading: tokenPixels('--size-row-comfortable'),
      // On a phone a heading's progress and date wrap under its pill (G0c UX-H2): a windowed List gives it that line.
      stagePhone: tokenPixels('--size-stage-head-phone'),
      groupPhone:
        tokenPixels('--size-stage-head') -
        tokenPixels('--size-control') +
        tokenPixels('--size-group-pill') -
        tokenPixels('--space-1'),
      // The chosen rows' bar over the List's foot.
      bulkBar: barRoomPixels(),
      refusal: tokenPixels('--size-refusal'),
      // A note line at a desk with one line of words (D-458, `cell-conflict.tsx`): its 28 buttons, the card's 8 above and
      // below them inside its two hairlines, the line's 8 under the card and its own hairline. As drawn, so its first
      // measure sets nothing and the List is drawn once.
      deskNote:
        3 * tokenPixels('--stroke-hairline') +
        3 * tokenPixels('--space-2') +
        tokenPixels('--size-small'),
      // One more line of the refusal's note (`text-note`): its second sentence wraps once at a phone's width.
      phoneRefusalMore: textLinePixels('note'),
      // A blocked finish's line on a phone: its words wrap three more times, and its actions take a 44 row of their own.
      phoneBlockedMore:
        3 * textLinePixels('note') + tokenPixels('--size-touch') + tokenPixels('--space-2'),
    }),
    [],
  );
  // A row's height is the view's density's: 32, 40 or 48 (spec §3.3); a phone's is its own at every density.
  const deskRow = { compact: sizes.compact, comfortable: sizes.medium, spacious: sizes.row }[
    density
  ];
  const rowHeight = phone ? sizes.phoneRow : deskRow;
  // The stages whose add line is open, and how tall the reason under each open line is, by its key (G0a B2); a note line's
  // height as drawn, by its key, too (D-458).
  const [addingTo, setAddingTo] = useState<ReadonlySet<string>>(new Set());
  const [addReason, setAddReason] = useState<ReadonlyMap<string, number>>(new Map());
  // A note line's height until it is measured; on a phone its words and buttons wrap, so a refusal's (D-458).
  const noteGuess = phone ? sizes.refusal : sizes.deskNote;
  const noteGuessNow = useRef(noteGuess);
  noteGuessNow.current = noteGuess;
  // One stable callback per line, so a line's reason is measured again only when it changes. A height the window already
  // places the line by (the one last said, else the guess) sets nothing: even an update that ends in the same state has React
  // draw the whole List again before the frame to find so, which a note line's first measure did (D-458).
  const saidCallbacks = useRef(new Map<string, (height: number) => void>());
  const saidHeights = useRef(new Map<string, number>());
  const saidFor = useCallback((key: string): ((height: number) => void) => {
    const known = saidCallbacks.current.get(key);
    if (known !== undefined) return known;
    const made = (height: number): void => {
      const placedBy =
        saidHeights.current.get(key) ?? (isNoteLineKey(key) ? noteGuessNow.current : 0);
      if (placedBy === height) return;
      if (height === 0) saidHeights.current.delete(key);
      else saidHeights.current.set(key, height);
      setAddReason((was) => {
        const next = new Map(was);
        if (height === 0) next.delete(key);
        else next.set(key, height);
        return next;
      });
    };
    saidCallbacks.current.set(key, made);
    return made;
  }, []);
  // A note line reports no height as it goes (a row scrolled out of the window goes too, and keeps its height): its height and
  // its callback are let go with its note instead (D-458).
  useEffect(() => {
    const gone = goneNoteKeys(saidCallbacks.current.keys(), work.notes);
    if (gone.length === 0) return;
    for (const key of gone) {
      saidCallbacks.current.delete(key);
      saidHeights.current.delete(key);
    }
    setAddReason((was) => {
      const next = new Map(was);
      for (const key of gone) next.delete(key);
      return next.size === was.size ? was : next;
    });
  }, [work.notes]);
  const openStageLine = (stageId: string): void => {
    setAddingTo((was) => (was.has(stageId) ? was : new Set(was).add(stageId)));
  };
  const closeStageLine = (stageId: string): void => {
    setAddingTo((was) => {
      if (!was.has(stageId)) return was;
      const next = new Set(was);
      next.delete(stageId);
      return next;
    });
  };
  const heightOf = useCallback(
    (drawn: Line): number => {
      // A carried row's place is as tall as the row it stands for.
      const line = drawn.kind === 'place' ? drawn.line : drawn;
      if (line.kind === 'stage') return phone ? sizes.stagePhone : sizes.heading;
      if (line.kind === 'group') return phone ? sizes.groupPhone : sizes.heading;
      // A refusal is two lines; on a phone its second wraps once more.
      if (line.kind === 'refusal')
        return phone
          ? sizes.refusal +
              (line.blocked === undefined ? sizes.phoneRefusalMore : sizes.phoneBlockedMore)
          : sizes.refusal;
      // A note's words wrap as the window narrows: it is as tall as it was drawn, its guess until it is (D-458).
      if (line.kind === 'note') return addReason.get(line.key) ?? noteGuess;
      if (line.kind === 'add' || line.kind === 'add-stage')
        return deskRow + (line.kind === 'add' ? (addReason.get(line.key) ?? 0) : 0);
      return rowHeight;
    },
    [rowHeight, deskRow, phone, sizes, noteGuess, addingTo, addReason],
  );

  // Selection: the chosen items, by id, kept only while they are still shown.
  const {
    chosen,
    choose,
    extend,
    chooseOnly,
    clear: clearChosen,
  } = useRowChoice(() => shownItemIds());
  // Read through the tree's map of the shown items, so a change of one item does not set apart five thousand ids again.
  const selected = useMemo(
    () => new Set([...chosen].filter((id) => tree.byId.has(id))),
    [chosen, tree],
  );
  // On a phone a held row is chosen, and while any is, a tap chooses another (D-415): the column of boxes costs a title's
  // room there (D-383), so it is drawn only while rows are chosen (`data-choosing`, `tree-row.tsx`).
  const choosing = selected.size > 0 && work.rights.edit;
  // The List holds one hold for all its rows, so a row whose item left under the finger (moved or removed by someone else) is
  // not chosen half a second later: the tree is asked when the half second ends.
  const hold = useRowHold(phone && work.rights.edit, (id) => {
    if (tree.byId.has(id)) choose(id);
  });
  /** An item as the tree holds it now: a row's line may be older than a change of it that moved nothing. */
  const rowNow = (item: SnapshotItem): SnapshotItem => tree.byId.get(item.id) ?? item;
  /**
   * Alt+↑ / Alt+↓ on a focused row (Option on macOS): its place among its siblings (design §6.28), the row keeping the focus.
   * Taken here, by the row, and kept from the page: the same chord elsewhere is chat's next unread conversation.
   */
  const reorderByKey = (
    event: React.KeyboardEvent,
    item: SnapshotItem,
    governs: boolean,
  ): boolean => {
    const step = reorderKeyFrom(pressOf(event), 'row');
    if (step === null) return false;
    event.preventDefault();
    event.stopPropagation();
    if (work.rights.edit && governs && work.noProject === undefined) {
      // Sorted, grouped or narrowed, the step would change an order nobody sees: nothing is sent, and the reason is said.
      const refusal = stepRefusal(order);
      if (refusal !== null) {
        // One toast however long the chord is held: each repeat replaces it.
        show({ message: t(refusal), tag: 'step-refused' });
        return true;
      }
      // The two rows trade places by the List's FLIP, as a drag's do; at the edge nothing moves, and nothing is kept measured.
      measure();
      if (!stepItem(actions.change, work.allItems ?? work.items, item, step))
        pending.current = null;
    }
    return true;
  };
  /** The rows shown, by item: what Ctrl or ⌘ A and the head's box choose. */
  const shownItemIds = (): string[] =>
    lines.flatMap((line) => (line.kind === 'item' ? [line.item.id] : []));
  // Walked only while something is chosen: a status change at five thousand rows does not pay for the head's box.
  const allChosen = selected.size > 0 && shownItemIds().every((id) => selected.has(id));
  /** Every row shown chosen (Ctrl or ⌘ A on a row, the head's box). */
  const chooseAll = (): void => {
    chooseOnly(shownItemIds());
  };
  /** The chosen row the focus was last on: where Clear or Escape on the bar gives it back. */
  const lastFocused = useRef<string | null>(null);
  /** Shift+↑ / Shift+↓ on a row: the focus to the next row of an item that way, the range grown to it (`row-choice.ts`). */
  const extendByKey = (event: React.KeyboardEvent, itemId: string): boolean => {
    if (!event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return false;
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return false;
    const at = lineIndex.get(itemId);
    if (at === undefined) return false;
    const way = event.key === 'ArrowUp' ? -1 : 1;
    let to = at + way;
    while (lines[to] !== undefined && lines[to]?.kind !== 'item') to += way;
    const line = lines[to];
    event.preventDefault();
    event.stopPropagation();
    if (line?.kind !== 'item') return true;
    extend(itemId, line.item.id);
    handle.current?.focusRow(to);
    return true;
  };

  // A refusal is said in a toast as well as beside its row (design §6.34), once: the row may be far down the List, or folded.
  // A blocked finish standing when the view is drawn (it stays until dismissed) was said already: a switch of view does not
  // say it again. A same-field conflict's line under its drawn row says it alone (`role="alert"`, spec §7.4): a toast says
  // it, with Use mine, only where the row is not drawn (folded, filtered out, scrolled away), as nothing else would.
  const toldRefusals = useRef(
    new Set(
      [...work.notes].flatMap(([itemId, note]) => (note.blocked === undefined ? [] : [itemId])),
    ),
  );
  useEffect(() => {
    for (const [itemId, note] of work.notes) {
      if (!note.refused || toldRefusals.current.has(itemId)) continue;
      const { conflict } = note;
      toldRefusals.current.add(itemId);
      // A conflict on a drawn row is said by its line, and counts as told: scrolled away later, it is not said again.
      if (conflict !== undefined && inner.current.has(itemId)) continue;
      // Away from its row, a conflict's words name the item they are about.
      const about =
        conflict === undefined
          ? undefined
          : (work.allItems ?? work.items).find((each) => each.id === itemId);
      show({
        tone: 'error',
        message:
          about === undefined
            ? note.words
            : t('projects.list.conflict.ofItem', {
                key: itemKeyOf(work.project.key, about.number),
                words: note.words,
              }),
        ...(note.more === undefined ? {} : { detail: note.more }),
        ...(conflict === undefined
          ? refusalToastAction(t, note, itemId, actions)
          : { actionLabel: t('projects.panel.useMine'), onAction: conflict.useMine }),
      });
    }
    for (const itemId of toldRefusals.current)
      if (work.notes.get(itemId)?.refused !== true) toldRefusals.current.delete(itemId);
  }, [work.notes, work.items, work.allItems, work.project.key, show, t, actions]);

  // The rows' inner boxes, by item, for FLIP: measured before a change that moves them, played once the rows drawn change — a
  // render in between that draws the same rows (a focus, a toast) keeps them, as the item store's change is drawn a task later.
  // Boxes no change followed are let go, never played late.
  const inner = useRef(new Map<string, HTMLElement>());
  const pending = useRef<{
    readonly boxes: Boxes;
    readonly rows: readonly Line[];
    readonly at: number;
  } | null>(null);
  // The rows the window is given in this render, and those it was given in the last one committed.
  const rowsNow = useRef<readonly Line[]>([]);
  const rowsDrawn = useRef<readonly Line[]>([]);
  const measure = (): void => {
    pending.current = {
      boxes: captureBoxes(inner.current.values()),
      rows: rowsDrawn.current,
      at: performance.now(),
    };
  };
  /** A heading's, a refusal's or an add line's inner box, by its line's key: it moves with the rows as they part or settle. */
  const innerBox =
    (key: string) =>
    (element: HTMLElement | null): void => {
      if (element === null) inner.current.delete(key);
      else inner.current.set(key, element);
    };
  /** Measures the rows before a drag moves them; with the copy's box, the carried row settles from there, not from its place. */
  const measureFrom = (itemId: string, copy: DOMRect | null): void => {
    measure();
    const row = inner.current.get(itemId);
    const measured = pending.current;
    if (copy === null || row === undefined || measured === null) return;
    pending.current = { ...measured, boxes: new Map([...measured.boxes, [row, copy]]) };
  };
  useLayoutEffect(() => {
    const now = rowsNow.current;
    const first = pending.current;
    rowsDrawn.current = now;
    if (first === null || first.rows === now) return;
    pending.current = null;
    if (performance.now() - first.at > FLIP_KEPT_MS) return;
    const still = new Map([...first.boxes].filter(([element]) => element.isConnected));
    playFlip(still, layoutMotion(reduced));
  });
  const shownAs = `${view.grouping ?? ''}:${chainAddress(view.sort) ?? ''}`;
  const lastShownAs = useRef(shownAs);
  if (lastShownAs.current !== shownAs) {
    lastShownAs.current = shownAs;
    if (pending.current === null) measure();
  }

  const handle = useRef<WindowedRowsHandle>(null);
  const scrollWhenDrawn = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (scrollWhenDrawn.current === null) return;
    const at = lineIndex.get(scrollWhenDrawn.current);
    if (at !== undefined) {
      handle.current?.showRow(at);
      scrollWhenDrawn.current = null;
    }
  }, [lineIndex]);
  const indexOf = useRef<ReadonlyMap<string, number>>(lineIndex);
  indexOf.current = lineIndex;
  // The screen's handles to this view, set once it is drawn: focus a row as the panel closes, and unfold down to an item that
  // moved (G0c CO-P7).
  useLayoutEffect(() => {
    actions.focusItem.current = (itemId): void => {
      const at = indexOf.current.get(itemId);
      if (at !== undefined) handle.current?.focusRow(at);
    };
    if (actions.foldGroups !== undefined) {
      // Fold every group, or open every one (spec §4.4): the groups of a grouped List; the plan's stages and its loose items.
      actions.foldGroups.current = (shut): void => {
        measure();
        const count =
          groups?.length ??
          lines.filter((line) => line.kind === 'stage' || line.kind === 'group').length;
        if (groups !== null) {
          fold(
            groups.map((group) => group.line.fold),
            shut,
          );
        } else {
          for (const root of tree.roots)
            if (isContainer(work.project, root) && tree.children.has(root.id))
              toggle(root.id, !shut);
          fold([LOOSE_FOLD], shut);
        }
        actions.say?.(
          t(shut ? 'projects.list.groupsFolded' : 'projects.list.groupsOpened', { count }),
        );
      };
    }
    if (actions.stepItem !== undefined) {
      // J and K in the panel: the next or the previous row drawn, a stage's heading among them.
      actions.stepItem.current = (itemId, by): string | null => {
        const at = indexOf.current.get(itemId);
        if (at === undefined) return null;
        for (let next = at + by; next >= 0 && next < lines.length; next += by) {
          const line = lines[next];
          if (line?.kind === 'item' || line?.kind === 'stage') return line.item.id;
        }
        return null;
      };
    }
    if (actions.showItem !== undefined) {
      actions.showItem.current = (itemId, parentId): void => {
        // Its branch opened from the parent it was made under: the item itself may not be drawn yet.
        const all = work.allItems ?? work.items;
        const closed: string[] = [];
        for (let at: string | null = parentId; at !== null;) {
          if (!expanded.has(at)) closed.push(at);
          const id: string = at;
          at = all.find((each) => each.id === id)?.parentId ?? null;
        }
        if (closed.length > 0) {
          measure();
          for (const id of closed) toggle(id, true);
        }
        // A folded branch gains its rows on the next render. Keep focus in the add line.
        const at = indexOf.current.get(itemId);
        if (at === undefined) scrollWhenDrawn.current = itemId;
        else handle.current?.showRow(at);
      };
    }
    if (actions.revealItem === undefined) return;
    // An item moved elsewhere is shown where it went: every branch above it opens.
    actions.revealItem.current = (itemId): void => {
      const all = work.allItems ?? work.items;
      let parentId = all.find((each) => each.id === itemId)?.parentId ?? null;
      const closed: string[] = [];
      while (parentId !== null) {
        if (!expanded.has(parentId)) closed.push(parentId);
        const id: string = parentId;
        parentId = all.find((each) => each.id === id)?.parentId ?? null;
      }
      if (closed.length === 0) return;
      measure();
      for (const id of closed) toggle(id, true);
    };
  });

  const open = (line: Line & { kind: 'item' | 'stage' }, to: boolean): void => {
    if (!line.hasChildren || line.expanded === to) return;
    measure();
    toggle(line.item.id, to);
  };
  /** A group folded or opened (D-445): kept on this device, its rows moving as a branch's do, and said politely. */
  const groupLatest = useRef({ fold, measure, say: actions.say, t });
  groupLatest.current = { fold, measure, say: actions.say, t };
  const toggleGroup = useCallback((line: GroupLine, to: boolean): void => {
    if (line.expanded === to) return;
    const latest = groupLatest.current;
    latest.measure();
    latest.fold([line.fold], !to);
    latest.say?.(
      latest.t(to ? 'projects.list.groupOpened' : 'projects.list.groupFolded', {
        title: line.title,
      }),
    );
  }, []);
  // A press on a heading's chevron or pill leaves the focus where it was (`group-head.tsx`), which may be a row the fold takes
  // away: the heading takes it, as a press on the rest of its row gives it.
  const foldFromHeading = useCallback(
    (line: GroupLine, to: boolean): void => {
      toggleGroup(line, to);
      const at = rowsNow.current.findIndex(
        (drawn) => drawn.kind === 'group' && drawn.fold === line.fold,
      );
      if (at >= 0) handle.current?.focusRow(at);
    },
    [toggleGroup],
  );
  const doneStatus = work.project.statuses.find((status) => status.category === 'done');
  // A stage reopened starts again at the first open status, as a new item does.
  const reopenStatus = work.project.statuses.find((status) => status.category === 'open');
  const [closing, setClosing] = useState<{
    readonly stage: SnapshotItem;
    readonly open: number;
  } | null>(null);
  // A project's second way of being done (its "Not needed"), the last of its done statuses after the first: what the rest of
  // a stage can be marked with before it closes (G0c). The same rule the refusal's words follow (`refusalOf`).
  const doneStatuses = work.project.statuses.filter((status) => status.category === 'done');
  const restStatus = doneStatuses.length > 1 ? doneStatuses.at(-1) : undefined;
  /**
   * A stage closed or reopened (G0 M1): shown at once, said with its Undo once the server takes it — the gate is the lead's or
   * an admin's, so a refusal is said under the heading instead, and nothing claims it changed.
   */
  const setStage = (stage: SnapshotItem, to: 'done' | 'open'): void => {
    const status = to === 'done' ? doneStatus : reopenStatus;
    const back = to === 'done' ? reopenStatus : doneStatus;
    if (status === undefined) return;
    actions.change(stage, { statusId: status.id, state: to }, { status: status.id }, (end) => {
      if (end !== 'accepted') return;
      show({
        glyph: to === 'done' ? 'check' : 'refresh',
        message: t(to === 'done' ? 'projects.list.stageClosed' : 'projects.list.stageReopened', {
          stage: stage.title,
        }),
        ...(back === undefined
          ? {}
          : {
              actionLabel: t('projects.board.undo'),
              onAction: (): void => {
                const now = (latest.current.work.allItems ?? latest.current.work.items).find(
                  (each) => each.id === stage.id,
                );
                actions.change(
                  now ?? { ...stage, statusId: status.id, state: to },
                  { statusId: back.id, state: back.category },
                  { status: back.id },
                );
              },
            }),
      });
    });
  };
  const reopen = (stage: SnapshotItem): void => {
    setStage(stage, 'open');
  };
  /** The stage after this one in the plan's order that is still open: where its open items can go. */
  const nextStageOf = (stage: SnapshotItem): SnapshotItem | undefined => {
    const stages = tree.roots.filter((root) => isContainer(work.project, root));
    return stages.slice(stages.indexOf(stage) + 1).find((each) => each.state === 'open');
  };
  /** A change, as a promise of whether the server took it. */
  const changed = (
    item: SnapshotItem,
    shown: Parameters<ItemChange>[1],
    request: Parameters<ItemChange>[2],
  ): Promise<boolean> =>
    new Promise((resolve) => {
      actions.change(item, shown, request, (end) => {
        resolve(end === 'accepted');
      });
    });
  /** Every open item under the stage, at any depth, in the project as it is now (a filter hides none of them). */
  const openUnderStage = (stage: SnapshotItem): SnapshotItem[] => {
    const all = work.allItems ?? work.items;
    const under = new Set([stage.id]);
    const found: SnapshotItem[] = [];
    // Parents come before their children in no order the snapshot promises: walked until nothing more is found.
    for (let grew = true; grew;) {
      grew = false;
      for (const item of all) {
        if (item.parentId === null || under.has(item.id) || !under.has(item.parentId)) continue;
        under.add(item.id);
        grew = true;
        if (item.state === 'open') found.push(item);
      }
    }
    return found;
  };
  /**
   * Changes sent ten at a time, a batch a second at most: the server takes ten writes a second from a person after a burst
   * (`WRITE_BUDGET`), and a stage of fifty open items sent at once was refused past the burst, half marked. Whether every one
   * was taken; the first batch with a refusal stops it.
   */
  const pacedChanges = async (
    items: readonly SnapshotItem[],
    send: (item: SnapshotItem) => Promise<boolean>,
  ): Promise<boolean> => {
    for (let at = 0; at < items.length; at += WRITES_PER_BATCH) {
      // The next batch's turn, counted from this one's start.
      const turn = new Promise((resolve) => window.setTimeout(resolve, BATCH_EVERY_MS));
      const taken = await Promise.all(items.slice(at, at + WRITES_PER_BATCH).map(send));
      if (taken.includes(false)) return false;
      if (at + WRITES_PER_BATCH < items.length) await turn;
    }
    return true;
  };
  /**
   * The rest marked with the project's second done status, deepest first (a task cannot be done while a sub-task under it is
   * open), each level once the one below it is taken; then the stage closes. A refusal stops it, said beside its row.
   */
  const markRestAndClose = async (stage: SnapshotItem): Promise<void> => {
    if (restStatus === undefined) return;
    const open = openUnderStage(stage);
    const depths = [...new Set(open.map((item) => item.depth))].toSorted((a, b) => b - a);
    for (const depth of depths) {
      const taken = await pacedChanges(
        open.filter((item) => item.depth === depth),
        (item) =>
          changed(item, { statusId: restStatus.id, state: 'done' }, { status: restStatus.id }),
      );
      if (!taken) return;
    }
    setStage(stage, 'done');
  };
  /** Its open items one level under it moved to the next stage, with what is under them; then the stage closes. */
  const moveRestAndClose = async (stage: SnapshotItem, next: SnapshotItem): Promise<void> => {
    const open = openUnderStage(stage).filter((item) => item.parentId === stage.id);
    const taken = await pacedChanges(open, (item) =>
      changed(item, { parentId: next.id }, { parentId: next.id }),
    );
    if (!taken) return;
    setStage(stage, 'done');
  };
  /** The stage opened down to every open item in it, the first of them in view. */
  const showOpen = (stage: SnapshotItem): void => {
    const open = openUnderStage(stage);
    measure();
    for (const id of new Set([stage.id, ...open.map((item) => item.parentId ?? stage.id)]))
      toggle(id, true);
    const first = open[0];
    if (first !== undefined) {
      window.requestAnimationFrame(() => {
        actions.focusItem.current?.(first.id);
      });
    }
  };
  const container = stageType(work.project);
  const addStageLabel = container === undefined ? '' : addContainerWords(t, locale, container);
  // An epic's or a milestone's heading says Close epic, not Close stage (G0c PM-10); null for the shipped stage's own words.
  const containerNoun =
    container === undefined || container.glyph === 'stage'
      ? null
      : locale.startsWith('en')
        ? container.name.toLocaleLowerCase('en')
        : container.name;

  // The rows' shared context: its functions read the latest closures through a ref, so the context only changes with the data
  // every row draws alike — the project's shape, the people, the day, the rights. What one row shows of its own (its note, its
  // move back, its children) is given to that row, so a change of one item draws that row again and not the window's every row.
  const moveUnder = useMoveUnder(work, actions, screenParentChange(actions));
  const moveStatus = useStatusMove(work, actions, actions.change, (itemId) =>
    inner.current.get(itemId),
  );
  /**
   * A row's quick add: an add line under the item, its branch opened to show where the new item lands; at the deepest level,
   * where nothing can go under it, the line goes under its parent, beside it. One line at a time: a stage's closes.
   */
  const addTarget = (item: SnapshotItem): SnapshotItem | undefined => {
    // One who may not add sees no quick add, and asking for one adds nothing (the server decides all the same).
    if (!work.rights.edit) return undefined;
    // No project's List has no project to make an item in from here; its own add line does that.
    if (work.noProject !== undefined) return undefined;
    const now = tree.byId.get(item.id) ?? item;
    const parent =
      now.depth < WORK_ITEM_DEPTH_MAX
        ? now
        : now.parentId === null
          ? undefined
          : tree.byId.get(now.parentId);
    // A closed stage takes nothing new until it is reopened (G0 M1), nor anything under it.
    for (
      let at = parent;
      at !== undefined;
      at = at.parentId === null ? undefined : tree.byId.get(at.parentId)
    ) {
      if (isContainer(work.project, at) && at.state === 'done') return undefined;
    }
    return parent;
  };
  const addUnder = (item: SnapshotItem): void => {
    const parent = addTarget(item);
    if (parent === undefined) return;
    if (!expanded.has(parent.id)) {
      measure();
      toggle(parent.id, true);
    }
    setAddingUnder((was) => [
      ...was.filter((under) => under.parentId !== parent.id),
      { parentId: parent.id, from: item.id },
    ]);
  };
  // The cell edited in place (D-448): one at a time, by its item and column; its row draws the editor.
  const [editing, setEditing] = useState<{
    readonly itemId: string;
    readonly column: EditableColumn;
  } | null>(null);
  const editable = useMemo(
    () => editableColumnsOf(columns, work.rights.edit),
    [columns, work.rights.edit],
  );
  // An edit whose row or column left what is drawn (a filter, a hidden column, rights taken away) is over: its editor, taken
  // away with it, saved or said what it held; it does not come back with the row.
  const editGone =
    editing !== null && (!lineIndex.has(editing.itemId) || !editable.includes(editing.column));
  useEffect(() => {
    if (editGone) setEditing(null);
  }, [editGone]);
  /** Opens a cell's editor where this person edits that column in place. */
  const startEdit = (itemId: string, column: EditableColumn): void => {
    if (!editable.includes(column)) return;
    // A tick has no editor: its cell is ticked, or its tick taken off, where it is (D-457).
    if (toggleTick(itemId, column)) return;
    setEditing({ itemId, column });
  };
  /** Ticks a checkbox field's cell, or takes its tick off; false for a column that is no checkbox field. */
  const toggleTick = (itemId: string, column: string): boolean => {
    const own = fieldColumns.get(column);
    if (own?.field.kind !== 'checkbox' || !isFieldRef(column) || !editable.includes(column))
      return false;
    const item = itemNow(itemId);
    if (item === undefined) return true;
    const ticked = item.values?.[placeKey(own.place)] === true;
    saveCell(item, { column, value: !ticked }, item);
    return true;
  };
  /** The item as the project holds it now, for a toast's action that runs later. */
  const itemNow = (itemId: string): SnapshotItem | undefined =>
    (latest.current.work.allItems ?? latest.current.work.items).find((each) => each.id === itemId);
  const moveAssignee = useAssigneeMove(work, actions);
  // The List's own box: its rows, measured and dragged, and the tab stop a gone conflict hands the focus to.
  const listBox = useRef<HTMLDivElement>(null);
  // The same-field conflict whose note line asks as a dialog (spec §7.4, D-458): the person was on its cell when it came. One
  // at a time, the latest in place of an earlier one; its words and its Use mine are the item's note.
  const [asking, setAsking] = useState<{
    readonly itemId: string;
    readonly column: EditableColumn;
  } | null>(null);
  const askingNow = asking !== null && work.notes.get(asking.itemId)?.conflict !== undefined;
  // Its note answered (or the row changed again) or its row no longer drawn (deleted, filtered out): it asks no longer. With
  // the focus left on the page's body as its line went, the focus goes to the List's row with the tab stop.
  const askingGone = asking !== null && (!askingNow || !lineIndex.has(asking.itemId));
  useEffect(() => {
    if (!askingGone) return;
    setAsking(null);
    if (document.activeElement === document.body)
      listBox.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
  }, [askingGone]);
  /** Once the server takes a cell's save, the cell fades from the accent's soft fill (spec §7), where its row is drawn. */
  const fadeWhenTaken = useCallback(
    (itemId: string, column: EditableColumn) =>
      (end: ChangeEnd): void => {
        if (end === 'accepted')
          fadeSaved(inner.current.get(itemId)?.querySelector(`[${CELL_ATTRIBUTE}="${column}"]`));
      },
    [],
  );
  /** A conflict's note answered from its line: the focus goes back to its cell when it asked and was answered by a key. */
  const answerNote = (itemId: string, how: ConflictEnd, answer: () => void): void => {
    const asked = asking?.itemId === itemId ? asking : null;
    setAsking(null);
    if (asked !== null && how === 'key')
      afterEdit.current = { itemId, column: asked.column, then: 'focus' };
    else if (asked === null) afterEdit.current = { itemId, then: 'row' };
    answer();
  };
  /**
   * What the List says itself of a cell's save (D-448, spec §7): a same-field conflict on the note line under its row (D-458),
   * which asks as a dialog, taking the focus, where the person is still on the cell; else it is said there and takes nothing.
   * `shown` is what the save shows, the person's value.
   */
  const saidHere = (
    itemId: string,
    column: EditableColumn,
    shown: ShownFields,
    more: Pick<SaidByView, 'unsent' | 'reread'> = {},
  ): SaidByView => ({
    ...more,
    conflict: (asked): ConflictSaid => {
      const { work: now, t: words, locale: language } = latest.current;
      const said = conflictWords(
        words,
        language,
        now,
        column,
        asked.by,
        asked.current,
        withShown(asked.current, shown),
      );
      const cell = inner.current.get(itemId)?.querySelector(`[${CELL_ATTRIBUTE}="${column}"]`);
      // On the cell or its pill: one whose editor is open again is being typed in, and is not taken from.
      const onCell = cell !== undefined && cell !== null && isOnCell(cell, column);
      if (onCell) setAsking({ itemId, column });
      else setAsking((was) => (was?.itemId === itemId ? null : was));
      return { words: said };
    },
  });
  /**
   * Saves an edit, shown at once and sent guarded by the item as the editor saw it when it opened (`expectedUpdatedAt`, D-366,
   * #1980: a write that landed while the person typed or chose refuses it, and is theirs). An assignee goes as every assignment
   * does (`assignee-move.ts`; a status, as every move does, from its pill's menu: `status-moves.ts`); any other field
   * taken is said with its Undo, one that never reached the server puts the cell back and is said with Try again (spec §7), and
   * any other refusal is said beside the row. Another person's write of the same field is asked under the cell (spec §7.4).
   * `retry` is Try again's: the item is read first, so a save whose answer was lost and that was taken is said as saved, once
   * (spec §7.8); measured against the item the editor saw, as the snapshot read again since may hold the value already.
   */
  const saveCell = (
    item: SnapshotItem,
    save: CellSave,
    seen: SnapshotItem,
    retry = false,
  ): void => {
    const now = rowNow(item);
    if (save.column === 'assignee') {
      if (save.assigneeId === now.assigneeId) return;
      const name =
        save.assigneeId === null
          ? t('projects.items.nobody')
          : (work.members.find((member) => member.user.id === save.assigneeId)?.user.displayName ??
            t('projects.work.former'));
      moveAssignee(
        now,
        { assigneeId: save.assigneeId, name },
        fadeWhenTaken(now.id, 'assignee'),
        seen,
        saidHere(now.id, 'assignee', { assigneeId: save.assigneeId }),
      );
      return;
    }
    const against = retry ? seen : now;
    const field = isValueSave(save)
      ? valueSave(t, locale, against, save, work.fields, people)
      : fieldSave(t, locale, against, save, work.labels);
    if (field === null) return;
    const key = itemKeyOf(work.project.key, now.number);
    actions.change(
      now,
      field.shown,
      field.sent,
      (end, failure) => {
        if (end === 'accepted') {
          fadeWhenTaken(now.id, save.column)(end);
          show({
            glyph: 'check',
            message: field.said(key),
            actionLabel: t('projects.board.undo'),
            onAction: (): void => {
              const moved = itemNow(now.id);
              if (moved !== undefined) actions.change(moved, field.back, field.sentBack);
            },
          });
          return;
        }
        if (failureKey(codeOf(failure)) !== 'failure.network') return;
        show({
          tone: 'error',
          message: field.unsent(key),
          actionLabel: t('projects.action.retry'),
          onAction: (): void => {
            const again = itemNow(now.id);
            if (again !== undefined) latest.current.saveCell(again, save, seen, true);
          },
        });
      },
      saidHere(now.id, save.column, field.shown, { unsent: true, reread: retry }),
      seen,
    );
  };
  // Where an edit's end sends the focus, settled once the save is drawn: the item's row as it stands now. A row's refusal line
  // answered from its own buttons sends it to the row itself, the line it was on being gone.
  const afterEdit = useRef<
    | {
        readonly itemId: string;
        readonly column: EditableColumn;
        readonly then: 'focus' | 'show';
      }
    | { readonly itemId: string; readonly then: 'row' }
    | null
  >(null);
  useLayoutEffect(() => {
    const pending = afterEdit.current;
    if (pending === null) return;
    afterEdit.current = null;
    const at = lineIndex.get(pending.itemId);
    if (at === undefined) return;
    if (pending.then === 'row') handle.current?.focusRow(at);
    else if (pending.then === 'focus') handle.current?.focusCell(at, pending.column);
    else handle.current?.showRow(at);
  });
  /** A row's refusal line answered from one of its buttons: the focus goes to the item's row, never the page's body. */
  const answerLine =
    (itemId: string, answer: () => void): (() => void) =>
    (): void => {
      afterEdit.current = { itemId, then: 'row' };
      answer();
    };
  /**
   * An editor closed: by Enter or Escape the focus goes back to its cell; Tab and Shift+Tab save and open the next or the
   * previous cell this person edits, on the next or the previous item's row past the row's ends; leaving it moves nothing.
   */
  const endEdit = (item: SnapshotItem, column: EditableColumn, how: EditEnd): void => {
    setEditing((was) => (was?.itemId === item.id && was.column === column ? null : was));
    const at = lineIndex.get(item.id);
    if (how === 'away' || at === undefined) return;
    const step =
      how === 'tab' || how === 'shift-tab' ? tabStep(editable, column, how === 'shift-tab') : null;
    // The next cell is the one the person saw beside this one; where it lands is read after the save is drawn, by its item,
    // since a List sorted by the column edited moves the rows (D-448).
    const to =
      step === null
        ? null
        : step.row === 'same'
          ? at
          : itemLineFrom(lines, at, step.row === 'previous');
    const line = to === null ? undefined : lines[to];
    if (step === null || line?.kind !== 'item') {
      afterEdit.current = { itemId: item.id, column, then: 'focus' };
      return;
    }
    // A cell chosen from takes the focus, and Enter opens it there (spec §5): a menu is never opened by passing it.
    if (isChosenColumn(step.column)) {
      afterEdit.current = { itemId: line.item.id, column: step.column, then: 'focus' };
      return;
    }
    setEditing({ itemId: line.item.id, column: step.column });
    afterEdit.current = { itemId: line.item.id, column: step.column, then: 'show' };
  };
  /** An editor taken away with an edit the server would refuse (only a typed one may be): said, as nothing was saved. */
  const droppedCell = (item: SnapshotItem, column: EditableColumn): void => {
    const own = fieldColumns.get(column);
    if (own !== undefined) {
      show({
        tone: 'error',
        message: t('projects.fields.save.dropped', {
          key: itemKeyOf(work.project.key, item.number),
          field: own.field.name,
        }),
      });
      return;
    }
    if (column !== 'title' && column !== 'estimate') return;
    show({
      tone: 'error',
      message: t(
        column === 'title'
          ? 'projects.list.edit.titleDropped'
          : 'projects.list.edit.estimateDropped',
        { key: itemKeyOf(work.project.key, item.number) },
      ),
    });
  };
  const latest = useRef({
    choose,
    open,
    measure,
    copyLink,
    work,
    moveUnder,
    moveStatus,
    addUnder,
    addTarget,
    saveCell,
    endEdit,
    droppedCell,
    saidHere,
    t,
    locale,
  });
  latest.current = {
    choose,
    open,
    measure,
    copyLink,
    work,
    moveUnder,
    moveStatus,
    addUnder,
    addTarget,
    saveCell,
    endEdit,
    droppedCell,
    saidHere,
    t,
    locale,
  };
  // The List's side of a cell's editor: one object, so a row redraws only when its own edit changes (D-448).
  const cellEdit = useMemo(
    (): CellEdits => ({
      save: (item, save, seen): void => {
        latest.current.saveCell(item, save, seen);
      },
      end: (item, column, how): void => {
        latest.current.endEdit(item, column, how);
      },
      dropped: (item, column): void => {
        latest.current.droppedCell(item, column);
      },
    }),
    [],
  );
  const stageLatest = useRef({ open, reopen, measure, toggle, openStageLine });
  stageLatest.current = { open, reopen, measure, toggle, openStageLine };
  const stageActions = useMemo(
    (): StageActions => ({
      toggle: (line, to): void => {
        stageLatest.current.open(line, to);
      },
      reopen: (stage): void => {
        stageLatest.current.reopen(stage);
      },
      close: (stage, open): void => {
        setClosing({ stage, open });
      },
      add: (line): void => {
        // An empty stage has nothing to open, but its add line is drawn only while it is open.
        if (!line.expanded) {
          stageLatest.current.measure();
          stageLatest.current.toggle(line.item.id, true);
        }
        stageLatest.current.openStageLine(line.item.id);
      },
    }),
    [],
  );
  // What a row reads of the work, and nothing else, draws the rows again: its labels' names and tones among it (D-439).
  const rowWork = useMemo(
    (): ProjectWork => latest.current.work,
    [work.project, work.members, work.today, work.rights, work.labels, work.fields],
  );
  // The longest key's figures, from every item of the project (a filtered row's number counts), so a filter leaves the column as it was.
  const keyDigits = useMemo(
    () =>
      String(
        (work.allItems ?? work.items).reduce((highest, item) => Math.max(highest, item.number), 0),
      ).length,
    [work.allItems, work.items],
  );
  const rowContext = useMemo(
    (): RowContext => ({
      work: rowWork,
      actions,
      grouping: view.grouping,
      workspaceId: workspace.id,
      reduced,
      me: user.id,
      inner: inner,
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
        setDeleting(true);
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
      itemsNow: () => latest.current.work.allItems ?? latest.current.work.items,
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
      view.grouping,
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
      fadeWhenTaken,
      fieldColumns,
      people,
    ],
  );

  const [deleting, setDeleting] = useState(false);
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

  // A row dragged among its siblings (addendum A4): offered as the Sort menu says, one change and one Undo for a drop.
  // Measured on a resize alone, never on a scroll; the rows read the result from CSS, so none is drawn again for it (D-369).
  useLayoutEffect((): (() => void) | undefined => {
    const box = listBox.current;
    if (box === null || phone) return;
    const grid = box.querySelector('[role="treegrid"]');
    const measure = (): void => {
      setFrame(Math.round(box.clientWidth));
      // The room the grid's scrollbars take (none where they overlay): the right-edge cue stops short of them.
      if (grid instanceof HTMLElement) {
        box.style.setProperty('--list-bar-x', `${String(grid.offsetWidth - grid.clientWidth)}px`);
        box.style.setProperty('--list-bar-y', `${String(grid.offsetHeight - grid.clientHeight)}px`);
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    // A scrollbar coming or going changes the grid's content box, not its own.
    if (grid !== null) observer.observe(grid);
    return () => {
      observer.disconnect();
    };
  }, [phone]);
  const blockedEntryOf = (itemId: string): ReturnType<typeof work.blockedBy.get> =>
    work.blockedBy.get(itemId);
  const draggable = order === 'ready' && !phone;
  const drag = useListDrag({
    enabled: draggable,
    box: listBox,
    lines,
    heightOf,
    allItems: work.allItems ?? work.items,
    isContainer: (item) => isContainer(work.project, item),
    beforeShift: (copy) => {
      const carrying = drag.state?.itemId;
      if (carrying === undefined) measure();
      else measureFrom(carrying, copy);
    },
    onDrop: (item, after) => {
      const all = latest.current.work.allItems ?? latest.current.work.items;
      // Where it was, for its Undo: after the sibling it followed.
      const before = siblingBefore(all, item);
      const place = placeAfter(all, item.id, item.parentId, after);
      actions.change(item, place.rank === null ? {} : { rank: place.rank }, { after }, (end) => {
        if (end !== 'accepted') return;
        show({
          glyph: 'check',
          message: t('projects.list.reordered', { key: itemKeyOf(work.project.key, item.number) }),
          actionLabel: t('projects.board.undo'),
          onAction: (): void => {
            const now = latest.current.work.allItems ?? latest.current.work.items;
            const moved = now.find((each) => each.id === item.id);
            if (moved === undefined) return;
            const back = placeAfter(now, item.id, item.parentId, before);
            // The sibling it followed has left: there is no place to put it back to, and "first" would be a new move.
            if (back.after === undefined) return;
            measure();
            actions.change(moved, back.rank === null ? {} : { rank: back.rank }, {
              after: back.after,
            });
          },
        });
      });
      // With a key known the row is shown in its new place at once; without one the server places it and the rows go back.
      return place.rank === null ? 'asked' : 'at-once';
    },
  });
  // While a row is carried the List draws its place among the rows, its block taken out (`carriedLines`); once the List's own
  // lines change (a drop shown, a read of the items) they are drawn again, the rows measured first so they move from where
  // they were drawn, and a dropped row from its copy.
  const carrying = drag.state !== null && drag.state.lines === lines ? drag.state : null;
  const shown = useMemo(
    () => (carrying === null ? lines : carriedLines(lines, carrying.block, carrying.gap)),
    [lines, carrying],
  );
  // The heading each line sits under: ← from an item under a group goes to it, and the held heading is read from it.
  const headings = useMemo(() => headingsOf(shown), [shown]);
  const settled = useRef<ListDragState | null>(null);
  if (drag.state !== null && carrying === null && settled.current !== drag.state) {
    settled.current = drag.state;
    measureFrom(
      drag.state.itemId,
      drag.state.dropped ? (drag.lifted.current?.getBoundingClientRect() ?? null) : null,
    );
  }
  rowsNow.current = shown;
  // A row this person just made is tinted once, the tint fading over 1.2 s; under reduced motion it shows as long and goes at
  // once (addendum Q8). Items read on the first draw, made by others, or shown again as a search or a filter lets go, are not
  // new: they are counted among every item of the project, not the ones shown.
  const everyItem = work.allItems ?? work.items;
  const knownIds = useRef<{
    readonly from: readonly SnapshotItem[];
    readonly ids: ReadonlySet<string>;
  } | null>(null);
  useLayoutEffect(() => {
    const known = knownIds.current;
    if (known?.from === everyItem) return;
    // As many items as before (a status change, a move): none is new, and five thousand ids are not walked for it.
    if (known !== null && known.ids.size === everyItem.length) {
      knownIds.current = { ...known, from: everyItem };
      return;
    }
    knownIds.current = { from: everyItem, ids: new Set(everyItem.map((item) => item.id)) };
    if (known === null) return;
    const was = known.ids;
    for (const item of everyItem) {
      const row = inner.current.get(item.id);
      if (was.has(item.id) || item.createdBy !== user.id || typeof row?.animate !== 'function')
        continue;
      row.animate(reduced ? [{ opacity: 1 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0 }], {
        duration: NEW_ROW_TINT_MS,
        easing: 'ease-out',
        pseudoElement: '::after',
      });
    }
  });
  // The focus a carried row had comes back to it once the drag is over: its place was inert while it was carried.
  const lastDrag = useRef<ListDragState | null>(null);
  useLayoutEffect(() => {
    const was = lastDrag.current;
    lastDrag.current = drag.state;
    if (was === null || drag.state !== null || !was.focused) return;
    const at = indexOf.current.get(was.itemId);
    if (at !== undefined) handle.current?.focusRow(at);
  });
  // Under reduced motion the rows part at once, and the place arrives by the calm fade where it stands (`duration-calm`).
  const placeId = carrying?.itemId ?? null;
  const placeGap = carrying?.gap ?? null;
  useLayoutEffect(() => {
    if (!reduced || placeId === null) return;
    inner.current.get(placeId)?.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: parseDuration(
        getComputedStyle(document.documentElement).getPropertyValue('--duration-calm'),
      ),
      easing: 'ease-out',
    });
  }, [reduced, placeId, placeGap]);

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
            height: sizes.head,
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
    [columns, cellColumns, sizes.head, totals, fieldTotals],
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
    height: sizes.head,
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
                    if (allChosen) clearChosen();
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
          insetBottom={choosing && !phone ? sizes.bulkBar : 0}
          foot={foot}
          stuck={
            columns === null
              ? undefined
              : {
                  height: sizes.heading,
                  headOf: (index) => headingAt(headings, index),
                  render: heldHeading,
                }
          }
          rows={shown}
          rowHeight={rowHeight}
          heightOf={heightOf}
          flowWhenShort={phone}
          fit
          handle={handle}
          rowKey={keyOfLine}
          // An item's row has cells to walk at a desk; a heading, an add line and a carried row's place have none.
          cellsOf={(drawn) => (drawn.kind === 'item' ? cellColumns : null)}
          moveFrom={(key, at) => {
            const line = shown[at];
            // A group's heading folds on ←, opens on →, and → on an open one goes to its first item (spec §5, D-445).
            if (line?.kind === 'group') {
              if (key === 'ArrowRight') {
                if (!line.expanded) {
                  toggleGroup(line, true);
                  return at;
                }
                return shown[at + 1]?.kind === 'item' ? at + 1 : null;
              }
              if (key === 'ArrowLeft' && line.expanded) {
                toggleGroup(line, false);
                return at;
              }
              return null;
            }
            if (line?.kind !== 'item' && line?.kind !== 'stage') return null;
            // ← on an item at a group's top level, its own branch closed, goes up to the group's heading.
            const heading = headingAt(headings, at);
            if (
              key === 'ArrowLeft' &&
              line.kind === 'item' &&
              line.level === 1 &&
              !line.expanded &&
              heading !== null &&
              shown[heading]?.kind === 'group'
            )
              return heading;
            if (view.grouping !== null) return null;
            if (key === 'ArrowRight') {
              if (!line.hasChildren) return null;
              if (!line.expanded) {
                open(line, true);
                return at;
              }
              // An open item's → enters its cells (the grid's own, D-446, amending D-366); a stage's heading, one cell
              // across, and a phone's row, which has no cells, still go to the first line under it.
              return line.kind === 'item' && cellColumns !== null ? null : at + 1;
            }
            if (key === 'ArrowLeft') {
              if (line.expanded) {
                open(line, false);
                return at;
              }
              const parent =
                line.item.parentId === null ? undefined : indexOf.current.get(line.item.parentId);
              return parent ?? null;
            }
            return null;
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
              const asks = asked !== undefined && asking?.itemId === itemId && askingNow;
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
                          answerNote(itemId, how, () => {
                            actions.dismissNote(itemId);
                          });
                        }}
                        onUseMine={() => {
                          answerNote(itemId, 'key', asked.useMine);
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
                          addingUnder.find((under) => under.parentId === parentId)?.from ??
                          parentId;
                        setAddingUnder((was) => was.filter((under) => under.parentId !== parentId));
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
              const editing = addingTo.has(line.stage.id);
              return (
                <div
                  {...attributes}
                  role="row"
                  onKeyDown={(event) => {
                    if (event.target !== event.currentTarget || event.key !== 'Enter') return;
                    event.preventDefault();
                    openStageLine(line.stage.id);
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
                          closeStageLine(line.stage.id);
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
                          openStageLine(line.stage.id);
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
                    canClose={doneStatus !== undefined}
                    canReopen={reopenStatus !== undefined}
                    noun={containerNoun}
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
                  if (ownRowOf(event.target) === event.currentTarget) lastFocused.current = item.id;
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
                    clearChosen();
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
                  if (work.rights.edit && extendByKey(event, item.id)) return;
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
                    clearChosen();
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
            const back =
              lastFocused.current !== null && selected.has(lastFocused.current)
                ? lastFocused.current
                : shownItemIds()[0];
            clearChosen();
            if (back !== undefined) actions.focusItem.current?.(back);
          }}
          onDelete={() => {
            setDeleting(true);
          }}
        />
      )}
      {closing === null ? null : (
        <CloseStageDialog
          choice={{
            stage: closing.stage.title,
            open: closing.open,
            rest: restStatus?.name ?? null,
            next: nextStageOf(closing.stage)?.title ?? null,
          }}
          onCancel={() => {
            setClosing(null);
          }}
          onClose={() => {
            setClosing(null);
            setStage(closing.stage, 'done');
          }}
          onShow={() => {
            setClosing(null);
            showOpen(closing.stage);
          }}
          onMarkRest={() => {
            setClosing(null);
            void markRestAndClose(closing.stage);
          }}
          onMoveToNext={() => {
            const next = nextStageOf(closing.stage);
            setClosing(null);
            if (next !== undefined) void moveRestAndClose(closing.stage, next);
          }}
        />
      )}
      <BulkDeleteDialog
        work={work}
        chosen={selected}
        open={deleting}
        onOpenChange={setDeleting}
        onConfirm={() => {
          // Focus goes to the first row after the deleted ones that stays, else the last before them (G0 minor 9): never to the
          // page's start.
          const gone = (line: Line): boolean =>
            (line.kind === 'item' || line.kind === 'stage') &&
            (selected.has(line.item.id) ||
              (line.item.parentId !== null && selected.has(line.item.parentId)));
          const at = lines.findIndex(gone);
          const stays = (line: Line | undefined): line is Line & { kind: 'item' | 'stage' } =>
            line !== undefined && (line.kind === 'item' || line.kind === 'stage') && !gone(line);
          // None of them drawn any more (deleted by someone else while the question was open): there is no place here to
          // count from, and the place the question kept takes the focus (`useKeptPlace`).
          const next =
            at === -1
              ? undefined
              : (lines.slice(at + 1).find(stays) ?? lines.slice(0, at).findLast(stays));
          void deleteMany(selected).then(() => {
            clearChosen();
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
