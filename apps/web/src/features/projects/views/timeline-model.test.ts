/**
 * The Timeline's arithmetic (`timeline-model.ts`), pure: what an item is drawn as, the days the grid spans, the scale's two
 * tiers, the zoom and where it keeps the day under the pointer, and the rows of the outline.
 */
import { describe, expect, test } from 'bun:test';
import { WORKDAY_MINUTES, buildTree, type SnapshotItem } from '@purlay/types';
import {
  ZOOMS,
  PER_DAY_MAX,
  PER_DAY_MIN,
  anchoredScroll,
  dayName,
  dayNumber,
  daysLate,
  isWeekend,
  labelsTouch,
  nearestZoom,
  rangeOf,
  rollupsOf,
  scaleOf,
  spanOf,
  spansOf,
  tierOf,
  timelineRows,
  undatedOf,
  weekendsIn,
  weekStartOf,
  zoomBy,
} from './timeline-model';

const at = (day: string): number => dayNumber(day);

const item = (id: string, over: Partial<SnapshotItem> = {}): SnapshotItem => ({
  id,
  number: Number(id.replace(/\D/g, '')) || 1,
  parentId: null,
  depth: 1,
  rank: 'a0',
  typeId: 'task',
  title: id,
  state: 'open',
  priority: 'none',
  statusId: 'todo',
  assigneeId: null,
  startsOn: null,
  dueOn: null,
  estimateMinutes: null,
  remainingMinutes: null,
  completedAt: null,
  updatedAt: '2026-12-01T00:00:00Z',
  updatedBy: null,
  createdBy: null,
  commentCount: 0,
  ...over,
});

describe('days', () => {
  test('a day and its number are one another, across a month and a year', () => {
    expect(dayName(dayNumber('2026-12-31') + 1)).toBe('2027-01-01');
    expect(dayNumber('2026-03-01') - dayNumber('2026-02-28')).toBe(1);
  });

  test('Saturday and Sunday are the weekend', () => {
    expect(isWeekend(at('2026-12-12'))).toBe(true); // Saturday
    expect(isWeekend(at('2026-12-13'))).toBe(true);
    expect(isWeekend(at('2026-12-14'))).toBe(false);
  });

  test('the week starts as the language says: Monday in Turkish, Sunday in American English', () => {
    expect(weekStartOf('tr')).toBe(1);
    expect(weekStartOf('en-US')).toBe(0);
  });
});

describe('what an item is drawn as', () => {
  test('a start and a due day: a bar over both', () => {
    expect(spanOf(item('a', { startsOn: '2026-12-01', dueOn: '2026-12-04' }))).toEqual({
      kind: 'bar',
      start: at('2026-12-01'),
      end: at('2026-12-04'),
    });
  });

  test('a due day alone: a milestone on it', () => {
    expect(spanOf(item('a', { dueOn: '2026-12-04' }))).toEqual({
      kind: 'milestone',
      start: at('2026-12-04'),
      end: at('2026-12-04'),
    });
  });

  test('a due day and an estimate: a bar whose start is assumed, the estimate in working days back from the due day', () => {
    // Three working days ending Wednesday 16 December: Monday 14 to Wednesday 16.
    expect(
      spanOf(item('a', { dueOn: '2026-12-16', estimateMinutes: 3 * WORKDAY_MINUTES })),
    ).toEqual({ kind: 'assumed', start: at('2026-12-14'), end: at('2026-12-16') });
    // Over a weekend: three working days ending Tuesday 15 are Friday 11, Monday 14 and Tuesday 15.
    expect(
      spanOf(item('a', { dueOn: '2026-12-15', estimateMinutes: 3 * WORKDAY_MINUTES })),
    ).toEqual({ kind: 'assumed', start: at('2026-12-11'), end: at('2026-12-15') });
  });

  test('part of a working day is a day; no estimate, or none at all, is a milestone', () => {
    expect(spanOf(item('a', { dueOn: '2026-12-16', estimateMinutes: 60 }))).toEqual({
      kind: 'assumed',
      start: at('2026-12-16'),
      end: at('2026-12-16'),
    });
    expect(spanOf(item('a', { dueOn: '2026-12-16', estimateMinutes: 0 }))?.kind).toBe('milestone');
  });

  test('a due day on a weekend counts its working days before it', () => {
    // Due Sunday 13 December, two days of work: Thursday 10 and Friday 11.
    expect(
      spanOf(item('a', { dueOn: '2026-12-13', estimateMinutes: 2 * WORKDAY_MINUTES })),
    ).toEqual({ kind: 'assumed', start: at('2026-12-10'), end: at('2026-12-13') });
  });

  test('a start alone: an open bar of three days from it, its end not known', () => {
    expect(spanOf(item('a', { startsOn: '2026-12-01' }))).toEqual({
      kind: 'open',
      start: at('2026-12-01'),
      end: at('2026-12-03'),
    });
  });

  test('neither day: not on the grid', () => {
    expect(spanOf(item('a'))).toBeNull();
  });

  test('late is an open item past its due day, by whole days; a done item or one due today is not', () => {
    const today = at('2026-12-12');
    expect(daysLate(item('a', { dueOn: '2026-12-09' }), today)).toBe(3);
    expect(daysLate(item('a', { dueOn: '2026-12-12' }), today)).toBe(0);
    expect(daysLate(item('a', { dueOn: '2026-12-09', state: 'done' }), today)).toBe(0);
    expect(daysLate(item('a'), today)).toBe(0);
  });
});

