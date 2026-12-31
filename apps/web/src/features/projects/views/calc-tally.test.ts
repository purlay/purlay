/**
 * The List's calculations under the project's fields (`calc-tally.ts`, F8): each summary equals one counted by hand, apart
 * from the code, after every change of a sequence, and a change weighs only the items it changed.
 */
import { describe, expect, test } from 'bun:test';
import type {
  ProjectDetail,
  ProjectField,
  SavedCalcs,
  SnapshotFieldValue,
  SnapshotItem,
} from '@purlay/types';
import { fieldColumnOf } from '../fields/field-text';
import { calcColumnsOf, type CalcColumnModel } from './calc-columns';
import { countedOn, type CalcSummary, type CountedSummaries } from './calc-tally';

const STAGE = 'type-stage';
const TASK = 'type-task';

const project = {
  id: 'project-1',
  types: [
    { id: STAGE, name: 'Aşama', position: 0, glyph: 'stage', contains: true },
    { id: TASK, name: 'Görev', position: 1, glyph: 'task', contains: false },
  ],
} as unknown as ProjectDetail;

const id = (last: number): string => `01890a5d-ac96-774b-bcce-b3020000000${String(last)}`;
const option = (at: number): ProjectField & { kind: 'select' } =>
  ({ id: id(at), name: `Seçenek ${String(at)}`, tone: 'neutral' }) as never;

const BUDGET: ProjectField = {
  id: id(1),
  name: 'Bütçe',
  kind: 'number',
  number: { style: 'currency', currency: 'TRY', decimals: 2 },
};
const SCORE: ProjectField = {
  id: id(2),
  name: 'Puan',
  kind: 'number',
  number: { style: 'plain', decimals: 1 },
};
const PHASE: ProjectField = {
  id: id(3),
  name: 'Evre',
  kind: 'select',
  options: [option(0), option(1)] as never,
};
const TAGS: ProjectField = {
  id: id(4),
  name: 'Etiket',
  kind: 'multi_select',
  options: [option(0), option(1), option(2)] as never,
};
const LEGAL: ProjectField = { id: id(5), name: 'Hukuk', kind: 'checkbox' };
const OWNER: ProjectField = { id: id(6), name: 'Sorumlu', kind: 'person' };
const NOTE: ProjectField = { id: id(7), name: 'Not', kind: 'text' };
const FIELDS = [BUDGET, SCORE, PHASE, TAGS, LEGAL, OWNER, NOTE] as const;

const row = (
  key: string,
  values: Readonly<Record<string, SnapshotFieldValue>> = {},
  stage = false,
): SnapshotItem =>
  ({
    id: key,
    typeId: stage ? STAGE : TASK,
    ...(Object.keys(values).length === 0 ? {} : { values }),
  }) as SnapshotItem;

const ALL: SavedCalcs = {
  [fieldColumnOf(BUDGET)]: 'sum',
  [fieldColumnOf(SCORE)]: 'average',
  [fieldColumnOf(PHASE)]: 'empty',
  [fieldColumnOf(TAGS)]: 'filled',
  [fieldColumnOf(LEGAL)]: 'filled',
  [fieldColumnOf(OWNER)]: 'empty',
  [fieldColumnOf(NOTE)]: 'filled',
};

/** The hand count: each summary made from the rows alone, by `reduce`, with the cell's own rule of an empty value. */
const byHand = (
  fields: readonly ProjectField[],
  items: readonly SnapshotItem[],
  calcs: SavedCalcs,
): Record<string, CalcSummary> => {
  const work = items.filter((each) => each.typeId !== STAGE);
  const result: Record<string, CalcSummary> = {};
  fields.forEach((field, place) => {
    const calc = calcs[fieldColumnOf(field)];
    if (calc === undefined || calc === 'none') return;
    const values = work.map((each) => each.values?.[String(place)]);
    const drawn = values.filter((value) => {
      if (value === undefined) return false;
      if (field.kind === 'select') return typeof value === 'number' && value < field.options.length;
      if (field.kind === 'multi_select')
        return Array.isArray(value) && value.some((at) => at < field.options.length);
      return true;
    });
    const numbers = drawn.filter((value): value is number => typeof value === 'number');
    const total = Math.round(numbers.reduce((sum, value) => sum + value, 0) * 1e4) / 1e4;
    const ofNumbers =
      numbers.length === 0
        ? null
        : {
            sum: total,
            average: total / numbers.length,
            min: Math.min(...numbers),
            max: Math.max(...numbers),
          };
    const value =
      calc === 'filled'
        ? drawn.length
        : calc === 'empty'
          ? work.length - drawn.length
          : (ofNumbers?.[calc] ?? null);
    result[fieldColumnOf(field)] = { calc, value };
  });
  return result;
};

