import { describe, expect, test } from 'bun:test';
import { canonicalTimeZone, dayInZone, zoneOfDays } from './time-zone';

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
