import { describe, expect, test } from 'bun:test';
import { sameValue } from './same-value';

describe('one value of a field, as a change compares it (D-439)', () => {
  test('a plain value is the same only when it is equal', () => {
    expect(sameValue('İş', 'İş')).toBe(true);
    expect(sameValue('İş', 'iş')).toBe(false);
    expect(sameValue(null, null)).toBe(true);
    expect(sameValue(0, null)).toBe(false);
    expect(sameValue(90, 90)).toBe(true);
  });

  test('a list is the same when it holds the same values in the same order, not when it is the same list', () => {
    expect(sameValue([0, 2], [0, 2])).toBe(true);
    expect(sameValue([0, 2], [2, 0])).toBe(false);
    expect(sameValue([0, 2], [0])).toBe(false);
    expect(sameValue([0], 0)).toBe(false);
  });

  test('no list is an empty one: an item that wears no labels is sent without them', () => {
    expect(sameValue(undefined, [])).toBe(true);
    expect(sameValue([], undefined)).toBe(true);
    expect(sameValue(undefined, [0])).toBe(false);
    expect(sameValue(undefined, undefined)).toBe(true);
    expect(sameValue(undefined, null)).toBe(false);
  });
});
