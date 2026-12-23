/**
 * A project's Board (design §6.17, §6.25; D-366), as the approved design draws it (2026-11-30): a column per status in the
 * project's order, 240–320px wide, headed by the status's pill, its count, its late cards and its estimate, its cards by due date; a stage is the List's
 * grouping and has no card here. A card moves to another status by dragging it (it lifts under the pointer, straight and flat,
 * its place stays faint, a dashed place opens where it would land, it settles there on the spring), by its menu, or from the keyboard: the
 * arrows walk the cards, a number key moves the focused card to that status, Enter opens it. A refused move slides back
 * and says why. A column of thousands is drawn in windows. On a phone the columns are 280px and snap as they scroll.
 */
import {
  Fragment,
  memo,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  CreateWorkItemRequest,
  ProjectStatus,
  SavedViewDensity,
  SnapshotItem,
} from '@purlay/types';
import { itemKeyOf, itemOrder } from '@purlay/types';
import { useDescribeFailure } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { captureBoxes, layoutMotion, playFlip, type Boxes } from '../../../ui/flip';
import { movementClass } from '../../../ui/motion';
import { useReducedMotion } from '../../../ui/reduced-motion';
import { useWorkToast, requestDetail } from '../parts/work-toast';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { WINDOW_ALL_BELOW, WindowedRows, type WindowedRowsHandle } from '../../../ui/windowed-rows';
import { BoardCard, type CardFacts } from '../parts/board-card';
import { dueState, useDueWords } from '../parts/card-due';
import { DayPicker } from '../parts/day-picker';
import { PersonPicker } from '../parts/person-picker';
import { useAssignMe } from '../assign-me';
import { knownPeople } from '../projects-api';
import { useDueChange, useRename } from './card-changes';
import { DEFAULT_DENSITY } from './view-state';
import { accentHue, shownAccent, useCardOptions, type CardAccent } from '../parts/card-options';
import { DEFAULT_HIDDEN_SET } from '../parts/view-fields';
import { DOT_TEXT, pillLook, type Hue } from '../parts/pill';
import { StatusGlyph } from '../../../ui/status-glyph';
import { WorkIconButton, type IconPressArea } from '../parts/work-button';
import { WorkGlyph } from '../parts/work-glyph';
import { ITEM_MENU_TRIGGER, ItemMenu, useCopyItemLink } from '../parts/item-menu';
import {
  ContextAnchor,
  contextTrigger,
  useItemContextMenu,
  type ContextTarget,
} from '../parts/item-context-menu';
import { useKeptPlace } from '../parts/kept-place';
import { isMenuKey } from '../../../ui/menu';
import { WorkMenuChoice, WorkMenuLabel, WorkMenuSeparator } from '../parts/work-menu';
import {
  branchOf,
  currentStageOf,
  deleteRefusalWords,
  isContainer,
  linksOf,
} from '../project-work';
import { screenParentChange, useMoveUnder } from '../item-moves';
import { useStatusMove } from '../status-moves';
import { itemKeyFrom, pressOf } from '../keys';
import { useSingleKeys } from '../../shortcuts/single-keys-context';
import { removeFromSnapshot } from '../project-store';
import { revealFocused } from '../reveal';
import { useProjectsApi } from '../projects-api';
import { WorkConfirmDialog } from '../parts/work-dialog';
import { keys } from '../../../data/keys';
import { useSession } from '../../session/session';
import { useWorkspace } from '../../shell/workspace';
import { useQueryClient } from '@tanstack/react-query';
import { cssVar, lengthPx } from '@purlay/tokens';
import { useNewTitle, useCreateItem } from '../item-change';
import { FieldError } from '../parts/work-field';
import { listDrag, type ListDrag } from './manual-order';
import type { ProjectViewProps, ProjectWork, WorkActions } from './project-views';
import { RefusalActions, lookOf, refusalToastAction, useRowHeight } from './row-parts';
import { blockedProps } from '../blocking';
import { BlockedTip } from '../parts/blocked-chip';
import { useCollapsedColumns } from './collapsed-columns';
import { useEdgeScroll } from './use-edge-scroll';
import { useHeldDrag } from '../use-held-drag';
import {
  boardGroupingOf,
  boardLanes,
  columnsSayOf,
  laneIdOf,
  laneMakesCards,
  laneTakesCards,
  shownLanes,
  type BoardLane,
} from './board-lanes';
import { useFieldMove } from './field-move';
import { usePriorityMove } from './priority-move';
import { HiddenLanes, NoLanes } from './board-hidden-lanes';
import { useLanesChange } from './use-lanes-change';
import { useAssigneeMove } from './assignee-move';
import { columnSummary } from './column-summary';
import { wipCards, wipState } from './wip-meter';
import { useColumnChange, type ColumnChange } from './column-change';
import { COLUMN_DROP_RING, COLUMN_GROUND, COLUMN_HUE, COLUMN_WELL } from './column-hues';
import { ColumnCount, ColumnHead, ColumnMark, laneHue } from './board-column-head';
import { NarrowPortContext, usePhone } from '../../shell/narrow';
import { SHEET_HEIGHT } from '../parts/selection-bar';
import { BulkBar } from './bulk-bar';
import { BulkDeleteDialog, useBulkDelete } from './bulk-delete';
import { CardChooseBox, CarriedStack, useBoardChoice, useCarryMany } from './board-choice';
import { useBulkChange } from './bulk-changes';
import { ChosenMenu, chosenSubject, type ChosenSubject } from './chosen-menu';
import { useProjectViewActions } from '../palette-places';
import { useSortContext } from './sort-context';
import { cardFieldWords, cardValuesOf, type CardField } from './card-values';
import { fieldColumnOf } from '../fields/field-text';

