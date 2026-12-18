/**
 * A saved view's sort and grouping as this build's List draws them (D-431, D-432, D-433). The definition may keep more than the List
 * groups by yet (a grouping by priority or due), so a view a later build saved opens here rather than reading as unreadable: a
 * grouping it cannot draw is the stage tree. The List sorts by every key a view keeps; only a chain the web never writes (one
 * holding `manual`) is drawn up to that link. The List's groupings widen in later builds, and this mapping shrinks with them.
 */
import type { SavedViewDefinition, TreeGrouping, TreeSort } from '@purlay/types';
import { GROUPINGS } from './project-views';
import { keepsUnknownColumns } from './list-columns';
import { chainOfDefinition, drawsWholeSort } from './sort-chain';

/** The chain of sorts a view asks, as the List draws it (`chainOfDefinition`). */
export const treeSortOf = (definition: SavedViewDefinition): TreeSort =>
  chainOfDefinition(definition);

/** The grouping a view asks, as the List draws it: one it cannot draw yet is the stage tree. */
export const treeGroupingOf = (definition: SavedViewDefinition): TreeGrouping | null =>
  GROUPINGS.find((grouping) => grouping === definition.group) ?? null;

/**
 * Whether a view keeps more than this build draws: a column this build has no key for (a later build's), a grouping the List
 * lacks, a chain it cuts short, or a filter by labels, which this build does not filter by yet (D-439). Such a view opens as the nearest view this build can show, and is never saved over, since
 * Save writes only what is shown and would drop the rest (D-431). The List draws every column it knows since D-433, so a view
 * with columns this build saved opens and saves as any other.
 */
export const keepsMoreThanDrawn = (definition: SavedViewDefinition): boolean =>
  keepsUnknownColumns(definition.columns) ||
  !drawsWholeSort(definition) ||
  treeGroupingOf(definition) !== (definition.group ?? null) ||
  definition.filter?.labels !== undefined;
