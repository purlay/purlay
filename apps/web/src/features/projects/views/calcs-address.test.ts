/**
 * The List's calculations under its fields (F8) in a view's state: written to the address as `calc=` and to a saved view as
 * `calcs`, by the same codec as every other part of the state (`view-state.ts`).
 */
import { describe, expect, test } from 'bun:test';
import type { SavedViewDefinition } from '@purlay/types';
import { calcsAddress, calcsIn, inKeyOrder } from './calcs-address';
import {
  PLAIN_STATE,
  addressOf,
  definitionOf,
  isModified,
  stateIn,
  stateOfDefinition,
} from './view-state';

const BUDGET = 'f:01890a5d-ac96-774b-bcce-b30200000001';
const NOTE = 'f:01890a5d-ac96-774b-bcce-b30200000007';

describe('the calculations in the address (F8)', () => {
  test('written in their keys’ order, so one choice is one address; none is no parameter', () => {
    expect(calcsAddress({ [NOTE]: 'filled', [BUDGET]: 'none' })).toBe(
      `${BUDGET}.none,${NOTE}.filled`,
    );
    expect(calcsAddress(undefined)).toBeNull();
    expect(calcsAddress({})).toBeNull();
  });

  test('read back as written; a pair this build cannot keep dropped, a field named twice its last', () => {
    const written = calcsAddress({ [NOTE]: 'filled', [BUDGET]: 'max' }) ?? '';
    expect(calcsIn(`?calc=${written}`)).toEqual({ calcs: { [BUDGET]: 'max', [NOTE]: 'filled' } });
    expect(
      calcsIn(
        `?calc=${NOTE}.median,status.sum,status.filled,title.filled,${BUDGET},.sum,${BUDGET}.sum,${BUDGET}.min`,
      ),
    ).toEqual({ calcs: { [BUDGET]: 'min', status: 'filled' } });
    expect(calcsIn('?calc=')).toEqual({});
    expect(calcsIn('?calc=nothing.here')).toEqual({});
    expect(calcsIn('')).toEqual({});
  });

  test('pairs in their keys’ order, whatever order they were made in', () => {
    expect(
      inKeyOrder([
        ['b', 1],
        ['a', 2],
        ['b', 3],
      ]).map(([key]) => key),
    ).toEqual(['a', 'b', 'b']);
  });
});

describe('the calculations in a List view’s state (F8)', () => {
  const calcs = { [BUDGET]: 'none', [NOTE]: 'empty' } as const;

  test('a change is a modified view whose address says it, and the address shows it again', () => {
    const changed = { ...PLAIN_STATE, calcs };
    expect(isModified(PLAIN_STATE, changed, 'list')).toBe(true);
    const address = addressOf(PLAIN_STATE, changed, 'list');
    expect(address.calc).toBe(`${BUDGET}.none,${NOTE}.empty`);
    expect(stateIn(`?calc=${address.calc ?? ''}`, PLAIN_STATE, 'list').calcs).toEqual(calcs);
    // Every calculation back to its default clears what the view holds.
    expect(addressOf(changed, PLAIN_STATE, 'list').calc).toBe('');
    expect(stateIn('?calc=', changed, 'list').calcs).toBeUndefined();
    // Another view type has no bottom row: it neither writes nor reads them.
    expect(isModified(PLAIN_STATE, changed)).toBe(false);
    expect(stateIn(`?calc=${address.calc ?? ''}`, PLAIN_STATE).calcs).toBeUndefined();
  });

  test('a saved List view keeps them and opens on them; one saved before them opens on the defaults', () => {
    const definition = definitionOf({ ...PLAIN_STATE, calcs }, 'list');
    expect(definition.calcs).toEqual(calcs);
    expect(stateOfDefinition(definition, 'list').calcs).toEqual(calcs);
    expect(definitionOf(PLAIN_STATE, 'list').calcs).toBeUndefined();
    const before: SavedViewDefinition = { v: 1, columns: { order: ['status'] } };
    expect(stateOfDefinition(before, 'list').calcs).toBeUndefined();
    // A Board view keeps none, and reads none.
    expect(definitionOf({ ...PLAIN_STATE, calcs }).calcs).toBeUndefined();
    expect(stateOfDefinition(definition).calcs).toBeUndefined();
  });
});
