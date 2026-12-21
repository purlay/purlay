/**
 * What a List row reads of the items under it (D-448): how many there are and how many are done, its "2/5". A child's change
 * that moves neither leaves the row as drawn.
 */
import { describe, expect, test } from 'bun:test';
import { item } from '../testing/project-world';
import { sameUnder } from './tree-row';

describe('the items under a row', () => {
  const first = item(2);
  const finished = item(3, { state: 'done' });
  const last = item(4);
  const under = [first, finished, last];

  test('the same list is the same', () => {
    expect(sameUnder(under, under)).toBe(true);
  });

  test('a child retitled or given a date is the same to its parent', () => {
    expect(sameUnder(under, [first, { ...finished, title: 'Yeni başlık' }, last])).toBe(true);
    expect(sameUnder(under, [first, finished, { ...last, dueOn: '2026-12-31' }])).toBe(true);
  });

  test('a child done, opened again, added or taken away is not', () => {
    expect(sameUnder(under, [first, finished, { ...last, state: 'done' }])).toBe(false);
    expect(sameUnder(under, [first, { ...finished, state: 'open' }, last])).toBe(false);
    expect(sameUnder(under, [...under, item(5)])).toBe(false);
    expect(sameUnder(under, [finished, last])).toBe(false);
  });
});