/** Cards by due day, the undated last, then in the order they were made. */
const byDue = (a: SnapshotItem, b: SnapshotItem): number => {
  if (a.dueOn !== b.dueOn) {
    if (a.dueOn === null) return 1;
    if (b.dueOn === null) return -1;
    return a.dueOn < b.dueOn ? -1 : 1;
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
};

/**
 * A board icon that answers the pointer (UI-C): its glyph grows a step under it, on the hover's time, and holds still for who
 * asked for less motion. The press is the house one (`press-icon`, the button's own); the fill and the ring are untouched.
 * The 110% is a step of Tailwind's scale, not a length or a colour, which the token vocabulary does not hold yet: named here, in
 * one place, until the shared motion tokens take a hover scale (asked of UI-A).
 */
const livelyIconClasses =
  'motion-safe:[&_svg]:transition-transform motion-safe:[&_svg]:duration-hover motion-safe:[&_svg]:ease-standard motion-safe:hover:[&_svg]:scale-110';

/** How far the pointer must travel before a press becomes a drag: a click that wobbles stays a click. */
const DRAG_SLOP = 6;
/**
 * The lifted card: a little larger, raised on its lift shadow, and never turned, so it travels straight and flat under the pointer
 * (the owner, 2026-12-08; the approved design's 1.6° turn is gone).
 */
const LIFT = 'scale(1.02)';
/** The card's own place while it is carried: faint, so the column keeps its shape (as the List's row). */
const LEFT_BEHIND = cssVar('opacity-carried');
/** No cards, one array for every drawing that has none. */
const NO_CARDS: readonly SnapshotItem[] = [];
const NO_CARD_FIELDS: readonly CardField[] = [];

interface Drag {
  readonly itemId: string;
  readonly from: string;
  readonly dx: number;
  readonly dy: number;
  readonly width: number;
  readonly height: number;
  readonly x: number;
  readonly y: number;
  /** Where across the pointer was pressed. */
  readonly fromX: number;
  /** The status column under the pointer, and the place among its cards the card would take. */
  readonly over: string | null;
  readonly at: number;
  /** The chosen cards carried with it (D-416), it among them; none when it goes alone. */
  readonly carried: readonly SnapshotItem[] | null;
}

/** What a card says beyond its own fields: its key, what it is in, its sub-items, its assignee. */
const useFacts = (work: ProjectWork): ((item: SnapshotItem) => CardFacts) => {
  const { t } = useI18n();
  return useMemo(() => {
    const byId = new Map(work.items.map((item) => [item.id, item]));
    const children = new Map<string, SnapshotItem[]>();
    for (const item of work.items) {
      if (item.parentId === null) continue;
      const list = children.get(item.parentId) ?? [];
      list.push(item);
      children.set(item.parentId, list);
    }
    const keyOf = (item: SnapshotItem): string => itemKeyOf(work.project.key, item.number);
    return (item) => {
      const parent = item.parentId === null ? undefined : byId.get(item.parentId);
      const sub = parent !== undefined && !isContainer(work.project, parent);
      let stage: SnapshotItem | undefined = parent;
      while (stage !== undefined && !isContainer(work.project, stage)) {
        stage = stage.parentId === null ? undefined : byId.get(stage.parentId);
      }
      const kids = children.get(item.id) ?? [];
      const person =
        item.assigneeId === null
          ? undefined
          : work.members.find((member) => member.user.id === item.assigneeId)?.user;
      return {
        key: keyOf(item),
        within:
          parent === undefined
            ? null
            : sub
              ? t('projects.board.under', { key: keyOf(parent), title: parent.title })
              : (stage?.title ?? null),
        subItems:
          kids.length === 0
            ? null
            : { done: kids.filter((kid) => kid.state === 'done').length, total: kids.length },
        sub,
        assignee:
          person === undefined ? null : { name: person.displayName, username: person.username },
      };
    };
  }, [work.items, work.members, work.project, t]);
};

/**
 * A card's menu: the item's one menu (`item-menu.tsx`), then the statuses it can move to, each with its number key — how touch
 * moves a card, the Board's drag being the pointer's.
 */
const CardMenu = ({
  work,
  actions,
  item,
  facts,
  me,
  onMove,
  onMoveUnder,
  onDelete,
  onAssignMe,
  order,
  context,
}: {
  readonly work: ProjectWork;
  readonly actions: WorkActions;
  readonly item: SnapshotItem;
  readonly facts: CardFacts;
  readonly me: string;
  /** Opened from the card itself, at the pointer or under the card (D-417), rather than from its ⋯ button. */
  readonly context?: {
    readonly target: ContextTarget<ChosenSubject>;
    readonly onOpenChange: (open: boolean) => void;
    readonly onClosed: () => void;
  };
  /** Whether the cards stand in their manual order, which Move up and Move down change (`listDrag`). */
  readonly order: ListDrag;
  readonly onMove: (to: ProjectStatus) => void;
  readonly onMoveUnder: (parent: SnapshotItem | null) => void;
  readonly onDelete: () => void;
  /** The board's Assign to me, which outlives a menu drawn anew at each opening. */
  readonly onAssignMe: (item: SnapshotItem) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const copyLink = useCopyItemLink(work.project.id);
  const label = t('projects.board.cardMenu', { key: facts.key });
  return (
    <ItemMenu
      work={work}
      actions={actions}
      item={item}
      place="card"
      me={me}
      order={order}
      label={label}
      onAssignMe={onAssignMe}
      {...(context === undefined
        ? {}
        : {
            align: 'start',
            open: context.target.open,
            onOpenChange: context.onOpenChange,
            onClosed: context.onClosed,
          })}
      trigger={
        context !== undefined ? (
          contextTrigger(label)
        ) : (
          <WorkIconButton
            glyph="more"
            size="sm"
            press="trail"
            className={livelyIconClasses}
            label={t('projects.board.cardMenu', { key: facts.key })}
            tabIndex={-1}
            {...ITEM_MENU_TRIGGER}
            onPointerDown={(event) => {
              event.stopPropagation();
            }}
            onClick={(event) => {
              event.stopPropagation();
            }}
          />
        )
      }
      onCopyLink={() => {
        copyLink(item.id);
      }}
      onMove={onMoveUnder}
      onDelete={onDelete}
    >
      {!work.rights.edit ? null : <WorkMenuSeparator />}
      {!work.rights.edit ? null : <WorkMenuLabel>{t('projects.board.moveTo')}</WorkMenuLabel>}
      {(work.rights.edit ? work.project.statuses : []).map((status, index) => {
        const look = lookOf(work, status.id);
        return (
          <WorkMenuChoice
            key={status.id}
            checked={status.id === item.statusId}
            {...(index < 9 ? { shortcut: String(index + 1) } : {})}
            mark={<StatusGlyph shape={look.shape} size="sm" className={DOT_TEXT[look.hue]} />}
            onSelect={() => {
              if (status.id !== item.statusId) onMove(status);
            }}
          >
            {status.name}
          </WorkMenuChoice>
        );
      })}
    </ItemMenu>
  );
};

/** A windowed column's row per density: the card and the gap under it (`size-card-row*`, D-394). */
const CARD_ROW: Readonly<Record<SavedViewDensity, string>> = {
  compact: '--size-card-row-compact',
  comfortable: '--size-card-row',
  spacious: '--size-card-row-spacious',
};

/**
 * What the line of a card's fields adds to a windowed row (F7): its height and the density's gap over it (`AIR` in
 * `board-card.tsx`), from the tokens. Every row of a window keeps one height, so it is added to each while the view shows a field.
 */
const VALUES_LINE_PX: Readonly<Record<SavedViewDensity, number>> = {
  compact: lengthPx['size-pill-sm'] + lengthPx['space-1'],
  comfortable: lengthPx['size-pill-sm'] + lengthPx['space-2'],
  spacious: lengthPx['size-pill-sm'] + lengthPx['space-3'],
};

/** The gap under a card, in a list and in a windowed row alike: 4 compact, 8 otherwise (Board design v1). */
const CARD_GAP: Readonly<
  Record<SavedViewDensity, { readonly list: string; readonly row: string }>
> = {
  compact: { list: 'gap-1', row: 'pb-1' },
  comfortable: { list: 'gap-2', row: 'pb-2' },
  spacious: { list: 'gap-2', row: 'pb-2' },
};

/**
 * A card's quick actions (Board design v1): Assign to me, Change due date and Open, then its menu, small buttons on a raised
 * strip at its top right, shown on hover and on focus within the card; on a touch screen always, and on a phone its menu
 * alone, which holds the same actions at a finger's size. Who may not change the item has Open and the menu. The quick
 * buttons are drawn only for the card the person is at (`live`): a board of thousands mounts their tips and pickers for one card,
 * not every one (the Board's 4× CPU budget, `projects-performance.e2e.ts`).
 */
const CardToolbar = ({
  label,
  live,
  edit,
  mine,
  onAssignMe,
  pickDue,
  onOpen,
  menu,
}: {
  readonly label: string;
  /** The card is under the pointer, pressed or focused: its quick buttons are drawn. */
  readonly live: boolean;
  readonly edit: boolean;
  /** Already the person's own: Assign to me does nothing then, and is not offered. */
  readonly mine: boolean;
  readonly onAssignMe: () => void;
  readonly pickDue: (trigger: React.ReactElement) => React.ReactNode;
  readonly onOpen: () => void;
  readonly menu: React.ReactNode;
}): React.JSX.Element => {
  const { t } = useI18n();
  const quick = cn('max-phone:hidden', livelyIconClasses);
  // The strip's first button leads the run's press areas out to the left; the menu, always last, trails them out to the right.
  const first = live && edit && !mine ? 'assign' : live && edit ? 'due' : 'open';
  const pressOf = (button: typeof first): IconPressArea => (button === first ? 'lead' : 'inner');
  const stop = (event: React.SyntheticEvent): void => {
    event.stopPropagation();
  };
  return (
    <div
      role="toolbar"
      aria-label={label}
      data-card-toolbar=""
      onPointerDown={stop}
      onClick={stop}
      onDoubleClick={stop}
      className={cn(
        // Raised with its own edge, so it stands off the card in every theme, a dark one too.
        'absolute top-2 right-2 z-raised flex items-center gap-0-5 rounded-2 bg-table-surface p-0-5 shadow-raised-edge',
        // On a phone only the menu stands, a finger's 44 in the card's corner, over its key line, no strip over its title.
        'max-phone:top-0 max-phone:right-0 max-phone:bg-transparent max-phone:p-0 max-phone:shadow-none',
        'opacity-0 transition-opacity duration-hover ease-standard group-hover:opacity-100 group-focus-within:opacity-100 has-aria-expanded:opacity-100 touch-only:opacity-100',
        // Not there while the board carries a card, over the card picked up and the cards it passes alike. Hidden by the board's
        // one attribute, not taken away: a strip drawn anew for every card at each pickup and drop held the page for half a
        // second on a column of a hundred cards (D-369).
        'in-data-board-dragging:invisible',
      )}
    >
      {live && edit && !mine ? (
        <WorkIconButton
          glyph="user"
          size="sm"
          press={pressOf('assign')}
          tabIndex={-1}
          label={t('projects.list.assignMe')}
          className={quick}
          onClick={onAssignMe}
        />
      ) : null}
      {live && edit
        ? pickDue(
            <WorkIconButton
              glyph="calendar"
              size="sm"
              press={pressOf('due')}
              tabIndex={-1}
              label={t('projects.menu.changeDue')}
              className={quick}
            />,
          )
        : null}
      {live ? (
        <WorkIconButton
          glyph="arrow-right"
          size="sm"
          press={pressOf('open')}
          tabIndex={-1}
          label={t('projects.list.open')}
          className={quick}
          onClick={onOpen}
        />
      ) : null}
      {menu}
    </div>
  );
};

/**
 * What a card made in a column takes of it: its status, its person, or its priority (#2209); nobody's, No priority's and
 * Empty's are made as any (`laneMakesCards`), with nothing of theirs.
 */
const addedTo = (
  lane: BoardLane,
): Pick<CreateWorkItemRequest, 'statusId' | 'assigneeId' | 'priority'> => {
  if (lane.kind === 'status') return { statusId: lane.status.id };
  if (lane.kind === 'person')
    return lane.assigneeId === null ? {} : { assigneeId: lane.assigneeId };
  if (lane.kind === 'priority') return lane.id === 'none' ? {} : { priority: lane.id };
  return {};
};

/**
 * The new item a column's Add item opens: a title and Enter, made in this status, or given to this person or this priority in
 * the project's first status (`addedTo`); Escape lets it go.
 */
const AddCard = ({
  work,
  lane,
  onDone,
}: {
  readonly work: ProjectWork;
  readonly lane: BoardLane;
  readonly onDone: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const describe = useDescribeFailure();
  const title = useNewTitle(t);
  const reasonId = useId();
  // A card lands in the project's current stage, as New item's task does (G0c).
  const stage = currentStageOf(work.project, work.allItems ?? work.items);
  // How many of its cards are on their way: the line stays open to the next title meanwhile.
  const { saving, create } = useCreateItem(title);
  const said = title.reason !== null;
  return (
    <div>
      <form
        className={cn(
          'flex h-9 items-center gap-1 rounded-md bg-table-surface px-2',
          said ? 'shadow-title-error-inset' : 'shadow-title-focus-inset',
        )}
        onSubmit={(event) => {
          event.preventDefault();
          create(
            (asked) => ({
              title: asked,
              projectId: work.project.id,
              ...addedTo(lane),
              ...(stage === undefined ? {} : { parentId: stage.id }),
            }),
            {
              failed: (failure) => ({
                message: `${t('projects.board.addFailed')} ${describe(failure)}`,
                ...requestDetail(t, failure),
              }),
            },
          );
        }}
      >
        <WorkGlyph name="task" className="text-ink-tertiary" />
        <label className="min-w-0 flex-1">
          <VisuallyHidden>{t('projects.board.addTitle')}</VisuallyHidden>
          <input
            ref={(input) => {
              // A field that opens on the person's own press takes the focus it was opened for.
              input?.focus();
            }}
            value={title.title}
            autoComplete="off"
            aria-busy={saving > 0}
            placeholder={t('projects.board.addPlaceholder')}
            {...(said ? { 'aria-invalid': true, 'aria-describedby': reasonId } : {})}
            onChange={(event) => {
              title.change(event.target.value);
            }}
            onPaste={title.paste}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                onDone();
              }
            }}
            onBlur={() => {
              // Kept open while a card is on its way, so a refused title has its field to come back to.
              if (title.title.trim() === '' && saving === 0) onDone();
            }}
            className="h-sub-row w-full bg-transparent text-row text-ink outline-none placeholder:text-ink-tertiary"
          />
        </label>
      </form>
      {title.reason === null ? null : <FieldError id={reasonId}>{title.reason}</FieldError>}
    </div>
  );
};

