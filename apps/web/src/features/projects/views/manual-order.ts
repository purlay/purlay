/**
 * Manual order in the browser (design §6.28): where Move up and Move down, and Alt+↑ / Alt+↓ on a focused row, put an item among
 * its siblings — the items of its project under the same parent, in rank order — and the key shown at once for it, the same
 * pure key the server makes (`rankBetween`). No action is drag-only: these reach every place a drag would.
 */
import {
  buildTree,
  compareBy,
  rankBetween,
  rankFits,
  type SnapshotItem,
  type SortContext,
  type TreeGrouping,
  type TreeSort,
} from '@purlay/types';
import type { KeyPlace, KeyPress } from '../keys';
import type { ItemChange } from './project-views';
import { blockOf, inListStageOrder, type Line } from './tree-lines';

/** Which way an item moves among its siblings. */
export type Step = 'up' | 'down';

/** What an order with no sort asks of the language: nothing, as the titles are never read. */
const UNSORTED: SortContext = { compareTitles: () => 0 };

/** Siblings in the manual order: by rank, compared byte by byte, ties by id. */
const byRank = compareBy([], UNSORTED);

/**
 * Where a step puts the item: right after `after` (`null`: first), and the key that place takes between its new neighbours, or
 * `null` when they tie or the key would pass the bound, which the server settles by renumbering. `null` at the edge.
 */
export const stepTarget = (
  items: readonly SnapshotItem[],
  item: SnapshotItem,
  step: Step,
): { readonly after: string | null; readonly rank: string | null } | null => {
  const siblings = items.filter((each) => each.parentId === item.parentId).toSorted(byRank);
  const at = siblings.findIndex((each) => each.id === item.id);
  if (at === -1) return null;
  const others = siblings.filter((each) => each.id !== item.id);
  // The item's new index among the others: one later going down, one earlier going up.
  const to = step === 'down' ? at + 1 : at - 1;
  if (to < 0 || to > others.length) return null;
  const after = others[to - 1]?.id ?? null;
  return { after, rank: placeAfter(items, item.id, item.parentId, after).rank };
};

/** Alt (Option on macOS) with ↑ or ↓, on a focused List row and nowhere else, with no other modifier. */
export const reorderKeyFrom = (press: KeyPress, place: KeyPlace): Step | null => {
  if (place !== 'row' || !press.altKey) return null;
  if (press.metaKey || press.ctrlKey || press.shiftKey) return null;
  if (press.isComposing || press.defaultPrevented) return null;
  if (press.key === 'ArrowDown') return 'down';
  if (press.key === 'ArrowUp') return 'up';
  return null;
};

/**
 * Moves an item one place up or down among its siblings, shown at once with its new key where one is known, through the view's
 * one way of changing an item. `false` at the edge, where nothing is sent.
 */
export const stepItem = (
  change: ItemChange,
  items: readonly SnapshotItem[],
  item: SnapshotItem,
  step: Step,
): boolean => {
  const target = stepTarget(items, item, step);
  if (target === null) return false;
  change(item, target.rank === null ? {} : { rank: target.rank }, { after: target.after });
  return true;
};

/**
 * The siblings before an item where it is, the nearest first: what a move of many remembers, so its Undo puts each back after
 * the nearest that is still there (#2411).
 */
export const siblingsBefore = (
  items: readonly SnapshotItem[],
  item: SnapshotItem,
): readonly string[] => {
  const siblings = inManualOrder(items.filter((each) => each.parentId === item.parentId));
  const at = siblings.findIndex((each) => each.id === item.id);
  return siblings
    .slice(0, Math.max(at, 0))
    .map((each) => each.id)
    .toReversed();
};

/**
 * The sibling right before an item where it is, `null` when it is the first: what a move remembers, so its Undo puts the item
 * back in its place (r3 M8) rather than last, where the server puts an item that comes into a set.
 */
export const siblingBefore = (items: readonly SnapshotItem[], item: SnapshotItem): string | null =>
  siblingsBefore(items, item)[0] ?? null;

/**
 * Where an item goes under `parentId`, right after `after` (`null`: first) — a step, a drop, or an Undo putting it back: the place
 * to ask for, and the key shown at once, or `null` where the neighbours tie or the key would pass the bound (the server settles
 * it). An `after` no longer under that parent asks for no place: the item goes last, as any move does, rather than being refused.
 */