describe('every item’s days', () => {
  test('are those of each item that has any, a container left out, whatever the view shows of them', () => {
    const items = [
      item('a', { startsOn: '2026-12-01', dueOn: '2026-12-04' }),
      item('stage', { startsOn: '2026-12-01', dueOn: '2026-12-09' }),
      item('none'),
    ];
    const spans = spansOf(items, (each) => each.id === 'stage');
    expect([...spans.keys()]).toEqual(['a']);
    expect(spans.get('a')).toEqual({ kind: 'bar', start: at('2026-12-01'), end: at('2026-12-04') });
  });
});

describe('the outline', () => {
  const stage = item('s1', { typeId: 'stage' });
  const task = item('t2', {
    parentId: 's1',
    depth: 2,
    startsOn: '2026-12-01',
    dueOn: '2026-12-03',
  });
  const sub = item('u3', { parentId: 't2', depth: 3, dueOn: '2026-12-08', state: 'done' });
  const loose = item('t4');
  const tree = buildTree([stage, task, sub, loose], [], {
    compareTitles: (a, b) => a.localeCompare(b),
  });

  test('the rows as the List draws them: a branch open shows its children, a folded one hides them', () => {
    const open = timelineRows(tree, new Set(['s1', 't2']));
    expect(open.map((row) => [row.item.id, row.depth, row.parent, row.open])).toEqual([
      ['s1', 0, true, true],
      ['t2', 1, true, true],
      ['u3', 2, false, false],
      ['t4', 0, false, false],
    ]);
    expect(timelineRows(tree, new Set()).map((row) => row.item.id)).toEqual(['s1', 't4']);
  });

  test("a branch's rollup: the span of everything under it, and how many of its children are done", () => {
    const rollups = rollupsOf(tree);
    expect(rollups.get('s1')).toEqual({
      start: at('2026-12-01'),
      end: at('2026-12-08'),
      done: 1,
      total: 2,
    });
    expect(rollups.get('t2')).toEqual({
      start: at('2026-12-08'),
      end: at('2026-12-08'),
      done: 1,
      total: 1,
    });
    expect(rollups.get('t4')).toBeUndefined();
  });

  test('the No dates tray lists the work with neither day, never a container', () => {
    const isContainer = (each: SnapshotItem): boolean => each.typeId === 'stage';
    expect(undatedOf([stage, task, sub, loose], isContainer).map((each) => each.id)).toEqual([
      't4',
    ]);
  });
});

describe('the days the grid spans', () => {
  const today = at('2026-12-12');

  test('three weeks before the first and six after the last, from a week start, today always within', () => {
    const range = rangeOf([{ start: at('2026-11-02'), end: at('2027-02-12') }], today, 1);
    expect(dayName(range.first)).toBe('2026-10-12'); // 21 days before 2 November is 12 October, a Monday
    expect(dayName(range.last)).toBe('2027-03-26');
  });

  test('with nothing dated: a month before today and three after', () => {
    const range = rangeOf([], today, 1);
    expect(range.first).toBeLessThanOrEqual(today - 30 - 21);
    expect(range.last).toBe(today + 90 + 42);
  });
});

