/**
 * Manual order in the browser (design §6.28): where Move up and Move down, and Alt+↑ / Alt+↓ on a focused row, put an item among
 * its siblings — the items of its project under the same parent, in rank order — and the key shown at once for it, the same
 * pure key the server makes (`rankBetween`). No action is drag-only: these reach every place a drag would.
 */
import { compareBy, rankBetween, rankFits, type SnapshotItem } from '@purlay/types';
import type { KeyPlace, KeyPress } from '../keys';
import type { ItemChange } from './project-views';

/** Which way an item moves among its siblings. */
export type Step = 'up' | 'down';

/** Siblings in the manual order: by rank, compared byte by byte, ties by id (the titles are never read). */
const byRank = compareBy('manual', () => 0);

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
  const before = others[to - 1] ?? null;
  const next = others[to] ?? null;
  const low = before?.rank ?? null;
  const high = next?.rank ?? null;
  const rank = low !== null && high !== null && low >= high ? null : rankBetween(low, high);
  return { after: before?.id ?? null, rank: rank !== null && rankFits(rank) ? rank : null };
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
