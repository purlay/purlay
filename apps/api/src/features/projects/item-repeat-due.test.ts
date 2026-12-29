/** When a repeat's day begins and when one that was refused is tried again (D-521). The rows and the zones of real workspaces: `http/item-repeat-worker.integration.test.ts`. */
import { describe, expect, test } from 'bun:test';
import { dayInZone } from '@purlay/types';
import { dayBeginsAt, mayBeTried } from './item-repeat-due';

describe('the moment a day begins in a zone', () => {
  test.each([
    ['UTC', '2026-09-10', '2026-09-10T00:00:00.000Z'],
    ['Europe/Istanbul', '2026-09-10', '2026-09-09T21:00:00.000Z'],
    ['Asia/Kathmandu', '2026-09-10', '2026-09-09T18:15:00.000Z'],
    ['Pacific/Kiritimati', '2026-09-10', '2026-09-09T10:00:00.000Z'],
    ['Pacific/Pago_Pago', '2026-09-10', '2026-09-10T11:00:00.000Z'],
    // The clocks change on the day itself, an hour or two into it, and so on the day after it begins an hour off.
    ['America/New_York', '2026-11-01', '2026-11-01T04:00:00.000Z'],
    ['America/New_York', '2026-11-02', '2026-11-02T05:00:00.000Z'],
    ['America/New_York', '2027-03-14', '2027-03-14T05:00:00.000Z'],
    ['America/New_York', '2027-03-15', '2027-03-15T04:00:00.000Z'],
    // A day with no midnight: its first moment is one o'clock.
    ['Asia/Beirut', '2027-03-28', '2027-03-27T22:00:00.000Z'],
  ])('%s, %s: %s', (zone, day, moment) => {
    const begins = dayBeginsAt(zone, day);
    expect(new Date(begins).toISOString()).toBe(moment);
    expect(dayInZone(zone, begins)).toBe(day);
    expect(dayInZone(zone, begins - 1) < day).toBe(true);
  });
});

describe('the wait after a refusal', () => {
  const ZONE = 'Europe/Istanbul';
  const due = new Date('2026-09-10T00:00:00.000Z');
  const begins = Date.parse('2026-09-09T21:00:00.000Z');
  const at = (minutes: number): Date => new Date(begins + minutes * 60_000);

  test('one never refused is tried, and so is one whose end took its next day', () => {
    expect(mayBeTried({ next_on: due, refused_at: null }, ZONE, at(0))).toBe(true);
    expect(mayBeTried({ next_on: null, refused_at: at(0) }, ZONE, at(1))).toBe(true);
  });

  test.each([
    [0, 5],
    [1, 6],
    [6, 12],
    [12, 24],
    [40, 80],
    [60, 120],
    [600, 660],
    [6_000, 6_060],
  ])('refused %i minutes into its day, it is tried from the %ith on', (refused, again) => {
    const row = { next_on: due, refused_at: at(refused) };
    expect(mayBeTried(row, ZONE, at(refused))).toBe(false);
    expect(mayBeTried(row, ZONE, new Date(at(again).getTime() - 1))).toBe(false);
    expect(mayBeTried(row, ZONE, at(again))).toBe(true);
  });

  test('a refusal of a moment to come was written before the clock was set back: nothing waits for it', () => {
    expect(mayBeTried({ next_on: due, refused_at: at(600) }, ZONE, at(5))).toBe(true);
  });
});
