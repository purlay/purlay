/**
 * The ways one project is seen (D-366, design §6.17): every view draws from the project's snapshot, which the screen holds, so a
 * view is given the items and the work around them — the project's shape, the people, the change that is shown at once, what
 * is open in the panel — and derives its own shape (a tree, columns) in the browser. A view is one file of its own, loaded the
 * first time it is chosen, named here, its choice in the address (`?view=`).
 */
import {
  isFieldRef,
  type ItemGrouping,
  type ProjectViewKindStored,
  type SavedCalcs,
  type SavedViewDensity,
  type TreeGrouping,
  type TreeSort,
} from '@purlay/types';
import { isApiError } from '../../../data/errors';
import type { ShippedViewKind } from './shipped-views';
import type { ViewLanes } from './board-lanes';
import { chainIn } from './sort-chain';
import type { PlainKey } from '../../../i18n/types';
import type { WorkGlyphName } from '../parts/work-glyph';
import type { OptimisticChanges } from '../optimistic-change';
import type { Only, WorkRights } from '../project-work';
import type {
  BlockedByOpenItemDetails,
  LinkedItem,
  WorkItemLink,
  ProjectDetail,
  ProjectField,
  ProjectLabel,
  SnapshotItem,
  UpdateWorkItemRequest,
  WorkspaceMember,
} from '@purlay/types';
import type { Loads } from './view-chunks';
import type { ColumnWidths, ListColumnsState } from './list-columns';
import type { BlockedEntry } from '../blocking';
import type { ConflictField } from '../conflict';
import type { ItemField } from '../keys';
import type { ValuesPatch } from '../fields/field-values';

/** How a change ended for the view that asked: taken by the server, or not (refused, or another person's write kept). */
export type ChangeEnd = 'accepted' | 'refused';

/** Who is said to have changed a field meanwhile: somebody by name, somebody nobody knows, or the person themselves. */
export type ConflictWriter = { readonly displayName: string } | 'oneself' | null;

/**
 * A write the person did not see, since they began, of a field their change sets too (spec §7.4): the value it left stands, and
 * the person decides whether it stays.
 */
interface FieldConflict {
  /** The item as it now is, their value in it. */
  readonly current: SnapshotItem;
  /** The fields both changed. */
  readonly fields: readonly ConflictField[];
  /** Who wrote it last, where the project knows them; `oneself`, from another tab, is not named. */
  readonly by: ConflictWriter;
  /** Use mine: the person's change sent again, against the item as it now is. */
  readonly useMine: () => void;
}

/**
 * A piece of a sentence the List says: plain words, a person's name (kept on one line) or a value (named in the ink), so the
 * name and the values read first.
 */
export interface Phrase {
  readonly text: string;
  readonly mark: 'plain' | 'name' | 'value';
}
export type Sentence = readonly Phrase[];

/** What a conflict says: whose value stands, and that the person's was not saved. */
export interface ConflictWords {
  readonly theirs: Sentence;
  readonly mine: Sentence;
  /** The last write was the person's own: what stands is not called somebody's. */
  readonly own?: boolean;
}

/** A sentence's words, as a toast or a screen reader's text says them. */
export const plainOf = (sentence: Sentence): string =>
  sentence.map((phrase) => phrase.text).join('');

/**
 * How the view said a conflict: always on the note line under the row (D-458), which the screen keeps until it is answered.
 * Whether that line asks as a dialog, the person still on the cell, is the view's own.
 */
export interface ConflictSaid {
  readonly words: ConflictWords;
}

/**
 * What the view that asked for a change says itself, instead of the screen beside its row (a cell edited in place, D-448):
 * `unsent`, a change that never reached the server, in its own toast with Try again; `conflict`, a field another person changed
 * meanwhile, which `conflict` says and reports how. `reread` is Try again's: the item is read first, and a change it already
 * holds is saved as it is (spec §7.8). `refusal` tells which refusals the view says itself, whatever they are.
 */
