import { describe, expect, test } from 'bun:test';
import { Value } from '@sinclair/typebox/value';
import './formats';
import {
  FIELD_CALCS,
  SavedCalcs,
  calcFitsKind,
  defaultCalcOf,
  type FieldCalc,
} from './projects-field-calcs';
import { FIELD_KINDS } from './projects-fields';
import { SavedViewDefinition } from './projects-views';

const FIELD = 'f:01890a5d-ac96-774b-bcce-b302099a8057';
const OTHER = 'f:01890a5d-ac96-774b-bcce-b302099a8058';

describe('a saved view’s calculations under its fields (F8)', () => {
  test('a definition keeps one a field, each a known word, and reads without them as before', () => {
    for (const calc of FIELD_CALCS)
      expect(Value.Check(SavedViewDefinition, { v: 1, calcs: { [FIELD]: calc } })).toBe(true);
    expect(
      Value.Check(SavedViewDefinition, { v: 1, calcs: { [FIELD]: 'sum', [OTHER]: 'none' } }),
    ).toBe(true);
    // A view saved before calculations, and one sorting by a chain beside them.
    expect(Value.Check(SavedViewDefinition, { v: 1 })).toBe(true);
    expect(
      Value.Check(SavedViewDefinition, {
        v: 1,
        sorts: [{ key: 'due', dir: 'asc' }],
        calcs: { [FIELD]: 'max' },
      }),
    ).toBe(true);
  });

  test('refuses a clause that says nothing, a key that names no field or column, and a word it does not know', () => {
    for (const wrong of [
      {},
      { title: 'filled' },
      { stickers: 'filled' },
      { 'f:status': 'sum' },
      { 'f:01890A5D-AC96-774B-BCCE-B302099A8057': 'sum' },
      { [FIELD]: 'median' },
      { [FIELD]: 'SUM' },
      { [FIELD]: null },
      { [FIELD]: ['sum'] },
    ]) {
      expect(Value.Check(SavedCalcs, wrong)).toBe(false);
      expect(Value.Check(SavedViewDefinition, { v: 1, calcs: wrong })).toBe(false);
    }
  });

  test('a number is summed, averaged, its least or greatest; every other kind counts; each may say nothing', () => {
    const fitting = (kind: (typeof FIELD_KINDS)[number]): FieldCalc[] =>
      FIELD_CALCS.filter((calc) => calcFitsKind(kind, calc));
    expect(fitting('number')).toEqual(['none', 'sum', 'average', 'min', 'max']);
    for (const kind of FIELD_KINDS.filter((each) => each !== 'number'))
      expect(fitting(kind)).toEqual(['none', 'filled', 'empty']);
  });

  test('a currency is summed where the view says nothing; every other field says nothing', () => {
    expect(
      defaultCalcOf({
        kind: 'number',
        number: { style: 'currency', currency: 'TRY', decimals: 2 },
      }),
    ).toBe('sum');
    expect(defaultCalcOf({ kind: 'number', number: { style: 'percent', decimals: 0 } })).toBe(
      'none',
    );
    expect(defaultCalcOf({ kind: 'number', number: { style: 'plain', decimals: 1 } })).toBe('none');
    expect(defaultCalcOf({ kind: 'select' })).toBe('none');
  });
});
