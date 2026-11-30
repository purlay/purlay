/**
 * A project's items as its views draw them (D-366, design §6.17, §6.25): the tree, the rows a tree shows with some branches
 * open, groups across levels, the sorts, and the open overdue items under a parent. Pure functions over the project's
 * snapshot (`ProjectSnapshot`), so the browser derives every view from the one answer it holds, and a test reads each rule
 * case by case. Every sort is stable: items that compare equal keep the order they were numbered in.
 */
import type { SnapshotItem } from './projects';

/** What a list is sorted by: the due day, the start, when it was made, its title, or what is left of it. */
export type TreeSort = 'due' | 'start' | 'created' | 'title' | 'remaining';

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
  const visit = (item: SnapshotItem, level: number): void => {
    const children = tree.children.get(item.id) ?? [];
    const open = expanded.has(item.id);
    rows.push({
      item,
      level,
      hasChildren: children.length > 0,
      expanded: open && children.length > 0,
      overdueBelow: children.length === 0 ? 0 : overdueBelow(tree, item.id, today),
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
  const compare = compareBy(options.sort, options.compareTitles);
  const rank = new Map(options.order.map((key, at) => [key, at]));
  const placeOf = (key: string | null): number =>
    key === null ? Number.POSITIVE_INFINITY : (rank.get(key) ?? options.order.length);
  return [...groups]
    .sort(([a], [b]) => placeOf(a) - placeOf(b) || byText(a ?? '', b ?? ''))
    .map(([key, grouped]) => ({ key, items: grouped.toSorted(compare) }));
};
