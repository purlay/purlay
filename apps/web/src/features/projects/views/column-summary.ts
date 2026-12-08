/**
 * What a Board column's heading says beside its status (Notion gap #3, 2026-12-08): its cards, how many of them are late, and the
 * time they are estimated at. Three, not four: a "% done" on a column that is one status reads 0% or 100% and says nothing.
 */
import type { SnapshotItem } from '@purlay/types';

export interface ColumnSummary {
  readonly count: number;
  /** Open past their due day. */
  readonly late: number;
  /** The sum of the estimates its cards have; `null` when none has one. */
  readonly estimateMinutes: number | null;
}

export const columnSummary = (
  cards: readonly Pick<SnapshotItem, 'state' | 'dueOn' | 'estimateMinutes'>[],
  today: string,
): ColumnSummary => {
  let late = 0;
  let estimateMinutes: number | null = null;
  for (const card of cards) {
    if (card.state === 'open' && card.dueOn !== null && card.dueOn < today) late += 1;
    if (card.estimateMinutes !== null)
      estimateMinutes = (estimateMinutes ?? 0) + card.estimateMinutes;
  }
  return { count: cards.length, late, estimateMinutes };
};

/** Minutes as hours to one decimal: the heading's short form (7.5h), its title keeping the exact time. */
export const estimateHours = (minutes: number): number => Math.round(minutes / 6) / 10;
