/**
 * The List's columns (D-433, spec §3.2): which exist, their keys, the order and widths they stand in by default, and how a view's
 * kept order and widths are read. Pure: the codec (`view-state.ts`), the List (`use-list-columns.ts`) and Fields read it alike.
 *
 * - **Item is first and locked**: it is never hidden or moved, so no order names it; its width may change, and it takes the slack.
 * - **Keys come from outside** (an address, a saved view a later build wrote), and `constructor`, `toString` and `valueOf` match
 *   the key pattern (D-431): every lookup goes through a `Map` or `Object.hasOwn`, never `record[key]` on a plain object.
 * - **A project's own field is a column like these** (D-457, #2273): its key is `f:` and its id, its bounds every field's
 *   (`FIELD_BOUNDS`), its standard width its own (`OwnWidths`, by kind and name). An order names only the fields that left the
 *   place they stand in by themselves, after every other column in the project's order (`withFields`), so a view that never moved
 *   one says nothing of it, and a field made later stands last.
 * - **Merge rule** (review S16): keys missing from a kept order are appended at its end; a key no column has is ignored, never
 *   "unreadable"; a List view saved without `columns` was saved before this model, and the columns added with it stay hidden in
 *   it (`hiddenInLegacy`). Structural, never by time: a rename, a share or a copy changes a view's time, not what it says.
 */
import {
  SAVED_VIEW_COLUMN_WIDTH_MAX,
  SAVED_VIEW_COLUMN_WIDTH_MIN,
  SAVED_VIEW_COLUMN_WIDTH_STEP,
  isFieldRef,
} from '@purlay/types';
import type { SortKey } from '@purlay/types';
import { lengthPx } from '@purlay/tokens';
import type { PlainKey } from '../../../i18n/types';
import type { WorkGlyphName } from '../parts/work-glyph';

export interface ListColumn {
  readonly key: string;
  readonly label: PlainKey;
  /** What its head draws before its word, out of a screen reader's hearing (D-458): the kind of value the column holds. */
  readonly glyph: WorkGlyphName;
  /**
   * The standard width (its `size-list-*` token, D-387: one number for the stylesheet and the code), and the narrowest and widest
   * it may be, in px on the 4 px step.
   */
  readonly width: number;
  readonly min: number;
  readonly max: number;
  /** Shown in the standard List: the rest are what a view hides when it says nothing (`DEFAULT_HIDDEN`). */
  readonly shown: boolean;
  /** The key its head sorts by (D-432); none for a column no sort orders. */
  readonly sortKey?: SortKey;
  /** Draws a person: at or under the faces-only width, the face alone (spec §3.2). */
  readonly person?: true;
  /** Numbers, drawn against the column's end edge. */
  readonly end?: boolean;
  /** Added with this model (D-433): a List view saved before it, without `columns`, never showed it, so keeps it hidden. */
  readonly sinceModel?: true;
}

/** The locked first column: the item's key and title. */
export const ITEM_COLUMN = 'title';
/** The box that chooses a row: always first, 36 px, no key a view keeps. */
const BOX_COLUMN = 'check';
const BOX_WIDTH = lengthPx['space-9'];
/** The track at the head row's end that holds the "+" adding a field (D-457): as wide as the box's, and no column of its own. */
export const ADD_FIELD_TRACK = BOX_WIDTH;
/** The head cell of that track, as the keys that walk the heads name it. */
export const ADD_FIELD = 'add-field';
/** The item's labels (D-439): hidden until a view shows it. */
export const LABELS_COLUMN = 'labels';
/**
 * Item's standard width while Labels is drawn (spec §3.2, D-439): the launch set and Labels then come to 1 036 px, within the
 * 1 038 px a 1440 window with its sidebar gives the List's columns, so showing Labels never pins Item or scrolls the grid
 * sideways on its own. 312 since the Estimate column is 96, wide enough for its word beside its type icon. On the 4 px step.
 */
const ITEM_WIDTH_BESIDE_LABELS = 312;

