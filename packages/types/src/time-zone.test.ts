import { describe, expect, test } from 'bun:test';
import { canonicalTimeZone, dayInZone, instantInZone, zoneOfDays } from './time-zone';

describe('canonicalTimeZone', () => {
  test('spells a zone as the runtime does', () => {
    expect(canonicalTimeZone('europe/istanbul')).toBe('Europe/Istanbul');
    expect(canonicalTimeZone('UTC')).toBe('UTC');
  });

  test('refuses what is not a zone, and an offset typed as one', () => {
    for (const zone of ['Mars/Base', '+05', 'not a zone', ''])
      expect(canonicalTimeZone(zone)).toBeNull();
  });
});

describe('dayInZone', () => {
  test('puts one instant on the day it is in each zone, either side of midnight', () => {
    // 21:30 UTC on Sep 9 is 00:30 on Sep 10 in Istanbul (UTC+3) and still Sep 9 in New York (UTC-4).
    const instant = '2026-09-09T21:30:00.000Z';
    expect(dayInZone('Europe/Istanbul', instant)).toBe('2026-09-10');
    expect(dayInZone('America/New_York', instant)).toBe('2026-09-09');
    expect(dayInZone('UTC', new Date(instant))).toBe('2026-09-09');
    expect(dayInZone('Europe/Istanbul', '2026-09-09T20:59:59.999Z')).toBe('2026-09-09');
  });
});

describe('instantInZone', () => {
  const at = (zone: string, day: string, hour: number): string =>
    instantInZone(zone, day, hour).toISOString();

  test('is the hour on the wall there, east and west of UTC and at a half hour', () => {
    expect(at('UTC', '2026-09-09', 9)).toBe('2026-09-09T09:00:00.000Z');
    expect(at('Europe/Istanbul', '2026-09-09', 9)).toBe('2026-09-09T06:00:00.000Z');
    expect(at('Asia/Kolkata', '2026-09-09', 9)).toBe('2026-09-09T03:30:00.000Z');
    expect(at('Pacific/Kiritimati', '2026-09-09', 9)).toBe('2026-09-08T19:00:00.000Z');
    expect(at('Pacific/Pago_Pago', '2026-09-09', 9)).toBe('2026-09-09T20:00:00.000Z');
  });

  test('stays that hour on the days the clocks change, and on those beside them', () => {
    // New York goes from UTC-5 to UTC-4 at 02:00 on 14 March 2027, and back at 02:00 on 7 November.
    expect(at('America/New_York', '2027-03-13', 9)).toBe('2027-03-13T14:00:00.000Z');
    expect(at('America/New_York', '2027-03-14', 9)).toBe('2027-03-14T13:00:00.000Z');
    expect(at('America/New_York', '2027-03-15', 9)).toBe('2027-03-15T13:00:00.000Z');
    expect(at('America/New_York', '2027-11-06', 9)).toBe('2027-11-06T13:00:00.000Z');
    expect(at('America/New_York', '2027-11-07', 9)).toBe('2027-11-07T14:00:00.000Z');
    // Midnight of the day itself is before the change.
    expect(at('America/New_York', '2027-03-14', 0)).toBe('2027-03-14T05:00:00.000Z');
  });

  test('takes the first of an hour the day has twice, and goes past one it skips', () => {
    expect(at('America/New_York', '2027-11-07', 1)).toBe('2027-11-07T05:00:00.000Z');
    // 02:00 is not there: 03:00, as the clocks then say.
    expect(at('America/New_York', '2027-03-14', 2)).toBe('2027-03-14T07:00:00.000Z');
  });

  test('is a moment for the first and the last day a date may be', () => {
    expect(at('UTC', '0001-01-01', 9)).toBe('0001-01-01T09:00:00.000Z');
    expect(at('Pacific/Pago_Pago', '9999-12-31', 9)).toBe('9999-12-31T20:00:00.000Z');
  });
});

describe('zoneOfDays', () => {
  test('is the workspace’s setting', () => {
    expect(zoneOfDays('Europe/Istanbul')).toBe('Europe/Istanbul');
  });

  test('is UTC when the workspace has none, never anybody’s own zone (r5 O1)', () => {
    expect(zoneOfDays(null)).toBe('UTC');
    expect(zoneOfDays(undefined)).toBe('UTC');
  });

  test('passes over a zone this runtime does not know, to UTC', () => {
    expect(zoneOfDays('Mars/Base')).toBe('UTC');
  });
});
