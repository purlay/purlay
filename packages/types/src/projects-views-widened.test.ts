/**
 * What a saved view may hold since D-542: "or" sets, relative days, a start, a maker, an estimate, no label, a second level of
 * grouping and a calculation under a built-in column. Each new clause is taken, each new refusal is held, and a definition of
 * before reads as it did.
 */
import { describe, expect, test } from 'bun:test';
import { Value } from '@sinclair/typebox/value';
import './formats';
import { ESTIMATE_MAX_MINUTES, LABELS_PER_PROJECT_MAX } from './projects';
import { CALC_COLUMNS, FIELD_CALCS, calcFitsColumn } from './projects-field-calcs';
import {
  DATE_RANGES,
  SAVED_VIEW_DEFINITION_MAX_BYTES,
  SAVED_VIEW_GROUPS,
  SAVED_VIEW_SETS_MAX,
  SAVED_VIEW_SETS_MIN,
  SavedViewDefinition,
  savedViewDefinitionBytes,
  savedViewDefinitionFault,
  type SavedFilter,
  type SavedViewDefinitionFault,
} from './projects-views';

const id = (n: number): string => `01890a5d-ac96-774b-bcce-${String(n).padStart(12, '0')}`;
const ids = (count: number, from = 0): string[] =>
  Array.from({ length: count }, (_, at) => id(from + at));
const FIELD = `f:${id(1)}` as const;

const takes = (definition: unknown): boolean => Value.Check(SavedViewDefinition, definition);
const expectEach = (definitions: readonly unknown[], valid: boolean): void => {
  for (const definition of definitions)
    expect({ definition, valid: takes(definition) }).toEqual({ definition, valid });
};
const filters = (list: readonly unknown[]): unknown[] => list.map((filter) => ({ v: 1, filter }));
/** The definitions pass the shape, and `savedViewDefinitionFault` says `fault` of each. */
const expectFault = (
  definitions: readonly SavedViewDefinition[],
  fault: SavedViewDefinitionFault | null,
): void => {
  expectEach(definitions, true);
  for (const definition of definitions)
    expect({ definition, fault: savedViewDefinitionFault(definition) }).toEqual({
      definition,
      fault,
    });
};

describe('a definition of before D-542', () => {
  test('is taken as it is, its empty lists included, with nothing said against it', () => {
    expectFault(
      [
        { v: 1 },
        {
          v: 1,
          only: 'mine',
          filter: {
            statuses: [],
            assignees: [],
            priorities: [],
            types: [],
            labels: [],
            due: { kind: 'before', day: '2026-12-31' },
            hideFinished: false,
            blocked: true,
            fields: [
              { field: id(1), dates: ['past', 'this_week', 'this_month', null] },
              { field: id(2), atLeast: 1, atMost: 2 },
            ],
          },
          group: 'label',
          sort: 'due',
          fields: { hidden: ['estimate', FIELD] },
          columns: { order: ['status', FIELD], widths: { status: 120, [FIELD]: 200 } },
          density: 'compact',
          lanes: { hidden: ['nobody'], empty: 'hidden' },
          calcs: { [FIELD]: 'sum' },
        },
        {
          v: 1,
          filter: { due: { kind: 'between', from: '2026-12-01', to: '2026-12-01' } },
          sorts: [{ key: FIELD, dir: 'desc' }],
        },
        { v: 1, filter: { due: { kind: 'none' } }, group: FIELD },
      ],
      null,
    );
  });
});

