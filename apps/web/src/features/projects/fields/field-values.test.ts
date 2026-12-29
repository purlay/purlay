/**
 * An item's values between the API's shape (by field id, an option by its id) and the snapshot's (by place), and what a change
 * of them shows (D-457 point 7): pure, so each rule is read here on its own.
 */
import { describe, expect, test } from 'bun:test';
import type { ProjectField, ProjectSnapshot, SnapshotItem } from '@purlay/types';
import {
  compactOf,
  inputOf,
  isValueField,
  placeOfValueField,
  rowValuesOf,
  underFields,
  valueField,
  valuesChanged,
  valuesMissing,
  withRowValues,
  withShown,
} from './field-values';

const id = (n: number): string => `0197a2c0-0000-7000-8000-0000000004${String(n).padStart(2, '0')}`;

const STAGE: ProjectField = {
  id: id(1),
  name: 'Aşama',
  kind: 'select',
  options: [
    { id: id(11), name: 'Teklif', tone: 'blue' },
    { id: id(12), name: 'Sözleşme', tone: 'green' },
  ],
};
const TAGS: ProjectField = {
  id: id(2),
  name: 'Etiketler',
  kind: 'multi_select',
  options: [
    { id: id(21), name: 'Acil', tone: 'red' },
    { id: id(22), name: 'Şantiye', tone: 'teal' },
  ],
};
const NOTE: ProjectField = { id: id(3), name: 'Not', kind: 'text' };

const row = (values?: SnapshotItem['values']): SnapshotItem =>
  ({ id: id(90), title: 'Raf', ...(values === undefined ? {} : { values }) }) as SnapshotItem;

describe('a value as the snapshot keeps it, and as a request sends it', () => {
  test('a select’s option is its place, and back its id; one the field no longer holds is none', () => {
    expect(compactOf(STAGE, id(12))).toBe(1);
    expect(compactOf(STAGE, id(99))).toBeNull();
    expect(inputOf(STAGE, 1)).toBe(id(12));
    expect(inputOf(STAGE, 7)).toBeNull();
    expect(inputOf(STAGE, 'Sözleşme')).toBeNull();
  });

  test('a multi-select’s options keep their order; one gone is left out, and none left is no value', () => {
    expect(compactOf(TAGS, [id(22), id(21)])).toEqual([1, 0]);
    expect(compactOf(TAGS, [id(21), id(99)])).toBeNull();
    expect(compactOf(TAGS, 'Acil')).toBeNull();
    expect(inputOf(TAGS, [1, 0])).toEqual([id(22), id(21)]);
    expect(inputOf(TAGS, [0, 5])).toEqual([id(21)]);
    expect(inputOf(TAGS, [5])).toBeNull();
    expect(inputOf(TAGS, 0)).toBeNull();
  });

  test('any other kind is its value as it is; a list is no value of its own, and nothing held is none', () => {
    expect(compactOf(NOTE, 'Kadıköy')).toBe('Kadıköy');
    expect(compactOf(NOTE, [id(21)])).toBeNull();
    expect(inputOf(NOTE, 'Kadıköy')).toBe('Kadıköy');
    expect(inputOf(NOTE, [0])).toBeNull();
    expect(inputOf(NOTE, undefined)).toBeNull();
  });
});

describe('an answer’s values on a row', () => {
  test('are keyed by place; one naming a field or an option not held says the snapshot is to be read again', () => {
    expect(rowValuesOf([STAGE, NOTE], { [STAGE.id]: id(11), [NOTE.id]: 'Not' })).toEqual({
      values: { '0': 0, '1': 'Not' },
      unknown: false,
    });
    expect(rowValuesOf([STAGE], { [id(77)]: 'x' }).unknown).toBe(true);
    expect(rowValuesOf([STAGE], { [STAGE.id]: id(99) }).unknown).toBe(true);
  });

  test('a row holding none has no values at all', () => {
    const held = row({ '0': 1 });
    expect(withRowValues(held, {})).not.toHaveProperty('values');
    expect(withRowValues(row(), undefined)).toEqual(row());
    expect(withRowValues(row(), { '0': 1 }).values).toEqual({ '0': 1 });
  });
});

describe('what a change of one field shows', () => {
  test('sets and clears only the fields it names, never the row’s other values', () => {
    const held = row({ '0': 1, '1': 'Not' });
    expect(withShown(held, { values: { '0': 0 } }).values).toEqual({ '0': 0, '1': 'Not' });
    expect(withShown(held, { values: { '1': null } }).values).toEqual({ '0': 1 });
    expect(withShown(held, { title: 'Raf montajı' })).toEqual({ ...held, title: 'Raf montajı' });
  });

  test('a value’s field is named by its place, and read back from that name', () => {
    expect(valueField('3')).toBe('values.3');
    expect(isValueField('values.3')).toBe(true);
    expect(placeOfValueField('values.3')).toBe(3);
    expect(placeOfValueField('dueOn')).toBe(-1);
  });

  test('the fields that differ between two rows are listed by place, in order', () => {
    expect(valuesChanged(row({ '2': 'a', '0': 1 }), row({ '2': 'b', '0': 1, '1': true }))).toEqual([
      'values.1',
      'values.2',
    ]);
  });

  test('the places a change sets that the row holds otherwise; none where it holds all of them', () => {
    const held = row({ '0': 1 });
    expect(valuesMissing(held, { '0': 1 })).toEqual([]);
    expect(valuesMissing(held, { '0': 0, '1': null })).toEqual(['0']);
    expect(valuesMissing(held, { '1': 'x' })).toEqual(['1']);
  });
});

describe('a snapshot under its fields as they now stand (D-514)', () => {
  const held = {
    fields: [STAGE, NOTE],
    items: [row({ '0': 1, '1': 'bir' }), row()],
  } as unknown as ProjectSnapshot;

  test('each value follows its field and its option to their new places', () => {
    const reordered: ProjectField = { ...STAGE, options: [...STAGE.options].reverse() };
    const next = underFields(held, [NOTE, reordered]);
    expect(next.items[0]?.values).toEqual({ '0': 'bir', '1': 0 });
    expect(next.items[1]).toBe(held.items[1]);
  });

  test('a field renamed or one more made leaves the rows as they are', () => {
    const next = underFields(held, [{ ...STAGE, name: 'Evre' }, NOTE, TAGS]);
    expect(next.items).toBe(held.items);
    expect(next.fields?.[0]?.name).toBe('Evre');
  });

  test('a value of a field no longer there is left out', () => {
    expect(underFields(held, [NOTE]).items[0]?.values).toEqual({ '0': 'bir' });
  });
});
