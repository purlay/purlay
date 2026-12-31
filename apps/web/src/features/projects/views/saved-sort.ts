/**
 * A saved view's sort and grouping as this build's List draws them (D-431, D-432, D-433, D-445). The definition may keep more than
 * the List groups by yet, so a view a later build saved opens here rather than reading as unreadable: a grouping it cannot draw is
 * the stage tree. The List sorts by every key a view keeps; only a chain the web never writes (one holding `manual`) is drawn up
 * to that link. The List's groupings widen in later builds, and this mapping shrinks with them.
 */
import type { SavedViewDefinition, TreeGrouping, TreeSort } from '@purlay/types';
import { groupingOf } from './project-views';
import { keepsUnknownColumns } from './list-columns';
import { drawsEveryCalc } from './calcs-address';
import { drawsCardColumns } from './card-fields';
import { chainOfDefinition, drawsWholeSort } from './sort-chain';

/** The chain of sorts a view asks, as the List draws it (`chainOfDefinition`). */
export const treeSortOf = (definition: SavedViewDefinition): TreeSort =>
  chainOfDefinition(definition);

/** The grouping a view asks, as the List draws it: one it cannot draw yet is the stage tree. */
export const treeGroupingOf = (definition: SavedViewDefinition): TreeGrouping | null =>
  groupingOf(definition.group);

/**
 * Whether a view keeps more than this build draws: a column this build has no key for (a later build's), a grouping the List
 * lacks, or a chain it cuts short. Such a view opens as the nearest view this build can show, and is never saved over, since
 * Save writes only what is shown and would drop the rest (D-431). The List draws every column it knows since D-433, so a view
 * with columns this build saved opens and saves as any other; a view grouped or filtered by labels too (D-439), and one that
 * sorts, groups, filters by or hides a project's own field (D-457, F6). A field's place or width among the List's columns is not
 * drawn per view: the fields stand after the List's own in the project's order, so a List view that orders or sizes one keeps
 * more. Any view but the List (`list`) keeps in its columns the fields a Board's cards show (`card-fields.ts`, F7), which it
 * draws; anything else there is a later build's. Of what D-542 let a view keep, every clause of a filter is applied; a second
 * level of grouping and a calculation under a built-in column are drawn by later builds, on every kind of view.
 */
export const keepsMoreThanDrawn = (definition: SavedViewDefinition, list = true): boolean =>
  (list ? keepsUnknownColumns(definition.columns) : !drawsCardColumns(definition.columns)) ||
  !drawsWholeSort(definition) ||
  treeGroupingOf(definition) !== (definition.group ?? null) ||
  'subgroup' in definition ||
  !drawsEveryCalc(definition.calcs ?? {});
