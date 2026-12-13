import { describe, expect, test } from 'bun:test';
import type { SnapshotItem } from '@purlay/types';
import {
  agendaOf,
  bucketByWeek,
  dayAfterKey,
  entriesOf,
  entriesOn,
  entryOf,
  layoutWeek,
  monthIndexOf,
  monthStartOf,
  monthWeeks,
  movedDays,
  type WeekLayout,
} from './calendar-model';
import { dayName, dayNumber } from './timeline-model';

const item = (number: number, startsOn: string | null, dueOn: string | null): SnapshotItem =>
  ({
    id: `i${String(number)}`,
    number,
    startsOn,
    dueOn,
    title: `Item ${String(number)}`,
  }) as SnapshotItem;

// 2026-12-07 is a Monday.
const MONDAY = dayNumber('2026-12-07');

describe('what an item is drawn as', () => {
  test('a start and a due day are a span when spans are on, the due day alone when they are off', () => {
    const both = item(1, '2026-12-08', '2026-12-10');
    expect(entryOf(both, true)).toMatchObject({
      first: MONDAY + 1,
      last: MONDAY + 3,
      ranged: true,
    });
    expect(entryOf(both, false)).toMatchObject({
      first: MONDAY + 3,
      last: MONDAY + 3,
      ranged: false,
    });
  });

  test('a due day alone is on it, a start alone on the start, no day is not drawn', () => {
    expect(entryOf(item(1, null, '2026-12-10'), true)).toMatchObject({
      first: MONDAY + 3,
      last: MONDAY + 3,
    });
    expect(entryOf(item(2, '2026-12-09', null), true)).toMatchObject({
      first: MONDAY + 2,
      last: MONDAY + 2,
    });
    expect(entryOf(item(3, null, null), true)).toBeNull();
  });

  test('a container is never drawn', () => {
    const items = [item(1, null, '2026-12-10'), item(2, null, '2026-12-11')];
    expect(
      entriesOf(items, (each) => each.number === 2, true).map((each) => each.item.number),
    ).toEqual([1]);
  });
});

describe('the month', () => {
  test('is six weeks from the week its first day is in, as the language starts its week', () => {
    const anchor = dayNumber('2026-12-15');
    // December 1st is a Tuesday: a Monday week starts on Nov 30, a Sunday week on Nov 29.
    expect(monthWeeks(anchor, 1).map(dayName)).toEqual([
      '2026-11-30',
      '2026-12-07',
      '2026-12-14',
      '2026-12-21',
      '2026-12-28',
      '2027-01-04',
    ]);
    expect(dayName(monthWeeks(anchor, 0)[0] ?? 0)).toBe('2026-11-29');
  });

  test('steps by months across a year and orders its index', () => {
    expect(dayName(monthStartOf(dayNumber('2026-12-15'), 1))).toBe('2027-01-01');
    expect(dayName(monthStartOf(dayNumber('2026-01-31'), -1))).toBe('2025-12-01');
    expect(monthIndexOf(dayNumber('2027-01-01'))).toBe(monthIndexOf(dayNumber('2026-12-31')) + 1);
  });
});