const COLUMNS: readonly ListColumn[] = [
  {
    key: ITEM_COLUMN,
    label: 'projects.list.column.item',
    glyph: 'text',
    width: lengthPx['size-list-item'],
    min: 240,
    max: 720,
    shown: true,
    sortKey: 'title',
  },
  {
    key: 'status',
    label: 'projects.list.column.status',
    glyph: 'status',
    width: lengthPx['size-list-status'],
    min: 96,
    max: 240,
    shown: true,
    sortKey: 'status',
  },
  {
    key: 'assignee',
    label: 'projects.list.column.assignee',
    glyph: 'user',
    width: lengthPx['size-list-who'],
    min: 44,
    max: 280,
    shown: true,
    sortKey: 'assignee',
    person: true,
  },
  {
    key: 'start',
    label: 'projects.list.column.start',
    glyph: 'calendar',
    width: lengthPx['size-list-due'],
    min: 80,
    max: 160,
    shown: false,
    sortKey: 'start',
    sinceModel: true,
  },
  {
    key: 'due',
    label: 'projects.list.column.due',
    glyph: 'calendar',
    width: lengthPx['size-list-due'],
    min: 80,
    max: 160,
    shown: true,
    sortKey: 'due',
  },
  {
    key: 'priority',
    label: 'projects.list.column.priority',
    glyph: 'signal',
    width: lengthPx['size-list-prio'],
    min: 44,
    max: 180,
    shown: true,
    sortKey: 'priority',
  },
  {
    key: 'estimate',
    label: 'projects.list.column.estimate',
    glyph: 'clock',
    width: lengthPx['size-list-estimate'],
    min: 64,
    max: 140,
    shown: true,
    sortKey: 'estimate',
    end: true,
    sinceModel: true,
  },
  {
    key: LABELS_COLUMN,
    label: 'projects.list.column.labels',
    glyph: 'tag',
    width: lengthPx['size-list-labels'],
    min: 96,
    max: 360,
    shown: false,
    // Hidden by default (spec §3.2): beside it Item measures 314 at 1440 and long titles truncate, so showing it is a choice.
    sinceModel: true,
  },
  {
    key: 'createdBy',
    label: 'projects.list.column.createdBy',
    glyph: 'user',
    width: lengthPx['size-list-who'],
    min: 44,
    max: 240,
    shown: false,
    sortKey: 'createdBy',
    person: true,
  },
  {
    key: 'editedBy',
    label: 'projects.list.column.editedBy',
    glyph: 'user',
    width: lengthPx['size-list-who'],
    min: 44,
    max: 240,
    shown: false,
    person: true,
  },
  {
    key: 'edited',
    label: 'projects.list.column.edited',
    glyph: 'edit',
    width: lengthPx['size-list-due'],
    min: 80,
    max: 160,
    shown: false,
    sortKey: 'edited',
  },
];

/** Every column by its key, Item first, in the standard order. */
export const LIST_COLUMNS: ReadonlyMap<string, ListColumn> = new Map(
  COLUMNS.map((column) => [column.key, column]),
);

/** Whether a key can be a column's: the List's own, or a project's field, whether or not the project still has it. */
export const isColumnKey = (key: string): boolean => LIST_COLUMNS.has(key) || isFieldRef(key);

/** A column by a key from outside, or none: a key no column has (an inherited name among them) is no column. */
export const columnOf = (key: string): ListColumn | undefined => LIST_COLUMNS.get(key);

/** How narrow and how wide a project's field may be drawn, whatever its kind: narrow still shows the start of its name. */
const FIELD_BOUNDS: Pick<ListColumn, 'min' | 'max'> = { min: 80, max: 480 };

/** How narrow and how wide a column may be: its own bounds, or a field's; none for a key that can be no column. */
export const boundsOf = (key: string): Pick<ListColumn, 'min' | 'max'> | undefined =>
  isFieldRef(key) ? FIELD_BOUNDS : columnOf(key);

/** The columns that draw a person, in the standard order. */
export const PERSON_COLUMNS: readonly string[] = COLUMNS.filter((column) => column.person).map(
  (column) => column.key,
);

/** The columns past Item, in the order the standard List draws them. */
export const STANDARD_ORDER: readonly string[] = COLUMNS.slice(1).map((column) => column.key);

/** The columns added with this model, sorted: what a List view saved before it never showed (`sinceModel`). */
export const LEGACY_ADDED: readonly string[] = COLUMNS.filter((column) => column.sinceModel)
  .map((column) => column.key)
  .toSorted();

/**
 * A kept order as the List draws it: its known keys and the fields it places once each, Item left out, then every column it lacks,
 * in the standard order.
 */