/** What every card's drawing reads beyond its own state: the board's data, its view, and how it is drawn. */
interface CardInputs {
  readonly work: ProjectWork;
  readonly view: ProjectViewProps['view'];
  readonly actions: WorkActions;
  readonly density: SavedViewDensity;
  readonly reduced: boolean;
  readonly choosing: boolean;
  readonly me: string;
  readonly accent: CardAccent;
  readonly t: ReturnType<typeof useI18n>['t'];
}

/**
 * One card, drawn again only when its own state or the board's inputs change (D-369). A pickup, a move of the pointer, a hover
 * or a drop changes a few cards' state; drawn whole, every card of a column of a hundred held the page for each of them.
 * The props are what the drawing reads: the card is drawn by the board's latest `draw`, so whatever else it reads is current.
 */
const CardSlot = memo(
  ({
    card,
    fixed,
    draw,
  }: {
    readonly card: SnapshotItem;
    readonly fixed: boolean;
    /** The board's drawing of a card, as its latest render has it. */
    readonly draw: React.RefObject<(card: SnapshotItem, fixed: boolean) => React.ReactNode>;
    /** What every card reads beyond its own state: a change of any draws every card again. */
    readonly inputs: CardInputs;
    readonly live: boolean;
    readonly picked: boolean;
    readonly carried: boolean;
    readonly stop: boolean;
    readonly menuFor: boolean;
    readonly renaming: boolean;
    readonly settles: boolean;
  }): React.ReactNode => draw.current(card, fixed),
);

interface ColumnProps {
  readonly work: ProjectWork;
  /** Renames a status or gives it another tone, from its column's menu. */
  readonly change: (statusId: string, change: ColumnChange) => void;
  readonly lane: BoardLane;
  readonly cards: readonly SnapshotItem[];
  readonly drag: Drag | null;
  readonly body: (element: HTMLElement | null) => void;
  readonly renderCard: (card: SnapshotItem, fixed: boolean) => React.ReactNode;
  /** The view's density: each card's air and its windowed row (D-394). */
  readonly density: SavedViewDensity;
  readonly handle: (element: WindowedRowsHandle | null) => void;
  /** Folded to a strip of its name and count (addendum Q5). */
  readonly collapsed: boolean;
  readonly onCollapsed: (collapsed: boolean) => void;
  /** Hides the column in the view, from its menu (D-464); `hideRefused`, why it cannot be now. */
  readonly onHide?: () => void;
  readonly hideRefused?: string;
  /** The column's outer element, a section or its strip: what slides when a column folds, and what takes the focus. */
  readonly element: (element: HTMLElement | null) => void;
  /** Whether some column of the Board has a work-in-progress limit, so every head holds the meter's line (D-396). */
  readonly wipRow: boolean;
  /** Whether the view shows any of the project's fields on its cards (F7): a windowed row holds their line. */
  readonly valuesLine: boolean;
}

/**
 * A column is a well (D-418): its head with the status's pill (`board-column-head.tsx`), then its cards raised white on it.
 * The board's row stretches every well to its fullest column, and to the board's height at least, so the columns read as
 * lanes ending on one line; folded, a strip in the same well.
 */
const Column = ({
  work,
  change,
  lane,
  cards,
  drag,
  body,
  renderCard,
  density,
  handle,
  collapsed,
  onCollapsed,
  onHide,
  hideRefused,
  element,
  wipRow,
  valuesLine,
}: ColumnProps): React.JSX.Element => {
  const { t } = useI18n();
  // A windowed row is the card and the gap under it, so the density's air is the same as in a column that is not windowed.
  const rowHeight =
    useRowHeight(CARD_ROW[density], CARD_ROW[density]) + (valuesLine ? VALUES_LINE_PX[density] : 0);
  // Where the quick add stands: at the top from the head's Add item, at the foot from the column's own (Board design v1).
  const [adding, setAdding] = useState<'top' | 'bottom' | null>(null);
  const label = t('projects.board.column', { status: lane.name, count: cards.length });
  // Counted once per change of the column's cards, not on every move of a dragged card's pointer.
  const summary = useMemo(() => columnSummary(cards, work.today), [cards, work.today]);
  // Its status's cards against its limit as the server counts them: every card of the status, the filter's hidden ones too.
  const all = work.allItems ?? work.items;
  const wip = useMemo(
    () =>
      lane.kind !== 'status'
        ? null
        : wipState(
            wipCards(all, lane.status.id, (item) => isContainer(work.project, item)),
            lane.status.wipLimit,
            lane.status.wipMode,
          ),
    [lane, all, work.project],
  );
  const over = drag !== null && drag.over === lane.id && drag.from !== lane.id;
  // Someone no longer in the workspace takes no new work: their column has no Add, and a card dropped on it goes back.
  const adds = work.rights.edit && laneMakesCards(lane);
  const hue = laneHue(work, lane);
  const look = COLUMN_HUE[hue];
  if (collapsed) {
    return (
      // A 44px strip in the column's well: its count, then the status's pill on its side (D-418); a click or Enter opens the
      // column again. A card dropped on it moves to its status, as on the column. Its ring is drawn inside it: the board's
      // scroller clips its edges.
      <button
        type="button"
        ref={(strip) => {
          element(strip);
          body(strip);
        }}
        data-board-column={lane.id}
        data-board-strip=""
        aria-label={t('projects.board.expandColumn', { status: lane.name, count: cards.length })}
        onClick={() => {
          onCollapsed(false);
        }}
        className={cn(
          'relative flex w-11 shrink-0 cursor-pointer flex-col items-center gap-2 self-stretch py-3 text-ink transition-colors duration-hover ease-standard max-phone:snap-start',
          COLUMN_WELL,
          // Under the pointer it turns the buttons' hover grey; a card carried over it, the hue's tint in a ring.
          over ? cn(look.drop, COLUMN_DROP_RING) : cn(COLUMN_GROUND, 'hover:bg-button-hover'),
        )}
      >
        <ColumnCount hue={hue} count={cards.length} wip={wip} />
        <span className={pillLook(hue, 'side')}>
          <ColumnMark work={work} lane={lane} />
          <span className="whitespace-nowrap">{lane.name}</span>
        </span>
      </button>
    );
  }
  const windowed = cards.length >= WINDOW_ALL_BELOW;
  const placeholder =
    over && !windowed ? (
      <div
        key="placeholder"
        aria-hidden="true"
        style={{ height: drag.height }}
        className="shrink-0 rounded-2 border-check border-dashed border-drop-edge bg-accent-soft"
      />
    ) : null;
  return (
    <section
      // The whole well is where a carried card lands, its padding too: the ring that says so is drawn round all of it.
      ref={(section) => {
        element(section);
        body(section);
      }}
      aria-label={label}
      data-board-column={lane.id}
      className={cn(
        'flex max-w-board-column-max min-w-board-column flex-1 shrink-0 flex-col p-2 transition-colors duration-hover ease-standard max-phone:w-board-column-narrow max-phone:max-w-none max-phone:min-w-0 max-phone:flex-none max-phone:snap-start',
        COLUMN_WELL,
        // The hue's tint appears only on the column a card is carried over (D-402), the whole well in its ring.
        over ? cn(look.drop, COLUMN_DROP_RING) : COLUMN_GROUND,
      )}
    >
      <ColumnHead
        work={work}
        lane={lane}
        hue={hue}
        summary={summary}
        adds={adds}
        onAdd={() => {
          setAdding('top');
        }}
        onCollapse={() => {
          onCollapsed(true);
        }}
        {...(onHide === undefined ? {} : { onHide })}
        {...(hideRefused === undefined ? {} : { hideRefused })}
        lively={livelyIconClasses}
        change={change}
        wip={wip}
        wipRow={wipRow}
      />
      <div data-board-body="" className="flex min-h-30 flex-1 flex-col gap-2">
        {adds && adding === 'top' ? (
          <AddCard
            work={work}
            lane={lane}
            onDone={() => {
              setAdding(null);
            }}
          />
        ) : null}
        {windowed ? (
          <div className="h-board-window">
            <WindowedRows
              label={label}
              rows={cards}
              rowHeight={rowHeight}
              handle={handle}
              rowKey={(card) => card.id}
              renderRow={(card, attributes) => (
                <div
                  {...attributes}
                  role="row"
                  className={cn(attributes.className, CARD_GAP[density].row)}
                >
                  {renderCard(card, true)}
                </div>
              )}
            />
          </div>
        ) : (
          // 8 between cards, 4 when compact (Board design v1).
          <div
            role="list"
            aria-label={label}
            className={cn('flex flex-col', CARD_GAP[density].list)}
          >
            {/* One flat list, each card keyed by its item: nested by place, a card was drawn anew as the cards above it left
                (a bulk delete, a carry), and the focus on it fell to the page. */}
            {cards.flatMap((card, index) => [
              drag !== null && over && drag.at === index ? placeholder : null,
              renderCard(card, false),
            ])}
            {over && drag.at >= cards.length ? placeholder : null}
          </div>
        )}
        {cards.length > 0 || over || adding !== null ? null : (
          // An empty column says so in a place a card would take, its status's glyph over the words, and how it fills to whoever
          // may add (D-418).
          <div
            data-board-empty=""
            className="flex flex-col items-center gap-1 rounded-2 border-hairline border-dashed border-edge-container px-3 py-6 text-center text-control text-ink-secondary"
          >
            <span aria-hidden="true" className="mb-1 inline-flex text-ink-tertiary">
              <ColumnMark work={work} lane={lane} />
            </span>
            {t('projects.board.emptyColumn', { status: lane.name })}
            {!adds ? null : (
              <span className="text-fine-loose text-ink-tertiary">
                {t('projects.board.emptyHint')}
              </span>
            )}
          </div>
        )}
        {!adds ? null : adding === 'bottom' ? (
          <AddCard
            work={work}
            lane={lane}
            onDone={() => {
              setAdding(null);
            }}
          />
        ) : (
          <button
            type="button"
            onClick={() => {
              setAdding('bottom');
            }}
            className={cn(
              'flex h-9 w-full items-center gap-1 rounded-2 px-2 text-control font-normal text-ink-secondary transition-colors duration-hover ease-standard hover:bg-tint-hover hover:text-ink max-phone:h-11',
              livelyIconClasses,
            )}
          >
            <WorkGlyph name="plus" />
            {t('projects.board.addItem')}
          </button>
        )}
      </div>
    </section>
  );
};

