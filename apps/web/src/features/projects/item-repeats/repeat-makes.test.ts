/** What an item that repeats makes each time, in words (D-521): of the item it is set on, and of the copy a repeat keeps. */
import { describe, expect, test } from 'bun:test';
import type { ItemTemplateNode } from '@purlay/types';
import { en } from '../../../i18n/catalogue/en';
import { tr } from '../../../i18n/catalogue/tr';
import { createTranslate } from '../../../i18n/translate';
import { ITEMS, TASK, id, must } from '../testing/project-world';
import { dueWords, makesOfCopy, makesOfItem, withWords } from './repeat-makes';

const T = { en: createTranslate('en', en), tr: createTranslate('tr', tr) };
const NOTHING = { items: [], labels: [], fields: [] };
const [ITEM] = ITEMS;
const node = (over: Partial<ItemTemplateNode> = {}): ItemTemplateNode => ({
  key: 'n1',
  title: 'Rapor',
  typeId: TASK,
  priority: 'none',
  body: '',
  bodyFormat: 'markdown',
  labelIds: [],
  fieldValues: {},
  ...over,
});

describe('when what is made is due', () => {
  const dueAfter = (startsOn: string | null, dueOn: string | null): number | null =>
    makesOfItem({ ...must(ITEM), startsOn, dueOn }, NOTHING, '2026-12-28').dueAfter;

  test('is counted from its start, or from the day it was made; one before that, or none, is none', () => {
    expect(dueAfter('2026-12-30', '2027-01-02')).toBe(3);
    expect(dueAfter(null, '2027-01-02')).toBe(5);
    expect(dueAfter(null, '2026-12-20')).toBeNull();
    expect(dueAfter('2026-12-30', null)).toBeNull();
  });

  test('is said as days, the same day, or none', () => {
    const makes = makesOfCopy({ v: 1, contains: false, items: [node({ dueOffsetDays: 1 })] });
    expect(dueWords(T.en, makes)).toBe('Due 1 day after it is made');
    expect(dueWords(T.tr, { ...makes, dueAfter: 0 })).toBe(tr['projects.itemRepeats.dueSameDay']);
    expect(dueWords(T.en, { ...makes, dueAfter: null })).toBe(en['projects.itemRepeats.noDue']);
  });
});

describe('what comes along', () => {
  test('is counted once each, over the item and those under it, and nothing is said of nothing', () => {
    const makes = makesOfCopy({
      v: 1,
      contains: false,
      items: [
        node({ labelIds: [id(1), id(2)], fieldValues: { [id(3)]: 'a' }, estimateMinutes: 90 }),
        node({ key: 'n2', parentKey: 'n1', labelIds: [id(2)], fieldValues: { [id(3)]: 'b' } }),
      ],
    });
    expect(makes).toMatchObject({ under: 1, labels: 2, fields: 1, estimateMinutes: 90 });
    const said = withWords(T.en, 'en', makes) ?? '';
    for (const part of ['1 sub-item', '2 labels', '1 field', '1h 30m'])
      expect(said).toContain(part);
    expect(
      withWords(T.en, 'en', makesOfCopy({ v: 1, contains: false, items: [node()] })),
    ).toBeNull();
  });
});
