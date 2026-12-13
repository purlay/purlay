import { describe, expect, test } from 'bun:test';
import { en } from '../../../i18n/catalogue/en';
import { tr } from '../../../i18n/catalogue/tr';
import { createTranslate } from '../../../i18n/translate';
import { entryOf } from './calendar-model';
import { calendarTitle, chipLabel, dayLabel, movedWords, weekdayShortOf } from './calendar-words';
import { dayNumber } from './timeline-model';
import { timelineWords, type TimelineWords } from './timeline-words';
import type { SnapshotItem } from '@purlay/types';

const words = (locale: 'en' | 'tr'): TimelineWords =>
  timelineWords(
    locale,
    createTranslate(locale, locale === 'en' ? en : tr),
    dayNumber('2026-12-12'),
  );
const item = { title: 'Taslak', number: 4, startsOn: null, dueOn: '2026-12-18' } as SnapshotItem;

describe('what the Calendar says', () => {
  test('names its range: the month in the language, or the week by its first day', () => {
    const day = dayNumber('2026-12-15');
    expect(calendarTitle(words('en'), 'month', day, dayNumber('2026-12-13'))).toBe('December 2026');
    expect(calendarTitle(words('tr'), 'month', day, dayNumber('2026-12-13'))).toBe('Aralık 2026');
    expect(calendarTitle(words('en'), 'week', day, dayNumber('2026-12-13'))).toBe(
      'Week of Sun, Dec 13, 2026',
    );
    expect(calendarTitle(words('tr'), 'week', day, dayNumber('2026-12-14'))).toContain('haftası');
  });

  test('names a day by its date, whether it is today and how many items touch it, in both languages', () => {
    const today = dayNumber('2026-12-12');
    expect(dayLabel(words('en'), today, today, 0)).toBe('Sat, Dec 12, 2026, today, no items');
    expect(dayLabel(words('en'), today + 1, today, 2)).toBe('Sun, Dec 13, 2026, 2 items');
    expect(dayLabel(words('tr'), today + 1, today, 1)).toContain('1 iş');
    expect(weekdayShortOf('tr')(today)).toBe('Cmt');
  });

  test('names a chip by its key, title, status and days, and how late it is', () => {
    const entry = entryOf(item, true);
    if (entry === null) throw new Error('not drawn');
    expect(chipLabel(words('en'), entry, 'WEB-4', 'To do', 0)).toBe(
      'WEB-4 Taslak, To do, due Dec 18',
    );
    expect(chipLabel(words('en'), entry, 'WEB-4', 'To do', 3)).toBe(
      'WEB-4 Taslak, To do, due Dec 18, 3 days late',
    );
  });

  test('says a move by the days the item has now, whichever it has', () => {
    const asDay = dayNumber;
    expect(
      movedWords(words('en'), 'WEB-4', { startsOn: '2026-12-09', dueOn: '2026-12-17' }, asDay),
    ).toBe('WEB-4 moved to Dec 9 – Dec 17.');
    expect(movedWords(words('en'), 'WEB-4', { startsOn: null, dueOn: '2026-12-17' }, asDay)).toBe(
      'WEB-4 now due Dec 17.',
    );
    expect(movedWords(words('en'), 'WEB-4', { startsOn: '2026-12-09', dueOn: null }, asDay)).toBe(
      'WEB-4 now starts Dec 9.',
    );
    expect(movedWords(words('en'), 'WEB-4', { startsOn: null, dueOn: null }, asDay)).toBe('WEB-4');
  });
});
