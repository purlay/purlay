/**
 * The one rule that says whether an item passes a filter (design §6.34, D-542): each clause, the "or" sets, the days a range
 * names on a given today, and what a filter still says once a part of it says nothing.
 */
import { describe, expect, test } from 'bun:test';
import { Value } from '@sinclair/typebox/value';
import './formats';
import type { SnapshotItem } from './projects';
import {
  filterClauses,
  filterMatcher,
  savedFilterOf,
  settledFilter,
  type FilterFacts,
  type ItemClauses,
  type ItemFilter,
} from './projects-filter';
import type { ProjectField } from './projects-fields';
import { SavedViewDefinition, savedViewDefinitionFault } from './projects-views';
import { dayInZone } from './time-zone';

const uuid = (n: number): string => `0199155c-8100-7b7f-8c11-${String(n).padStart(12, '0')}`;
const TO_DO = uuid(1);
const DOING = uuid(2);
const DONE = uuid(3);
const TASK = uuid(11);
const BUG = uuid(12);
const ADA = uuid(21);
const BOB = uuid(22);
const IT = uuid(31);
const LEGAL = uuid(32);
const TICKED = uuid(41);
const GONE_FIELD = uuid(49);

const LABELS = [{ id: LEGAL }, { id: IT }];
const FIELDS: readonly ProjectField[] = [{ id: TICKED, name: 'Onaylı', kind: 'checkbox' }];
/** A Thursday, the last day of the year. */
const TODAY = '2026-12-31';
const FACTS: FilterFacts = { today: TODAY, labels: LABELS, fields: FIELDS };

const item = (n: number, over: Partial<SnapshotItem> = {}): SnapshotItem => ({
  id: uuid(1000 + n),
  rank: 'V',
  number: n,
  priority: 'none',
  commentCount: 0,
  parentId: null,
  depth: 1,
  typeId: TASK,
  title: `Item ${String(n)}`,
  state: 'open',
  statusId: TO_DO,
  assigneeId: null,
  startsOn: null,
  dueOn: null,
  estimateMinutes: null,
  remainingMinutes: null,
  completedAt: null,
  updatedAt: '2026-11-30T09:00:00.000Z',
  updatedBy: null,
  createdBy: BOB,
  ...over,
});

const ITEMS = [
  item(1, { assigneeId: ADA, priority: 'urgent', dueOn: '2026-12-01', labelRefs: [1] }),
  item(2, {
    statusId: DOING,
    assigneeId: BOB,
    priority: 'high',
    typeId: BUG,
    dueOn: '2026-12-10',
    startsOn: '2026-12-08',
    estimateMinutes: 60,
    labelRefs: [0, 1],
    values: { '0': true },
  }),
  item(3, { statusId: DONE, state: 'done', estimateMinutes: 0, createdBy: null }),
  item(4, {
    assigneeId: ADA,
    priority: 'low',
    typeId: BUG,
    dueOn: '2026-12-20',
    startsOn: '2026-12-15',
    estimateMinutes: 480,
    createdBy: ADA,
    labelRefs: [0],
  }),
];

const kept = (filter: ItemFilter, facts: FilterFacts = FACTS, items = ITEMS): number[] =>
  items.filter(filterMatcher(filter, facts)).map((one) => one.number);