export const columnOrder = (asked: readonly string[] | undefined): readonly string[] => {
  if (asked === undefined) return STANDARD_ORDER;
  const kept = [...new Set(asked)].filter((key) => key !== ITEM_COLUMN && isColumnKey(key));
  return [...kept, ...STANDARD_ORDER.filter((key) => !kept.includes(key))];
};

/**
 * An order with every field of the project in it (`fields`, their columns' keys in the project's order): those it places where it
 * places them, the rest after every column. A field the project no longer has is left out.
 */
export const withFields = (
  order: readonly string[],
  fields: readonly string[],
): readonly string[] => [
  ...order.filter((key) => !isFieldRef(key) || fields.includes(key)),
  ...fields.filter((key) => !order.includes(key)),
];

/**
 * What a view keeps of an order (`withFields`): the fields after its last shown column that would stand there by themselves left
 * out, so a field moved and moved back leaves no trace. A hidden column after them is out of sight, and counts for nothing.
 */
export const withoutStandingFields = (
  order: readonly string[],
  hidden: ReadonlySet<string>,
  fields: readonly string[],
): readonly string[] => {
  const seen = order.filter((key) => isFieldRef(key) || !hidden.has(key));
  let kept = seen.length;
  while (
    isFieldRef(seen[kept - 1] ?? '') &&
    withFields(seen.slice(0, kept - 1), fields).every((key, at) => key === seen[at])
  )
    kept -= 1;
  const standing = new Set(seen.slice(kept));
  return order.filter((key) => !standing.has(key));
};

/** The shown columns past Item, in order. */
export const shownOrder = (
  order: readonly string[],
  hidden: ReadonlySet<string>,
): readonly string[] => order.filter((key) => !hidden.has(key));

/**
 * `order` with the columns of `shown` written, in `shown`'s order, into the places those columns hold; every other column keeps its
 * own. An address names only the shown columns (`cols=`), so this is how it is read, and how Fields moves one (D-433).
 */
export const withShownOrder = (
  order: readonly string[],
  shown: readonly string[],
): readonly string[] => {
  const asked = new Set(shown);
  const queue = [...shown];
  return order.map((key) => (asked.has(key) ? (queue.shift() ?? key) : key));
};

/**
 * A shown column one shown place earlier (`-1`) or later (`1`), past any hidden column between: what the address can keep. The
 * same order for a hidden column, a key no column has, or a column at either end.
 */
export const movedAmongShown = (
  order: readonly string[],
  hidden: ReadonlySet<string>,
  key: string,
  step: -1 | 1,
): readonly string[] => {
  const shown = [...shownOrder(order, hidden)];
  const at = shown.indexOf(key);
  const to = at + step;
  const other = shown[to];
  if (at < 0 || other === undefined) return order;
  shown[to] = key;
  shown[at] = other;
  return withShownOrder(order, shown);
};

/**
 * A shown column dropped on a row of Fields: put just before that row's column, or, a hidden row's, before the next shown column
 * after it (at the end where none is). The same order for a hidden column, itself, or a key no column has.
 */
export const placedAmongShown = (
  order: readonly string[],
  hidden: ReadonlySet<string>,
  key: string,
  before: string,
): readonly string[] => {
  if (key === before || hidden.has(key) || !order.includes(key) || !order.includes(before))
    return order;
  const rest = shownOrder(order, hidden).filter((each) => each !== key);
  const next = order.slice(order.indexOf(before)).find((each) => rest.includes(each));
  const shown = [...rest];
  shown.splice(next === undefined ? shown.length : shown.indexOf(next), 0, key);
  return withShownOrder(order, shown);
};

/**
 * A shown column carried to a place among the shown columns past Item (`0` first), counted without it: where a head dropped among
 * the heads lands (D-440). The same order for a hidden column, a key no column has, or a place it already holds.
 */
export const placedAtShown = (
  order: readonly string[],
  hidden: ReadonlySet<string>,
  key: string,
  place: number,
): readonly string[] => {
  const shown = shownOrder(order, hidden);
  if (!shown.includes(key)) return order;
  const rest = shown.filter((each) => each !== key);
  const at = Math.max(0, Math.min(Math.trunc(place), rest.length));
  const next = [...rest.slice(0, at), key, ...rest.slice(at)];
  return next.every((each, index) => each === shown[index]) ? order : withShownOrder(order, next);
};

