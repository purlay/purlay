/**
 * A project's items as its views draw them (D-366, design §6.17, §6.25): the tree, the rows a tree shows with some branches
 * open, groups across levels, the sorts, and the open overdue items under a parent. Pure functions over the project's
 * snapshot (`ProjectSnapshot`), so the browser derives every view from the one answer it holds, and a test reads each rule
 * case by case. Every sort is stable: items that compare equal keep the order they were numbered in.
 */
import {
  WORK_ITEM_PRIORITIES,
  type ProjectLabel,
  type SnapshotItem,
  type WorkItemLink,
  type WorkItemPriority,
  type WorkItemState,
} from './projects';
import { addDays, mondayOf } from './projects-dashboard';
import {
  comparePlaces,
  fieldGroupKeyOf,
  fieldRules,
  fieldSortReader,
  fieldValuesAlike,
} from './projects-field-views';
import type { ProjectField } from './projects-fields';
import { isOverdue } from './projects-health';
import { isFieldRef, type FieldClause, type FieldRef } from './projects-views';

/**
 * A key a list is sorted by (D-432): the priority (urgent first, none last, design §6.34), the due day, the start, when it was
 * made, its title, what is left of it, its status (in the project's order), its assignee and who made it (by name), its estimate,
 * and when it was last changed; or one of the project's own fields, `f:` and its id (D-457, `projects-field-views.ts`).
 */
export type SortKey = ItemSortKey | FieldRef;

/** A key of the item's own facts, as `SortKey` names them. */
export type ItemSortKey =
  | 'priority'
  | 'due'
  | 'start'
  | 'created'
  | 'title'
  | 'remaining'
  | 'status'
  | 'assignee'
  | 'estimate'
  | 'edited'
  | 'createdBy';

export type SortDirection = 'asc' | 'desc';

/** One key of a chain of sorts, and which way it reads. */
export interface SortLink {
  readonly key: SortKey;
  readonly dir: SortDirection;
}

/**
 * What a list is sorted by (D-432): a chain of up to `TREE_SORTS_MAX` keys, each breaking the ties of the one before; none at
 * all is the manual order people set by hand (design §6.28).
 */
export type TreeSort = readonly SortLink[];

/** The longest chain of sorts: a key, what breaks its ties, and what breaks theirs. */
export const TREE_SORTS_MAX = 3;

/** The manual order: no key at all. */
export const MANUAL_ORDER: TreeSort = [];

/**
 * The way a key reads first, where a person expects it: the most urgent priority and the latest change first, every other key
 * from the smallest (the earliest day, A before Z, the first status, the shortest estimate).
 */
export const naturalDirection = (key: SortKey): SortDirection =>
  key === 'priority' || key === 'edited' ? 'desc' : 'asc';

/**
 * What is grouped by: its status, its assignee, the item at the top of its branch (a stage), its priority, when it is due
 * (`dueBucketOf`), its first label (D-439), or one of the project's own select, person or checkbox fields (D-457, F6).
 */
export type TreeGrouping = ItemGrouping | FieldRef;

/** A grouping by the item's own facts, as `TreeGrouping` names them. */
export type ItemGrouping = 'status' | 'assignee' | 'stage' | 'priority' | 'due' | 'label';

/**
 * The id of the label an item wears first (D-439), which a List grouped by label puts it under: its first `labelRefs` place
 * read in the project's `labels`; none for an item that wears none, or a place the list does not hold.
 */
export const firstLabelId = (
  item: Pick<SnapshotItem, 'labelRefs'>,
  labels: readonly Pick<ProjectLabel, 'id'>[],
): string | null => {
  const first = item.labelRefs?.[0];
  return first === undefined ? null : (labels[first]?.id ?? null);
};

/** The labels an item wears, in its order, read from the project's (`labelRefs`); a place the project's list lacks is left out. */
export const labelsWorn = <Label>(
  item: { readonly labelRefs?: readonly number[] | undefined },
  labels: readonly Label[],
): Label[] =>
  (item.labelRefs ?? []).flatMap((ref) => {
    const label = labels[ref];
    return label === undefined ? [] : [label];
  });

/** The priorities' groups, the most urgent first; an item with no priority is in the group of none, last. */
export const PRIORITY_GROUPS: readonly Exclude<WorkItemPriority, 'none'>[] = [
  'urgent',
  'high',
  'medium',
  'low',
];

