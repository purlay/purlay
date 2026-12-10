/** The day picker's arithmetic: its quick choices, a day typed as people type one, a key's step and a range's ends. */
import { describe, expect, test } from 'bun:test';
import { dayAfterKey, quickDays, rangePart, readTypedDay } from './day-picker-model';

describe('the quick choices', () => {
  test('today, tomorrow and next week’s Monday (weeks run Monday to Sunday)', () => {
    // A Wednesday.
    expect(quickDays('2026-12-09')).toEqual({
      today: '2026-12-09',
      tomorrow: '2026-12-10',
      nextWeek: '2026-12-14',
    });
  });

  test('on a Sunday next week is the next day; on a Monday a week on; over a year’s end', () => {
    expect(quickDays('2026-12-13').nextWeek).toBe('2026-12-14');
    expect(quickDays('2026-12-14').nextWeek).toBe('2026-12-21');
    expect(quickDays('2026-12-31')).toEqual({
      today: '2026-12-31',
      tomorrow: '2027-01-01',
      nextWeek: '2027-01-04',
    });
  });
});

describe('a day typed', () => {
  const today = '2026-12-09';

  test('as the field writes it, or day first with dots, with or without the year', () => {
    expect(readTypedDay('2026-12-24', today)).toEqual({ day: '2026-12-24' });
    expect(readTypedDay(' 24.12.2026 ', today)).toEqual({ day: '2026-12-24' });
    expect(readTypedDay('5.1.2027', today)).toEqual({ day: '2027-01-05' });
    expect(readTypedDay('24.12', today)).toEqual({ day: '2026-12-24' });
  });

  test('without its year, the next such day: a day gone this year is next year’s', () => {
    expect(readTypedDay('5.1', today)).toEqual({ day: '2027-01-05' });
    expect(readTypedDay('9.12', today)).toEqual({ day: '2026-12-09' });
    expect(readTypedDay('8.12', today)).toEqual({ day: '2027-12-08' });
  });

  test('that is no day of the calendar is unreadable, never moved to a near one', () => {
    expect(readTypedDay('2026-02-30', today)).toBe('unreadable');
    expect(readTypedDay('29.2.2027', today)).toBe('unreadable');
    expect(readTypedDay('next friday', today)).toBe('unreadable');
    expect(readTypedDay('<script>', today)).toBe('unreadable');
  });

  test('a month by its name, either side of the day, in the person’s language or English, with or without the year', () => {
    expect(readTypedDay('Dec 24', today, 'en')).toEqual({ day: '2026-12-24' });
    expect(readTypedDay('24 december', today, 'en')).toEqual({ day: '2026-12-24' });
    expect(readTypedDay('January 5, 2028', today, 'en')).toEqual({ day: '2028-01-05' });
    expect(readTypedDay('Jan. 5', today, 'en')).toEqual({ day: '2027-01-05' });
    expect(readTypedDay('24 Aralık', today, 'tr')).toEqual({ day: '2026-12-24' });
    expect(readTypedDay('5 ŞUBAT 2027', today, 'tr')).toEqual({ day: '2027-02-05' });
    expect(readTypedDay('ağu 3', today, 'tr')).toEqual({ day: '2027-08-03' });
    // English names are read in Turkish too: a date pasted from an English mail.
    expect(readTypedDay('Dec 24', today, 'tr')).toEqual({ day: '2026-12-24' });
  });

  test('a Turkish month typed without Turkish letters, or in capitals, is read: Subat, EKIM, nisan, Agustos', () => {
    expect(readTypedDay('5 Subat', today, 'tr')).toEqual({ day: '2027-02-05' });
    expect(readTypedDay('EKIM 3', today, 'tr')).toEqual({ day: '2027-10-03' });
    expect(readTypedDay('NİSAN 1', today, 'tr')).toEqual({ day: '2027-04-01' });
    expect(readTypedDay('agustos 9', today, 'tr')).toEqual({ day: '2027-08-09' });
    expect(readTypedDay('24 ARALIK', today, 'tr')).toEqual({ day: '2026-12-24' });
  });

  test('a month name that is too short to be one month, or no month, is unreadable', () => {
    expect(readTypedDay('Ju 4', today, 'en')).toBe('unreadable');
    expect(readTypedDay('Decks 24', today, 'en')).toBe('unreadable');
    expect(readTypedDay('Feb 30', today, 'en')).toBe('unreadable');
  });

  test('a leap day is a day in a leap year; nothing typed is no day', () => {
    expect(readTypedDay('29.2.2028', today)).toEqual({ day: '2028-02-29' });
    expect(readTypedDay('   ', today)).toEqual({ day: null });
  });
});

describe('a key’s step through the month', () => {
  test('arrows move a day or a week, across a month’s and a year’s ends', () => {
    expect(dayAfterKey('ArrowRight', '2026-12-31', false)).toBe('2027-01-01');
    expect(dayAfterKey('ArrowLeft', '2027-01-01', false)).toBe('2026-12-31');
    expect(dayAfterKey('ArrowDown', '2026-12-28', false)).toBe('2027-01-04');
    expect(dayAfterKey('ArrowUp', '2026-12-03', false)).toBe('2026-11-26');
  });

  test('Page keys move a month (a year with Shift), held to a shorter month’s last day', () => {
    expect(dayAfterKey('PageDown', '2027-01-31', false)).toBe('2027-02-28');
    expect(dayAfterKey('PageUp', '2026-03-31', false)).toBe('2026-02-28');
    expect(dayAfterKey('PageDown', '2028-02-29', true)).toBe('2029-02-28');
  });

  test('Home and End go to the week’s Monday and Sunday', () => {
    // A Wednesday.
    expect(dayAfterKey('Home', '2026-12-09', false)).toBe('2026-12-07');
    expect(dayAfterKey('End', '2026-12-09', false)).toBe('2026-12-13');
    expect(dayAfterKey('Home', '2026-12-07', false)).toBe('2026-12-07');
    expect(dayAfterKey('End', '2026-12-13', false)).toBe('2026-12-13');
  });

  test('any other key moves nothing', () => {
    expect(dayAfterKey('a', '2026-12-09', false)).toBeNull();
  });
});

describe('a range’s parts', () => {
  test('its ends, the days between, and the days outside; one end alone is an end', () => {
    expect(rangePart('2026-12-03', '2026-12-03', '2026-12-10')).toBe('start');
    expect(rangePart('2026-12-10', '2026-12-03', '2026-12-10')).toBe('end');
    expect(rangePart('2026-12-05', '2026-12-03', '2026-12-10')).toBe('between');
    expect(rangePart('2026-12-11', '2026-12-03', '2026-12-10')).toBeNull();
    expect(rangePart('2026-12-03', '2026-12-03', null)).toBeNull();
    expect(rangePart('2026-12-03', '2026-12-03', '2026-12-03')).toBeNull();
  });
});
