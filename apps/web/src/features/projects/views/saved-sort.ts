/**
 * A saved view's sort and grouping as this build's List draws them (D-431). The definition keeps more than the List sorts or
 * groups by yet (a chain of sorts, a sort by status or estimate, a grouping by priority or due), so a view a later build saved
 * opens here rather than reading as unreadable: a key the List cannot sort by is manual order, a grouping it cannot draw is
 * the stage tree. The List's own sorts and groupings widen in later builds, and this mapping shrinks with them.
 */
import type { SavedViewDefinition, TreeGrouping, TreeSort } from '@purlay/types';
import { GROUPINGS, SORTS } from './project-views';

/** The sort a view asks, as the List draws it: a chain by its first key alone, in that key's own direction. */
export const treeSortOf = (definition: SavedViewDefinition): TreeSort => {
  const key = 'sorts' in definition ? definition.sorts[0]?.key : definition.sort;
  return SORTS.find((sort) => sort === key) ?? 'manual';
};

/** The grouping a view asks, as the List draws it: one it cannot draw yet is the stage tree. */
export const treeGroupingOf = (definition: SavedViewDefinition): TreeGrouping | null =>
  GROUPINGS.find((grouping) => grouping === definition.group) ?? null;

/**
 * Whether a view keeps more than this build draws: a chain of sorts, the List table's columns, or a sort or grouping the List
 * lacks. Such a view opens as the nearest view this build can show, and is never saved over, since Save writes only what is
 * shown and would drop the rest (D-431).
 */
export const keepsMoreThanDrawn = (definition: SavedViewDefinition): boolean =>
  'sorts' in definition ||
  definition.columns !== undefined ||
  treeSortOf(definition) !== (definition.sort ?? 'manual') ||
  treeGroupingOf(definition) !== (definition.group ?? null);