export const placeAfter = (
  items: readonly SnapshotItem[],
  itemId: string,
  parentId: string | null,
  after: string | null,
): { readonly after?: string | null; readonly rank: string | null } => {
  const siblings = items
    .filter((each) => each.parentId === parentId && each.id !== itemId)
    .toSorted(byRank);
  const at = after === null ? -1 : siblings.findIndex((each) => each.id === after);
  if (after !== null && at === -1) return { rank: null };
  const low = siblings[at]?.rank ?? null;
  const high = siblings[at + 1]?.rank ?? null;
  const rank = low !== null && high !== null && low >= high ? null : rankBetween(low, high);
  return { after, rank: rank !== null && rankFits(rank) ? rank : null };
};

/** Siblings, the items under one parent, in the manual order. */
export const inManualOrder = (siblings: readonly SnapshotItem[]): readonly SnapshotItem[] =>
  siblings.toSorted(byRank);

/**
 * The chosen of a project's items (`all`), from any parents: the stages as the List stands them under `sort`, and under each
 * parent its items in the manual order, which a sort of the view never changes. The order many are moved, and put back, in.
 */
export const inListOrder = (
  all: readonly SnapshotItem[],
  chosen: readonly SnapshotItem[],
  sort: TreeSort,
  isStage: (item: SnapshotItem) => boolean,
): readonly SnapshotItem[] => {
  const wanted = new Set(chosen.map((each) => each.id));
  const { roots, children } = inListStageOrder(buildTree(all, [], UNSORTED), sort, isStage);
  const walk = (siblings: readonly SnapshotItem[]): readonly SnapshotItem[] =>
    siblings.flatMap((each) => [
      ...(wanted.has(each.id) ? [each] : []),
      ...walk(children.get(each.id) ?? []),
    ]);
  return walk(roots);
};

/**
 * Whether a List row can be dragged (addendum A4): only in Manual order, ungrouped and with nothing narrowing the List — a hidden
 * sibling would make "after the row above" mean something else — and only for one who may change the items. One answer for the
 * rows and for the Sort menu, which says why when it is not offered.
 */
export type ListDrag = 'ready' | 'sort' | 'narrowed' | 'none';

export const listDrag = (asked: {
  readonly sort: TreeSort;
  readonly grouping: TreeGrouping | null;
  /** A search, a filter or the finished hidden keeps rows out. */
  readonly narrowed: boolean;
  readonly edit: boolean;
}): ListDrag => {
  if (!asked.edit) return 'none';
  if (asked.sort.length > 0) return 'sort';
  return asked.grouping !== null || asked.narrowed ? 'narrowed' : 'ready';
};

/**
 * Why Move up, Move down and Alt+↑/↓ send nothing, by the same answer as a drag (`listDrag`): sorted, a step would change a
 * manual order the List does not show; grouped or narrowed, the sibling it passes may be one nobody sees (G9.6 W2). `null` while
 * they may step.
 */
export const stepRefusal = (
  order: ListDrag,
): 'projects.menu.moveSort' | 'projects.menu.moveNarrowed' | null => {
  if (order === 'sort') return 'projects.menu.moveSort';
  if (order === 'narrowed') return 'projects.menu.moveNarrowed';
  return null;
};

/** A place a carried row can land: after a sibling (`null`: first), at an index of the lines without the carried block. */
export interface Gap {
  readonly after: string | null;
  readonly index: number;
}

/**
 * The gaps among the lines without the carried block (`linesWithout`): before each sibling of the carried row's kind, by the
 * sibling each follows (`previous`), and after the last one's branch.
 */
export const gapsAmong = (
  rest: readonly Line[],
  previous: ReadonlyMap<string, string | null>,
  last: string | null,
): Gap[] => {
  const gaps: Gap[] = [];
  let lastAt = -1;
  rest.forEach((line, index) => {
    if (line.kind !== 'item' && line.kind !== 'stage') return;
    const after = previous.get(line.item.id);
    if (after !== undefined) gaps.push({ after, index });
    if (line.item.id === last) lastAt = index;
  });
  if (last !== null && lastAt !== -1) gaps.push({ after: last, index: blockOf(rest, lastAt).to });
  return gaps;
};

/**
 * The gap whose place would stand nearest `top`, the carried copy's top in the List: a place put in at a gap's index is drawn
 * at that index's offset (`tops`, the window's offsets of the lines without the block), so the place stays under the copy.
 */
export const nearestGap = (
  gaps: readonly Gap[],
  tops: readonly number[],
  top: number,
): Gap | null =>
  gaps.reduce<Gap | null>((best, gap) => {
    const distance = Math.abs((tops[gap.index] ?? 0) - top);
    return best === null || distance < Math.abs((tops[best.index] ?? 0) - top) ? gap : best;
  }, null);
