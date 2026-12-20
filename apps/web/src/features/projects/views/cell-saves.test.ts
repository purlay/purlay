/**
 * A List cell's save of one field (D-448, spec §7): nothing where the cell holds the value already; otherwise what the row shows
 * and sends, what its Undo puts back, and what its toasts say once taken and when it never reached the server.
 */
import { describe, expect, test } from 'bun:test';
import type { SnapshotItem } from '@purlay/types';
import { en } from '../../../i18n/catalogue/en';
import { tr } from '../../../i18n/catalogue/tr';
import { createTranslate } from '../../../i18n/translate';
import { ITEMS, must } from '../testing/project-world';
import { fieldSave } from './cell-saves';

const EN = createTranslate('en', en);
const TR = createTranslate('tr', tr);
const KEY = 'OM-12';

const ITEM: SnapshotItem = {
  ...must(ITEMS[0]),
  title: 'Raf montajı',
  estimateMinutes: 90,
  startsOn: '2026-12-18',
  dueOn: '2027-01-08',
  priority: 'low',
};

describe('a cell’s save of one field', () => {
  test('is nothing where the field holds that value already', () => {
    expect(fieldSave(EN, 'en', ITEM, { column: 'title', title: 'Raf montajı' })).toBeNull();
    expect(fieldSave(EN, 'en', ITEM, { column: 'estimate', minutes: 90 })).toBeNull();
    expect(fieldSave(EN, 'en', ITEM, { column: 'start', day: '2026-12-18' })).toBeNull();
    expect(fieldSave(EN, 'en', ITEM, { column: 'due', day: '2027-01-08' })).toBeNull();
    expect(fieldSave(EN, 'en', ITEM, { column: 'priority', priority: 'low' })).toBeNull();
  });

  test('a title: shown and sent, the old one put back by Undo, said with its words', () => {
    const save = must(fieldSave(EN, 'en', ITEM, { column: 'title', title: 'Raf söküm' }));
    expect(save.shown).toEqual({ title: 'Raf söküm' });
    expect(save.back).toEqual({ title: 'Raf montajı' });
    expect(save.said(KEY)).toBe('Title of OM-12 set to “Raf söküm”');
    expect(save.unsent(KEY)).toBe('Couldn’t save the title of OM-12. Check your connection.');
  });

  test('an estimate set or cleared', () => {
    const set = must(fieldSave(EN, 'en', ITEM, { column: 'estimate', minutes: 120 }));
    expect(set.shown).toEqual({ estimateMinutes: 120 });
    expect(set.back).toEqual({ estimateMinutes: 90 });
    expect(set.said(KEY)).toStartWith('Estimate of OM-12 set to ');
    const cleared = must(fieldSave(EN, 'en', ITEM, { column: 'estimate', minutes: null }));
    expect(cleared.said(KEY)).toBe('Estimate of OM-12 cleared');
    expect(cleared.unsent(KEY)).toBe('Couldn’t save the estimate of OM-12. Check your connection.');
  });

  test('a start set or cleared, its day in the person’s words', () => {
    const set = must(fieldSave(EN, 'en', ITEM, { column: 'start', day: '2026-12-21' }));
    expect(set.shown).toEqual({ startsOn: '2026-12-21' });
    expect(set.back).toEqual({ startsOn: '2026-12-18' });
    expect(set.said(KEY)).toBe('Start of OM-12 set to Dec 21');
    const cleared = must(fieldSave(EN, 'en', ITEM, { column: 'start', day: null }));
    expect(cleared.said(KEY)).toBe('Start of OM-12 cleared');
    expect(cleared.unsent(KEY)).toBe('Couldn’t save the start of OM-12. Check your connection.');
  });

  test('a due date set or cleared, in Turkish too', () => {
    const set = must(fieldSave(EN, 'en', ITEM, { column: 'due', day: '2027-01-15' }));
    expect(set.shown).toEqual({ dueOn: '2027-01-15' });
    expect(set.back).toEqual({ dueOn: '2027-01-08' });
    expect(set.said(KEY)).toBe('Due date of OM-12 set to Jan 15');
    const cleared = must(fieldSave(EN, 'en', ITEM, { column: 'due', day: null }));
    expect(cleared.said(KEY)).toBe('Due date of OM-12 cleared');
    expect(cleared.unsent(KEY)).toBe('Couldn’t save the due date of OM-12. Check your connection.');
    const turkish = must(fieldSave(TR, 'tr', ITEM, { column: 'due', day: '2027-01-15' }));
    expect(turkish.said(KEY)).toStartWith('OM-12 son tarihi ');
    expect(turkish.said(KEY)).toContain('15');
  });

  test('a priority, named', () => {
    const save = must(fieldSave(EN, 'en', ITEM, { column: 'priority', priority: 'urgent' }));
    expect(save.shown).toEqual({ priority: 'urgent' });
    expect(save.back).toEqual({ priority: 'low' });
    expect(save.said(KEY)).toBe('Priority of OM-12 set to Urgent');
    expect(save.unsent(KEY)).toBe('Couldn’t save the priority of OM-12. Check your connection.');
  });
});
