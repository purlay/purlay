import { describe, expect, test } from 'bun:test';
import type { ProjectField, TreeSort } from '@purlay/types';
import { en } from '../../../i18n/catalogue/en';
import { tr } from '../../../i18n/catalogue/tr';
import { createTranslate } from '../../../i18n/translate';
import { IDS } from '../../../testing/fixtures';
import { DONE, MEMBERS, PROJECT, TODO } from '../testing/project-world';
import { sortContextOf } from './sort-context';
import { headName, sortKeyWord, sortSentence, sortValue } from './sort-words';

const english = createTranslate('en', en);
const turkish = createTranslate('tr', tr);
const CHAIN: TreeSort = [
  { key: 'priority', dir: 'desc' },
  { key: 'due', dir: 'asc' },
];
const NONE: readonly ProjectField[] = [];
const BUDGET_ID = '00000000-0000-4000-8000-0000000000b1';
const FIELDS: readonly ProjectField[] = [
  {
    id: BUDGET_ID,
    name: 'Sözleşme bedeli',
    kind: 'number',
    number: { style: 'currency', currency: 'TRY', decimals: 2 },
  },
];

describe('what the sorts say (D-432)', () => {
  test('the Sort button names the chain, or Manual order', () => {
    expect(sortValue(english, [], NONE)).toBe('Manual order');
    expect(sortValue(english, CHAIN, NONE)).toBe('Priority, Due');
    expect(sortValue(turkish, CHAIN, NONE)).toBe('Öncelik, Son tarih');
  });

  test('a change of sort is said as one sentence, each key with its direction', () => {
    expect(sortSentence(english, [], NONE)).toBe('Manual order');
    expect(sortSentence(english, [{ key: 'due', dir: 'desc' }], NONE)).toBe(
      'Sorted by Due, descending',
    );
    expect(sortSentence(english, CHAIN, NONE)).toBe(
      'Sorted by Priority, descending, then Due, ascending',
    );
    expect(sortSentence(turkish, CHAIN, NONE)).toBe(
      'Sıralama: Öncelik, azalan, sonra Son tarih, artan',
    );
  });

  test('a project’s field is named by its own name; one since deleted as a field (D-457, F6)', () => {
    const byBudget: TreeSort = [
      { key: `f:${BUDGET_ID}`, dir: 'desc' },
      { key: 'due', dir: 'asc' },
    ];
    expect(sortValue(turkish, byBudget, FIELDS)).toBe('Sözleşme bedeli, Son tarih');
    expect(sortSentence(turkish, byBudget, FIELDS)).toBe(
      'Sıralama: Sözleşme bedeli, azalan, sonra Son tarih, artan',
    );
    expect(sortKeyWord(english, `f:${BUDGET_ID}`, NONE)).toBe('a field');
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
    const context = sortContextOf((a, b) => a.localeCompare(b), PROJECT.statuses, MEMBERS, FIELDS);
    expect(context.statusPlace?.(TODO)).toBe(0);
    expect(context.statusPlace?.(DONE)).toBe(PROJECT.statuses.length - 1);
    expect(context.statusPlace?.('gone')).toBeUndefined();
    expect(context.nameOf?.(IDS.me)).toBe('Dogancan');
    expect(context.nameOf?.('former')).toBeUndefined();
    expect(context.fields).toBe(FIELDS);
  });
});