const plain = (counted: CountedSummaries): Record<string, CalcSummary> =>
  Object.fromEntries(counted.summaries);

/** The fields' columns, one object for one list of fields, as the List keeps them. */
const KEPT = new WeakMap<readonly ProjectField[], Parameters<typeof calcColumnsOf>[1]['fields']>();
const columnsOf = (
  calcs: SavedCalcs,
  fields: readonly ProjectField[] = FIELDS,
): readonly CalcColumnModel[] => {
  const kept =
    KEPT.get(fields) ??
    new Map(fields.map((field, place) => [fieldColumnOf(field), { field, place }]));
  KEPT.set(fields, kept);
  return calcColumnsOf([...kept.keys()], { fields: kept, labels: [] }, calcs);
};

const count = (
  was: CountedSummaries | null,
  items: readonly SnapshotItem[],
  calcs: SavedCalcs,
  fields: readonly ProjectField[] = FIELDS,
): CountedSummaries => countedOn(was, { project, items }, columnsOf(calcs, fields));

describe('the List’s calculations under its fields (F8)', () => {
  test('equal a hand count: stages count nothing, deleted options are empty, a person who left is a value', () => {
    const items = [
      row('stage', { '0': 9_999, '2': 0, '6': 'aşama' }, true),
      row('a', { '0': 412_500.5, '1': 4, '2': 1, '3': [0, 2], '4': true, '5': id(9), '6': 'ilk' }),
      row('b', { '0': 87_499.5, '1': 5, '2': 7, '3': [5] }),
      row('c', { '1': 2.5, '5': 'someone-who-left' }),
      row('d'),
    ];
    const counted = count(null, items, ALL);
    expect(plain(counted)).toEqual(byHand(FIELDS, items, ALL));
    // Written out, so the hand count is checked too.
    expect(plain(counted)).toEqual({
      [fieldColumnOf(BUDGET)]: { calc: 'sum', value: 500_000 },
      [fieldColumnOf(SCORE)]: { calc: 'average', value: 11.5 / 3 },
      [fieldColumnOf(PHASE)]: { calc: 'empty', value: 3 },
      [fieldColumnOf(TAGS)]: { calc: 'filled', value: 1 },
      [fieldColumnOf(LEGAL)]: { calc: 'filled', value: 1 },
      [fieldColumnOf(OWNER)]: { calc: 'empty', value: 2 },
      [fieldColumnOf(NOTE)]: { calc: 'filled', value: 1 },
    });
  });

  test('counted on after each change, they equal a hand count made whole', () => {
    const calcs: SavedCalcs = {
      [fieldColumnOf(BUDGET)]: 'min',
      [fieldColumnOf(SCORE)]: 'max',
      [fieldColumnOf(PHASE)]: 'filled',
      [fieldColumnOf(TAGS)]: 'empty',
    };
    const first = [
      row('a', { '0': 10, '1': 3, '2': 0 }),
      row('b', { '0': 10, '1': 7.25, '3': [1] }),
      row('c', { '0': 4, '1': -2 }),
      row('d', { '0': 25 }),
    ];
    const set = (
      rows: readonly SnapshotItem[],
      key: string,
      values: Readonly<Record<string, SnapshotFieldValue>>,
      stage = false,
    ): SnapshotItem[] => rows.map((one) => (one.id === key ? row(key, values, stage) : one));
    // Each step a new array, as the snapshot gives one.
    const leastCleared = set(first, 'c', { '1': -2 });
    const oneOfTwoLeast = set(leastCleared, 'a', { '0': 30, '1': 3, '2': 0 });
    const lastLeast = set(oneOfTwoLeast, 'b', { '1': 7.25, '3': [1] });
    const greatestDown = set(lastLeast, 'b', { '0': 1, '1': 0.5, '2': 9, '3': [] as never });
    const madeStage = set(greatestDown, 'd', { '0': 25 }, true);
    const reordered = [madeStage[3], madeStage[0], madeStage[2], madeStage[1]].filter(
      (one) => one !== undefined,
    );
    const fewer = reordered.slice(0, 2);
    const more = [...fewer, row('e', { '0': 0.0001, '1': 99, '3': [0] })];
    let kept = count(null, first, calcs);
    expect(plain(kept)).toEqual(byHand(FIELDS, first, calcs));
    for (const rows of [
      leastCleared,
      oneOfTwoLeast,
      lastLeast,
      greatestDown,
      madeStage,
      reordered,
      fewer,
      more,
    ]) {
      kept = count(kept, rows, calcs);
      expect(plain(kept), rows.map((one) => one.id).join()).toEqual(byHand(FIELDS, rows, calcs));
    }
    // No value left: the least and the greatest say nothing.
    const none = more.map((one) => row(one.id));
    kept = count(kept, none, calcs);
    expect(kept.summaries.get(`f:${BUDGET.id}`)).toEqual({ calc: 'min', value: null });
    expect(kept.summaries.get(`f:${SCORE.id}`)).toEqual({ calc: 'max', value: null });
  });

  test('a sum summed on and taken off is exact, and stays exact at the largest values', () => {
    const calcs: SavedCalcs = { [fieldColumnOf(BUDGET)]: 'sum', [fieldColumnOf(SCORE)]: 'average' };
    let kept = count(null, [row('a', { '0': 0.1 }), row('b', { '0': 0.2 })], calcs);
    expect(kept.summaries.get(`f:${BUDGET.id}`)?.value).toBe(0.3);
    kept = count(kept, [row('a'), row('b', { '0': 0.2 })], calcs);
    expect(kept.summaries.get(`f:${BUDGET.id}`)?.value).toBe(0.2);
    kept = count(kept, [row('a', { '0': 0.7 }), row('b', { '0': 0.2 })], calcs);
    expect(kept.summaries.get(`f:${BUDGET.id}`)?.value).toBe(0.9);
    // 5 000 values at the bound: 499 999 999 999 999.5 is past 2^53 in ten-thousandths, yet kept to its last decimal.
    const largest = Array.from({ length: 5_000 }, (_, at) =>
      row(`r${String(at)}`, { '0': 99_999_999_999.9999, '1': 99_999_999_999.9999 }),
    );
    kept = count(null, largest, calcs);
    expect(kept.summaries.get(`f:${BUDGET.id}`)?.value).toBe(499_999_999_999_999.5);
    expect(kept.summaries.get(`f:${SCORE.id}`)?.value).toBeCloseTo(99_999_999_999.9999, 2);
  });

  test('a change weighs the changed items alone, and the same summaries keep their object', () => {
    const calcs: SavedCalcs = { [fieldColumnOf(BUDGET)]: 'sum', [fieldColumnOf(NOTE)]: 'filled' };
    let reads = 0;
    const watched = (key: string, amount: number): SnapshotItem => {
      const one = row(key);
      Object.defineProperty(one, 'values', {
        enumerable: true,
        get: () => {
          reads += 1;
          return { '0': amount };
        },
      });
      return one;
    };
    const first = Array.from({ length: 1_000 }, (_, at) => watched(`r${String(at)}`, 1));
    const kept = count(null, first, calcs);
    expect(kept.summaries.get(`f:${BUDGET.id}`)?.value).toBe(1_000);
    reads = 0;
    const changed = first.map((one, at) => (at === 500 ? watched(one.id, 3) : one));
    const next = count(kept, changed, calcs);
    expect(next.summaries.get(`f:${BUDGET.id}`)?.value).toBe(1_002);
    // Two fields, the item before and after: four reads, not a thousand.
    expect(reads).toBe(4);
    // A change no calculation reads (a title) keeps the summaries' object, so the row is not drawn again.
    const titled = changed.map((one, at) => (at === 10 ? watched(one.id, 1) : one));
    expect(count(next, titled, calcs).summaries).toBe(next.summaries);
    // The same items, fields and calculations are the same count.
    expect(count(next, changed, calcs)).toBe(next);
  });

  test('another field list, another calculation or other items in their places is a whole count', () => {
    const items = [row('a', { '0': 5, '1': 2 }), row('b', { '0': 7 })];
    const calcs: SavedCalcs = { [fieldColumnOf(BUDGET)]: 'sum' };
    const kept = count(null, items, calcs);
    // The fields reordered: the values are by place, so Puan is now place 0.
    const recounted = count(kept, items, calcs, [SCORE, BUDGET]);
    expect(recounted.summaries.get(`f:${BUDGET.id}`)?.value).toBe(2);
    expect(recounted.tallies).not.toBe(kept.tallies);
    const averaged: SavedCalcs = { [fieldColumnOf(BUDGET)]: 'average' };
    expect(count(kept, items, averaged).summaries.get(`f:${BUDGET.id}`)).toEqual({
      calc: 'average',
      value: 6,
    });
    const other = [row('b', { '0': 7 }), row('a', { '0': 5 })];
    expect(count(kept, other, calcs).summaries.get(`f:${BUDGET.id}`)?.value).toBe(12);
    // A view whose calculations are new objects but say the same counts on from the last count.
    expect(count(kept, items, { [fieldColumnOf(BUDGET)]: 'sum' }).tallies).toBe(kept.tallies);
  });
});
