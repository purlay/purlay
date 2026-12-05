/**
 * A project's items as its views draw them (D-366, design §6.17, §6.25): the tree, the rows a tree shows with some branches
 * open, groups across levels, the sorts, and the open overdue items under a parent. Pure functions over the project's
 * snapshot (`ProjectSnapshot`), so the browser derives every view from the one answer it holds, and a test reads each rule
 * case by case. Every sort is stable: items that compare equal keep the order they were numbered in.
 */
import {
  WORK_ITEM_PRIORITIES,
  type SnapshotItem,
  type WorkItemLink,
  type WorkItemPriority,
  type WorkItemState,
} from './projects';

/**
 * What a list is sorted by: the manual order people set by hand (design §6.28), the priority (urgent first, none last, ties in
 * manual order, design §6.34), the due day, the start, when it was made, its title, or what is left of it.
 */
export type TreeSort = 'manual' | 'priority' | 'due' | 'start' | 'created' | 'title' | 'remaining';

/** What a list is grouped by: its status, its assignee, or the item at the top of its branch (a stage). */
export type TreeGrouping = 'status' | 'assignee' | 'stage';

/** Titles compared as a person reads them, in their language: `new Intl.Collator(locale).compare` in the browser. */
export type CompareTitles = (a: string, b: string) => number;

/** A list's own order of keys; a missing value sorts last, ties by id. */
const byNullable = <Value>(
  value: (item: SnapshotItem) => Value | null,
  compare: (a: Value, b: Value) => number,
): ((a: SnapshotItem, b: SnapshotItem) => number) => {
  return (a, b) => {
    const left = value(a);
    const right = value(b);
    if (left === null && right === null) return 0;
    if (left === null) return 1;
    if (right === null) return -1;
    return compare(left, right);
  };
};

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Higher first: `WORK_ITEM_PRIORITIES` holds them lowest first. */
const priorityPlace = new Map<WorkItemPriority, number>(
  WORK_ITEM_PRIORITIES.map((priority, at) => [priority, at]),
);
const byPriority = (a: SnapshotItem, b: SnapshotItem): number =>
  (priorityPlace.get(b.priority) ?? 0) - (priorityPlace.get(a.priority) ?? 0);

/** Siblings in the manual order: by rank, compared byte by byte as the database compares it, ties by id (design §6.28). */
const byRank = (a: SnapshotItem, b: SnapshotItem): number =>
  byText(a.rank, b.rank) || byText(a.id, b.id);

/**
 * What is left of an item, in minutes, as the sort by remaining reads it: none for a done item, the remaining set by hand, or
 * its estimate. Logged time joins this with time entries (design §6.13).
 */
export const remainingOf = (item: SnapshotItem): number | null =>
  item.state === 'done' ? 0 : (item.remainingMinutes ?? item.estimateMinutes);

