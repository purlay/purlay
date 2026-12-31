/**
 * A grouped List's groups after a change of a few items (D-542): each changed item taken out of the group and the sub-group it
 * stood in and put where it stands now, by the rules the groups were made by. The same groups as made anew, and every group no
 * change touched the same object, so nothing is sorted again and no heading or row is drawn again for a neighbour's change.
 */
import { placedAlike, type SnapshotItem, type TreeSort } from '@purlay/types';
import { isContainer } from '../project-work';
import { drawnGroup, type DrawnGroup, type GroupLevel, type GroupedWork } from './group-lines';
import type { ProjectWork } from './project-views';

/** An item before and after a change. */
export interface ItemStep {
  readonly was: SnapshotItem;
  readonly now: SnapshotItem;
}

/** Past this many items at once, making the groups anew is as quick. */
const PATCHED_AT_MOST = 100;

/** The items that changed in place between two lists of the same items; `null` where one came, went or moved. */
export const stepsBetween = (
  from: readonly SnapshotItem[],
  to: readonly SnapshotItem[],
): readonly ItemStep[] | null => {
  if (from.length !== to.length) return null;
  const steps: ItemStep[] = [];
  for (let at = 0; at < to.length; at++) {
    const was = from[at];
    const now = to[at];
    if (was === now) continue;
    if (was === undefined || now?.id !== was.id) return null;
    steps.push({ was, now });
  }
  return steps;
};

/** What leaves a group, as it was, and what comes to it, as it is; an item that stays is both. */
interface Edit {
  readonly gone: SnapshotItem[];
  readonly come: SnapshotItem[];
}

/** The items after an edit, in the order they are kept in. */
const editedItems = (
  items: readonly SnapshotItem[],
  { gone, come }: Edit,
  compare: GroupedWork['making']['compare'],
): readonly SnapshotItem[] => {
  const left = new Set(gone.map((item) => item.id));
  const next = items.filter((item) => !left.has(item.id));
  for (const item of come) {
    // The first that comes after it: a binary search, as the rest are in order.
    let low = 0;
    let high = next.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      const there = next[middle];
      if (there !== undefined && compare(there, item) < 0) low = middle + 1;
      else high = middle;
    }
    next.splice(low, 0, item);
  }
  return next;
};

/** An edit dealt out to the groups of a level, by their ids. */
const editsBy = (level: GroupLevel, edit: Edit): Map<string | null, Edit> => {
  const edits = new Map<string | null, Edit>();
  const add = (item: SnapshotItem, side: keyof Edit): void => {
    const id = level.reader.keyOf(item);
    if (id === undefined) return;
    const held = edits.get(id) ?? { gone: [], come: [] };
    held[side].push(item);
    edits.set(id, held);
  };
  for (const item of edit.gone) add(item, 'gone');
  for (const item of edit.come) add(item, 'come');
  return edits;
};

const editedGroups = (
  making: GroupedWork['making'],
  level: GroupLevel,
  under: string | null,
  groups: readonly DrawnGroup[],
  edit: Edit,
): readonly DrawnGroup[] => {
  const edits = editsBy(level, edit);
  /** The group with its edit made, or none where nothing is left in it. */
  const edited = (id: string | null, own: Edit, was?: DrawnGroup): DrawnGroup[] => {
    const items = editedItems(was?.items ?? [], own, making.compare);
    if (items.length === 0) return [];
    const subgroups =
      level.level === 1 && making.second !== null
        ? editedGroups(making, making.second, level.foldOf(id, under), was?.subgroups ?? [], own)
        : undefined;
    return [drawnGroup(level, under, id, items, subgroups)];
  };
  const kept = groups.flatMap((group) => {
    const own = edits.get(group.id);
    if (own === undefined) return [group];
    edits.delete(group.id);
    return edited(group.id, own, group);
  });
  if (edits.size === 0) return kept;
  // What is left goes to groups that had no item, so were not drawn.
  const made = [...edits].flatMap(([id, own]) => edited(id, own));
  return [...kept, ...made].toSorted((a, b) => level.reader.compareKeys(a.id, b.id));
};

/**
 * The groups after `steps`, or `null` where they are to be made anew: a stage changed (its name heads a group, its place orders
 * them), an item may stand elsewhere in the sort, or too many changed at once.
 */
export const regrouped = (
  { groups, making }: GroupedWork,
  steps: readonly ItemStep[],
  project: ProjectWork['project'],
  sort: TreeSort | null,
): GroupedWork | null => {
  if (steps.length > PATCHED_AT_MOST) return null;
  const moves = ({ was, now }: ItemStep): boolean =>
    (sort !== null && !placedAlike(was, now, sort)) ||
    isContainer(project, was) ||
    isContainer(project, now);
  if (steps.some(moves)) return null;
  const edit = { gone: steps.map(({ was }) => was), come: steps.map(({ now }) => now) };
  return { groups: editedGroups(making, making.first, null, groups, edit), making };
};
