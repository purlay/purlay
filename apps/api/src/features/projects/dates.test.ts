import { describe, expect, test } from 'bun:test';
import { dayOf } from './dates';

/**
 * The driver reads a `DATE` as that day's midnight in the process's own zone (`new Date(year, monthIndex, day)`). Run this file
 * with `TZ=Pacific/Auckland`, `TZ=Pacific/Honolulu`, `TZ=Europe/Istanbul` and `TZ=UTC`: a day read in UTC is the day before
 * wherever the zone is ahead of UTC.
 */
const asTheDriverReadsIt = (year: number, month: number, day: number): Date =>
  new Date(year, month - 1, day);

describe('a calendar day read back from the database', () => {
  test('is the day that was written, in whatever zone the process runs', () => {
    expect(dayOf(asTheDriverReadsIt(2026, 1, 31))).toBe('2026-01-31');
    expect(dayOf(asTheDriverReadsIt(2026, 12, 1))).toBe('2026-12-01');
    expect(dayOf(asTheDriverReadsIt(2028, 2, 29))).toBe('2028-02-29');
  });

  test('none is none', () => {
    expect(dayOf(null)).toBeNull();
  });
});