describe('each clause of a filter, pure (design §6.34)', () => {
  test('no clause keeps every item', () => {
    expect(kept({})).toEqual([1, 2, 3, 4]);
  });

  test('each clause alone: any of its values', () => {
    expect(kept({ statuses: [TO_DO] })).toEqual([1, 4]);
    expect(kept({ statuses: [TO_DO, DONE] })).toEqual([1, 3, 4]);
    expect(kept({ assignees: [BOB] })).toEqual([2]);
    expect(kept({ assignees: [null] })).toEqual([3]);
    expect(kept({ assignees: [ADA, null] })).toEqual([1, 3, 4]);
    expect(kept({ priorities: ['urgent', 'high'] })).toEqual([1, 2]);
    expect(kept({ types: [BUG] })).toEqual([2, 4]);
    expect(kept({ due: { kind: 'before', day: '2026-12-10' } })).toEqual([1]);
    expect(kept({ due: { kind: 'between', from: '2026-12-10', to: '2026-12-20' } })).toEqual([
      2, 4,
    ]);
    expect(kept({ due: { kind: 'none' } })).toEqual([3]);
    expect(kept({ hideFinished: true })).toEqual([1, 2, 4]);
  });

  test('the start as the due day: before, between, none and a range (#2285)', () => {
    expect(kept({ start: { kind: 'before', day: '2026-12-15' } })).toEqual([2]);
    expect(kept({ start: { kind: 'between', from: '2026-12-08', to: '2026-12-15' } })).toEqual([
      2, 4,
    ]);
    expect(kept({ start: { kind: 'none' } })).toEqual([1, 3]);
    expect(kept({ start: { kind: 'range', range: 'past' } })).toEqual([2, 4]);
  });

  test('who made it: any of the people, null for an item nobody is named on (#2387)', () => {
    expect(kept({ makers: [ADA] })).toEqual([4]);
    expect(kept({ makers: [ADA, null] })).toEqual([3, 4]);
  });

  test('an estimate at least, at most, both or none; no estimate is never nought (#2285)', () => {
    expect(kept({ estimate: { atLeast: 60 } })).toEqual([2, 4]);
    expect(kept({ estimate: { atMost: 60 } })).toEqual([2, 3]);
    expect(kept({ estimate: { atLeast: 60, atMost: 60 } })).toEqual([2]);
    expect(kept({ estimate: { none: true } })).toEqual([1]);
  });

  test('labels by their places, null for an item that wears none (D-439, #2387)', () => {
    expect(kept({ labels: [IT] })).toEqual([1, 2]);
    expect(kept({ labels: [null] })).toEqual([3]);
    expect(kept({ labels: [LEGAL, null] })).toEqual([2, 3, 4]);
    // An id the project no longer holds is worn by nothing.
    expect(kept({ labels: [uuid(39)] })).toEqual([]);
    expect(kept({ labels: [null] }, FACTS, [item(1, { labelRefs: [] })])).toEqual([1]);
  });

  test('blocked is read against the blocked set, and keeps nothing where there is none', () => {
    const blocked = new Set([uuid(1002)]);
    expect(kept({ blocked: true }, { ...FACTS, blocked })).toEqual([2]);
    expect(kept({ blocked: true })).toEqual([]);
  });

  test('clauses together: every one of them; an empty list asks nothing', () => {
    expect(
      kept({ statuses: [TO_DO, DOING], assignees: [ADA], types: [BUG], hideFinished: true }),
    ).toEqual([4]);
    expect(kept({ statuses: [], labels: [], priorities: ['urgent'] })).toEqual([1]);
  });
});

describe('“or” sets (D-542, #2285)', () => {
  test('an item passes the filter’s own clauses and any one set', () => {
    expect(kept({ any: [{ assignees: [ADA] }, { priorities: ['high'] }] })).toEqual([1, 2, 4]);
    expect(
      kept({ types: [BUG], any: [{ priorities: ['urgent'] }, { priorities: ['high'] }] }),
    ).toEqual([2]);
  });

  test('inside a set every clause holds', () => {
    expect(
      kept({ any: [{ assignees: [ADA], priorities: ['low'] }, { estimate: { atMost: 0 } }] }),
    ).toEqual([3, 4]);
  });

  test('the finished hidden and Blocked only hold for every set', () => {
    const any = [{ assignees: [null] }, { priorities: ['high' as const] }];
    expect(kept({ any })).toEqual([2, 3]);
    expect(kept({ any, hideFinished: true })).toEqual([2]);
    expect(kept({ any, blocked: true }, { ...FACTS, blocked: new Set([uuid(1003)]) })).toEqual([3]);
  });

  test('a set whose every clause is on a field since deleted falls out, never passing every item', () => {
    const gone: ItemClauses = { fields: [{ field: GONE_FIELD, ticked: true }] };
    expect(kept({ any: [gone, { priorities: ['urgent'] }] })).toEqual([1]);
    expect(kept({ any: [{}, { statuses: [] }, { priorities: ['urgent'] }] })).toEqual([1]);
    // With no set left there is no "or" to pass, as a clause on a deleted field is no clause.
    expect(kept({ any: [gone, gone], priorities: ['urgent'] })).toEqual([1]);
  });

  test('a clause on a field that is there narrows its own set', () => {
    expect(
      kept({ any: [{ fields: [{ field: TICKED, ticked: true }] }, { estimate: { none: true } }] }),
    ).toEqual([1, 2]);
  });
});

