/**
 * What a calculation says under a column of the List and in a group's head (`calc-columns.ts`, `calc-tally.ts`; D-457 F8,
 * D-542): an empty value is no zero, no value at all says nothing, and a group counts its own items alone.
 */
import { describe, expect, test } from 'bun:test';
import type {
  ProjectDetail,
  ProjectField,
  ProjectLabel,
  SavedCalcs,
  SnapshotItem,
} from '@purlay/types';
import { calcColumnsOf, calcsWith, type CalcColumnModel } from './calc-columns';
import { countedOn, everyCalcOf, summariesOfItems } from './calc-tally';
import { groupSummariesOf } from './group-calcs';

const STAGE = 'type-stage';
const TASK = 'type-task';
const project = {
  id: 'project-1',
  types: [
    { id: STAGE, name: 'Stage', position: 0, glyph: 'stage', contains: true },
    { id: TASK, name: 'Task', position: 1, glyph: 'task', contains: false },
  ],
} as unknown as ProjectDetail;

const BUDGET: ProjectField = {
  id: '01890a5d-ac96-774b-bcce-b30200000001',
  name: 'Bütçe',
  kind: 'number',
  number: { style: 'currency', currency: 'TRY', decimals: 2 },
};
const BUDGET_KEY = `f:${BUDGET.id}` as const;

const item = (over: Partial<SnapshotItem> & { readonly id: string }): SnapshotItem =>
  ({
    typeId: TASK,
    priority: 'none',
    assigneeId: null,
    startsOn: null,
    dueOn: null,
    estimateMinutes: null,
    createdBy: null,
    updatedBy: null,
    ...over,
  }) as SnapshotItem;

const fields = new Map([[BUDGET_KEY, { field: BUDGET, place: 0 }]]);
const LABELS: ProjectLabel[] = [{ id: 'l1', name: 'Saha', tone: 'blue' }];
const EVERY = [
  'title',
  'status',
  'assignee',
  'start',
  'due',
  'priority',
  'estimate',
  'labels',
  'createdBy',
  'editedBy',
  'edited',
  BUDGET_KEY,
];
const columnsOf = (calcs?: SavedCalcs, drawn = EVERY): readonly CalcColumnModel[] =>
  calcColumnsOf(drawn, { fields, labels: LABELS }, calcs);
const column = (key: string, calcs?: SavedCalcs): CalcColumnModel => {
  const found = columnsOf(calcs).find((each) => each.key === key);
  if (found === undefined) throw new Error(`no column ${key}`);
  return found;
};

const ESTIMATES = [
  item({ id: 'a', estimateMinutes: null }),
  item({ id: 'b', estimateMinutes: 60 }),
  item({ id: 'c', estimateMinutes: 120, values: { '0': 0 } }),
];

describe('what each column offers and keeps', () => {
  test('Item has no calculation; the estimate takes every one; the rest count, three beside words of their own', () => {
    expect(columnsOf().map((each) => each.key)).toEqual(EVERY.slice(1));
    expect(column('estimate').offered).toEqual([
      'none',
      'sum',
      'average',
      'min',
      'max',
      'filled',
      'empty',
    ]);
    expect(column(BUDGET_KEY).offered).toEqual(['none', 'sum', 'average', 'min', 'max']);
    for (const key of ['status', 'assignee', 'due'])
      expect(column(key).offered).toEqual(['own', 'none', 'filled', 'empty']);
    for (const key of ['start', 'priority', 'labels', 'createdBy', 'editedBy', 'edited'])
      expect(column(key).offered).toEqual(['none', 'filled', 'empty']);
  });

  test('where the view says nothing: today’s words or nothing for a built-in column, a currency’s sum for a field', () => {
    expect(columnsOf().flatMap((each) => (each.counted === null ? [] : [each.key]))).toEqual([
      BUDGET_KEY,
    ]);
    expect(column('estimate').chosen).toBe('sum');
    expect(column('status').chosen).toBe('own');
    expect(column('priority').chosen).toBe('none');
    // One kept that the column does not make reads as the default.
    expect(column('priority', { status: 'filled' }).chosen).toBe('none');
  });

  test('a view keeps only what differs from the default, in the order of the keys', () => {
    const set = (
      calcs: SavedCalcs | undefined,
      key: string,
      choice: CalcColumnModel['chosen'],
    ): SavedCalcs | undefined => calcsWith(calcs, column(key, calcs), choice);
    expect(set(undefined, 'estimate', 'sum')).toBeUndefined();
    expect(set(undefined, 'status', 'own')).toBeUndefined();
    expect(set(undefined, 'priority', 'none')).toBeUndefined();
    expect(set(undefined, 'status', 'none')).toEqual({ status: 'none' });
    expect(set({ status: 'none' }, 'status', 'own')).toBeUndefined();
    const two = set(set(undefined, 'priority', 'filled'), 'estimate', 'average');
    expect(Object.keys(two ?? {})).toEqual(['estimate', 'priority']);
    expect(set(undefined, BUDGET_KEY, 'none')).toEqual({ [BUDGET_KEY]: 'none' });
    expect(set({ [BUDGET_KEY]: 'none' }, BUDGET_KEY, 'sum')).toBeUndefined();
  });
});