/**
 * When an item is due, as the List groups it (D-445), in the groups' order: late, today, the rest of this week, next week,
 * later, and finished work whose day has passed; an item with no due date is in the group of none, last.
 */
export const DUE_BUCKETS = [
  'overdue',
  'today',
  'this_week',
  'next_week',
  'later',
  'earlier',
] as const;
export type DueBucket = (typeof DUE_BUCKETS)[number];

/**
 * The due group an item is in on `today`, the workspace's day (D-375): open work due before it is Overdue, finished work due
 * before it is Earlier (finished work is never late); the weeks run Monday to Sunday, for every viewer alike, as the day
 * picker's Next week does. None for an item with no due date.
 */
export const dueBucketOf = (
  item: { readonly state: WorkItemState; readonly dueOn: string | null },
  today: string,
): DueBucket | null => {
  const due = item.dueOn;
  if (due === null) return null;
  if (due < today) return isOverdue(item, today) ? 'overdue' : 'earlier';
  if (due === today) return 'today';
  const sunday = addDays(mondayOf(today), 6);
  if (due <= sunday) return 'this_week';
  return due <= addDays(sunday, 7) ? 'next_week' : 'later';
};

/** Titles compared as a person reads them, in their language: `new Intl.Collator(locale).compare` in the browser. */
export type CompareTitles = (a: string, b: string) => number;

/**
 * What a sort reads beyond the items themselves: titles and names compared in the reader's language, a status's place in the
 * project's order, and a person's name. A status the project does not list sorts last; a person nobody can name (none, or one
 * the workspace no longer lists) sorts with nobody, last.
 */
export interface SortContext {
  readonly compareTitles: CompareTitles;
  readonly statusPlace?: (statusId: string) => number | undefined;
  readonly nameOf?: (personId: string) => string | undefined;
  /** The project's own fields in its order (D-457), which a sort or a grouping by a field reads; none, and such a key orders nothing. */
  readonly fields?: readonly ProjectField[];
}

type Compare = (a: SnapshotItem, b: SnapshotItem) => number;

/** A key's own order, one way or the other; a missing value sorts last either way. */
const byNullable = <Value>(
  value: (item: SnapshotItem) => Value | null,
  compare: (a: Value, b: Value) => number,
  dir: SortDirection = 'asc',
): Compare => {
  const way = dir === 'asc' ? 1 : -1;
  return (a, b) => {
    const left = value(a);
    const right = value(b);
    if (left === null && right === null) return 0;
    if (left === null) return 1;
    if (right === null) return -1;
    return way * compare(left, right);
  };
};

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const byNumber = (a: number, b: number): number => a - b;

/** Lowest first, as `WORK_ITEM_PRIORITIES` holds them; none is no priority at all, so it is a missing value. */
const priorityPlace = new Map<WorkItemPriority, number>(
  WORK_ITEM_PRIORITIES.map((priority, at) => [priority, at]),
);
const priorityOf = (item: SnapshotItem): number | null =>
  item.priority === 'none' ? null : (priorityPlace.get(item.priority) ?? null);

/** Siblings in the manual order: by rank, compared byte by byte as the database compares it, ties by id (design §6.28). */
const byRank: Compare = (a, b) => byText(a.rank, b.rank) || byText(a.id, b.id);

/** The order the project numbered its items in, the id settling what is left. */
const byNumbered: Compare = (a, b) => a.number - b.number || byText(a.id, b.id);

/**
 * What is left of an item, in minutes, as the sort by remaining reads it: none for a done item, the remaining set by hand, or
 * its estimate. Logged time joins this with time entries (design §6.13).
 */
export const remainingOf = (item: SnapshotItem): number | null =>
  item.state === 'done' ? 0 : (item.remainingMinutes ?? item.estimateMinutes);

/** A field's comparison in its direction, its reader built once (`fieldSortReader`); a field since deleted orders nothing. */
const byField = (ref: FieldRef, dir: SortDirection, context: SortContext): Compare => {
  const reader = fieldSortReader(context.fields ?? [], ref, (id) => context.nameOf?.(id));
  if (reader === null) return () => 0;
  switch (reader.by) {
    case 'text':
      return byNullable(reader.read, context.compareTitles, dir);
    case 'number':
      return byNullable(reader.read, byNumber, dir);
    case 'places':
      return byNullable(reader.read, comparePlaces, dir);
  }
};