/**
 * A shown column's place as a person counts the List's columns, from 1 with Item first and the box not one: the place a moved
 * column's announcement names (D-433, D-440). 0 for a column not shown.
 */
export const shownPlace = (
  order: readonly string[],
  hidden: ReadonlySet<string>,
  key: string,
): number => [ITEM_COLUMN, ...shownOrder(order, hidden)].indexOf(key) + 1;

/** The columns drawn: the box, Item, then the shown ones in order (D-429's `aria-colindex` places). */
export const drawnColumns = (
  order: readonly string[],
  hidden: ReadonlySet<string>,
): readonly string[] => [BOX_COLUMN, ITEM_COLUMN, ...shownOrder(order, hidden)];

/**
 * The drawn columns whose cells the keys walk (D-446): every one but the box, whose choice is Space from any cell of the row,
 * so a walk along a row starts on Item.
 */
export const cellColumnsOf = (drawn: readonly string[]): readonly string[] =>
  drawn.filter((column) => column !== BOX_COLUMN);

/** The widths a view changed: `[key, px]` pairs sorted by key, none at its column's default. */
export type ColumnWidths = readonly (readonly [string, number])[];

/** What the List's columns are: the fields hidden, the order past Item, the widths changed. */
export interface ListColumnsState {
  readonly hidden: readonly string[];
  readonly order: readonly string[];
  readonly widths: ColumnWidths;
}

/** No width changed: one list, so a view that names none draws no row again for a new empty one. */
export const NO_WIDTHS: ColumnWidths = [];

const STEP = SAVED_VIEW_COLUMN_WIDTH_STEP;
const snap = (px: number): number => Math.round(px / STEP) * STEP;

/** A width for a column, on the step and within its bounds; none for a key no column has. */
export const snapWidth = (key: string, px: number): number | null => {
  const column = boundsOf(key);
  if (column === undefined || !Number.isFinite(px)) return null;
  const within = Math.min(
    Math.max(snap(px), column.min, SAVED_VIEW_COLUMN_WIDTH_MIN),
    column.max,
    SAVED_VIEW_COLUMN_WIDTH_MAX,
  );
  return within;
};

const sortedWidths = (pairs: Iterable<readonly [string, number]>): ColumnWidths =>
  [...pairs].toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

/** The standard widths of drawn tracks that are no List column, by key: a project's fields, the head's "+" (`columnTemplate`). */
export type OwnWidths = ReadonlyMap<string, number>;
export const NO_OWN_WIDTHS: OwnWidths = new Map();

/**
 * Width pairs as the List keeps them: known keys once, snapped, those at their default dropped; a field's only where `own` says
 * its standard, which an address and a definition do not know.
 */
const keptWidths = (
  pairs: Iterable<readonly [string, number]>,
  own: OwnWidths = NO_OWN_WIDTHS,
): ColumnWidths => {
  const kept = new Map<string, number>();
  for (const [key, px] of pairs) {
    const width = snapWidth(key, px);
    if (width !== null && width !== (own.get(key) ?? columnOf(key)?.width)) kept.set(key, width);
  }
  return sortedWidths(kept);
};

/**
 * A saved view's widths, read by its own entries alone and each key looked up in the column `Map` (`keptWidths`), so an inherited
 * or an own `constructor` never reads as a width.
 */
export const widthsOf = (record: Readonly<Record<string, number>> | undefined): ColumnWidths =>
  record === undefined ? [] : keptWidths(Object.entries(record));

/**
 * A column's standard width among the columns `drawn`: its token's, but Item's narrower while Labels is drawn beside it
 * (`ITEM_WIDTH_BESIDE_LABELS`). 0 for a key no column has.
 */
export const standardWidthOf = (key: string, drawn: readonly string[] = []): number =>
  key === ITEM_COLUMN && drawn.includes(LABELS_COLUMN)
    ? ITEM_WIDTH_BESIDE_LABELS
    : (columnOf(key)?.width ?? 0);

/** A column's width among the columns `drawn`: the view's, else its standard one there (a field's in `own`). */
export const widthOf = (
  widths: ColumnWidths,
  key: string,
  drawn?: readonly string[],
  own: OwnWidths = NO_OWN_WIDTHS,
): number =>
  widths.find(([each]) => each === key)?.[1] ?? own.get(key) ?? standardWidthOf(key, drawn);