describe('the clauses a filter gains (D-542, #2387, #2285)', () => {
  test('due and start each take a day before, two days between, none, or a range by name', () => {
    expect(DATE_RANGES).toEqual(['past', 'today', 'this_week', 'next_week', 'this_month']);
    const days = [
      { kind: 'before', day: '2027-01-01' },
      { kind: 'between', from: '2026-12-31', to: '2027-01-01' },
      { kind: 'none' },
      ...DATE_RANGES.map((range) => ({ kind: 'range', range })),
    ];
    expectEach(filters(days.flatMap((day) => [{ due: day }, { start: day }])), true);
    expectEach(
      filters([
        { due: { kind: 'range' } },
        { due: { kind: 'range', range: 'tomorrow' } },
        { due: { kind: 'range', range: null } },
        { due: { kind: 'range', range: 'today', day: '2026-12-31' } },
        { start: { kind: 'before' } },
        { start: 'today' },
      ]),
      false,
    );
  });

  test('a date field takes the same ranges', () => {
    expectEach(filters([{ fields: [{ field: id(1), dates: [...DATE_RANGES, null] }] }]), true);
    expectEach(filters([{ fields: [{ field: id(1), dates: ['next_month'] }] }]), false);
  });

  test('labels take none beside every label a project may hold', () => {
    expectEach(
      filters([{ labels: [null] }, { labels: [...ids(LABELS_PER_PROJECT_MAX), null] }]),
      true,
    );
    expectEach(
      filters([{ labels: [null, null] }, { labels: ids(LABELS_PER_PROJECT_MAX + 2) }]),
      false,
    );
  });

  test('makers name people, and an account since deleted by null; an empty list says nothing and is refused', () => {
    expectEach(filters([{ makers: [id(1), null] }, { makers: ids(100) }]), true);
    expectEach(
      filters([
        { makers: [] },
        { makers: [id(1), id(1)] },
        { makers: ['me'] },
        { makers: ids(101) },
      ]),
      false,
    );
  });

  test('an estimate is minutes at least, at most or both, or none; never both a bound and none, nor neither', () => {
    expectEach(
      filters([
        { estimate: { atLeast: 0 } },
        { estimate: { atMost: ESTIMATE_MAX_MINUTES } },
        { estimate: { atLeast: 60, atMost: 60 } },
        { estimate: { none: true } },
      ]),
      true,
    );
    expectEach(
      filters([
        { estimate: {} },
        { estimate: { none: false } },
        { estimate: { none: true, atLeast: 1 } },
        { estimate: { atLeast: -1 } },
        { estimate: { atLeast: 1.5 } },
        { estimate: { atMost: ESTIMATE_MAX_MINUTES + 1 } },
        { estimate: 60 },
      ]),
      false,
    );
  });
});

describe('“or” sets (D-542, #2285)', () => {
  const sets = (count: number): NonNullable<SavedFilter['any']> =>
    Array.from({ length: count }, (_, at) => ({ assignees: [id(at)] }));

  test('a filter holds two to five, beside its own clauses', () => {
    expect([SAVED_VIEW_SETS_MIN, SAVED_VIEW_SETS_MAX]).toEqual([2, 5]);
    expectFault(
      [
        { v: 1, filter: { any: sets(2) } },
        { v: 1, filter: { any: sets(5), hideFinished: true, blocked: true, statuses: [id(9)] } },
        {
          v: 1,
          filter: {
            any: [
              { due: { kind: 'range', range: 'this_week' }, labels: [null], makers: [null] },
              {
                start: { kind: 'none' },
                estimate: { none: true },
                priorities: ['urgent'],
                types: [id(1)],
                fields: [{ field: id(1), empty: true }],
              },
            ],
          },
        },
      ],
      null,
    );
    // One set is written as the filter's own clauses, so a view without an "or" needs no new release to read it.
    expectEach(filters([{ any: [] }, { any: sets(1) }, { any: sets(6) }]), false);
  });

  test('a set that says nothing would let every item through, and is refused, as is a set in a set', () => {
    const beside = { assignees: [id(1)] };
    expectEach(
      filters([
        { any: [beside, {}] },
        { any: [beside, { makers: [] }] },
        { any: [beside, { fields: [] }] },
        { any: [beside, { any: sets(2) }] },
        // These two hold for every set, and are the filter's own.
        { any: [beside, { hideFinished: true }] },
        { any: [beside, { blocked: true }] },
      ]),
      false,
    );
    const empty: NonNullable<SavedFilter['any']> = [
      { statuses: [] },
      { assignees: [] },
      { priorities: [] },
      { types: [] },
      // Beside a clause that says something it still says nothing.
      { labels: [], assignees: [id(2)] },
    ];
    expectFault(
      empty.map((set): SavedViewDefinition => ({ v: 1, filter: { any: [beside, set] } })),
      'set-clause-empty',
    );
  });

  test('each rule of the filter’s own clauses holds in every set', () => {
    const inSet = (set: NonNullable<SavedFilter['any']>[number]): SavedViewDefinition => ({
      v: 1,
      filter: { any: [{ assignees: [null] }, set] },
    });
    expectFault(
      [
        inSet({
          fields: [
            { field: id(1), ticked: true },
            { field: id(1), empty: false },
          ],
        }),
      ],
      'field-clause-repeated',
    );
    expectFault(
      [inSet({ fields: [{ field: id(1), atLeast: 2, atMost: 1 }] })],
      'field-range-reversed',
    );
    expectFault(
      [inSet({ start: { kind: 'between', from: '2027-01-02', to: '2027-01-01' } })],
      'day-range-reversed',
    );
    expectFault([inSet({ estimate: { atLeast: 61, atMost: 60 } })], 'estimate-range-reversed');
    // The same field in two sets is two answers to two questions, not one said twice.
    expectFault(
      [
        {
          v: 1,
          filter: {
            fields: [{ field: id(1), empty: false }],
            any: [
              { fields: [{ field: id(1), atLeast: 5 }] },
              { fields: [{ field: id(1), atMost: 2 }] },
            ],
          },
        },
      ],
      null,
    );
  });
});

