/**
 * What a Board column's heading says beside its name (Notion gap #3): how many cards, how many of them are late, and the time
 * they are estimated at, from the cards alone.
 */
import { describe, expect, test } from 'bun:test';
import type { SnapshotItem } from '@purlay/types';
import { columnSummary, estimateHours } from './column-summary';

const anItem = (over: Partial<SnapshotItem>): SnapshotItem =>
  ({
    state: 'open',
    dueOn: null,
    estimateMinutes: null,
    ...over,
  }) as SnapshotItem;

describe('a column’s summary', () => {
  test('an empty column: nothing late and nothing estimated', () => {
    expect(columnSummary([], '2026-12-08')).toEqual({ count: 0, late: 0, estimateMinutes: null });
  });

  test('a card is late while open past its due day; due today or finished is not', () => {
    const cards = [
      anItem({ dueOn: '2026-12-07' }),
      anItem({ dueOn: '2026-12-08' }),
      anItem({ dueOn: '2026-12-01', state: 'done' }),
      anItem({}),
    ];
    expect(columnSummary(cards, '2026-12-08').late).toBe(1);
    expect(columnSummary(cards, '2026-12-08').count).toBe(4);
  });

  test('the estimate is the sum of the cards that have one, none when no card has one', () => {
    expect(
      columnSummary(
        [anItem({ estimateMinutes: 90 }), anItem({ estimateMinutes: 30 }), anItem({})],
        '2026-12-08',
      ).estimateMinutes,
    ).toBe(120);
    expect(columnSummary([anItem({}), anItem({})], '2026-12-08').estimateMinutes).toBeNull();
    // A card estimated at nothing is still estimated.
    expect(columnSummary([anItem({ estimateMinutes: 0 })], '2026-12-08').estimateMinutes).toBe(0);
  });
});

describe('a column’s estimate in hours, as its narrow heading shows it', () => {
  test('to one decimal, the whole hours without one', () => {
    expect(estimateHours(450)).toBe(7.5);
    expect(estimateHours(120)).toBe(2);
    expect(estimateHours(100)).toBe(1.7);
    expect(estimateHours(0)).toBe(0);
  });
});
