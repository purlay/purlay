/**
 * What the List's head row knows of a column by its key: one of the List's own (`list-columns.ts`) or a project's field (D-457),
 * read alike, so a field's head sorts, resizes, moves and opens the same menu as any other (#2273). A key the project has no
 * field for (one deleted while its menu was open or its head carried) is no column.
 */
import { groupsByKind, isFieldRef, type FieldRef, type ProjectField } from '@purlay/types';
import type { ItemGrouping, SortKey } from '@purlay/types';
import type { PlainKey, Translate } from '../../../i18n/types';
import type { FieldColumns } from '../fields/field-cell';
import { glyphOf } from '../fields/field-kinds';
import { atEnd } from '../fields/field-text';
import type { WorkGlyphName } from '../parts/work-glyph';
import type { ClauseKey } from './filter-draft';
import { LABELS_COLUMN, boundsOf, columnOf } from './list-columns';
import { sortKeyOfColumn } from './sort-chain';

/** A grouping by one column's values. */
export type ColumnGrouping = Exclude<ItemGrouping, 'stage'> | FieldRef;

export interface HeadColumn {
  readonly label: string;
  readonly glyph: WorkGlyphName;
  /** A number's, its words at the column's end edge. */
  readonly end: boolean;
  readonly min: number;
  readonly max: number;
  /** What it sorts by; none for a column no sort orders. */
  readonly sortKey: SortKey | undefined;
  /** The grouping it makes and how the menu words it; none for a column whose items can stand in several groups or in none. */
  readonly group: { readonly by: ColumnGrouping; readonly words: PlainKey } | undefined;
  /** The condition its Filter… asks for (D-542); none for a column no condition is on. */
  readonly condition: ClauseKey | undefined;
  /** The project's field the column is, whose menu may edit and delete it. */
  readonly field: ProjectField | undefined;
}

/** The columns of its own the List can be grouped by (spec §4.1: Group by *column*). */
const GROUPINGS: ReadonlyMap<string, NonNullable<HeadColumn['group']>> = new Map([
  ['status', { by: 'status', words: 'projects.list.headMenuGroupBy.status' }],
  ['assignee', { by: 'assignee', words: 'projects.list.headMenuGroupBy.assignee' }],
  ['priority', { by: 'priority', words: 'projects.list.headMenuGroupBy.priority' }],
  ['due', { by: 'due', words: 'projects.list.headMenuGroupBy.due' }],
  [LABELS_COLUMN, { by: 'label', words: 'projects.list.headMenuGroupBy.label' }],
]);

/** The columns of its own a condition can be on: who edited an item last, and when, are not asked of a filter. */
const CONDITIONS: ReadonlyMap<string, ClauseKey> = new Map([
  ['status', 'statuses'],
  ['assignee', 'assignees'],
  ['start', 'start'],
  ['due', 'due'],
  ['priority', 'priorities'],
  ['estimate', 'estimate'],
  ['createdBy', 'makers'],
  [LABELS_COLUMN, 'labels'],
]);

export const headColumnOf = (
  t: Translate,
  fields: FieldColumns,
  key: string,
): HeadColumn | undefined => {
  const bounds = boundsOf(key);
  if (bounds === undefined) return undefined;
  const { min, max } = bounds;
  const sortKey = sortKeyOfColumn(key);
  if (isFieldRef(key)) {
    const field = fields.get(key)?.field;
    if (field === undefined) return undefined;
    return {
      label: field.name,
      glyph: glyphOf(field),
      end: atEnd(field),
      min,
      max,
      sortKey,
      group: groupsByKind(field.kind)
        ? { by: key, words: 'projects.list.headMenuGroupBy.field' }
        : undefined,
      condition: key,
      field,
    };
  }
  const column = columnOf(key);
  if (column === undefined) return undefined;
  return {
    label: t(column.label),
    glyph: column.glyph,
    end: column.end === true,
    min,
    max,
    sortKey,
    group: GROUPINGS.get(key),
    condition: CONDITIONS.get(key),
    field: undefined,
  };
};
