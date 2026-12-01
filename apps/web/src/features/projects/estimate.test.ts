import { describe, expect, test } from 'bun:test';
import { ESTIMATE_MAX_MINUTES } from '@purlay/types';
import { estimateParts, readEstimate } from './estimate';

describe('an estimate as typed', () => {
  test('reads hours and minutes as the design writes them, in English and in Turkish', () => {
    expect(readEstimate('6h')).toBe(360);
    expect(readEstimate('1h 30m')).toBe(90);
    expect(readEstimate('45m')).toBe(45);
    expect(readEstimate('6 sa')).toBe(360);
    expect(readEstimate('1 sa 30 dk')).toBe(90);
    expect(readEstimate('45 dk')).toBe(45);
    expect(readEstimate('2 saat 15 dakika')).toBe(135);
    expect(readEstimate('3 hours 5 minutes')).toBe(185);
    expect(readEstimate('1H30M')).toBe(90);
  });

  test('a bare number is hours; a decimal comma or point, and h:mm, are read too', () => {
    expect(readEstimate('6')).toBe(360);
    expect(readEstimate('1,5')).toBe(90);
    expect(readEstimate('1.5h')).toBe(90);
    expect(readEstimate('1:30')).toBe(90);
    expect(readEstimate('0:05')).toBe(5);
    expect(readEstimate('1.33h 5m')).toBe(85);
  });

  test('nothing typed clears it, and so does zero: an estimate of nothing is no estimate, not "0 min"', () => {
    expect(readEstimate('')).toBeNull();
    expect(readEstimate('   ')).toBeNull();
    expect(readEstimate('0')).toBeNull();
    expect(readEstimate('0m')).toBeNull();
    expect(readEstimate('0 sa 0 dk')).toBeNull();
    expect(readEstimate('0:00')).toBeNull();
  });

  test('what cannot be read, or reads to a part of a minute, is unreadable', () => {
    for (const typed of ['abc', '6x', 'h', '1h h', '-2h', '1:75', '6 d', '0.3m', '1h 1h'])
      expect(readEstimate(typed)).toBe('unreadable');
  });

  test('more than 999 hours is too long; 999 hours is not', () => {
    expect(readEstimate('999h')).toBe(ESTIMATE_MAX_MINUTES);
    expect(readEstimate('999h 1m')).toBe('tooLong');
    expect(readEstimate('1000')).toBe('tooLong');
  });
});

describe('an estimate as written', () => {
  test('splits minutes into whole hours and the minutes left', () => {
    expect(estimateParts(360)).toEqual({ hours: 6, minutes: 0 });
    expect(estimateParts(90)).toEqual({ hours: 1, minutes: 30 });
    expect(estimateParts(45)).toEqual({ hours: 0, minutes: 45 });
  });
});
