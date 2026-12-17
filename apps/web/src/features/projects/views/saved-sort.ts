/**
 * A saved view's sort and grouping as this build's List draws them (D-431, D-432). The definition may keep more than the List
 * groups by yet (a grouping by priority or due), so a view a later build saved opens here rather than reading as unreadable: a
 * grouping it cannot draw is the stage tree. The List sorts by every key a view keeps; only a chain the web never writes (one
 * holding `manual`) is drawn up to that link. The List's groupings widen in later builds, and this mapping shrinks with them.
 */
import type { SavedViewDefinition, TreeGrouping, TreeSort } from '@purlay/types';
import { GROUPINGS } from './project-views';
import { chainOfDefinition, drawsWholeSort } from './sort-chain';

/** The chain of sorts a view asks, as the List draws it (`chainOfDefinition`). */
export const treeSortOf = (definition: SavedViewDefinition): TreeSort =>
  chainOfDefinition(definition);

/** The grouping a view asks, as the List draws it: one it cannot draw yet is the stage tree. */
export const treeGroupingOf = (definition: SavedViewDefinition): TreeGrouping | null =>
  GROUPINGS.find((grouping) => grouping === definition.group) ?? null;

/**
 * Whether a view keeps more than this build draws: the List table's columns, a grouping the List lacks, or a chain it cuts
 * short. Such a view opens as the nearest view this build can show, and is never saved over, since Save writes only what is
 * shown and would drop the rest (D-431).
 */
export const keepsMoreThanDrawn = (definition: SavedViewDefinition): boolean =>
  definition.columns !== undefined ||
  !drawsWholeSort(definition) ||
  treeGroupingOf(definition) !== (definition.group ?? null);