describe('a week’s lanes', () => {
  const week = (items: readonly SnapshotItem[], maxLanes: number | null): WeekLayout =>
    layoutWeek(
      MONDAY,
      entriesOf(items, () => false, true),
      maxLanes,
    );

  test('cuts a span at the week’s edges and says it goes on', () => {
    const layout = week([item(1, '2026-12-04', '2026-12-09')], null);
    expect(layout.segments[0]).toMatchObject({
      from: 0,
      to: 2,
      continuesBefore: true,
      continuesAfter: false,
    });
    const later = week([item(2, '2026-12-11', '2026-12-16')], null);
    expect(later.segments[0]).toMatchObject({
      from: 4,
      to: 6,
      continuesBefore: false,
      continuesAfter: true,
    });
  });

  test('puts overlapping items in separate lanes and the rest in the first one', () => {
    const layout = week(
      [
        item(1, '2026-12-07', '2026-12-09'),
        item(2, '2026-12-08', '2026-12-10'),
        item(3, null, '2026-12-11'),
      ],
      null,
    );
    const lanes = new Map(layout.segments.map((part) => [part.entry.item.number, part.lane]));
    expect(lanes.get(1)).not.toBe(lanes.get(2));
    expect(lanes.get(3)).toBe(0);
    expect(layout.lanes).toBe(2);
  });

  test('what falls due in the week takes a lane before a span that goes on', () => {
    const layout = week([item(1, '2026-12-07', '2026-12-20'), item(2, null, '2026-12-07')], null);
    expect(layout.segments.find((part) => part.entry.item.number === 2)?.lane).toBe(0);
  });

  test('keeps the last lane for "+n more" on a day with more than the lanes hold', () => {
    const items = [1, 2, 3, 4].map((number) => item(number, null, '2026-12-08'));
    const layout = week(items, 3);
    expect(layout.counts[1]).toBe(4);
    expect(layout.segments.filter((part) => !part.hidden).length).toBe(2);
    expect(layout.more[1]).toBe(2);
    expect(
      Math.max(...layout.segments.filter((part) => !part.hidden).map((part) => part.lane)),
    ).toBe(1);
  });

  test('shows everything, and says no more, when the day fits the lanes', () => {
    const items = [1, 2, 3].map((number) => item(number, null, '2026-12-08'));
    const layout = week(items, 3);
    expect(layout.more.every((count) => count === 0)).toBe(true);
    expect(layout.segments.every((part) => !part.hidden)).toBe(true);
  });

  test('never draws a chip over a day’s “+n more”, whatever the week holds', () => {
    // A small deterministic generator: many weeks of spans, each laid out with three lanes.
    let seed = 7;
    const next = (to: number): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % to;
    };
    for (let round = 0; round < 300; round += 1) {
      const items = Array.from({ length: 4 + next(8) }, (_, at) => {
        const from = next(7);
        const length = next(7 - from);
        return item(at + 1, dayName(MONDAY + from), dayName(MONDAY + from + length));
      });
      const layout = week(items, 3);
      for (const part of layout.segments) {
        if (part.hidden) continue;
        for (let column = part.from; column <= part.to; column += 1) {
          expect(layout.more[column] === 0 || part.lane < 2).toBe(true);
        }
      }
    }
  });

  test('buckets by week once: an item is in every week it touches and no other', () => {
    const weeks = [MONDAY, MONDAY + 7, MONDAY + 14];
    const entries = entriesOf(
      [item(1, '2026-12-13', '2026-12-15'), item(2, null, '2026-12-30')],
      () => false,
      true,
    );
    const [first, second, third] = bucketByWeek(entries, weeks);
    expect(first?.map((each) => each.item.number)).toEqual([1]);
    expect(second?.map((each) => each.item.number)).toEqual([1]);
    expect(third).toEqual([]);
  });

  test('lists a day’s items with what falls due that day first', () => {
    const entries = entriesOf(
      [
        item(2, '2026-12-07', '2026-12-09'),
        item(1, null, '2026-12-08'),
        item(3, '2026-12-08', '2026-12-08'),
      ],
      () => false,
      true,
    );
    expect(entriesOn(entries, MONDAY + 1).map((each) => each.item.number)).toEqual([1, 3, 2]);
  });
});

describe('a move', () => {
  test('shifts both days by the same count, keeping the length, across a month end', () => {
    expect(movedDays(item(1, '2026-12-29', '2027-01-02'), 3)).toEqual({
      startsOn: '2027-01-01',
      dueOn: '2027-01-05',
    });
    expect(movedDays(item(2, null, '2026-12-01'), -1)).toEqual({
      startsOn: null,
      dueOn: '2026-11-30',
    });
  });

  test('keys move the chosen day by a day or a week, and Home and End to the week’s edges', () => {
    const wednesday = MONDAY + 2;
    expect(dayAfterKey(wednesday, 'ArrowRight', 1)).toBe(wednesday + 1);
    expect(dayAfterKey(wednesday, 'ArrowUp', 1)).toBe(wednesday - 7);
    expect(dayAfterKey(wednesday, 'Home', 1)).toBe(MONDAY);
    expect(dayAfterKey(wednesday, 'End', 1)).toBe(MONDAY + 6);
    expect(dayAfterKey(wednesday, 'Home', 0)).toBe(MONDAY - 1);
    expect(dayAfterKey(wednesday, 'a', 1)).toBeNull();
  });
});

describe('the phone’s agenda', () => {
  test('lists the days with something starting or falling due, the chosen day always, and no more than three weeks', () => {
    const entries = entriesOf(
      [
        item(1, '2026-12-08', '2026-12-10'),
        item(2, null, '2026-12-12'),
        item(3, null, '2027-02-01'),
      ],
      () => false,
      true,
    );
    const days = agendaOf(entries, MONDAY);
    expect(days.map((each) => dayName(each.day))).toEqual([
      '2026-12-07',
      '2026-12-08',
      '2026-12-10',
      '2026-12-12',
    ]);
    expect(days[0]?.entries).toEqual([]);
    expect(days[1]?.entries.map((each) => each.item.number)).toEqual([1]);
  });
});