export interface SaidByView {
  readonly unsent?: boolean;
  readonly refusal?: (failure: unknown) => boolean;
  readonly conflict?: (conflict: FieldConflict) => ConflictSaid;
  readonly reread?: boolean;
}

/**
 * A change a view asks for: what the row shows at once, and what is sent; `then` hears how it ended, so what says a change
 * was made (a toast with Undo) waits for the server to take it, and a refusal is never first told as a success. A refusal
 * comes with its failure, for the view that says it itself (`byView`). `seen` is the item as the person saw it when they began
 * an edit (an editor opened), which the change is guarded against; without it, against the item as it is as the change leaves.
 */
export type ItemChange = (
  item: SnapshotItem,
  shown: Partial<
    Pick<
      SnapshotItem,
      | 'title'
      | 'statusId'
      | 'state'
      | 'assigneeId'
      | 'priority'
      | 'startsOn'
      | 'dueOn'
      | 'estimateMinutes'
      | 'labelRefs'
      | 'parentId'
      | 'rank'
    >
  > & {
    /** The project's fields it sets, by their places (D-457): laid over the row one by one, never as the whole record. */
    readonly values?: ValuesPatch;
  },
  request: UpdateWorkItemRequest,
  then?: (end: ChangeEnd, failure?: unknown) => void,
  byView?: SaidByView,
  seen?: SnapshotItem,
) => void;

/**
 * A finish refused over open blockers (`409 BLOCKED_BY_OPEN_ITEM`, D-378): what holds it back, whether the person may finish it
 * anyway, and the change they asked for, which Finish anyway sends again with a reason.
 */
export interface BlockedRefusal {
  readonly blockers: BlockedByOpenItemDetails['blockers'];
  readonly count: number;
  readonly mayOverride: boolean;
  readonly shown: Parameters<ItemChange>[1];
  readonly request: UpdateWorkItemRequest;
}

/** The refusal of a finish over open blockers a failed change carries, with the change asked for; none for another failure. */
export const blockedRefusalOf = (
  failure: unknown,
  { shown, request }: Pick<BlockedRefusal, 'shown' | 'request'>,
): BlockedRefusal | undefined =>
  isApiError(failure) && failure.blocked !== null
    ? { ...failure.blocked, shown, request }
    : undefined;

/** A note beside an item: its words, a second line under them where there is one, and whether it is a refusal. */
export interface Note {
  readonly words: string;
  readonly more?: string | undefined;
  readonly refused: boolean;
  /** Said already, by the one toast of a run of many: it is drawn beside the item, with no toast and nothing said of its own. */
  readonly said?: boolean | undefined;
  /** A refused finish over open blockers: kept until dismissed or the row's next change, with its line under the row. */
  readonly blocked?: BlockedRefusal | undefined;
  /**
   * A same-field conflict of a List cell (spec §7.4, D-458): kept until Keep theirs, Use mine or the row's next change, said by
   * its note line under the row alone, never by a toast as well; `words` are the line's, `words`/`more` above their plain text.
   */
  readonly conflict?: { readonly useMine: () => void; readonly words: ConflictWords } | undefined;
}

