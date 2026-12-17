import { describe, expect, test } from 'bun:test';
import type { TreeSort } from '@purlay/types';
import { en } from '../../../i18n/catalogue/en';
import { tr } from '../../../i18n/catalogue/tr';
import { createTranslate } from '../../../i18n/translate';
import { IDS } from '../../../testing/fixtures';
import { DONE, MEMBERS, PROJECT, TODO } from '../testing/project-world';
import { sortContextOf } from './sort-context';
import { headName, sortSentence, sortValue } from './sort-words';

const english = createTranslate('en', en);
const turkish = createTranslate('tr', tr);
const CHAIN: TreeSort = [
  { key: 'priority', dir: 'desc' },
  { key: 'due', dir: 'asc' },
];

describe('what the sorts say (D-432)', () => {
  test('the Sort button names the chain, or Manual order', () => {
    expect(sortValue(english, [])).toBe('Manual order');
    expect(sortValue(english, CHAIN)).toBe('Priority, Due');
    expect(sortValue(turkish, CHAIN)).toBe('Öncelik, Son tarih');
  });

  test('a change of sort is said as one sentence, each key with its direction', () => {
    expect(sortSentence(english, [])).toBe('Manual order');
    expect(sortSentence(english, [{ key: 'due', dir: 'desc' }])).toBe('Sorted by Due, descending');
    expect(sortSentence(english, CHAIN)).toBe(
      'Sorted by Priority, descending, then Due, ascending',
    );
    expect(sortSentence(turkish, CHAIN)).toBe('Sıralama: Öncelik, azalan, sonra Son tarih, artan');
  });

  test('a head says its place and direction only in a chain of two or more, and only when it is in it', () => {
    expect(headName(english, 'Due', [{ key: 'due', dir: 'asc' }], 'due')).toBe('Due');
    expect(headName(english, 'Due', CHAIN, 'due')).toBe('Due, sorted 2nd, ascending');
    expect(headName(english, 'Priority', CHAIN, 'priority')).toBe(
      'Priority, sorted 1st, descending',
    );
    expect(headName(english, 'Item', CHAIN, 'title')).toBe('Item');
    expect(headName(english, 'Last edited by', CHAIN, undefined)).toBe('Last edited by');
    expect(headName(english, 'Item', [...CHAIN, { key: 'title', dir: 'desc' }], 'title')).toBe(
      'Item, sorted 3rd, descending',
    );
    expect(headName(turkish, 'Son tarih', CHAIN, 'due')).toBe('Son tarih, 2. sıralama, artan');
  });
});

describe('what the sorts read beyond the items', () => {
  test('a status’s place is its place in the project’s order; a person’s name is the workspace’s; others are unknown', () => {
    const context = sortContextOf((a, b) => a.localeCompare(b), PROJECT.statuses, MEMBERS);
    expect(context.statusPlace?.(TODO)).toBe(0);
    expect(context.statusPlace?.(DONE)).toBe(PROJECT.statuses.length - 1);
    expect(context.statusPlace?.('gone')).toBeUndefined();
    expect(context.nameOf?.(IDS.me)).toBe('Dogancan');
    expect(context.nameOf?.('former')).toBeUndefined();
  });
});
