/** How an item repeats, said in a sentence in both languages (D-521): each shape of rule, its short months, and the days that come. */
import { describe, expect, test } from 'bun:test';
import type { ItemRepeatRule } from '@purlay/types';
import { en } from '../../../i18n/catalogue/en';
import { tr } from '../../../i18n/catalogue/tr';
import { createTranslate } from '../../../i18n/translate';
import type { Locale } from '../../../i18n/types';
import {
  dayWords,
  namedDay,
  lineWords,
  refusalWords,
  rhythmWords,
  turnsWords,
} from './repeat-words';

const T = { en: createTranslate('en', en), tr: createTranslate('tr', tr) };
/** The rule in both languages, its first turn in the month of `from`. */
const said = (rule: ItemRepeatRule, from = '2026-12-07'): readonly [string, string] =>
  (['en', 'tr'] as const).map((locale: Locale) =>
    rhythmWords(T[locale], locale, rule, from),
  ) as unknown as readonly [string, string];

describe('how often an item repeats, in words', () => {
  test('every day, and every so many', () => {
    expect(said({ unit: 'day', every: 1 })).toEqual(['Every day', 'Her gün']);
    expect(said({ unit: 'day', every: 3 })).toEqual(['Every 3 days', '3 günde bir']);
  });

  test('the days of a week in their order, the working week and the whole of it by name', () => {
    expect(said({ unit: 'week', every: 1, weekdays: [1] })).toEqual([
      'Every Monday',
      'Her pazartesi',
    ]);
    expect(said({ unit: 'week', every: 1, weekdays: [5, 1, 3] })).toEqual([
      'Every Monday, Wednesday, and Friday',
      'Her pazartesi, çarşamba ve cuma',
    ]);
    expect(said({ unit: 'week', every: 1, weekdays: [1, 2, 3, 4, 5] })).toEqual([
      'Every weekday',
      'Hafta içi her gün',
    ]);
    expect(said({ unit: 'week', every: 1, weekdays: [1, 2, 3, 4, 5, 6, 7] })).toEqual([
      'Every day',
      'Her gün',
    ]);
  });

  test('every so many weeks', () => {
    expect(said({ unit: 'week', every: 2, weekdays: [2, 4] })).toEqual([
      'Every 2 weeks on Tuesday and Thursday',
      '2 haftada bir, salı ve perşembe',
    ]);
    expect(said({ unit: 'week', every: 2, weekdays: [1, 2, 3, 4, 5] })).toEqual([
      'Every 2 weeks on each weekday',
      '2 haftada bir, hafta içi her gün',
    ]);
    expect(said({ unit: 'week', every: 3, weekdays: [1, 2, 3, 4, 5, 6, 7] })).toEqual([
      'Every 3 weeks on each day of the week',
      '3 haftada bir, haftanın her günü',
    ]);
  });

  test('a day of the month, and its last day where a month is shorter', () => {
    expect(said({ unit: 'month', every: 1, day: 28 })).toEqual([
      'Every month on the 28th',
      'Her ayın 28’inde',
    ]);
    expect(said({ unit: 'month', every: 1, day: 31 })).toEqual([
      'Every month on the 31st, or on the last day of a shorter month',
      'Her ayın 31’inde, kısa aylarda son günü',
    ]);
    expect(said({ unit: 'month', every: 3, day: 1 })).toEqual([
      'Every 3 months on the 1st',
      '3 ayda bir, ayın 1’inde',
    ]);
    expect(said({ unit: 'month', every: 6, day: 30 })).toEqual([
      'Every 6 months on the 30th, or on the last day of a shorter month',
      '6 ayda bir, ayın 30’unda, kısa aylarda son günü',
    ]);
  });

  test('every ending of a day in both languages', () => {
    const days = Array.from({ length: 31 }, (_, at) =>
      said({ unit: 'month', every: 1, day: at + 1 }),
    );
    expect(
      days
        .map(([english]) => /the (\d+\w+)/.exec(english)?.[1])
        .filter((_, at) => at < 13 || at > 19),
    ).toEqual(
      '1st 2nd 3rd 4th 5th 6th 7th 8th 9th 10th 11th 12th 13th 21st 22nd 23rd 24th 25th 26th 27th 28th 29th 30th 31st'.split(
        ' ',
      ),
    );
    expect(days.map(([, turkish]) => /ayın (\d+’\p{L}+)/u.exec(turkish)?.[1])).toEqual(
      '1’inde 2’sinde 3’ünde 4’ünde 5’inde 6’sında 7’sinde 8’inde 9’unda 10’unda 11’inde 12’sinde 13’ünde 14’ünde 15’inde 16’sında 17’sinde 18’inde 19’unda 20’sinde 21’inde 22’sinde 23’ünde 24’ünde 25’inde 26’sında 27’sinde 28’inde 29’unda 30’unda 31’inde'.split(
        ' ',
      ),
    );
  });

  test('twelve months are a year, on a day the month has', () => {
    expect(said({ unit: 'month', every: 12, day: 15 }, '2027-03-15')).toEqual([
      'Every year on March\u00a015',
      'Her yıl 15\u00a0Mart',
    ]);
    expect(said({ unit: 'month', every: 12, day: 31 }, '2027-04-30')).toEqual([
      'Every year on April\u00a030',
      'Her yıl 30\u00a0Nisan',
    ]);
    for (const day of [29, 30, 31])
      expect(said({ unit: 'month', every: 12, day }, '2027-02-28')).toEqual([
        'Every year on February\u00a029, or on February\u00a028 outside a leap year',
        'Her yıl 29\u00a0Şubat, artık yıl değilse 28\u00a0Şubat',
      ]);
  });
});