describe('a range of days read on a given today (D-542, #2387)', () => {
  const days =
    (range: 'past' | 'today' | 'this_week' | 'next_week' | 'this_month', today: string) =>
    (from: string, count: number): string[] => {
      const all = Array.from({ length: count }, (_, at) =>
        new Date(Date.parse(`${from}T00:00:00.000Z`) + at * 86_400_000).toISOString().slice(0, 10),
      );
      const passes = filterMatcher({ due: { kind: 'range', range } }, { today });
      return all.filter((day) => passes(item(1, { dueOn: day })));
    };

  test('Sunday still ends its week, and Monday begins the next', () => {
    const week = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25'];
    const sunday = [...week, '2026-12-26', '2026-12-27'];
    expect(days('this_week', '2026-12-27')('2026-12-14', 21)).toEqual(sunday);
    expect(days('this_week', '2026-12-21')('2026-12-14', 21)).toEqual(sunday);
    expect(days('this_week', '2026-12-28')('2026-12-14', 21)[0]).toBe('2026-12-28');
    expect(days('next_week', '2026-12-27')('2026-12-14', 28)).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
      '2027-01-03',
    ]);
  });

  test('over the turn of the year: the week goes on, the month ends, the past is up to yesterday', () => {
    expect(days('this_week', '2027-01-01')('2026-12-20', 21).at(0)).toBe('2026-12-28');
    expect(days('this_week', '2027-01-01')('2026-12-20', 21).at(-1)).toBe('2027-01-03');
    expect(days('this_month', '2026-12-31')('2026-11-29', 40)).toHaveLength(31);
    expect(days('this_month', '2027-01-01')('2026-12-20', 21).at(0)).toBe('2027-01-01');
    expect(days('past', '2027-01-01')('2026-12-30', 4)).toEqual(['2026-12-30', '2026-12-31']);
    expect(days('today', '2027-01-01')('2026-12-30', 4)).toEqual(['2027-01-01']);
  });

  test('a leap February ends on its 29th', () => {
    expect(days('this_month', '2028-02-10')('2028-01-30', 40).at(-1)).toBe('2028-02-29');
  });

  test('an item with no day is in no range', () => {
    expect(filterMatcher({ due: { kind: 'range', range: 'past' } }, FACTS)(item(1))).toBe(false);
  });

  test('one instant is two days in two zones, and the filter reads the day it is given', () => {
    // Sunday 27 December, 22:30 in UTC: Monday already in Istanbul, so the week there is the next one.
    const instant = '2026-12-27T22:30:00.000Z';
    const monday = [item(1, { dueOn: '2026-12-28' })];
    const thisWeek: ItemFilter = { due: { kind: 'range', range: 'this_week' } };
    const on = (zone: string): number[] =>
      kept(thisWeek, { today: dayInZone(zone, instant) }, monday);
    expect(on('Europe/Istanbul')).toEqual([1]);
    expect(on('America/New_York')).toEqual([]);
  });
});

describe('how many clauses a filter holds: what the Filter button counts', () => {
  test('a clause of the item’s own facts counts once, an empty list not at all', () => {
    expect(filterClauses({})).toBe(0);
    expect(filterClauses({ due: { kind: 'none' }, priorities: [] })).toBe(1);
    expect(filterClauses({ blocked: true, hideFinished: true })).toBe(2);
    expect(filterClauses({ labels: [IT, LEGAL] })).toBe(1);
    expect(
      filterClauses({
        start: { kind: 'none' },
        makers: [ADA, BOB],
        estimate: { atLeast: 1, atMost: 2 },
      }),
    ).toBe(3);
  });

  test('every clause of every “or” set counts with the filter’s own', () => {
    expect(
      filterClauses({
        hideFinished: true,
        statuses: [TO_DO],
        any: [
          { assignees: [ADA], priorities: ['high'] },
          { fields: [{ field: TICKED, ticked: true }] },
        ],
      }),
    ).toBe(5);
  });
});

