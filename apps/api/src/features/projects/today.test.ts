import { describe, expect, test } from 'bun:test';
import { AppError } from '../../platform/errors';
import { parseToday } from './today';

/** An hour before midnight in UTC: Istanbul and Auckland are already on the 30th, Honolulu still on the 29th. */
const LATE_ON_THE_29TH = new Date('2026-11-29T23:00:00Z');

const refusal = (raw: unknown, now: Date): AppError => {
  try {
    parseToday(raw, now);
  } catch (error) {
    if (error instanceof AppError) return error;
    throw error;
  }
  throw new Error(`${String(raw)} was taken`);
};

describe('the viewer’s today', () => {
  test('is taken as far as a day either side of the server’s date in UTC', () => {
    expect(parseToday('2026-11-29', LATE_ON_THE_29TH)).toBe('2026-11-29');
    expect(parseToday('2026-11-30', LATE_ON_THE_29TH)).toBe('2026-11-30');
    expect(parseToday('2026-11-28', LATE_ON_THE_29TH)).toBe('2026-11-28');
  });

  test('two days off is refused on the field, either way', () => {
    for (const raw of ['2026-12-01', '2026-11-27']) {
      const error = refusal(raw, LATE_ON_THE_29TH);
      expect(error.body).toEqual({
        code: 'VALIDATION_FAILED',
        message: expect.any(String) as string,
        details: { fields: { today: expect.any(String) as string } },
      });
    }
  });

  test('a day that does not exist, a word, a time or nothing is refused on the field', () => {
    for (const raw of [
      '2026-02-30',
      'yesterday',
      '2026-11-29T00:00:00Z',
      '',
      undefined,
      20261129,
    ]) {
      const error = refusal(raw, LATE_ON_THE_29TH);
      expect(error.body).toEqual({
        code: 'VALIDATION_FAILED',
        message: expect.any(String) as string,
        details: { fields: { today: expect.any(String) as string } },
      });
    }
  });

  test('a day either side of a year’s end is still a day', () => {
    const newYearsEve = new Date('2026-12-31T22:30:00Z');
    expect(parseToday('2027-01-01', newYearsEve)).toBe('2027-01-01');
    expect(refusal('2027-01-02', newYearsEve).body.code).toBe('VALIDATION_FAILED');
  });
});
