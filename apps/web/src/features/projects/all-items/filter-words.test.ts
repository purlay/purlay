/**
 * What a filter chip says of the filter in force (#2386): a chip never hides that a condition it names, or one no chip names,
 * holds.
 */
import { describe, expect, test } from 'bun:test';
import { en } from '../../../i18n/catalogue/en';
import { createTranslate } from '../../../i18n/translate';
import type { FilterChoices, Saying } from '../views/filter-choices';
import { chipValue, otherConditions } from './filter-words';

const saying: Saying = { t: createTranslate('en', en), locale: 'en', today: '2026-12-01' };
const choices: FilterChoices = {
  statuses: [],
  types: [],
  labels: [],
  fields: [],
  orphans: false,
  people: [],
  projects: [
    { id: 'p1', name: 'Depo' },
    { id: 'p2', name: 'Şube' },
  ],
};

describe('a chip', () => {
  test('says all where nothing narrows its fact', () => {
    expect(chipValue({ hideFinished: true }, 'projects', choices, saying).kind).toBe('all');
  });

  test('names the first value and counts the rest', () => {
    const value = chipValue({ projects: ['p1', 'p2'] }, 'projects', choices, saying);
    expect(value).toEqual({ kind: 'named', words: 'Depo', more: 1 });
  });

  test('counts a project that is not in the list, an archived one', () => {
    expect(chipValue({ projects: ['gone'] }, 'projects', choices, saying)).toEqual({
      kind: 'named',
      words: 'Archived or removed project',
      more: 0,
    });
    expect(chipValue({ projects: ['p1', 'gone'] }, 'projects', choices, saying)).toMatchObject({
      words: 'Depo',
      more: 1,
    });
  });

  test('says its fact is held where only an “or” set holds it', () => {
    const filter = { any: [{ priorities: ['urgent' as const] }, { projects: ['p1'] }] };
    expect(chipValue(filter, 'priorities', choices, saying).kind).toBe('sets');
    expect(chipValue(filter, 'due', choices, saying).kind).toBe('all');
  });
});

describe('the further chip', () => {
  test('counts the conditions no chip names, the “or” sets among them', () => {
    expect(otherConditions({ priorities: ['high'] })).toBe(0);
    expect(otherConditions({ makers: ['u1'] })).toBe(1);
    expect(otherConditions({ any: [{ projects: ['p1'] }, { projects: ['p2'] }] })).toBe(2);
  });
});