describe('the zoom', () => {
  test('four presets, each nearest itself', () => {
    expect(ZOOMS.map((zoom) => zoom.id)).toEqual(['day', 'week', 'month', 'quarter']);
    for (const zoom of ZOOMS) expect(nearestZoom(zoom.perDay)).toBe(zoom.id);
  });

  test('a smooth zoom is held between the closest and the farthest', () => {
    expect(zoomBy(16, 1_000)).toBe(PER_DAY_MAX);
    expect(zoomBy(16, 0.001)).toBe(PER_DAY_MIN);
    expect(zoomBy(16, 2)).toBe(32);
  });

  test('the scale reads days, weeks, months or quarters by how wide a day is', () => {
    expect(tierOf(48)).toBe('day');
    expect(tierOf(16)).toBe('week');
    expect(tierOf(4)).toBe('month');
    expect(tierOf(2)).toBe('quarter');
  });

  test('the day under the pointer stays under it', () => {
    // At 10 a day, the pointer 200 into the lane with 500 scrolled is day 70; at 20 a day day 70 is at 1 400 into the lane.
    expect(anchoredScroll({ scrollLeft: 500, anchor: 200, from: 10, to: 20 })).toBe(1_200);
    expect(anchoredScroll({ scrollLeft: 0, anchor: 0, from: 10, to: 5 })).toBe(0);
  });
});

describe('the scale', () => {
  test('by week: months above, a tick a week from the week start below', () => {
    const from = at('2026-11-28');
    const to = at('2026-12-15');
    const scale = scaleOf('week', from, to, 1);
    expect(scale.top.map((tick) => [dayName(tick.day), tick.days])).toEqual([
      ['2026-11-01', 30],
      ['2026-12-01', 31],
    ]);
    expect(scale.bottom.map((tick) => dayName(tick.day))).toEqual([
      '2026-11-23',
      '2026-11-30',
      '2026-12-07',
      '2026-12-14',
    ]);
    expect(scale.bottom.every((tick) => tick.days === 7)).toBe(true);
  });

  test('by day: a tick a day', () => {
    const scale = scaleOf('day', at('2026-12-01'), at('2026-12-03'), 1);
    expect(scale.bottom.map((tick) => dayName(tick.day))).toEqual([
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
    ]);
  });

  test('by month: years above, months below; by quarter: years above, quarters below', () => {
    const month = scaleOf('month', at('2026-11-15'), at('2027-01-10'), 1);
    expect(month.top.map((tick) => dayName(tick.day))).toEqual(['2026-01-01', '2027-01-01']);
    expect(month.bottom.map((tick) => [dayName(tick.day), tick.days])).toEqual([
      ['2026-11-01', 30],
      ['2026-12-01', 31],
      ['2027-01-01', 31],
    ]);
    const quarter = scaleOf('quarter', at('2026-11-15'), at('2027-04-10'), 1);
    expect(quarter.bottom.map((tick) => [dayName(tick.day), tick.days])).toEqual([
      ['2026-10-01', 92],
      ['2027-01-01', 90],
      ['2027-04-01', 91],
    ]);
  });

  test('the weekends in a window, each a Saturday', () => {
    expect(weekendsIn(at('2026-12-10'), at('2026-12-21')).map(dayName)).toEqual([
      '2026-12-12',
      '2026-12-19',
    ]);
    // A window that opens on a Sunday still shades it, from the Saturday before.
    expect(weekendsIn(at('2026-12-13'), at('2026-12-14')).map(dayName)).toEqual(['2026-12-12']);
  });
});

describe('the Today flag and the scale', () => {
  test('a label touches the flag when their words would run into each other, with a gap kept', () => {
    // The flag's words run from 764 to 858 (a measured Week zoom); "21 Ara" starts at 851.
    expect(labelsTouch({ from: 764, to: 858 }, { from: 851, to: 881 }, 4)).toBe(true);
    expect(labelsTouch({ from: 764, to: 858 }, { from: 861, to: 900 }, 4)).toBe(true);
    expect(labelsTouch({ from: 764, to: 858 }, { from: 863, to: 900 }, 4)).toBe(false);
    expect(labelsTouch({ from: 764, to: 858 }, { from: 700, to: 757 }, 4)).toBe(false);
    expect(labelsTouch({ from: 764, to: 858 }, { from: 700, to: 761 }, 4)).toBe(true);
  });
});