describe('the days that come, in words', () => {
  const TODAY = '2026-12-30';

  test('today by its name, and a year only where the month alone leaves it open', () => {
    expect(dayWords(T.en, 'en', TODAY, TODAY)).toBe('today');
    expect(dayWords(T.tr, 'tr', TODAY, TODAY)).toBe('bugün');
    expect(dayWords(T.en, 'en', '2026-12-31', TODAY)).toBe('December\u00a031');
    expect(dayWords(T.tr, 'tr', '2027-01-04', TODAY)).toBe('4\u00a0Ocak');
    expect(dayWords(T.en, 'en', '2027-06-30', TODAY)).toBe('June\u00a030');
    expect(dayWords(T.en, 'en', '2027-07-01', TODAY)).toBe('July\u00a01,\u00a02027');
    expect(namedDay('tr', '2026-07-01', TODAY)).toBe('1\u00a0Temmuz');
    expect(namedDay('tr', '2026-06-30', TODAY)).toBe('30\u00a0Haziran\u00a02026');
  });

  test('a day that was missed is made as soon as it can be: today', () => {
    expect(dayWords(T.en, 'en', '2026-12-28', TODAY)).toBe('today');
  });

  test('one, or several in one sentence', () => {
    expect(turnsWords(T.en, 'en', ['2026-12-31'], TODAY)).toBe('Next: December\u00a031');
    expect(turnsWords(T.tr, 'tr', ['2027-01-04', '2027-01-11', '2027-01-18'], TODAY)).toBe(
      'Sıradakiler: 4\u00a0Ocak, 11\u00a0Ocak ve 18\u00a0Ocak',
    );
  });
});

describe('the line on the item', () => {
  const rule: ItemRepeatRule = { unit: 'week', every: 1, weekdays: [1] };
  const repeat = { rule, nextOn: '2027-01-04', pausedAt: null, occursOn: '2026-12-28' };
  const TODAY = '2026-12-30';

  test('says how often and when next', () => {
    expect(lineWords(T.en, 'en', repeat, TODAY)).toBe('Every Monday, next January\u00a04');
    expect(lineWords(T.tr, 'tr', repeat, TODAY)).toBe('Her pazartesi, sıradaki 4\u00a0Ocak');
  });

  test('says that it is paused, and that it has ended', () => {
    const paused = { ...repeat, nextOn: null, pausedAt: '2026-12-29T09:00:00.000Z' };
    expect(lineWords(T.en, 'en', paused, TODAY)).toBe('Every Monday, paused');
    expect(lineWords(T.tr, 'tr', { ...repeat, nextOn: null }, TODAY)).toBe('Her pazartesi, bitti');
  });

  test('names the month of a yearly one that has ended or is paused by the day the item was made for', () => {
    const yearly = {
      ...repeat,
      rule: { unit: 'month', every: 12, day: 5 },
      nextOn: null,
      occursOn: '2026-03-05',
    };
    expect(lineWords(T.en, 'en', yearly, TODAY)).toBe('Every year on March\u00a05, ended');
  });

  test('of a rhythm it does not know, only that it repeats', () => {
    const later = { ...repeat, rule: { unit: 'last-weekday' } };
    expect(lineWords(T.en, 'en', later, TODAY)).toBe('Repeats, next January\u00a04');
    expect(lineWords(T.tr, 'tr', later, TODAY)).toBe('Tekrarlanıyor, sıradaki 4\u00a0Ocak');
  });
});

describe('why it was not made', () => {
  test('each reason with what to do about it, and one it has no words for as any failure', () => {
    expect(refusalWords(T.en, 'PROJECT_ITEMS_LIMIT')).toContain('project is full');
    expect(refusalWords(T.en, 'WORK_ITEMS_LIMIT')).toContain('workspace is full');
    expect(refusalWords(T.en, 'WIP_LIMIT_REACHED')).toContain('raise its limit');
    expect(refusalWords(T.en, 'SOMETHING_LATER')).toBe(refusalWords(T.en, 'ERROR'));
    expect(refusalWords(T.en, 'constructor')).toBe(refusalWords(T.en, 'ERROR'));
  });
});