/** One key's comparison in its direction, nothing broken yet. */
const byLink = ({ key, dir }: SortLink, context: SortContext): Compare => {
  if (isFieldRef(key)) return byField(key, dir, context);
  const nameOf = (personId: string | null): string | null =>
    personId === null ? null : (context.nameOf?.(personId) ?? null);
  switch (key) {
    case 'priority':
      return byNullable(priorityOf, byNumber, dir);
    case 'due':
      return byNullable((item) => item.dueOn, byText, dir);
    case 'start':
      return byNullable((item) => item.startsOn, byText, dir);
    case 'created':
      return byNullable((item) => item.number, byNumber, dir);
    case 'title':
      return byNullable((item) => item.title, context.compareTitles, dir);
    case 'remaining':
      return byNullable(remainingOf, byNumber, dir);
    case 'status':
      return byNullable((item) => context.statusPlace?.(item.statusId) ?? null, byNumber, dir);
    case 'assignee':
      return byNullable((item) => nameOf(item.assigneeId), context.compareTitles, dir);
    case 'createdBy':
      return byNullable((item) => nameOf(item.createdBy), context.compareTitles, dir);
    case 'estimate':
      return byNullable((item) => item.estimateMinutes, byNumber, dir);
    case 'edited':
      return byNullable((item) => item.updatedAt, byText, dir);
  }
};

/** Each key of a chain in turn, every one asked only where those before it tie. */
const byChain = (sort: TreeSort, context: SortContext): Compare => {
  const links = sort.map((link) => byLink(link, context));
  return (a, b) => {
    for (const compare of links) {
      const said = compare(a, b);
      if (said !== 0) return said;
    }
    return 0;
  };
};

/**
 * Whether a chain's last ties are the manual order: under no key at all, and after priority, whose ties were always the order
 * people set (design §6.34). Every other chain ends in the order the items were numbered in.
 */
const tiesInManualOrder = (sort: TreeSort): boolean =>
  sort.length === 0 || sort[sort.length - 1]?.key === 'priority';

/**
 * The comparison of siblings a sort uses. Its ties end in the manual order where `tiesInManualOrder` says so, and then, as every
 * sort's last word, in the order the project numbered its items in: an id is made in time order only to the millisecond (UUIDv7
 * is random after it), and a template makes its stages within one. The id settles what is left.
 */
export const compareBy = (sort: TreeSort, context: SortContext): Compare => {
  if (sort.length === 0) return byRank;
  const chain = byChain(sort, context);
  if (tiesInManualOrder(sort)) return (a, b) => chain(a, b) || byRank(a, b);
  return (a, b) => chain(a, b) || byNumbered(a, b);
};

/** The items under each parent, and those at the top, each list in the sort's order. */
export interface ItemTree {
  readonly byId: ReadonlyMap<string, SnapshotItem>;
  readonly roots: readonly SnapshotItem[];
  readonly children: ReadonlyMap<string, readonly SnapshotItem[]>;
}

/**
 * The tree of a project's items. An item whose parent is not among them (a parent moved out between two reads) is put at the
 * top rather than lost.
 */
export const buildTree = (
  items: readonly SnapshotItem[],
  sort: TreeSort,
  context: SortContext,
): ItemTree => {
  const byId = new Map(items.map((item) => [item.id, item]));
  const compare = compareBy(sort, context);
  const children = new Map<string, SnapshotItem[]>();
  const roots: SnapshotItem[] = [];
  for (const item of items) {
    if (item.parentId === null || !byId.has(item.parentId)) {
      roots.push(item);
      continue;
    }
    const siblings = children.get(item.parentId);
    if (siblings === undefined) children.set(item.parentId, [item]);
    else siblings.push(item);
  }
  roots.sort(compare);
  for (const siblings of children.values()) siblings.sort(compare);
  return { byId, roots, children };
};

/** How many changed items an overlay holds before it is folded into a map of its own. */
const OVERLAY_MAX = 64;

/**
 * The items by id after a change: the map they were in, with the changed ones laid over it, read as one map, so a change of
 * one item does not copy five thousand entries. Folded into a plain map once it holds many changes.
 */