/** The widths with one column's changed, or back to its default (`null`). */
export const withWidth = (
  widths: ColumnWidths,
  key: string,
  px: number | null,
  own: OwnWidths = NO_OWN_WIDTHS,
): ColumnWidths => {
  if (!isColumnKey(key)) return widths;
  const others = widths.filter(([each]) => each !== key);
  return px === null ? others : keptWidths([...others, [key, px]], own);
};

/** The widths as a definition keeps them (`columns.widths`), or none where nothing changed. */
export const widthsRecord = (widths: ColumnWidths): Record<string, number> | undefined =>
  widths.length === 0 ? undefined : Object.fromEntries(widths);

const WIDTH_LIST = ',';
const WIDTH_PAIR = '.';

/** The widths as the address writes them (`w=due.120,title.440`), or none. */
export const widthsAddress = (widths: ColumnWidths): string | null =>
  widths.length === 0
    ? null
    : widths.map(([key, px]) => `${key}${WIDTH_PAIR}${String(px)}`).join(WIDTH_LIST);

/** The widths an address names: pairs of a known key and a whole number, the rest dropped. */
export const widthsIn = (written: string): ColumnWidths =>
  keptWidths(
    written.split(WIDTH_LIST).flatMap((pair) => {
      const [key = '', px = ''] = pair.split(WIDTH_PAIR);
      return /^\d{1,4}$/.test(px) ? [[key, Number(px)] as const] : [];
    }),
  );

/** Item's share of a frame its pinned width may take, and the pinned columns' share above which nothing is pinned (review S8). */
const ITEM_PINNED_SHARE = 0.4;
const PINNED_MAX_SHARE = 0.5;

/** The widest a pinned Item is drawn in a frame: 40 % of it, on the step. */
const pinnedItemCap = (frame: number): number =>
  Math.floor((frame * ITEM_PINNED_SHARE) / STEP) * STEP;

/**
 * The grid's columns as one CSS value (`--cols`) and whether the box and Item are pinned: only when the columns are wider than the
 * frame, Item then at most 40 % of it, and never when the pinned columns would take more than half of it. `own` holds the
 * standard widths of the drawn tracks no List column is (a project's fields and the head's "+" that adds one, D-457), counted in
 * the room the columns take.
 */
export const columnTemplate = (
  drawn: readonly string[],
  widths: ColumnWidths,
  frame: number,
  own: OwnWidths = NO_OWN_WIDTHS,
): {
  readonly template: string;
  readonly pinned: boolean;
  readonly width: number;
  /** How wide the pinned box and Item are, 0 when nothing is pinned. */
  readonly pinnedWidth: number;
} => {
  const item = widthOf(widths, ITEM_COLUMN, drawn);
  const trackOf = (key: string): number =>
    key === BOX_COLUMN ? BOX_WIDTH : widthOf(widths, key, drawn, own);
  const total = drawn.reduce((sum, key) => sum + trackOf(key), 0);
  const capped = Math.min(item, pinnedItemCap(frame));
  const pinned = frame > 0 && total > frame && BOX_WIDTH + capped <= frame * PINNED_MAX_SHARE;
  const template = drawn
    .map((key) =>
      key === ITEM_COLUMN
        ? `minmax(${String(pinned ? capped : item)}px, 1fr)`
        : `${String(trackOf(key))}px`,
    )
    .join(' ');
  return {
    template,
    pinned,
    width: total - item + (pinned ? capped : item),
    pinnedWidth: pinned ? BOX_WIDTH + capped : 0,
  };
};

/**
 * Where a column's resize grip stands and how far a drag of it goes (D-440, spec §4.1): always on the edge that moves when the
 * column's width changes, so the edge stays under the pointer.
 *
 * - **Room to spare** (the columns narrower than the frame): Item takes the slack, so every column after it is held against the
 *   frame's right edge and its *start* edge moves. Its grip is there, and a drag grows it only by the slack: past that Item would
 *   be at its own width and the columns would run on past the frame, the edge no longer under the pointer. Item has no grip then:
 *   it is as wide as the room left, whatever its width says. The width mode still sets it.
 * - **No room** (the columns as wide as the frame or wider, Item at its width or pinned): the columns stand from the left, so the
 *   grip is on the *end* edge, Item's too, and a drag narrows a column only until the columns fit; a pinned Item widens only to
 *   its pinned cap (40 % of the frame).
 *
 * Every bound is on the 4 px step and within the column's own. None for the box or a key no column has.
 */
