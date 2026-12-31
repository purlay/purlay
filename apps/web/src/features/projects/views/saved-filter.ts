/**
 * A saved view's filter as this build applies it (D-542). The contract keeps more than More filters asks yet: "or" sets, a start,
 * a maker, an estimate, a due day by a range, no label, and today and next week of a date field. A clause of these is left out
 * whole, never in part, so the nearest view shows items too many and never hides one the view keeps; the view is then one that
 * keeps more than is drawn (`keepsMoreThanDrawn`), which Save never writes over. This mapping shrinks as the clauses are drawn.
 */
import type { DueClause, FieldClause, ItemFilter, SavedFilter } from '@purlay/types';
import { isOfferedRange } from './field-filters';

const drawsDue = (due: SavedFilter['due']): due is DueClause | undefined => due?.kind !== 'range';

const drawsLabels = (labels: SavedFilter['labels']): labels is string[] | undefined =>
  labels?.includes(null) !== true;

const drawsFieldClause = (clause: FieldClause): boolean =>
  !('dates' in clause) || clause.dates.every((range) => range === null || isOfferedRange(range));

/** Whether this build applies every clause of a filter. */
export const drawsWholeFilter = (filter: SavedFilter): filter is SavedFilter & ItemFilter =>
  filter.any === undefined &&
  filter.start === undefined &&
  filter.makers === undefined &&
  filter.estimate === undefined &&
  drawsDue(filter.due) &&
  drawsLabels(filter.labels) &&
  (filter.fields ?? []).every(drawsFieldClause);

/** The clauses of a filter this build applies: the filter itself where that is every one. */
export const drawnFilterOf = (filter: SavedFilter): ItemFilter => {
  if (drawsWholeFilter(filter)) return filter;
  const { statuses, assignees, priorities, types, due, labels, hideFinished, blocked } = filter;
  const fields = filter.fields?.filter(drawsFieldClause) ?? [];
  return {
    ...(statuses === undefined ? {} : { statuses }),
    ...(assignees === undefined ? {} : { assignees }),
    ...(priorities === undefined ? {} : { priorities }),
    ...(types === undefined ? {} : { types }),
    ...(due === undefined || !drawsDue(due) ? {} : { due }),
    ...(labels === undefined || !drawsLabels(labels) ? {} : { labels }),
    ...(hideFinished === undefined ? {} : { hideFinished }),
    ...(blocked === undefined ? {} : { blocked }),
    ...(fields.length === 0 ? {} : { fields }),
  };
};