class OverlayMap implements ReadonlyMap<string, SnapshotItem> {
  readonly #base: ReadonlyMap<string, SnapshotItem>;
  readonly #over: ReadonlyMap<string, SnapshotItem>;
  constructor(base: ReadonlyMap<string, SnapshotItem>, over: ReadonlyMap<string, SnapshotItem>) {
    this.#base = base;
    this.#over = over;
  }
  static over(
    base: ReadonlyMap<string, SnapshotItem>,
    changed: readonly SnapshotItem[],
  ): ReadonlyMap<string, SnapshotItem> {
    const root = base instanceof OverlayMap ? base.#base : base;
    const over = new Map(base instanceof OverlayMap ? base.#over : []);
    for (const item of changed) over.set(item.id, item);
    if (over.size <= OVERLAY_MAX) return new OverlayMap(root, over);
    const folded = new Map(root);
    for (const [id, item] of over) folded.set(id, item);
    return folded;
  }
  get size(): number {
    return this.#base.size;
  }
  get(id: string): SnapshotItem | undefined {
    return this.#over.get(id) ?? this.#base.get(id);
  }
  has(id: string): boolean {
    return this.#base.has(id);
  }
  *entries(): MapIterator<[string, SnapshotItem]> {
    for (const [id, item] of this.#base) yield [id, this.#over.get(id) ?? item];
  }
  *keys(): MapIterator<string> {
    yield* this.#base.keys();
  }
  *values(): MapIterator<SnapshotItem> {
    for (const [, item] of this.entries()) yield item;
  }
  [Symbol.iterator](): MapIterator<[string, SnapshotItem]> {
    return this.entries();
  }
  forEach(
    each: (value: SnapshotItem, key: string, map: ReadonlyMap<string, SnapshotItem>) => void,
  ): void {
    for (const [id, item] of this.entries()) each(item, id, this);
  }
}

/** Whether two versions of an item read alike to one key of a sort. */
const linkAlike = (a: SnapshotItem, b: SnapshotItem, key: SortKey): boolean => {
  // A field's value is keyed by its place, which the link does not know here: every value alike, or the tree is built again.
  if (isFieldRef(key)) return fieldValuesAlike(a, b);
  switch (key) {
    case 'priority':
      return a.priority === b.priority;
    case 'due':
      return a.dueOn === b.dueOn;
    case 'start':
      return a.startsOn === b.startsOn;
    case 'created':
      return true;
    case 'title':
      return a.title === b.title;
    case 'remaining':
      return remainingOf(a) === remainingOf(b);
    case 'status':
      return a.statusId === b.statusId;
    case 'assignee':
      return a.assigneeId === b.assigneeId;
    case 'createdBy':
      return a.createdBy === b.createdBy;
    case 'estimate':
      return a.estimateMinutes === b.estimateMinutes;
    case 'edited':
      return a.updatedAt === b.updatedAt;
  }
};

/**
 * Whether a change of an item leaves it where it was among its siblings under a sort: the same parent and number, and the same
 * value for every key of the chain, the rank too where the chain's ties are the manual order. What else changed (a status under
 * a sort by due, an assignee under the manual order) moves nothing.
 */
export const placedAlike = (a: SnapshotItem, b: SnapshotItem, sort: TreeSort): boolean =>
  a.id === b.id &&
  a.parentId === b.parentId &&
  a.number === b.number &&
  (!tiesInManualOrder(sort) || a.rank === b.rank) &&
  sort.every((link) => linkAlike(a, b, link.key));

/**
 * The tree after a change, built again only where it must be (D-366's budget: a status change at 5 000 items): when the items
 * are the same ones, in the same order, and none changed its parent or what the sort reads — a status, an assignee, a due day
 * under another sort — every list keeps its order, and only the lists holding a changed item are copied with it in its place.
 * Anything else (an item added, removed or moved, a key the sort reads) is the tree built anew.
 */
export const updateTree = (
  previous: { readonly items: readonly SnapshotItem[]; readonly tree: ItemTree },
  items: readonly SnapshotItem[],
  sort: TreeSort,
  context: SortContext,
  /**
   * The rows replaced in place between `previous.items` and `items`, where the caller knows them (the client's snapshot tells
   * them beside a patch): then nothing is walked to find them. Absent, the items are walked index by index.
   */
  changed?: readonly { readonly was: SnapshotItem; readonly now: SnapshotItem }[],
): ItemTree => {
  if (items === previous.items) return previous.tree;
  if (items.length !== previous.items.length) return buildTree(items, sort, context);
  const replaced: SnapshotItem[] = [];
  if (changed !== undefined) {
    for (const { was, now } of changed) {
      if (!placedAlike(was, now, sort)) return buildTree(items, sort, context);
      replaced.push(now);
    }
  } else {
    // An index walk: at 5 000 items an iterator of pairs costs more than the comparisons it carries.
    for (let at = 0; at < items.length; at++) {
      const item = items[at];
      const was = previous.items[at];
      if (was === item || item === undefined) continue;
      if (was === undefined || !placedAlike(was, item, sort))
        return buildTree(items, sort, context);
      replaced.push(item);
    }
  }
  if (replaced.length === 0) return previous.tree;
  const byId = OverlayMap.over(previous.tree.byId, replaced);
  const children = new Map(previous.tree.children);
  let roots = previous.tree.roots;
  const swapIn = (list: readonly SnapshotItem[], item: SnapshotItem): SnapshotItem[] =>
    list.map((each) => (each.id === item.id ? item : each));
  for (const item of replaced) {
    const siblings = item.parentId === null ? undefined : children.get(item.parentId);
    if (item.parentId !== null && siblings !== undefined) {
      children.set(item.parentId, swapIn(siblings, item));
    } else {
      roots = swapIn(roots, item);
    }
  }
  return { byId, roots, children };
};

/** The open items under a parent, at both levels below it, whose due day is before `today` (the viewer's own). */
export const overdueBelow = (tree: ItemTree, parentId: string, today: string): number => {
  let overdue = 0;
  for (const child of tree.children.get(parentId) ?? []) {
    if (child.state === 'open' && child.dueOn !== null && child.dueOn < today) overdue += 1;
    overdue += overdueBelow(tree, child.id, today);
  }
  return overdue;
};

/** A row of a tree as a list draws it. */
export interface TreeRow {
  readonly item: SnapshotItem;
  /** 1 at the top: the row's indentation and its `aria-level`. */
  readonly level: number;
  readonly hasChildren: boolean;
  readonly expanded: boolean;
  /** Open overdue items under it, at both levels: what a collapsed parent says of what it hides. */
  readonly overdueBelow: number;
}

/**
 * The rows a tree shows: depth first, each parent before its children, which are shown only while the parent is in `expanded`.
 */
export const flattenTree = (
  tree: ItemTree,
  expanded: ReadonlySet<string>,
  today: string,
): TreeRow[] => {
  const rows: TreeRow[] = [];
  // Each branch's overdue count once, from its children's: the whole tree in one pass, not each parent walking its branch again.
  const below = new Map<string, number>();
  const overdueUnder = (id: string): number => {
    const known = below.get(id);
    if (known !== undefined) return known;
    let count = 0;
    for (const child of tree.children.get(id) ?? []) {
      if (child.state === 'open' && child.dueOn !== null && child.dueOn < today) count += 1;
      count += overdueUnder(child.id);
    }
    below.set(id, count);
    return count;
  };
  const visit = (item: SnapshotItem, level: number): void => {
    const children = tree.children.get(item.id) ?? [];
    const open = expanded.has(item.id);
    rows.push({
      item,
      level,
      hasChildren: children.length > 0,
      expanded: open && children.length > 0,
      overdueBelow: children.length === 0 ? 0 : overdueUnder(item.id),
    });
    if (!open) return;
    for (const child of children) visit(child, level + 1);
  };
  for (const root of tree.roots) visit(root, 1);
  return rows;
};

/** A group of a grouped list: its key (`null` for none: no assignee, no stage) and its items in the sort's order. */
export interface ItemGroup {
  readonly key: string | null;
  readonly items: readonly SnapshotItem[];
}

/** The item at the top of an item's branch, through its parents. */
const topOf = (item: SnapshotItem, byId: ReadonlyMap<string, SnapshotItem>): SnapshotItem => {
  let top = item;
  for (
    let parent = top.parentId === null ? undefined : byId.get(top.parentId);
    parent !== undefined;
    parent = top.parentId === null ? undefined : byId.get(top.parentId)
  )
    top = parent;
  return top;
};

/**
 * How items taken from every level — a group's, a Board column's — are ordered: by the sort; under manual order, and for the ties of a chain that ends in priority, by
 * each item's place in the tree read depth first — a parent's place, then its children's (design §6.28) — since a rank orders an
 * item only among its siblings.
 */
export const itemOrder = (
  items: readonly SnapshotItem[],
  sort: TreeSort,
  context: SortContext,
): Compare => {
  if (!tiesInManualOrder(sort)) return compareBy(sort, context);
  const tree = buildTree(items, MANUAL_ORDER, context);
  const place = new Map<string, number>();
  const visit = (item: SnapshotItem): void => {
    place.set(item.id, place.size);
    for (const child of tree.children.get(item.id) ?? []) visit(child);
  };
  for (const root of tree.roots) visit(root);
  const byPlace = (a: SnapshotItem, b: SnapshotItem): number =>
    (place.get(a.id) ?? 0) - (place.get(b.id) ?? 0);
  if (sort.length === 0) return byPlace;
  const chain = byChain(sort, context);
  return (a, b) => chain(a, b) || byPlace(a, b);
};

/**
 * The items grouped across every level: by status, by assignee, by priority (none: no priority), by when they are due on
 * `today` (`dueBucketOf`; none: no due date), by their first label (`firstLabelId` in `labels`; none: no label), by a field of
 * the project's (`fieldGroupKeyOf` in the context's `fields`: an option's id, a person, yes or no; none: no value), or by the
 * stage at the top of their branch (an item at the top that is no stage, and everything under it, is in the group of none).
 * `isStage` says which items at the top are stages, by their type; `order` is the groups' order (the statuses' positions, the
 * people as the list shows them, `PRIORITY_GROUPS`, `DUE_BUCKETS`, the labels' ids in the project's order), with any key it
 * does not name after those it does and the group of none last. A stage itself is not in its own group.
 */
export const groupItems = (
  items: readonly SnapshotItem[],
  grouping: TreeGrouping,
  options: SortContext & {
    readonly sort: TreeSort;
    readonly order: readonly string[];
    readonly isStage: (item: SnapshotItem) => boolean;
    /** The workspace's day, which the due groups are read on. */
    readonly today: string;
    /** The project's labels in its order, which the items' `labelRefs` count into: what the label groups are read from. */
    readonly labels?: readonly Pick<ProjectLabel, 'id'>[];
  },
): ItemGroup[] => {
  const byId = new Map(items.map((item) => [item.id, item]));
  const groups = new Map<string | null, SnapshotItem[]>();
  // A field's group of an item, its field and options read once for the pass (`fieldGroupKeyOf`).
  const fieldKey = isFieldRef(grouping) ? fieldGroupKeyOf(options.fields ?? [], grouping) : null;
  for (const item of items) {
    let key: string | null;
    if (fieldKey !== null) key = fieldKey(item);
    else if (grouping === 'status') key = item.statusId;
    else if (grouping === 'assignee') key = item.assigneeId;
    else if (grouping === 'priority') key = item.priority === 'none' ? null : item.priority;
    else if (grouping === 'due') key = dueBucketOf(item, options.today);
    else if (grouping === 'label') key = firstLabelId(item, options.labels ?? []);
    else {
      if (item.parentId === null && options.isStage(item)) continue;
      const top = topOf(item, byId);
      key = top.id !== item.id && options.isStage(top) ? top.id : null;
    }
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [item]);
    else group.push(item);
  }
  const compare = itemOrder(items, options.sort, options);
  const rank = new Map(options.order.map((key, at) => [key, at]));
  const placeOf = (key: string | null): number =>
    key === null ? Number.POSITIVE_INFINITY : (rank.get(key) ?? options.order.length);
  return [...groups]
    .sort(([a], [b]) => placeOf(a) - placeOf(b) || byText(a ?? '', b ?? ''))
    .map(([key, grouped]) => ({ key, items: grouped.toSorted(compare) }));
};

/** When an item is due, as More filters asks it: before a day, between two days (both kept), or with no due date at all. */
export type DueClause =
  | { readonly kind: 'before'; readonly day: string }
  | { readonly kind: 'between'; readonly from: string; readonly to: string }
  | { readonly kind: 'none' };

/**
 * What More filters keeps (design §6.34): each clause any of its values, every clause given at once. A clause absent, or a list
 * left empty, keeps every item. `null` among the assignees is an item given to nobody; `hideFinished` leaves out what is done.
 */
export interface ItemFilter {
  readonly statuses?: readonly string[];
  readonly assignees?: readonly (string | null)[];
  readonly priorities?: readonly WorkItemPriority[];
  readonly types?: readonly string[];
  readonly due?: DueClause;
  readonly hideFinished?: boolean;
  /**
   * Only the items that wait on open work (plan G2.6). It needs the links, so `matchesFilter` leaves it to the caller, which holds
   * the blocked set (`blockedIds`); it is counted as a clause like the rest.
   */
  readonly blocked?: boolean;
  /**
   * The items that wear any of these labels of the project (D-439), by id. An item says its labels by their places in the
   * project's list (`labelRefs`), so `matchesFilter` leaves it to the caller, which holds that list (`wearsAnyOf`); it is counted
   * as a clause like the rest.
   */
  readonly labels?: readonly string[];
  /**
   * Clauses on the project's own fields (D-457, F6), each one field's, every one at once. An item says its values by its fields'
   * places, so `matchesFilter` leaves them to the caller, which holds the fields (`fieldsMatcher`); each rule counts.
   */
  readonly fields?: readonly FieldClause[];
}

/**
 * The places in a project's `labels` of the ids a filter asks for, read once for a whole pass: an id the list no longer holds
 * has no place, and matches nothing.
 */
export const labelPlacesOf = (
  ids: readonly string[],
  labels: readonly Pick<ProjectLabel, 'id'>[],
): ReadonlySet<number> => {
  const asked = new Set(ids);
  const places = new Set<number>();
  labels.forEach((label, at) => {
    if (asked.has(label.id)) places.add(at);
  });
  return places;
};

/** Whether an item wears any label at these places (`labelPlacesOf`). */
export const wearsAnyOf = (
  item: Pick<SnapshotItem, 'labelRefs'>,
  places: ReadonlySet<number>,
): boolean => item.labelRefs?.some((place) => places.has(place)) === true;

const asked = <Value>(values: readonly Value[] | undefined): values is readonly Value[] =>
  values !== undefined && values.length > 0;

const dueMatches = (dueOn: string | null, due: DueClause): boolean => {
  if (due.kind === 'none') return dueOn === null;
  if (dueOn === null) return false;
  return due.kind === 'before' ? dueOn < due.day : dueOn >= due.from && dueOn <= due.to;
};

/** Whether an item passes every clause of a filter: one pass over a 5 000-item snapshot is well within a frame. */
export const matchesFilter = (item: SnapshotItem, filter: ItemFilter): boolean =>
  (filter.hideFinished !== true || item.state !== 'done') &&
  (!asked(filter.statuses) || filter.statuses.includes(item.statusId)) &&
  (!asked(filter.assignees) || filter.assignees.includes(item.assigneeId)) &&
  (!asked(filter.priorities) || filter.priorities.includes(item.priority)) &&
  (!asked(filter.types) || filter.types.includes(item.typeId)) &&
  (filter.due === undefined || dueMatches(item.dueOn, filter.due));

/**
 * How many clauses a filter holds: what the Filter button counts. A clause of the item's own facts counts once; on the project's
 * fields every rule counts (`fieldRules`, the approved prototype).
 */
export const filterClauses = (filter: ItemFilter): number =>
  [
    filter.hideFinished === true,
    asked(filter.statuses),
    asked(filter.assignees),
    asked(filter.priorities),
    asked(filter.types),
    filter.due !== undefined,
    filter.blocked === true,
    asked(filter.labels),
  ].filter(Boolean).length + fieldRules(filter.fields ?? []);

/** An item as blocking reads it: whether it is open. */
interface Stated {
  readonly id: string;
  readonly state: WorkItemState;
}

/**
 * Which of a project's items are blocked (plan G2, design §6.12, §6.29): open, with at least one open blocker, whether the
 * blocker is of this project or another (`linkedItems`, the snapshot's far ends). Derived on read, never stored: the browser
 * runs it over the snapshot it holds, so finishing a blocker unblocks at once, and the server's tests hold it to the same rule.
 * A far item is never answered: whether it is blocked is its own project's to say, with links this snapshot does not carry.
 */
export const blockedIds = (
  items: readonly Stated[],
  links: readonly Pick<WorkItemLink, 'kind' | 'sourceId' | 'targetId'>[],
  linkedItems: readonly Stated[] = [],
): ReadonlySet<string> => {
  const open = new Set(
    [...items, ...linkedItems].filter((one) => one.state === 'open').map((one) => one.id),
  );
  const own = new Set(items.map((one) => one.id));
  const blocked = new Set<string>();
  for (const link of links) {
    if (link.kind !== 'blocks') continue;
    if (own.has(link.targetId) && open.has(link.targetId) && open.has(link.sourceId))
      blocked.add(link.targetId);
  }
  return blocked;
};