describe('the numbers of a calculation', () => {
  const filledOf = (key: string, items: readonly SnapshotItem[]): number | null | undefined =>
    summariesOfItems(columnsOf({ [key]: 'filled' } as SavedCalcs), items).get(key)?.value;

  test('an empty value is no zero: the average and the least are of the values held', () => {
    const all = everyCalcOf(column('estimate').read, ESTIMATES);
    expect(Object.fromEntries(all)).toEqual({
      sum: 180,
      average: 90,
      min: 60,
      max: 120,
      filled: 2,
      empty: 1,
    });
    // A zero somebody wrote is a value.
    expect(everyCalcOf(column(BUDGET_KEY).read, ESTIMATES).get('average')).toBe(0);
    expect(everyCalcOf(column(BUDGET_KEY).read, ESTIMATES).get('filled')).toBe(1);
  });

  test('no value at all says so, a sum too; one item is its own sum, average, least and greatest', () => {
    const none = everyCalcOf(column('estimate').read, [item({ id: 'a' })]);
    expect([...none.values()]).toEqual([null, null, null, null, 0, 1]);
    const single = everyCalcOf(column('estimate').read, [item({ id: 'b', estimateMinutes: 45 })]);
    expect([...single.values()]).toEqual([45, 45, 45, 45, 1, 0]);
  });

  test('each built-in column’s own rule of empty', () => {
    const items = [
      item({ id: 'bare', labelRefs: [7] }),
      item({
        id: 'full',
        priority: 'low',
        assigneeId: 'u',
        startsOn: '2027-01-01',
        dueOn: '2027-01-02',
        createdBy: 'u',
        updatedBy: 'u',
        labelRefs: [0],
      }),
    ];
    for (const key of ['assignee', 'start', 'due', 'priority', 'labels', 'createdBy', 'editedBy'])
      expect([key, filledOf(key, items)]).toEqual([key, 1]);
    for (const key of ['status', 'edited']) expect(filledOf(key, items)).toBe(2);
  });

  test('counted on after a change, a stage counting nothing; the same words keep their object', () => {
    const calcs = { estimate: 'average' } as const;
    const columns = columnsOf(calcs, ['estimate']);
    const stage = item({ id: 's', typeId: STAGE, estimateMinutes: 6000 });
    const first = countedOn(null, { project, items: [...ESTIMATES, stage] }, columns);
    expect(first.summaries.get('estimate')?.value).toBe(90);
    const changed = [item({ id: 'a', estimateMinutes: 30 }), ...ESTIMATES.slice(1), stage];
    const next = countedOn(first, { project, items: changed }, columns);
    expect(next.summaries.get('estimate')?.value).toBe(70);
    expect(next.tallies).toBe(first.tallies);
    const titled = [{ ...changed[0], title: 'x' } as SnapshotItem, ...changed.slice(1)];
    expect(countedOn(next, { project, items: titled }, columns).summaries).toBe(next.summaries);
  });
});

describe('the calculations in a group’s head', () => {
  test('each group counts its own items alone, and what today’s words already say is not said twice', () => {
    const groups = [
      { line: { fold: 'one' }, items: ESTIMATES.slice(0, 2) },
      { line: { fold: 'two' }, items: ESTIMATES.slice(2) },
    ];
    const summaries = groupSummariesOf(groups, project, columnsOf({ estimate: 'average' }));
    expect(summaries.get('one')?.map((each) => [each.column.key, each.value])).toEqual([
      ['estimate', 60],
      [BUDGET_KEY, null],
    ]);
    expect(summaries.get('two')?.map((each) => [each.column.key, each.value])).toEqual([
      ['estimate', 120],
      [BUDGET_KEY, 0],
    ]);
    // The estimate's sum is in the head's own words already.
    expect(
      groupSummariesOf(groups, project, columnsOf())
        .get('one')
        ?.map((each) => each.column.key),
    ).toEqual([BUDGET_KEY]);
  });

  test('in two levels a group counts all its items and each sub-group its own (D-542)', () => {
    const groups = [
      {
        line: { fold: 'one' },
        items: ESTIMATES,
        subgroups: [
          { line: { fold: 'one/a' }, items: ESTIMATES.slice(0, 2) },
          { line: { fold: 'one/b' }, items: ESTIMATES.slice(2) },
        ],
      },
    ];
    const averages = [...groupSummariesOf(groups, project, columnsOf({ estimate: 'average' }))].map(
      ([fold, [estimate]]) => [fold, estimate?.value],
    );
    expect(averages).toEqual([
      ['one', 90],
      ['one/a', 60],
      ['one/b', 120],
    ]);
  });
});
