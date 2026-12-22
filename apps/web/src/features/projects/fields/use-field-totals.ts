/**
 * What the List's bottom row draws under the project's fields (F8), for the List: the summaries counted on from the last count
 * on every change of the items (`fieldSummariesOf`), as the row's other totals are (#1966), and one object while nothing it
 * holds changes, so the memoised row is not drawn again for a change that says nothing new under the fields.
 */
import { useMemo, useRef } from 'react';
import type { ProjectDetail, ProjectField, SavedCalcs, SnapshotItem } from '@purlay/types';
import type { FieldColumns } from './field-cell';
import { fieldSummariesOf, type CountedSummaries } from './field-calcs';
import type { FieldTotals } from './field-total';

export const useFieldTotals = (
  work: {
    readonly project: ProjectDetail;
    readonly fields: readonly ProjectField[];
    readonly items: readonly SnapshotItem[];
  },
  columns: FieldColumns,
  calcs: SavedCalcs | undefined,
  calcsBy: FieldTotals['calcsBy'],
): FieldTotals => {
  const { project, fields, items } = work;
  const kept = useRef<CountedSummaries | null>(null);
  const summaries = useMemo(() => {
    kept.current = fieldSummariesOf(kept.current, { project, fields, items }, calcs);
    return kept.current.summaries;
  }, [project, fields, items, calcs]);
  return useMemo(
    (): FieldTotals => ({ columns, summaries, calcs, calcsBy }),
    [columns, summaries, calcs, calcsBy],
  );
};