describe('a filter settled: its “or” holds only sets that say something', () => {
  const ada: ItemClauses = { assignees: [ADA] };
  const urgent: ItemClauses = { priorities: ['urgent'] };

  test('one with nothing to settle is the same object', () => {
    for (const filter of [{}, { statuses: [] }, { hideFinished: true, any: [ada, urgent] }])
      expect(settledFilter(filter)).toBe(filter);
  });

  test('a set that says nothing, and one said twice, go; an empty list goes from its set', () => {
    expect(settledFilter({ any: [ada, {}, { statuses: [] }, urgent] })).toEqual({
      any: [ada, urgent],
    });
    expect(settledFilter({ any: [ada, urgent, ada] })).toEqual({ any: [ada, urgent] });
    expect(settledFilter({ any: [{ ...ada, statuses: [] }, urgent] })).toEqual({
      any: [ada, urgent],
    });
    expect(settledFilter({ hideFinished: true, any: [{}, {}] })).toEqual({ hideFinished: true });
  });

  test('one set left is the filter’s own clauses, as D-542 writes it', () => {
    expect(settledFilter({ hideFinished: true, any: [ada] })).toEqual({
      hideFinished: true,
      assignees: [ADA],
    });
  });

  test('one set left that asks what the filter asks already keeps its “or”: neither clause is lost', () => {
    const filter: ItemFilter = { assignees: [ADA, null], any: [ada] };
    expect(settledFilter(filter)).toBe(filter);
    expect(kept(filter)).toEqual([1, 4]);
  });
});

describe('a filter as a saved view keeps it', () => {
  const whole: ItemFilter = {
    statuses: [TO_DO],
    hideFinished: true,
    blocked: true,
    any: [
      {
        assignees: [ADA, null],
        types: [BUG],
        labels: [null],
        makers: [BOB],
        due: { kind: 'range', range: 'next_week' },
        start: { kind: 'none' },
        estimate: { atMost: 30 },
      },
      { priorities: ['high'], fields: [{ field: TICKED, ticked: true }] },
    ],
  };
  const taken = (filter: ItemFilter): boolean => {
    const definition: SavedViewDefinition = { v: 1, filter: savedFilterOf(filter) };
    return (
      Value.Check(SavedViewDefinition, definition) && savedViewDefinitionFault(definition) === null
    );
  };

  test('every clause is kept, and the contract takes it', () => {
    expect(savedFilterOf(whole)).toEqual(whole as ReturnType<typeof savedFilterOf>);
    expect(taken(whole)).toBe(true);
  });

  test('an “or” of one set is kept as that set twice, which the contract takes and which reads back as one', () => {
    const filter: ItemFilter = { assignees: [ADA, null], any: [{ assignees: [ADA] }] };
    expect(taken(filter)).toBe(true);
    const saved = savedFilterOf(filter);
    expect(kept(saved)).toEqual(kept(filter));
    expect(settledFilter(saved)).toEqual(filter);
  });
});

test('five “or” sets over five thousand items, well within a frame', () => {
  const statuses = [TO_DO, DOING, DONE];
  const many = Array.from({ length: 5_000 }, (_, at) =>
    item(at + 1, {
      statusId: statuses[at % 3] ?? TO_DO,
      assigneeId: at % 11 === 0 ? null : uuid(100 + (at % 20)),
      dueOn: at % 7 === 0 ? null : `2026-12-${String((at % 28) + 1).padStart(2, '0')}`,
      estimateMinutes: at % 5 === 0 ? null : at % 600,
    }),
  );
  const set = (n: number): ItemClauses => ({
    statuses,
    assignees: [0, 1, 2, 3].map((each) => uuid(100 + n * 4 + each)),
    due: { kind: 'range', range: 'this_week' },
  });
  const filter: ItemFilter = { any: [0, 1, 2, 3, 4].map(set) };
  // One pass to warm the code, then the best of five: a single pass times the compiler and the machine's other work.
  kept(filter, FACTS, many);
  const runs: number[] = [];
  for (let run = 0; run < 5; run += 1) {
    const started = performance.now();
    const shown = kept(filter, FACTS, many);
    runs.push(performance.now() - started);
    expect(shown.length).toBeGreaterThanOrEqual(0);
  }
  const best = Math.min(...runs);
  console.log(`filterMatcher, five sets over 5000 items: best ${best.toFixed(2)} ms`);
  expect(best).toBeLessThan(8);
});