/** The project's items and what is drawn around them, from the screen: what every view of a project draws from. */
export interface ProjectWork {
  readonly project: ProjectDetail;
  readonly items: readonly SnapshotItem[];
  /**
   * Every item of the project, whatever the search or the filter leaves in `items`: what a stage's progress is counted over,
   * so a filtered stage never reads as one with nothing done. Absent, or the same list as `items`, while nothing is filtered.
   */
  readonly allItems?: readonly SnapshotItem[];
  /**
   * Whether a search, Mine, Overdue or a clause of More filters narrows `items`: then the List shows what was found inside folded
   * branches. Hiding the finished alone narrows without finding, and leaves the person's folds as they are.
   */
  readonly finding?: boolean;
  readonly members: readonly WorkspaceMember[];
  /** What the viewer may change here: a guest and an archived project see the views without their edit controls. */
  readonly rights: WorkRights;
  /** The viewer's own day, which overdue is judged against. */
  readonly today: string;
  /**
   * What is said beside an item's row: why a change of it was refused, or that it changed meanwhile; a container's
   * refusal has a second line, what to do then.
   */
  readonly notes: ReadonlyMap<string, Note>;
  /** Items whose refused change is moving back now: a view plays `move-back` on their row once. */
  readonly movingBack: ReadonlySet<string>;
  /**
   * The screen's one way of changing its items at once (`optimistic-change.ts`): the views and the panel share it, so one
   * person's changes to an item go one after another, each against the item as their own last write left it, and are never
   * refused as somebody else's.
   */
  readonly changes: OptimisticChanges;
  /**
   * Whether these are the items in no project, drawn as a project (`no-project.ts`): nothing sits under another, and `changes`
   * speak to the server as it takes them for those items.
   */
  readonly noProject: boolean;
  /**
   * What blocks what (`blocking.ts`, plan G2.6): each open item with an open blocker, and how many open items each holds back.
   * Rows read primitives out of them, so a row is drawn again only when its own count or first blocker changes.
   */
  readonly blockedBy: ReadonlyMap<string, BlockedEntry>;
  readonly blocks: ReadonlyMap<string, number>;
  /** The snapshot's links and the items at their far ends, which a block's refusal names its items from (D-378). */
  readonly links: readonly WorkItemLink[];
  readonly linkedItems: readonly LinkedItem[];
  /**
   * The project's labels in its order (D-439), which the items' `labelRefs` count into; none for a project with none, and for
   * No project, whose items wear none. The same list until a label is made, renamed or taken away.
   */
  readonly labels: readonly ProjectLabel[];
  /**
   * The project's own fields in its order (D-457), which the items' `values` are keyed into by place; none for a project with
   * none, and for No project, whose items hold none. The same list until a field or an option is made, changed or taken away.
   */
  readonly fields: readonly ProjectField[];
}

/** How the address asks a view to show the items: grouped, sorted, and the item open in the panel. */
export interface WorkView {
  readonly grouping: TreeGrouping | null;
  readonly sort: TreeSort;
  /** The item open in the panel, if one is. */
  readonly openId: string | null;
  /** The fields the view hides (`parts/view-fields.ts`): the List's columns it does not draw; left out, the default set. */
  readonly hidden?: ReadonlySet<string>;
  /** The List's columns past Item in their order, and the widths a view changed (D-433); left out, the standard List's. */
  readonly order?: readonly string[];
  readonly widths?: ColumnWidths;
  /** How much air a List gives its rows and a Board its cards (D-394, D-436); left out, comfortable. */
  readonly density?: SavedViewDensity;
  /** The Board's columns the view leaves out (D-464); left out, every column. */
  readonly lanes?: ViewLanes;
  /** The List's calculations under its fields that differ from their defaults (F8); left out, every field's default. */
  readonly calcs?: SavedCalcs;
  /** The project's fields a Board's cards show, by their columns' keys (`card-fields.ts`, F7); left out, none. */
  readonly card?: ReadonlySet<string>;
  /**
   * Which tab is shown: a standard view's kind or a saved view's id. A Timeline keeps its zoom and tray per view under it
   * (D-398); left out, the view's kind.
   */
  readonly id?: string;
}

/**
 * What a view and the panel do to the project's items, through the screen: one object for as long as the screen shows the
 * project, so a row that holds it is never drawn again because of it.
 */
/** What the panel opens on, asked for with the item: its due date's field (D), another field (D-531), or its add line for a sub-item. */
export type PanelAsk = 'due' | 'sub-item' | ItemField;

export type NoteRefused = (
  item: SnapshotItem,
  asked: Pick<BlockedRefusal, 'shown' | 'request'>,
  failure: unknown,
) => void;