/** The comparison a sort uses, ties broken by the order the items were numbered in. */
export const compareBy = (
  sort: TreeSort,
  compareTitles: CompareTitles,
): ((a: SnapshotItem, b: SnapshotItem) => number) => {
  if (sort === 'manual') return byRank;
  if (sort === 'priority')
    return (a: SnapshotItem, b: SnapshotItem): number => byPriority(a, b) || byRank(a, b);
  const primary =
    sort === 'due'
      ? byNullable((item) => item.dueOn, byText)
      : sort === 'start'
        ? byNullable((item) => item.startsOn, byText)
        : sort === 'title'
          ? (a: SnapshotItem, b: SnapshotItem): number => compareTitles(a.title, b.title)
          : sort === 'remaining'
            ? byNullable(remainingOf, (a, b) => a - b)
            : (): number => 0;
  // "Created" is the order the project numbered its items in, and every sort's last word: an id is made in time order only to
  // the millisecond (UUIDv7 is random after it), and a template makes its stages within one. The id settles what is left.
  return (a, b) => primary(a, b) || a.number - b.number || byText(a.id, b.id);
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
  compareTitles: CompareTitles,
): ItemTree => {
  const byId = new Map(items.map((item) => [item.id, item]));
  const compare = compareBy(sort, compareTitles);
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

/** Whether a change of an item can move it in the tree under a sort: its parent, or what the sort reads. */
const placedAlike = (a: SnapshotItem, b: SnapshotItem, sort: TreeSort): boolean => {
  if (a.parentId !== b.parentId || a.number !== b.number) return false;
  if (sort === 'manual') return a.rank === b.rank;
  if (sort === 'priority') return a.rank === b.rank && a.priority === b.priority;
  if (sort === 'due') return a.dueOn === b.dueOn;
  if (sort === 'start') return a.startsOn === b.startsOn;
  if (sort === 'title') return a.title === b.title;
  if (sort === 'remaining') return remainingOf(a) === remainingOf(b);
  return true;
};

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
  compareTitles: CompareTitles,
  /**
   * The rows replaced in place between `previous.items` and `items`, where the caller knows them (the client's snapshot tells
   * them beside a patch): then nothing is walked to find them. Absent, the items are walked index by index.
   */
  changed?: readonly { readonly was: SnapshotItem; readonly now: SnapshotItem }[],
): ItemTree => {
  if (items === previous.items) return previous.tree;
  if (items.length !== previous.items.length) return buildTree(items, sort, compareTitles);
  const replaced: SnapshotItem[] = [];
  if (changed !== undefined) {
    for (const { was, now } of changed) {
      if (!placedAlike(was, now, sort)) return buildTree(items, sort, compareTitles);
      replaced.push(now);
    }
  } else {
    // An index walk: at 5 000 items an iterator of pairs costs more than the comparisons it carries.
    for (let at = 0; at < items.length; at++) {
      const item = items[at];
      const was = previous.items[at];
      if (was === item || item === undefined) continue;
      if (was?.id !== item.id || !placedAlike(was, item, sort))
        return buildTree(items, sort, compareTitles);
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
 * How items taken from every level — a group's, a Board column's — are ordered: by the sort; under manual order, and for the ties of priority, by
 * each item's place in the tree read depth first — a parent's place, then its children's (design §6.28) — since a rank orders an
 * item only among its siblings.
 */
export const itemOrder = (
  items: readonly SnapshotItem[],
  sort: TreeSort,
  compareTitles: CompareTitles,
): ((a: SnapshotItem, b: SnapshotItem) => number) => {
  if (sort !== 'manual' && sort !== 'priority') return compareBy(sort, compareTitles);
  const tree = buildTree(items, 'manual', compareTitles);
  const place = new Map<string, number>();
  const visit = (item: SnapshotItem): void => {
    place.set(item.id, place.size);
    for (const child of tree.children.get(item.id) ?? []) visit(child);
  };
  for (const root of tree.roots) visit(root);
  const byPlace = (a: SnapshotItem, b: SnapshotItem): number =>
    (place.get(a.id) ?? 0) - (place.get(b.id) ?? 0);
  return sort === 'manual'
    ? byPlace
    : (a: SnapshotItem, b: SnapshotItem): number => byPriority(a, b) || byPlace(a, b);
};

/**
 * The items grouped across every level: by status, by assignee, or by the stage at the top of their branch (an item at the top
 * that is no stage, and everything under it, is in the group of none). `isStage` says which items at the top are stages, by
 * their type; `order` is the groups' order (the statuses' positions, the people as the list shows them), with any key it does
 * not name after those it does and the group of none last. A stage itself is not in its own group.
 */
export const groupItems = (
  items: readonly SnapshotItem[],
  grouping: TreeGrouping,
  options: {
    readonly sort: TreeSort;
    readonly compareTitles: CompareTitles;
    readonly order: readonly string[];
    readonly isStage: (item: SnapshotItem) => boolean;
  },
): ItemGroup[] => {
  const byId = new Map(items.map((item) => [item.id, item]));
  const groups = new Map<string | null, SnapshotItem[]>();
  for (const item of items) {
    let key: string | null;
    if (grouping === 'status') key = item.statusId;
    else if (grouping === 'assignee') key = item.assigneeId;
    else {
      if (item.parentId === null && options.isStage(item)) continue;
      const top = topOf(item, byId);
      key = top.id !== item.id && options.isStage(top) ? top.id : null;
    }
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [item]);
    else group.push(item);
  }
  const compare = itemOrder(items, options.sort, options.compareTitles);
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
}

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

/** How many clauses a filter holds: what the Filter button counts. */
export const filterClauses = (filter: ItemFilter): number =>
  [
    filter.hideFinished === true,
    asked(filter.statuses),
    asked(filter.assignees),
    asked(filter.priorities),
    asked(filter.types),
    filter.due !== undefined,
    filter.blocked === true,
  ].filter(Boolean).length;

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
