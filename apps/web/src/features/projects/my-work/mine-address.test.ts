import { describe, expect, test } from 'bun:test';
import { mineListsFor, mineSearch, readMineAddress } from './mine-address';

describe('My work’s address (D-532)', () => {
  test('names the assigned work, and each list with its open or done items', () => {
    expect(readMineAddress('', false)).toEqual({ list: 'assigned', state: 'open' });
    expect(readMineAddress('?list=made', false)).toEqual({ list: 'made', state: 'open' });
    expect(readMineAddress('?list=following&state=done', false)).toEqual({
      list: 'following',
      state: 'done',
    });
  });

  test('is the assigned work, open, for anything it does not know', () => {
    for (const search of ['?list=mine', '?list=', '?state=done', '?list=assigned&state=done'])
      expect(readMineAddress(search, false)).toEqual({ list: 'assigned', state: 'open' });
    expect(readMineAddress('?list=made&state=closed', false).state).toBe('open');
  });

  test('a guest makes no items: they have no list of them, by its tab or by a link', () => {
    expect(mineListsFor(true)).toEqual(['assigned', 'following']);
    expect(mineListsFor(false)).toEqual(['assigned', 'made', 'following']);
    expect(readMineAddress('?list=made', true)).toEqual({ list: 'assigned', state: 'open' });
    expect(readMineAddress('?list=following', true).list).toBe('following');
  });

  test('is written back without what is the default', () => {
    expect(mineSearch({ list: 'assigned', state: 'open' })).toBe('');
    expect(mineSearch({ list: 'made', state: 'open' })).toBe('list=made');
    expect(mineSearch({ list: 'following', state: 'done' })).toBe('list=following&state=done');
  });
});
