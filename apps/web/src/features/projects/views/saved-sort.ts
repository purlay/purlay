/**
 * A saved view's sort and grouping as this build's List draws them (D-431, D-432, D-433, D-445). The definition may keep more than
 * the List groups by, so a view a later build saved opens here rather than reading as unreadable: a grouping it cannot draw is
 * the stage tree. The List sorts by every key a view keeps; only a chain the web never writes (one holding `manual`) is drawn up
 * to that link. The List's groupings widen in later builds, and this mapping shrinks with them.
 */
import type { ProjectField, SavedViewDefinition, TreeGrouping, TreeSort } from '@purlay/types';
import { groupingOf } from './project-views';
import { boardSubgrouping } from './board-lanes';
import { keepsUnknownColumns } from './list-columns';
import { drawsCardColumns } from './card-fields';
import type { ShippedViewKind } from './shipped-views';
import { chainOfDefinition, drawsWholeSort } from './sort-chain';

/** The chain of sorts a view asks, as the List draws it (`chainOfDefinition`). */
export const treeSortOf = (definition: SavedViewDefinition): TreeSort =>
  chainOfDefinition(definition);

/** The grouping a view asks, as the List draws it: one it cannot draw yet is the stage tree. */
export const treeGroupingOf = (definition: SavedViewDefinition): TreeGrouping | null =>
  groupingOf(definition.group);

/** The second level a view groups by, as the List draws it; none where it keeps none, or one it cannot draw. */
export const subgroupOf = (definition: SavedViewDefinition): TreeGrouping | null =>
  'subgroup' in definition ? groupingOf(definition.subgroup) : null;

/** Whether a view of this kind draws the second level it keeps. */
const drawsSubgroup = (
  definition: SavedViewDefinition,
  kind: ShippedViewKind,
  fields: readonly ProjectField[] | null | undefined,
): boolean => {
  const kept = subgroupOf(definition);
  if (kept === null) return false;
  return (
    kind === 'list' ||
    (kind === 'board' && boardSubgrouping(treeGroupingOf(definition), kept, fields))
  );
};

/**
 * Whether a view keeps more than this build draws: a column this build has no key for (a later build's), a grouping the List
 * lacks, or a chain it cuts short. Such a view opens as the nearest view this build can show, and is never saved over, since
 * Save writes only what is shown and would drop the rest (D-431). The List draws every column it knows since D-433, so a view
 * with columns this build saved opens and saves as any other; a view grouped or filtered by labels too (D-439), and one that
 * sorts, groups, filters by or hides a project's own field (D-457, F6), or that places or sizes one among the List's columns
 * (#2273). Any view but the List keeps in its columns the fields a Board's cards show (`card-fields.ts`, F7), which it
 * draws; anything else there is a later build's. All that D-542 let a view keep is applied; its second level of grouping by the
 * List, and by the Board but where it is a day or what its columns are (`boardSubgrouping`, which reads a field's kind off the
 * project's `fields`), so any other view that keeps one is never saved over.
 */
export const keepsMoreThanDrawn = (
  definition: SavedViewDefinition,
  kind: ShippedViewKind = 'list',
  fields?: readonly ProjectField[] | null,
): boolean =>
  (kind === 'list'
    ? keepsUnknownColumns(definition.columns)
    : !drawsCardColumns(definition.columns)) ||
  !drawsWholeSort(definition) ||
  treeGroupingOf(definition) !== (definition.group ?? null) ||
  ('subgroup' in definition && !drawsSubgroup(definition, kind, fields));