const BoardView = ({ work, view, actions, label }: ProjectViewProps): React.JSX.Element => {
  const { t, locale } = useI18n();
  const collator = useMemo(() => new Intl.Collator(locale), [locale]);
  const sortContext = useSortContext(collator, work.project.statuses, work.members, work.fields);
  const { show } = useWorkToast();
  const { user } = useSession();
  const { workspace } = useWorkspace();
  const { allowed } = useSingleKeys();
  const api = useProjectsApi();
  const client = useQueryClient();
  const describe = useDescribeFailure();
  const moveUnder = useMoveUnder(work, actions, screenParentChange(actions));
  const moveStatus = useStatusMove(work, actions, actions.change, (itemId) =>
    cards.current.get(itemId),
  );
  const moveAssignee = useAssigneeMove(work, actions);
  const changeColumn = useColumnChange(work);
  // Columns by status, by person (views gap V2) or by a single-select field (F7): every column lookup below goes through the
  // card's lane.
  const grouping = useMemo(
    () => boardGroupingOf(view.grouping, work.fields),
    [view.grouping, work.fields],
  );
  const byStatus = grouping.kind === 'status';
  const laneOf = useCallback((item: SnapshotItem): string => laneIdOf(grouping, item), [grouping]);
  // Cards sorted or narrowed do not show the manual order a card's Move up or Move down changes (G9.6 W2).
  const order = listDrag({
    sort: view.sort,
    grouping: null,
    narrowed: work.allItems !== undefined && work.items !== work.allItems,
    edit: work.rights.edit && work.noProject === undefined,
  });
  // The items as the last drawing has them, for a handle called later than the drawing that set it.
  const latestWork = useRef(work);
  latestWork.current = work;
  // The card whose Delete is being asked about.
  const [deleting, setDeleting] = useState<SnapshotItem | null>(null);
  // One context menu for the whole board, opened for the card asked (D-417).
  const menu = useItemContextMenu<ChosenSubject>();
  const reduced = useReducedMotion();
  const density: SavedViewDensity = view.density ?? DEFAULT_DENSITY;
  const facts = useFacts(work);
  const assignMe = useAssignMe(work, actions, user.id);
  // The context menu's change of many chosen cards, held here so its Undo outlives the menu (D-417).
  const bulk = useBulkChange(work, actions);
  const rename = useRename(work, actions);
  const changeDue = useDueChange(work, actions);
  const dueWords = useDueWords();
  // The card whose title is being changed in place (F2, a double click), as it was when the field opened: one at a time. The
  // rename is guarded against that card, so a write that landed while the person typed is not overwritten.
  const [renaming, setRenaming] = useState<SnapshotItem | null>(null);
  // Everyone a card's assignee may be named from: the members, and the people the project names, whom a guest's list lacks.
  const people = useMemo(
    () => knownPeople(work.members, work.project.people) ?? [],
    [work.members, work.project.people],
  );
  const moveField = useFieldMove(work, actions, people);
  const movePriority = usePriorityMove(work, actions);
  // The project's fields its cards show (F7), in the project's order, each with its place, which the values are keyed by; the
  // field the columns are made of is not, its column saying it.
  const laneFieldId = grouping.kind === 'field' ? grouping.field.id : null;
  const cardFields = useMemo((): readonly CardField[] => {
    const shown = view.card;
    if (shown === undefined) return NO_CARD_FIELDS;
    return work.fields.flatMap((field, place) =>
      shown.has(fieldColumnOf(field)) && field.id !== laneFieldId ? [{ field, place }] : [],
    );
  }, [work.fields, view.card, laneFieldId]);
  /** A card's name: its key and title, its status, who has it and when it is due, as the card shows them (D-394). */
  const cardName = (card: SnapshotItem, cardFacts: CardFacts): string => {
    const shows = (field: string): boolean => !(view.hidden ?? DEFAULT_HIDDEN_SET).has(field);
    const parts = [
      t('projects.board.cardName', {
        key: cardFacts.key,
        title: card.title,
        status: lookOf(work, card.statusId).name,
      }),
    ];
    if (cardFacts.assignee !== null && shows('assignee'))
      parts.push(t('projects.board.cardAssignee', { name: cardFacts.assignee.name }));
    // Chosen for the bar, said with the rest: its box is not its stop, the card is (D-416).
    if (choice.selected.has(card.id)) parts.push(t('projects.board.cardSelected'));
    if (card.dueOn !== null && shows('due'))
      parts.push(
        t('projects.board.cardDue', {
          day: dueWords(card.dueOn, dueState(card.dueOn, work.today, card.state === 'open')).said,
        }),
      );
    parts.push(...cardFieldWords(t, locale, cardFields, card, people));
    return parts.join(', ');
  };
  // Picked up, the carried card grows to its lift on the layout spring from the size it was, rather than jumping to it: once, as
  // it is drawn, the ref being the same function on every move of the pointer.
  const liftIn = useCallback(
    (element: HTMLDivElement | null): void => {
      if (element === null || reduced) return;
      const motion = layoutMotion(reduced);
      element.animate([{ transform: 'scale(1)' }, { transform: LIFT }], {
        duration: motion.duration,
        easing: motion.easing,
      });
    },
    [reduced],
  );
  const [cardOptions] = useCardOptions(user.id);
  // By priority, the columns say the priority: a card does not draw it again, whatever the view's Fields say (#2209). One set
  // for every card, so a card drawn again with the same fields is not drawn anew.
  const byPriority = grouping.kind === 'priority';
  const hiddenFields = useMemo((): ReadonlySet<string> => {
    const hidden = view.hidden ?? DEFAULT_HIDDEN_SET;
    return byPriority ? new Set([...hidden, 'priority']) : hidden;
  }, [view.hidden, byPriority]);
  /** What a card leaves out (the view's Fields) and its edge's colour (the person's card options). */
  const cardLook = (
    card: SnapshotItem,
  ): { readonly hiddenFields: ReadonlySet<string>; readonly accent: Hue | null } => ({
    hiddenFields,
    // By status or priority, the columns say it: that colour kept is drawn as none there (`shownAccent`); else it shows.
    accent: accentHue(
      shownAccent(cardOptions.accent, columnsSayOf(grouping)),
      card.priority,
      lookOf(work, card.statusId).hue,
    ),
  });
  const statuses = work.project.statuses;
  const { collapsed, setCollapsed } = useCollapsedColumns(user.id, work.project.id);
  // A stage is the List's grouping, closed at its gate: it has no card here.
  const cardItems = useMemo(
    () => work.items.filter((item) => !isContainer(work.project, item)),
    [work.items, work.project],
  );
  // By status, a column with a limit draws a meter's line under its head, and so every head holds one (D-396).
  const wipRow = byStatus && statuses.some((status) => status.wipLimit !== null);
  // Every column of the grouping, before the view leaves any out (D-464).
  const allLanes = useMemo(
    () =>
      boardLanes({
        grouping,
        statuses,
        cards: cardItems,
        members: work.members,
        me: user.id,
        compare: collator.compare,
        words: {
          nobody: t('projects.items.nobody'),
          former: t('projects.board.formerMember'),
          empty: t('projects.board.emptyOption'),
          priority: {
            urgent: t('projects.priority.urgent'),
            high: t('projects.priority.high'),
            medium: t('projects.priority.medium'),
            low: t('projects.priority.low'),
            none: t('projects.priority.none'),
          },
        },
      }),
    [grouping, statuses, cardItems, work.members, user.id, collator, t],
  );
  // The cards of every column of the grouping, a hidden one's too: a lookup, never drawn as such (`lanes` is what is drawn).
  const columns = useMemo(() => {
    const by = new Map<string, SnapshotItem[]>(allLanes.map((lane) => [lane.id, []]));
    for (const item of cardItems) by.get(laneOf(item))?.push(item);
    // In the List's chosen order (design §6.28), manual by default, by its first key alone (D-432: a card's column is already
    // one key's group); by due date, the undated last, as the Board always was.
    const first = view.sort.slice(0, 1);
    const order =
      first[0]?.key === 'due' && first[0].dir === 'asc'
        ? byDue
        : itemOrder(work.items, first, sortContext);
    for (const cards of by.values()) cards.sort(order);
    return by;
  }, [work.items, cardItems, allLanes, laneOf, view.sort, sortContext]);
  // The columns the view draws (D-464): without those it hides by key and, where it hides empty ones, those the filter leaves
  // no card. A card in a column not drawn is drawn nowhere, as a filtered one is; such a column takes no drop, having no body.
  const hiddenKeys = useMemo(() => new Set(view.lanes?.hidden ?? []), [view.lanes]);
  const emptyHidden = view.lanes?.empty === 'hidden';
  const lanes = useMemo(
    () =>
      shownLanes(allLanes, hiddenKeys, emptyHidden, (laneId) => columns.get(laneId)?.length ?? 0),
    [allLanes, hiddenKeys, emptyHidden, columns],
  );
  const shownIds = useMemo(() => new Set(lanes.map((lane) => lane.id)), [lanes]);
  // The columns whose cards are drawn: what the arrows, J and K and the first tab stop walk; a collapsed one is passed by.
  const open = useMemo(() => lanes.filter((lane) => !collapsed.has(lane.id)), [lanes, collapsed]);

  // The cards chosen for the bulk bar, among those drawn (D-416): open columns only, as a folded one draws none.
  const phone = usePhone(useContext(NarrowPortContext));
  const drawn = useMemo(() => open.map((lane) => columns.get(lane.id) ?? []), [open, columns]);
  const choice = useBoardChoice({ drawn, edit: work.rights.edit, phone });
  const carryMany = useCarryMany(work, actions);
  const deleteMany = useBulkDelete(work);
  const [deletingMany, setDeletingMany] = useState(false);
  // The palette offers what a card's menu does: for the card in focus, the cards chosen, or a card named by its key (D-420).
  useProjectViewActions({
    place: 'card',
    work,
    actions,
    me: user.id,
    order,
    all: () => latestWork.current.allItems ?? latestWork.current.items,
    chosen: choice.selected,
    moveUnder,
    askDelete: setDeleting,
    onDeleteChosen: () => {
      setDeletingMany(true);
    },
  });

  const cards = useRef(new Map<string, HTMLElement>());
  // The board's sideways scroller: a card the keyboard reaches partly past its edge is brought whole into it (r5 M1).
  const boardRef = useRef<HTMLDivElement>(null);
  // Each column's outer element by status, a section or its strip: measured before a fold, the others slide into the space.
  const columnElements = useRef(new Map<string, HTMLElement>());
  // The columns hidden and shown in the view, from a column's menu, the hidden columns' menu and the board's empty place.
  const lanesChange = useLanesChange({
    work,
    actions,
    grouping,
    allLanes,
    hiddenKeys,
    emptyHidden,
    columnElements,
    reduced,
  });
  const folding = useRef<{ readonly boxes: Boxes; readonly laneId: string } | null>(null);
  const fold = (laneId: string, to: boolean): void => {
    folding.current = { boxes: captureBoxes(columnElements.current.values()), laneId };
    setCollapsed(laneId, to);
  };
  useLayoutEffect(() => {
    const done = folding.current;
    if (done === null) return;
    folding.current = null;
    playFlip(
      new Map([...done.boxes].filter(([element]) => element.isConnected)),
      layoutMotion(reduced),
    );
    // The focus goes to what now stands for the column: its strip, or its head's menu, which folds it again (D-418).
    const column = columnElements.current.get(done.laneId);
    const target = column?.matches('[data-board-strip]')
      ? column
      : column?.querySelector<HTMLElement>('[data-column-menu]');
    target?.focus({ preventScroll: true });
    // Brought whole into the board's view: on a phone the columns snap, and a strip left past the edge has its ring cut.
    target?.scrollIntoView({
      block: 'nearest',
      inline: 'nearest',
      behavior: reduced ? 'instant' : 'smooth',
    });
  });
  const bodies = useRef(new Map<string, HTMLElement>());
  const handles = useRef(new Map<string, WindowedRowsHandle>());
  const [focused, setFocused] = useState<string | null>(null);
  // The card under the pointer and the one last pressed: with the focused one, the cards whose quick buttons and pickers are
  // drawn. The pressed one holds while its picker is open and the pointer crosses other cards on its way there.
  const [hovered, setHovered] = useState<string | null>(null);
  const [pressed, setPressed] = useState<string | null>(null);
  const { drawn: drag, held: heldDrag, hold: setDrag } = useHeldDrag<Drag>();
  const carriedList = drag?.carried ?? null;
  // Asked of every card on every move of the pointer: a set, not a search of the carried cards.
  const carriedIds = useMemo(
    () => (carriedList === null ? null : new Set(carriedList.map((each) => each.id))),
    [carriedList],
  );
  const [settling, setSettling] = useState<string | null>(null);
  const press = useRef<{ itemId: string; x: number; y: number; box: DOMRect } | null>(null);
  const dragged = useRef(false);
  // The box a card left from, played to where it lands once it is drawn there.
  const from = useRef<{ readonly itemId: string; readonly box: DOMRect } | null>(null);
  useLayoutEffect(() => {
    const leaving = from.current;
    if (leaving === null) return;
    const element = cards.current.get(leaving.itemId);
    if (!element?.isConnected) return;
    from.current = null;
    playFlip(new Map([[element, leaving.box]]), layoutMotion(reduced));
  });

  // A refusal is said in a toast once, as the List says it: from its note, whether or not a card slides back, since with less
  // motion the screen plays no move back at all (`useOptimisticChanges`).
  // A blocked finish standing when the view is drawn (it stays until dismissed) was said already: a switch of view does not
  // say it again.
  const told = useRef(
    new Set(
      [...work.notes].flatMap(([itemId, note]) => (note.blocked === undefined ? [] : [itemId])),
    ),
  );
  useEffect(() => {
    for (const [itemId, note] of work.notes) {
      if (!note.refused || told.current.has(itemId)) continue;
      told.current.add(itemId);
      show({
        tone: 'error',
        message: note.words,
        ...(note.more === undefined ? {} : { detail: note.more }),
        ...refusalToastAction(t, note, itemId, actions),
      });
    }
    for (const itemId of told.current)
      if (work.notes.get(itemId)?.refused !== true) told.current.delete(itemId);
  }, [work.notes, show, t, actions]);
  // With less motion there is no slide to wait for: a card asked back is back at once.
  useEffect(() => {
    if (!reduced) return;
    for (const itemId of work.movingBack) actions.movedBack(itemId);
  }, [work.movingBack, reduced, actions]);

  const remember = (itemId: string, box?: DOMRect): void => {
    const element = cards.current.get(itemId);
    const at = box ?? element?.getBoundingClientRect();
    if (at !== undefined) from.current = { itemId, box: at };
  };

  const move = (item: SnapshotItem, to: ProjectStatus, box?: DOMRect): void => {
    remember(item.id, box);
    setSettling(item.id);
    moveStatus(item, to, (end) => {
      const fromKeys = keyed.current === item.id;
      if (fromKeys) keyed.current = null;
      if (end === 'accepted') return;
      // Refused: the card is back where it was. One moved from the keys, whose focus went with it and has not gone elsewhere
      // since, takes it back there, so the keys carry on from it (a card drawn anew leaves the focus on the page); any other
      // keeps the focus where the person has it.
      const active = document.activeElement;
      const lost =
        active === null ||
        active === document.body ||
        (cards.current.get(item.id)?.contains(active) ?? false);
      if (!(fromKeys && lost)) {
        if (following.current?.itemId === item.id) following.current = null;
        return;
      }
      // Already drawn back where it was: focused now; else by the render that draws it there.
      const now = latestWork.current.items.find((each) => each.id === item.id);
      if (
        now !== undefined &&
        laneOf(now) === laneOf(item) &&
        cards.current.get(item.id)?.isConnected === true
      ) {
        following.current = null;
        actions.focusItem.current?.(item.id);
      } else following.current = { itemId: item.id, laneId: laneOf(item) };
    });
  };

  /** A card carried to another person's column: given to them (or to nobody), said with Undo once taken. */
  const assign = (item: SnapshotItem, lane: BoardLane, box: DOMRect): void => {
    if (lane.kind !== 'person') return;
    remember(item.id, box);
    setSettling(item.id);
    moveAssignee(item, { assigneeId: lane.assigneeId, name: lane.name });
  };

  /** A card carried to another option's column: its value set to that option, Empty's cleared, said with Undo once taken. */
  const setValue = (
    item: SnapshotItem,
    lane: Extract<BoardLane, { readonly kind: 'option' }>,
    box: DOMRect,
  ): void => {
    remember(item.id, box);
    setSettling(item.id);
    moveField(item, lane);
  };

  /** A card carried to another priority's column: given that priority, said with Undo once taken (#2209). */
  const prioritize = (
    item: SnapshotItem,
    lane: Extract<BoardLane, { readonly kind: 'priority' }>,
    box: DOMRect,
  ): void => {
    remember(item.id, box);
    setSettling(item.id);
    movePriority(item, lane.id);
  };

  // The screen's handle to this view, set once it is drawn: focus a card as the panel closes.
  useLayoutEffect(() => {
    if (actions.showItem !== undefined) {
      actions.showItem.current = (itemId): void => {
        const item = latestWork.current.items.find((each) => each.id === itemId);
        // In a column the view hides, a card is drawn nowhere, as a filtered one (D-464).
        if (item === undefined || !shownIds.has(laneOf(item))) return;
        const column = columns.get(laneOf(item)) ?? [];
        if (column.length >= WINDOW_ALL_BELOW) {
          // A column of thousands draws a window: the card is its row there.
          handles.current.get(laneOf(item))?.showRow(column.indexOf(item));
          return;
        }
        cards.current.get(itemId)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      };
    }
    if (actions.stepItem !== undefined) {
      // J and K in the panel: the next or the previous card, down a column and on into the next.
      actions.stepItem.current = (itemId, by): string | null => {
        const order = open.flatMap((lane) => columns.get(lane.id) ?? []);
        const at = order.findIndex((card) => card.id === itemId);
        return at === -1 ? null : (order[at + by]?.id ?? null);
      };
    }
    actions.focusItem.current = (itemId): void => {
      const item = work.items.find((each) => each.id === itemId);
      if (item === undefined) return;
      const laneId = laneOf(item);
      if (!shownIds.has(laneId)) return;
      if (collapsed.has(laneId)) {
        // Its column is folded: the strip stands for the card.
        columnElements.current.get(laneId)?.focus();
        return;
      }
      const column = columns.get(laneId) ?? [];
      if (column.length >= WINDOW_ALL_BELOW) {
        handles.current.get(laneId)?.focusRow(column.indexOf(item));
        return;
      }
      setFocused(itemId);
      cards.current.get(itemId)?.focus();
    };
  });

  // A card gone from under its open menu, the bar's or a picker's: the focus to the card beside it in its column (#1812).
  // After the handle above is set for this render, so the focus is put by the columns as they are drawn now, not as they were.
  const drawnIds = useMemo(() => drawn.map((cards) => cards.map((card) => card.id)), [drawn]);
  useKeptPlace({
    drawn: drawnIds,
    chosen: choice.selected,
    focusItem: (itemId) => {
      actions.focusItem.current?.(itemId);
    },
    say: (words) => {
      actions.say?.(words);
    },
    onGone: menu.dismiss,
  });

  // A card moved from the keyboard is drawn anew in its new column: the focus follows it there, so the keys carry on from it.
  // Held until a render draws it in that column: one drawn before the move reaches the board must not spend it.
  const following = useRef<{ readonly itemId: string; readonly laneId: string } | null>(null);
  /** The card last moved from the keys, until its move is answered: a refusal takes the focus back with it. */
  const keyed = useRef<string | null>(null);
  useLayoutEffect(() => {
    const moved = following.current;
    if (moved === null) return;
    if (hiddenKeys.has(moved.laneId)) {
      // Into a column the view hides: the card is drawn nowhere, as a filtered one, and the kept place puts the focus beside
      // where it was (`useKeptPlace`). Not held, or showing the column later would take the focus to it (D-464).
      following.current = null;
      return;
    }
    if (collapsed.has(moved.laneId)) {
      // Into a folded column: the card is not drawn there, so the focus stays with the strip that stands for it.
      following.current = null;
      columnElements.current.get(moved.laneId)?.focus();
      return;
    }
    const drawn = columns.get(moved.laneId)?.some((card) => card.id === moved.itemId) ?? false;
    if (!drawn) return;
    following.current = null;
    actions.focusItem.current?.(moved.itemId);
  });

  // The roving tab stop: the focused card, or the first card of the board.
  const firstCard = open
    .map((lane) => columns.get(lane.id)?.[0])
    .find((card) => card !== undefined);
  // Only a drawn card holds it: one in a column folded since, or an item with no card (a stage the panel's close asked the focus
  // for, #1948), leaves it on the first card shown, so the Board is never without a stop.
  const tabStop =
    focused !== null && drawnIds.some((ids) => ids.includes(focused))
      ? focused
      : (firstCard?.id ?? null);

  const focusAt = (laneIndex: number, index: number): void => {
    const lane = open[laneIndex];
    if (lane === undefined) return;
    const column = columns.get(lane.id) ?? [];
    const card = column[Math.min(index, column.length - 1)];
    if (card === undefined) return;
    setFocused(card.id);
    const element = cards.current.get(card.id);
    element?.focus({ preventScroll: true });
    // The whole card is brought into view: on a phone a focus alone left the next column's card mostly past the screen's edge,
    // its ring a sliver (r2 M7). The columns snap, so the scroller settles on the card's column.
    element?.scrollIntoView({
      block: 'nearest',
      inline: 'nearest',
      behavior: reduced ? 'instant' : 'smooth',
    });
  };

  /** Focus on a card drawn in an open column: where Shift+↑/↓ takes a range's end (`board-choice.tsx`). */
  const focusCard = (cardId: string): void => {
    const laneIndex = open.findIndex((lane) =>
      (columns.get(lane.id) ?? []).some((card) => card.id === cardId),
    );
    const column = columns.get(open[laneIndex]?.id ?? '') ?? [];
    focusAt(
      laneIndex,
      column.findIndex((card) => card.id === cardId),
    );
  };

  const onKey = (event: React.KeyboardEvent<HTMLElement>, item: SnapshotItem): void => {
    if (event.target !== event.currentTarget) return;
    const laneIndex = open.findIndex((lane) => lane.id === laneOf(item));
    const index = (columns.get(laneOf(item)) ?? []).indexOf(item);
    if (event.key === 'Enter') {
      event.preventDefault();
      actions.open(item.id);
      return;
    }
    // F2 changes its title in place, for whoever may (D-394).
    if (event.key === 'F2' && work.rights.edit) {
      event.preventDefault();
      setRenaming(item);
      return;
    }
    if (isMenuKey(event)) {
      event.preventDefault();
      menu.openUnder(event.currentTarget, chosenSubject(item.id, choice.selected));
      return;
    }
    const step: Readonly<Record<string, () => void>> = {
      ArrowDown: () => {
        focusAt(laneIndex, index + 1);
      },
      ArrowUp: () => {
        focusAt(laneIndex, Math.max(0, index - 1));
      },
      ArrowRight: () => {
        focusAt(laneIndex + 1, index);
      },
      ArrowLeft: () => {
        focusAt(laneIndex - 1, index);
      },
    };
    const go = step[event.key];
    if (go !== undefined) {
      event.preventDefault();
      go();
      return;
    }
    // A number moves the card to that status, as its menu's keys say: the module's one layer of keys reads it (`keys.ts`).
    const asked = itemKeyFrom(pressOf(event), 'card', allowed);
    const to = work.rights.edit && asked?.kind === 'status' ? statuses[asked.index] : undefined;
    if (to !== undefined) {
      if (to.id === item.statusId) return;
      event.preventDefault();
      // By person or a field, a card changed in status stays in its column.
      following.current = { itemId: item.id, laneId: byStatus ? to.id : laneOf(item) };
      keyed.current = item.id;
      move(item, to);
    }
  };

  /**
   * The board's own padding at its sides, where scrolling to an end leads, stands for the column against it: a pointer there
   * is read just inside the padding. Anywhere else is read where it is.
   */
  const besideThePadding = (x: number, y: number): number => {
    const element = boardRef.current;
    if (element === null) return x;
    const box = element.getBoundingClientRect();
    if (x < box.left || x > box.right || y < box.top || y > box.bottom) return x;
    const style = getComputedStyle(element);
    // A pixel inside, so a column edge a fraction short of the padding's still counts.
    const first = box.left + (parseFloat(style.paddingLeft) || 0) + 1;
    const last = box.right - (parseFloat(style.paddingRight) || 0) - 1;
    return Math.min(Math.max(x, first), last);
  };

  /** Where the pointer is over the board: the column under it, and the place among its cards. */
  const placeAt = (x: number, y: number, itemId: string): { over: string | null; at: number } => {
    const drawn = [...bodies.current].map(
      ([laneId, element]) => [laneId, element.getBoundingClientRect()] as const,
    );
    const across = besideThePadding(x, y);
    for (const [laneId, box] of drawn) {
      if (across < box.left || across > box.right) continue;
      const column = (columns.get(laneId) ?? []).filter((card) => card.id !== itemId);
      const at = column.findIndex((card) => {
        const cardBox = cards.current.get(card.id)?.getBoundingClientRect();
        return cardBox !== undefined && y < cardBox.top + cardBox.height / 2;
      });
      return { over: laneId, at: at === -1 ? column.length : at };
    }
    return { over: null, at: 0 };
  };

  // A card held by the board's edge brings the columns past it, and is then over the one now under the pointer.
  useEdgeScroll(boardRef, drag, () => {
    const held = heldDrag.current;
    if (held !== null) setDrag({ ...held, ...placeAt(held.x, held.y, held.itemId) });
  });

  // While a press may become a drag, the window's pointer is followed: a drag goes where the pointer goes, off the card too.
  useEffect(() => {
    const onMove = (event: PointerEvent): void => {
      const pressed = press.current;
      if (pressed === null) return;
      const held = heldDrag.current;
      if (held === null) {
        if (Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) < DRAG_SLOP) return;
        const item = work.items.find((each) => each.id === pressed.itemId);
        if (item === undefined) return;
        dragged.current = true;
        // A drag is not a hold: a narrow window's mouse that carries a card does not choose it half a second in.
        choice.hold.letGo();
        setDrag({
          itemId: item.id,
          from: laneOf(item),
          dx: pressed.x - pressed.box.left,
          dy: pressed.y - pressed.box.top,
          width: pressed.box.width,
          height: pressed.box.height,
          x: event.clientX,
          y: event.clientY,
          fromX: pressed.x,
          ...placeAt(event.clientX, event.clientY, item.id),
          carried: choice.carriedWith(item.id),
        });
        return;
      }
      setDrag({
        ...held,
        x: event.clientX,
        y: event.clientY,
        ...placeAt(event.clientX, event.clientY, held.itemId),
      });
    };
    // The release is the pointer's last move: no other may have been told of it.
    const onUp = (event: PointerEvent): void => {
      onMove(event);
      press.current = null;
      const held = heldDrag.current;
      if (held === null) return;
      const item = work.items.find((each) => each.id === held.itemId);
      const to = lanes.find((lane) => lane.id === held.over);
      setDrag(null);
      if (item === undefined) return;
      const box = new DOMRect(held.x - held.dx, held.y - held.dy, held.width, held.height);
      // Let go where it came from, off the board, or on someone no longer in the workspace (nobody may be given work then):
      // it settles back into its place.
      if (to === undefined || to.id === laneOf(item) || !laneTakesCards(to)) {
        remember(item.id, box);
        setSettling(item.id);
        return;
      }
      if (held.carried !== null) {
        // The chosen cards go together, said once with one Undo; the one under the pointer settles from where it was let go.
        remember(item.id, box);
        setSettling(item.id);
        carryMany(held.carried, to);
        return;
      }
      if (to.kind === 'status') move(item, to.status, box);
      else if (to.kind === 'option') setValue(item, to, box);
      else if (to.kind === 'priority') prioritize(item, to, box);
      else assign(item, to, box);
    };
    // Taken by the system, or Escape: it goes back.
    const putBack = (): void => {
      press.current = null;
      setDrag(null);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && heldDrag.current !== null) putBack();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', putBack);
    window.addEventListener('keydown', onKeyDown);
    return (): void => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', putBack);
      window.removeEventListener('keydown', onKeyDown);
    };
  });

  /** By person, a card given to someone moves to their column: the focus goes with it, as with a move from its menu. */
  const followIfMoved = (card: SnapshotItem, assigneeId: string | null): void => {
    if (grouping.kind !== 'person' || assigneeId === card.assigneeId) return;
    following.current = { itemId: card.id, laneId: laneIdOf(grouping, { ...card, assigneeId }) };
  };
  /** The day picker over a card's trigger: its due day, its start the earliest it may be. */
  const pickDueOf =
    (card: SnapshotItem) =>
    (trigger: React.ReactElement): React.ReactNode => (
      <DayPicker
        label={t('projects.panel.due')}
        value={card.dueOn}
        today={work.today}
        {...(card.startsOn === null ? {} : { min: card.startsOn })}
        range={{ from: card.startsOn, to: card.dueOn }}
        refusal={t('projects.panel.startAfterDue')}
        onChange={(dueOn) => {
          changeDue(card, dueOn);
        }}
        trigger={trigger}
      />
    );
  /** The person picker over a card's face: a choice is an assignment, said with Undo, by person a move of column too. */
  const pickAssigneeOf =
    (card: SnapshotItem) =>
    (trigger: React.ReactElement): React.ReactNode => (
      <PersonPicker
        label={t('projects.panel.assignee')}
        members={work.members}
        meId={user.id}
        leadId={work.project.leadId}
        value={card.assigneeId}
        people={people}
        onChange={(assigneeId) => {
          if (assigneeId === card.assigneeId) return;
          const name =
            assigneeId === null
              ? t('projects.items.nobody')
              : (people.find((each) => each.id === assigneeId)?.displayName ??
                t('projects.work.former'));
          followIfMoved(card, assigneeId);
          moveAssignee(card, { assigneeId, name });
        }}
        trigger={trigger}
      />
    );

  /** A card's menu: from its ⋯ button, or with `context` opened from the card itself (D-417). */
  const cardMenuOf = (
    card: SnapshotItem,
    cardFacts: CardFacts,
    context?: React.ComponentProps<typeof CardMenu>['context'],
  ): React.JSX.Element => (
    <CardMenu
      work={work}
      actions={actions}
      item={card}
      facts={cardFacts}
      me={user.id}
      order={order}
      onAssignMe={assignMe}
      {...(context === undefined ? {} : { context })}
      onMove={(to) => {
        // As from the keys: the card is drawn anew in its column, and the focus the menu held goes with it.
        if (to.id !== card.statusId) {
          following.current = {
            itemId: card.id,
            laneId: byStatus ? to.id : laneOf(card),
          };
          keyed.current = card.id;
        }
        move(card, to);
      }}
      onMoveUnder={(parent) => {
        moveUnder(card, parent);
      }}
      onDelete={() => {
        setDeleting(card);
      }}
    />
  );

  /**
   * What a card does, as the board is now. A card is drawn again only when its own state changes (`CardSlot`), so its handlers
   * call through here: one not drawn again since still acts on the board as it is, not as it was when last drawn.
   */
  const cardEvents = {
    pointerDown: (card: SnapshotItem, event: React.PointerEvent<HTMLElement>): void => {
      choice.hold.pointerDown(event, card.id);
      menu.pointerDown(event);
      // Touch scrolls the board; on touch the card's menu moves it. A press on a control inside is the control's, and so is
      // one in the card's menu, which is drawn elsewhere in the page but bubbles here.
      if (event.button !== 0 || event.pointerType === 'touch' || !work.rights.edit) return;
      if (!event.currentTarget.contains(event.target as Node)) return;
      if (
        event.target instanceof Element &&
        event.target.closest('button, textarea, [data-card-toolbar]') !== null
      )
        return;
      dragged.current = false;
      press.current = {
        itemId: card.id,
        x: event.clientX,
        y: event.clientY,
        box: event.currentTarget.getBoundingClientRect(),
      };
    },
    click: (card: SnapshotItem, event: React.MouseEvent<HTMLElement>): void => {
      // A choice in the card's menu bubbles here too: it is not a click on the card.
      if (!event.currentTarget.contains(event.target as Node)) return;
      if (dragged.current) {
        dragged.current = false;
        return;
      }
      // A control on the card (its due day, its face, its quick actions) or its title's field is its own: not the card.
      if (
        event.target instanceof Element &&
        event.target.closest('button, textarea, [data-card-toolbar]') !== null
      )
        return;
      if (renaming?.id === card.id) return;
      // ⌘ or Ctrl, Shift, a phone's tap while cards are chosen, and the click that ends a hold choose: they do not open it.
      if (choice.click(event, card.id)) return;
      actions.open(card.id);
    },
    doubleClick: (card: SnapshotItem, event: React.MouseEvent<HTMLElement>): void => {
      // A double click changes the title in place, for whoever may: not one on a control inside, nor in the card's menu, nor
      // two quick clicks that choose cards.
      if (!work.rights.edit || !event.currentTarget.contains(event.target as Node)) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || (phone && choice.choosing)) return;
      if (event.target instanceof Element && event.target.closest('button, textarea') !== null)
        return;
      setRenaming(card);
    },
    keyDown: (card: SnapshotItem, event: React.KeyboardEvent<HTMLElement>): void => {
      if (event.target === event.currentTarget && choice.key(event, card.id, focusCard)) return;
      onKey(event, card);
    },
    focus: (card: SnapshotItem, event: React.FocusEvent<HTMLElement>): void => {
      setFocused(card.id);
      if (boardRef.current !== null) revealFocused(boardRef.current, event.currentTarget);
    },
    contextMenu: (card: SnapshotItem, event: React.MouseEvent<HTMLElement>): void => {
      choice.hold.contextMenu(event);
      menu.contextMenu(event, chosenSubject(card.id, choice.selected));
    },
    pointerMove: (event: React.PointerEvent<HTMLElement>): void => {
      choice.hold.pointerMove(event);
    },
    letGo: (): void => {
      choice.hold.letGo();
    },
    animationEnd: (card: SnapshotItem): void => {
      if (work.movingBack.has(card.id)) actions.movedBack(card.id);
      if (settling === card.id) setSettling(null);
    },
    renamed: (card: SnapshotItem, title: string | null, byKeys: boolean): void => {
      setRenaming(null);
      if (title !== null) rename(card, title, renaming?.id === card.id ? renaming : undefined);
      // Ended by the keys, the focus goes back to the card, so they carry on from it; a blur leaves it where it went.
      if (byKeys)
        requestAnimationFrame(() => {
          cards.current.get(card.id)?.focus({ preventScroll: true });
        });
    },
    choose: (card: SnapshotItem, range: boolean): void => {
      choice.choose(card.id, range);
    },
  };
  const latestCardEvents = useRef(cardEvents);
  latestCardEvents.current = cardEvents;

  /** A card as this drawing has it: called by `CardSlot` when the card's own state, or the board's, has changed. */
  const drawCard = (card: SnapshotItem, fixed: boolean): React.ReactNode => {
    const on = latestCardEvents;
    const cardFacts = facts(card);
    const refusal = work.notes.get(card.id)?.blocked;
    const movingBack = work.movingBack.has(card.id);
    const edit = work.rights.edit;
    const live = card.id === hovered || card.id === pressed || card.id === focused;
    const picked = choice.selected.has(card.id);
    const carried = drag !== null && (carriedIds?.has(card.id) ?? drag.itemId === card.id);
    return (
      <BoardCard
        ref={(element) => {
          if (element === null) cards.current.delete(card.id);
          else cards.current.set(card.id, element);
        }}
        role={fixed ? 'gridcell' : 'listitem'}
        data-item-id={card.id}
        data-board-card=""
        // The card whose context menu is open looks as it does under the pointer while the pointer is in the menu.
        data-menu-for={
          menu.target?.open === true && menu.target.subject.itemId === card.id ? '' : undefined
        }
        aria-label={cardName(card, cardFacts)}
        tabIndex={card.id === tabStop ? 0 : -1}
        item={card}
        facts={cardFacts}
        today={work.today}
        fixed={fixed}
        density={density}
        values={cardValuesOf(t, locale, cardFields, card, people, fixed)}
        pickDue={edit && live ? pickDueOf(card) : undefined}
        pickAssignee={edit && live ? pickAssigneeOf(card) : undefined}
        rename={
          renaming?.id === card.id
            ? (title: string | null, byKeys: boolean): void => {
                on.current.renamed(card, title, byKeys);
              }
            : undefined
        }
        chosen={view.openId === card.id}
        selected={picked}
        {...(edit
          ? {
              chooseBox: (
                <CardChooseBox
                  title={card.title}
                  chosen={picked}
                  choosing={choice.choosing}
                  reduced={reduced}
                  onChoose={(range) => {
                    on.current.choose(card, range);
                  }}
                />
              ),
            }
          : {})}
        note={work.notes.get(card.id)}
        {...(refusal === undefined || fixed
          ? {}
          : {
              refusalActions: (
                <RefusalActions
                  itemId={card.id}
                  refusal={refusal}
                  actions={actions}
                  onDismiss={() => {
                    actions.dismissNote(card.id);
                  }}
                />
              ),
            })}
        {...blockedProps(work, card.id)}
        {...cardLook(card)}
        {...(carried ? { style: { opacity: LEFT_BEHIND } } : {})}
        onPointerEnter={() => {
          setHovered(card.id);
        }}
        onPointerDownCapture={() => {
          setPressed(card.id);
        }}
        onFocus={(event) => {
          on.current.focus(card, event);
        }}
        onKeyDown={(event) => {
          on.current.keyDown(card, event);
        }}
        onPointerMove={(event) => {
          on.current.pointerMove(event);
        }}
        onPointerUp={() => {
          on.current.letGo();
        }}
        onPointerCancel={() => {
          on.current.letGo();
        }}
        onContextMenu={(event) => {
          on.current.contextMenu(card, event);
        }}
        onPointerDown={(event) => {
          on.current.pointerDown(card, event);
        }}
        onClick={(event) => {
          on.current.click(card, event);
        }}
        onDoubleClick={(event) => {
          on.current.doubleClick(card, event);
        }}
        onAnimationEnd={() => {
          on.current.animationEnd(card);
        }}
        className={cn(
          movingBack
            ? movementClass('card-reject', reduced)
            : settling === card.id && drag === null && movementClass('card-settle', reduced),
        )}
        toolbar={
          <CardToolbar
            label={t('projects.board.quickActions', { key: cardFacts.key })}
            live={live}
            edit={edit}
            mine={card.assigneeId === user.id}
            onAssignMe={() => {
              followIfMoved(card, user.id);
              assignMe(card);
            }}
            pickDue={pickDueOf(card)}
            onOpen={() => {
              actions.open(card.id);
            }}
            menu={cardMenuOf(card, cardFacts)}
          />
        }
      />
    );
  };
  // `CardSlot` draws a card again only when a prop differs by shallow compare, and its `draw` ref never does: any state
  // `drawCard` reads must reach it as a prop, in `cardInputs` or as a per-card flag below, or a card keeps showing it stale.
  // The "from elsewhere" tests in board-view.test.tsx fail when a flag or `work` is left out.
  const latestDrawCard = useRef(drawCard);
  latestDrawCard.current = drawCard;
  // What every card's drawing reads beyond its own state: a change of any of these draws every card again; a pickup, a move,
  // a hover or a drop draws only the cards whose own state it changes (D-369).
  const cardInputs = useMemo(
    (): CardInputs => ({
      work,
      view,
      actions,
      density,
      reduced,
      choosing: choice.choosing,
      me: user.id,
      accent: cardOptions.accent,
      t,
    }),
    [work, view, actions, density, reduced, choice.choosing, user.id, cardOptions.accent, t],
  );

  const renderCard = (card: SnapshotItem, fixed: boolean): React.ReactNode => (
    <CardSlot
      key={card.id}
      card={card}
      fixed={fixed}
      draw={latestDrawCard}
      inputs={cardInputs}
      live={card.id === hovered || card.id === pressed || card.id === focused}
      picked={choice.selected.has(card.id)}
      carried={drag !== null && (carriedIds?.has(card.id) ?? drag.itemId === card.id)}
      stop={card.id === tabStop}
      menuFor={menu.target?.open === true && menu.target.subject.itemId === card.id}
      renaming={renaming?.id === card.id}
      settles={settling === card.id && drag === null}
    />
  );

  const lifted = drag === null ? undefined : work.items.find((item) => item.id === drag.itemId);
  // The card the context menu is open for, as the board holds it now; one gone meanwhile has nothing left to act on.
  const contextCard =
    menu.target === null
      ? undefined
      : work.items.find((item) => item.id === menu.target?.subject.itemId);
  const opening = menu.target?.n ?? 0;
  // The cards chosen with it where it was asked among several chosen, as the board holds them now; else none.
  const contextWith = new Set(menu.target?.subject.chosen);
  const contextChosen =
    contextWith.size === 0 ? NO_CARDS : work.items.filter((item) => contextWith.has(item.id));
  // What a card's Delete takes with it: its sub-items, named in the question where it has any.
  const deletingUnder =
    deleting === null ? 0 : branchOf(work.allItems ?? work.items, deleting.id).size - 1;

  /** The bar goes with the choice: the focus goes back to a chosen card, so the keys carry on from where the choosing was. */
  const clearChosen = (): void => {
    const back =
      focused !== null && choice.selected.has(focused) ? focused : [...choice.selected][0];
    choice.clear();
    if (back !== undefined) actions.focusItem.current?.(back);
  };

  return (
    <>
      <div
        ref={boardRef}
        role="region"
        aria-label={label}
        data-board-dragging={drag === null ? undefined : ''}
        // On a phone the bar is a sheet over the page's foot: the board ends above it while it is up.
        style={phone && choice.choosing ? { marginBottom: SHEET_HEIGHT } : undefined}
        className={cn(
          // The board clips sideways, so it gives a collapsed column's strip and a button at its edge 8px of room, cancelled by a
          // margin so nothing moves: a column's well starts where the page's text does (D-418). On a phone it snaps the columns that
          // far in (UX §7).
          'relative -mx-2 -mt-0-5 flex min-h-board-min items-start overflow-x-auto px-2 pt-0-5 pb-4 max-phone:-mr-4 max-phone:scroll-pl-2 max-phone:snap-x max-phone:snap-mandatory max-phone:pr-4 max-phone:data-board-dragging:snap-none',
          drag !== null && 'cursor-grabbing select-none',
        )}
      >
        <BlockedTip root={boardRef} entryOf={(itemId) => work.blockedBy.get(itemId)} />
        {contextCard === undefined || menu.target === null ? null : contextChosen.length > 0 ? (
          // A card among several chosen opens the menu for them all, as the List's row does (D-417).
          <ChosenMenu
            target={menu.target}
            work={work}
            items={contextChosen}
            me={user.id}
            keyOf={(item) => itemKeyOf(work.project.key, item.number)}
            bulk={bulk}
            onDelete={() => {
              setDeletingMany(true);
            }}
            onOpenChange={(open) => {
              if (!open) menu.close(opening);
            }}
            onClosed={() => {
              menu.closed(opening, () => {
                actions.focusItem.current?.(contextCard.id);
              });
            }}
          />
        ) : (
          <ContextAnchor box={menu.target.box}>
            {/* Keyed by the opening: one opened anew never carries the last one's picker. */}
            <Fragment key={menu.target.n}>
              {cardMenuOf(contextCard, facts(contextCard), {
                target: menu.target,
                onOpenChange: (open) => {
                  if (!open) menu.close(opening);
                },
                onClosed: () => {
                  menu.closed(opening, () => {
                    actions.focusItem.current?.(contextCard.id);
                  });
                },
              })}
            </Fragment>
          </ContextAnchor>
        )}
        {/* The row of columns, at least the board's height and as tall as its fullest column, which every well stretches to:
            the wells end on one line however far the board scrolls (D-418). The scroller cannot stretch them itself, its height
            being the view's, not its content's. 12 between columns in every density (Board design v1, D-394). */}
        <div data-board-row="" className="flex min-h-full flex-1 shrink-0 items-stretch gap-3">
          {lanes.length === 0 ? (
            <NoLanes
              ref={lanesChange.noLanes}
              onlyEmpty={lanesChange.hidden.length === 0}
              onShowAll={lanesChange.showEverything}
            />
          ) : null}
          {lanes.map((lane) => (
            <Column
              key={lane.id}
              work={work}
              change={changeColumn}
              lane={lane}
              cards={columns.get(lane.id) ?? []}
              drag={drag}
              body={(element) => {
                if (element === null) bodies.current.delete(lane.id);
                else bodies.current.set(lane.id, element);
              }}
              handle={(element) => {
                if (element === null) handles.current.delete(lane.id);
                else handles.current.set(lane.id, element);
              }}
              renderCard={renderCard}
              density={density}
              collapsed={collapsed.has(lane.id)}
              onCollapsed={(to) => {
                fold(lane.id, to);
              }}
              {...(actions.lanesBy === undefined
                ? {}
                : {
                    onHide: (): void => {
                      lanesChange.hide(lane);
                    },
                    ...(lanesChange.hideRefused === undefined
                      ? {}
                      : { hideRefused: lanesChange.hideRefused }),
                  })}
              element={(element) => {
                if (element === null) columnElements.current.delete(lane.id);
                else columnElements.current.set(lane.id, element);
              }}
              wipRow={wipRow}
              valuesLine={cardFields.length > 0}
            />
          ))}
          {/* The way back to the columns the view hides by key, at the row's end (D-464). It changes only with them, so a
              pickup or a drop adds nothing here (D-369). */}
          {lanesChange.hidden.length === 0 || lanes.length === 0 ? null : (
            <HiddenLanes
              ref={lanesChange.control}
              work={work}
              lanes={lanesChange.hidden}
              onShow={(lane) => {
                lanesChange.asked.current = (): void => {
                  lanesChange.show(lane);
                };
              }}
              onShowAll={() => {
                lanesChange.asked.current = lanesChange.showHidden;
              }}
              onCloseAutoFocus={lanesChange.onMenuClosed}
            />
          )}
        </div>
        {/* The carried card's layer, there whether or not a card is carried, so a pickup or a drop adds nothing beside the row of
            columns: the row stopping and starting to be the board's last child had the style of every card on the board worked
            out again (D-369). It draws no box of its own. */}
        <div data-lift-layer="" className="contents">
          {drag !== null && lifted !== undefined ? (
            <div
              aria-hidden="true"
              data-lifted-card=""
              className="pointer-events-none fixed top-0 left-0 z-popover"
              style={{
                width: drag.width,
                transform: `translate(${String(drag.x - drag.dx)}px, ${String(drag.y - drag.dy)}px)`,
              }}
            >
              <div ref={liftIn} style={reduced ? undefined : { transform: LIFT }}>
                {drag.carried === null ? null : <CarriedStack count={drag.carried.length} />}
                <BoardCard
                  item={lifted}
                  facts={facts(lifted)}
                  today={work.today}
                  density={density}
                  toolbar={null}
                  {...blockedProps(work, lifted.id)}
                  {...cardLook(lifted)}
                  lifted
                  className="cursor-grabbing border-edge-strong"
                />
              </div>
            </div>
          ) : null}
        </div>
        <WorkConfirmDialog
          open={deleting !== null}
          onOpenChange={(open) => {
            if (!open) setDeleting(null);
          }}
          title={t('projects.items.deleteTitle')}
          description={
            deletingUnder === 0
              ? t('projects.items.deleteBody', { title: deleting?.title ?? '' })
              : t('projects.panel.deleteBranch', {
                  title: deleting?.title ?? '',
                  count: deletingUnder,
                })
          }
          confirmLabel={t('projects.items.delete')}
          confirmGlyph="trash"
          onConfirm={() => {
            if (deleting === null) return;
            const gone = [...branchOf(work.allItems ?? work.items, deleting.id)];
            void api
              .deleteWorkItem(workspace.id, deleting.id)
              .then(async () => {
                for (const id of gone)
                  removeFromSnapshot(client, workspace.id, work.project.id, id);
                await client.invalidateQueries({
                  queryKey: [...keys.workItems(workspace.id), 'overview'],
                });
              })
              .catch((failure: unknown) => {
                show({
                  message: `${t('projects.items.deleteFailed')} ${deleteRefusalWords(t, describe, failure, work.project, deleting, linksOf(work))}`,
                  ...requestDetail(t, failure),
                });
              });
          }}
        />
      </div>
      {/* Outside the board's sideways scroller, so it stands at the foot of the view however far the columns are scrolled. */}
      {choice.choosing ? (
        <BulkBar
          work={work}
          actions={actions}
          selected={choice.selected}
          sort={view.sort}
          onClear={clearChosen}
          onDelete={() => {
            setDeletingMany(true);
          }}
        />
      ) : null}
      <BulkDeleteDialog
        work={work}
        chosen={choice.selected}
        open={deletingMany}
        onOpenChange={setDeletingMany}
        onConfirm={() => {
          // The focus goes to the first card left in the first chosen card's column, else the board's first: never the page's start.
          // A card under a chosen one goes with it, at any depth.
          const parents = new Map(
            (work.allItems ?? work.items).map((item) => [item.id, item.parentId]),
          );
          const goes = (id: string | null): boolean =>
            id !== null && (choice.selected.has(id) || goes(parents.get(id) ?? null));
          const left = drawn.flat().filter((card) => !goes(card.id));
          const first = drawn.flat().find((card) => choice.selected.has(card.id));
          // None of them drawn any more (deleted by someone else while the question was open): the place the question kept
          // takes the focus (`useKeptPlace`), not the board's first card.
          const next =
            first === undefined
              ? undefined
              : (left.find((card) => laneOf(card) === laneOf(first)) ?? left[0]);
          void deleteMany(choice.selected).then(() => {
            choice.clear();
            if (next !== undefined) actions.focusItem.current?.(next.id);
          });
        }}
      />
    </>
  );
};

export default BoardView;