export interface WorkActions {
  /** Opens the item in the panel, with `ask` open there where it is given. */
  readonly open: (itemId: string, ask?: PanelAsk) => void;
  /** Opens an item a link names: in this project's panel, or on its own project's screen (`null`: in no project). */
  readonly openLinked: (itemId: string, projectId: string | null) => void;
  /** Opens Finish anyway for an item whose finish was refused over open blockers (the lead's, an owner's, an admin's). */
  readonly finishAnyway: (itemId: string, refusal: BlockedRefusal) => void;
  /** Makes a copy of an item, with what is under it where asked (D-526); offered by the item's menu to who may. */
  readonly duplicate?: (item: SnapshotItem, subItems: boolean) => void;
  /** Opens Save as a template for an item (D-516); offered by the item's menu to who may. */
  readonly saveAsTemplate?: (itemId: string) => void;
  /** Opens how an item repeats, or sets one to (D-521); offered by the item's menu to who may, and by its panel where it does. */
  readonly repeat?: (itemId: string) => void;
  /** Opens the person's own reminders on an item (D-522); offered by its menu, and by its panel where there is one. */
  readonly remind?: (itemId: string) => void;
  readonly change: ItemChange;
  /** Puts beside an item why a run of many left it out, as a single change's refusal is put there; the run's toast says it. */
  readonly noteRefused: NoteRefused;
  readonly movedBack: (itemId: string) => void;
  /** Takes away what is said beside an item: a refusal the person has read and dismissed. */
  readonly dismissNote: (itemId: string) => void;
  /** Keeps what is said beside these items, in place of those kept before, whose words go: for as long as the bar speaks of them. */
  readonly keepNotes: (itemIds: ReadonlySet<string>) => void;
  /** Opens the add row at the project's top for its stage (the design's Add stage); absent where the viewer may not add one. */
  readonly addContainer?: () => void;
  /** Opens New item's window, on the kind it makes; absent where the viewer may make no item. */
  readonly newItem?: () => void;
  /** Where the view puts focus on an item's row or card when the panel closes; set by the view once it is drawn. */
  readonly focusItem: { current: ((itemId: string) => void) | null };
  /**
   * Sorts the view by a chain (D-432), as the Sort menu does: the address changes, and the new order is said politely. Absent
   * where the view's sort cannot be changed from inside it.
   */
  readonly sortBy?: (sort: TreeSort) => void;
  /**
   * Changes the List's columns from its heads (D-440), as Fields does (D-433): the address changes, and `words` are said politely.
   * Absent where the view's columns cannot be changed from inside it.
   */
  readonly columnsBy?: (columns: ListColumnsState, words: string) => void;
  /**
   * Groups the view (D-445), as the Group menu does: the address changes, and the view says the new grouping politely. Absent
   * where the view's grouping cannot be changed from inside it.
   */
  readonly groupBy?: (grouping: TreeGrouping | null) => void;
  /**
   * Hides or shows the Board's columns (D-464), from a column's menu and the hidden columns' menu: the address changes, and
   * `words` are said politely. Absent where the view's columns cannot be changed from inside it.
   */
  readonly lanesBy?: (lanes: ViewLanes | undefined, words: string) => void;
  /**
   * Changes the List's calculations under its fields (F8), from the bottom row: the address changes, and `words` are said
   * politely. Absent where the view cannot be changed from inside it.
   */
  readonly calcsBy?: (calcs: SavedCalcs | undefined, words: string) => void;
  /** Folds (`true`) or opens every group the List draws, on this device: the Group menu's Fold every group. Set by the view. */
  readonly foldGroups?: { current: ((fold: boolean) => void) | null };
  /** Says a line politely, on the screen's own live line: an item that left the view under an open menu (`kept-place.ts`). */
  readonly say?: (words: string) => void;
  /** Opens the view down to an item that moved, without taking the focus (the List unfolds its stage); set by the view. */
  readonly revealItem?: { current: ((itemId: string) => void) | null };
  /**
   * The item after (`1`) or before (`-1`) this one in the view's order, as it is drawn — what J and K open in the panel; `null`
   * at an end. Set by the view.
   */
  readonly stepItem?: { current: ((itemId: string, by: 1 | -1) => string | null) | null };
  /**
   * Brings an item into sight where the view draws it, opening what holds it (from `parentId`, as the item may be newer than
   * the view's last drawing), without taking the focus: an item just made elsewhere (New item) is shown where it landed. Set
   * by the view.
   */
  readonly showItem?: {
    current: ((itemId: string, parentId: string | null) => void) | null;
  };
}