describe('a range the wrong way round (D-542)', () => {
  test('no day is after the later and before the earlier, and no estimate at least two hours and at most one', () => {
    const between = { kind: 'between', from: '2027-01-01', to: '2026-12-31' } as const;
    expectFault(
      [
        { v: 1, filter: { due: between } },
        { v: 1, filter: { start: between } },
      ],
      'day-range-reversed',
    );
    expectFault(
      [{ v: 1, filter: { estimate: { atLeast: 120, atMost: 60 } } }],
      'estimate-range-reversed',
    );
  });
});

describe('a second level of grouping (D-542, #2286)', () => {
  test('stands under a first, by any grouping or field, whichever way the view sorts', () => {
    expectFault(
      [
        { v: 1, group: 'status', subgroup: 'assignee' },
        { v: 1, group: 'status', subgroup: FIELD, sort: 'due' },
        { v: 1, group: FIELD, subgroup: 'due', sorts: [{ key: 'due', dir: 'asc' }] },
        { v: 1, group: FIELD, subgroup: `f:${id(2)}` },
        ...SAVED_VIEW_GROUPS.filter((group) => group !== 'stage').map(
          (subgroup): SavedViewDefinition => ({ v: 1, group: 'stage', subgroup }),
        ),
      ],
      null,
    );
  });

  test('is refused without a first, by a grouping there is not, and by the first again', () => {
    expectEach(
      [
        { v: 1, subgroup: 'status' },
        { v: 1, subgroup: 'status', sorts: [{ key: 'due', dir: 'asc' }] },
        { v: 1, group: 'status', subgroup: 'title' },
        { v: 1, group: 'status', subgroup: null },
        {
          v: 1,
          group: 'status',
          subgroup: 'due',
          sort: 'due',
          sorts: [{ key: 'due', dir: 'asc' }],
        },
      ],
      false,
    );
    expectFault(
      [
        { v: 1, group: 'status', subgroup: 'status' },
        { v: 1, group: FIELD, subgroup: FIELD },
      ],
      'subgroup-repeats-group',
    );
  });
});

describe('a calculation under a built-in column (D-542, #2273)', () => {
  test('every column past Item takes one, the estimate a number’s too; the rest count', () => {
    for (const column of CALC_COLUMNS)
      expect({
        column,
        calcs: FIELD_CALCS.filter((calc) => calcFitsColumn(column, calc)),
      }).toEqual({
        column,
        calcs: column === 'estimate' ? [...FIELD_CALCS] : ['none', 'filled', 'empty'],
      });
    expectFault(
      [
        ...CALC_COLUMNS.map((column): SavedViewDefinition => ({
          v: 1,
          calcs: { [column]: 'none' as const },
        })),
        { v: 1, calcs: { estimate: 'average', status: 'filled', [FIELD]: 'max' } },
      ],
      null,
    );
  });

  test('a column there is not is refused, Item and inherited names among them, and so is a sum of what is no number', () => {
    expectEach(
      ['title', 'stickers', 'constructor', 'Status', 'status ', 'f:status'].map((column) => ({
        v: 1,
        calcs: { [column]: 'filled' },
      })),
      false,
    );
    const sent = { v: 1, calcs: { status: 'sum' } };
    if (!Value.Check(SavedViewDefinition, sent)) throw new Error('the shape does not say this');
    expect(savedViewDefinitionFault(sent)).toBe('calc-unfit');
  });
});

describe('the bound of a definition (D-377), which D-542 leaves where it was', () => {
  /** Five sets as the plan measured them, each asking for `people` people. */
  const fiveSets = (people: number): SavedViewDefinition => ({
    v: 1,
    filter: {
      any: Array.from({ length: 5 }, (_, at) => ({
        statuses: ids(5, at * 100),
        assignees: ids(people, at * 100 + 50),
        due: { kind: 'range', range: 'this_week' },
        fields: [{ field: id(at), options: ids(3, at * 100 + 90) }],
      })),
    },
  });

  test('holds five sets of five statuses, five people, a range and three options, and not twice the people', () => {
    expect(SAVED_VIEW_DEFINITION_MAX_BYTES).toBe(4096);
    expect(takes(fiveSets(5))).toBe(true);
    expect(savedViewDefinitionBytes(fiveSets(5))).toBeLessThan(SAVED_VIEW_DEFINITION_MAX_BYTES);
    expect(takes(fiveSets(10))).toBe(true);
    expect(savedViewDefinitionBytes(fiveSets(10))).toBeGreaterThan(SAVED_VIEW_DEFINITION_MAX_BYTES);
  });
});