export interface ColumnGrip {
  readonly edge: 'start' | 'end';
  /** The width a drag starts from: as the column is drawn. */
  readonly from: number;
  readonly least: number;
  readonly most: number;
}

const stepDown = (px: number): number => Math.floor(px / STEP) * STEP;
const stepUp = (px: number): number => Math.ceil(px / STEP) * STEP;

export const gripOf = (
  drawn: readonly string[],
  widths: ColumnWidths,
  frame: number,
  key: string,
  own: OwnWidths = NO_OWN_WIDTHS,
): ColumnGrip | null => {
  const column = boundsOf(key);
  if (column === undefined || !drawn.includes(key)) return null;
  const { width: total, pinned } = columnTemplate(drawn, widths, frame, own);
  const set = widthOf(widths, key, drawn, own);
  if (frame > total) {
    if (key === ITEM_COLUMN) return null;
    return {
      edge: 'start',
      from: set,
      least: column.min,
      most: Math.max(set, Math.min(column.max, stepDown(set + frame - total))),
    };
  }
  const cap = pinnedItemCap(frame);
  const from = key === ITEM_COLUMN && pinned ? Math.min(set, cap) : set;
  const most =
    key === ITEM_COLUMN && pinned ? Math.max(from, Math.min(column.max, cap)) : column.max;
  return {
    edge: 'end',
    from,
    least: Math.min(from, Math.max(column.min, stepUp(from - (total - frame)))),
    most,
  };
};

/** The width a grip dragged `dx` px to the right asks: on the step, within the grip's bounds. */
export const draggedWidth = (grip: ColumnGrip, dx: number): number => {
  const asked = grip.edge === 'end' ? grip.from + dx : grip.from - dx;
  return Math.min(Math.max(snap(asked), grip.least), grip.most);
};

/**
 * How many label chips a Labels cell of `width` draws before "+n" (spec §3.2): at least one, then one for each 84 px a chip and
 * its gap take once the cell's 16 px of padding and the 8 px "+n" needs are set aside; known from the width, never measured.
 */
const LABEL_CHIP_ROOM = 84;
const LABELS_CELL_ROOM = 24;
export const labelChipsFit = (width: number): number =>
  Math.max(1, Math.floor((width - LABELS_CELL_ROOM) / LABEL_CHIP_ROOM));

/** One step of the width mode from the keyboard (D-440): 4 px, or 32 with Shift, within the column's bounds. */
export const WIDTH_STEP = STEP;
export const WIDTH_STEP_LARGE = 32;

/**
 * Hidden fields written before this model (a List view without `columns`, a List link with `fields=`) as the List reads them, sorted:
 * the columns added with the model hidden too, since what wrote them had none of them to show. Every other key keeps its meaning.
 */
export const hiddenInLegacy = (hidden: readonly string[]): readonly string[] =>
  [...new Set([...hidden, ...LEGACY_ADDED])].toSorted();

/**
 * Hidden fields a List view kept with its columns, read with every column hidden by default that its order does not name hidden
 * too, sorted. Its order names every column the build that saved it had (`savedColumnsOf` writes the whole order), so such a
 * column came after the view was saved, and the view, which never showed it, keeps it out (Labels, D-439). Structural, as
 * `hiddenInLegacy`: a column a view's order names keeps whatever the view says of it.
 */
export const hiddenSinceSaved = (
  hidden: readonly string[],
  order: readonly string[],
): readonly string[] => {
  const named = new Set(order);
  const later = COLUMNS.filter((column) => !column.shown && !named.has(column.key)).map(
    (column) => column.key,
  );
  return [...new Set([...hidden, ...later])].toSorted();
};

/** Whether kept columns name a key this build has no column for: a later build's, which Save here would drop (D-431). */
export const keepsUnknownColumns = (
  columns:
    | { readonly order?: readonly string[]; readonly widths?: Readonly<Record<string, number>> }
    | undefined,
): boolean =>
  columns !== undefined &&
  [...(columns.order ?? []), ...Object.keys(columns.widths ?? {})].some((key) => !isColumnKey(key));