export interface ProjectViewProps {
  readonly work: ProjectWork;
  readonly view: WorkView;
  readonly actions: WorkActions;
  /** The same items as `work.items`: what tells the switch these are a view's props. */
  readonly items: readonly SnapshotItem[];
  /** What the view is, for a screen reader: the project's name. */
  readonly label: string;
}

/**
 * A standard view (views spec §3): fixed for every project, in the bar's order. A stage that builds one (Timeline, Calendar,
 * Workload) declares it here, in `SHIPPED_VIEW_KINDS` (D-397) and in `BUILT_PROJECT_VIEW_KINDS`, and takes it out of `UPCOMING_VIEWS`; the bar's tabs and the
 * New view form list exactly what is declared here. Only "+ View"'s menu names a type not built yet, disabled, with the release
 * it comes in (D-389, amending D-377).
 */
export interface StandardView extends Loads<ProjectViewProps> {
  readonly id: ShippedViewKind;
  readonly label: PlainKey;
  readonly glyph: WorkGlyphName;
}

/** The address's name for the view. */
export const VIEW_PARAM = 'view';

export const PROJECT_VIEWS: readonly [StandardView, ...StandardView[]] = [
  { id: 'list', label: 'projects.view.list', glyph: 'list', load: () => import('./tree-view') },
  { id: 'board', label: 'projects.view.board', glyph: 'board', load: () => import('./board-view') },
  {
    id: 'timeline',
    label: 'projects.view.timeline',
    glyph: 'timeline',
    load: () => import('./timeline-view'),
  },
  {
    id: 'calendar',
    label: 'projects.view.calendar',
    glyph: 'calendar',
    load: () => import('./calendar-view'),
  },
];

/** A view type not built yet: "+ View"'s menu lists it, disabled, never the bar (D-389). */
export interface UpcomingView {
  readonly id: Exclude<ProjectViewKindStored, ShippedViewKind>;
  readonly label: PlainKey;
  readonly glyph: WorkGlyphName;
}

/** The release the upcoming types are planned for: the one place it is said, so a changed plan changes one word. */
export const UPCOMING_VIEWS_RELEASE = '0.11';

export const UPCOMING_VIEWS: readonly UpcomingView[] = [];

/** The standard view of that kind. */
export const standardView = (kind: ShippedViewKind): StandardView =>
  PROJECT_VIEWS.find((view) => view.id === kind) ?? PROJECT_VIEWS[0];

export const GROUPINGS: readonly ItemGrouping[] = [
  'status',
  'assignee',
  'stage',
  'priority',
  'due',
  'label',
];
/**
 * A grouping as written down (an address's `group=`, a saved view's `group`): one of the List's own, or any project's field by
 * `f:` and its id (D-457, F6), which the screen reads against the project's fields (`known-fields.ts`); none for anything else.
 */
export const groupingOf = (named: string | null | undefined): TreeGrouping | null =>
  named !== null && named !== undefined && isFieldRef(named)
    ? named
    : (GROUPINGS.find((grouping) => grouping === named) ?? null);

/** The grouping an address names (`?group=`), none for anything else. */
export const groupingIn = (search: string): TreeGrouping | null =>
  groupingOf(new URLSearchParams(search).get('group'));

/**
 * The chain of sorts an address names (`?sort=due`, `?sort=priority.desc,due.asc`, D-432), the manual order for none; an old
 * address's `sort=created` still opens.
 */
export const sortIn = (search: string): TreeSort =>
  chainIn(new URLSearchParams(search).get('sort'));

/** The filter in the address (`?only=mine|overdue`), or none. */
const ONLY_PARAM = 'only';
export const onlyIn = (search: string): Only | null => {
  const named = new URLSearchParams(search).get(ONLY_PARAM);
  return named === 'mine' || named === 'overdue' ? named : null;
};
