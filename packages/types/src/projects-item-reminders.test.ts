import { describe, expect, test } from 'bun:test';
import { Value } from '@sinclair/typebox/value';
import {
  ChangeItemReminderRequest,
  ITEM_REMINDER_DAYS_BEFORE_MAX,
  SetItemReminderRequest,
  momentBeforeDue,
} from './projects-item-reminders';

const ID = '0199155c-0025-7b7f-8c11-2a4d3f9e1b71';

describe('momentBeforeDue', () => {
  const moment = (zone: string, dueOn: string, daysBefore: number): string =>
    momentBeforeDue(zone, dueOn, daysBefore).toISOString();

  test('is nine in the morning of the zone, so many calendar days before the date', () => {
    expect(moment('Europe/Istanbul', '2027-01-08', 0)).toBe('2027-01-08T06:00:00.000Z');
    expect(moment('Europe/Istanbul', '2027-01-08', 2)).toBe('2027-01-06T06:00:00.000Z');
    // Over the end of a month, of a year, and 29 February.
    expect(moment('UTC', '2027-01-08', 30)).toBe('2026-12-09T09:00:00.000Z');
    expect(moment('UTC', '2028-03-01', 1)).toBe('2028-02-29T09:00:00.000Z');
  });

  test('counts days and never hours where the clocks change in between', () => {
    // The date is after New York's change of 14 March 2027, the reminder before it.
    expect(moment('America/New_York', '2027-03-15', 0)).toBe('2027-03-15T13:00:00.000Z');
    expect(moment('America/New_York', '2027-03-15', 2)).toBe('2027-03-13T14:00:00.000Z');
  });
});

describe('what a client asks', () => {
  const sets = (body: unknown): boolean => Value.Check(SetItemReminderRequest, body);

  test('days before the due date are whole, from the day itself to a month', () => {
    expect(ITEM_REMINDER_DAYS_BEFORE_MAX).toBe(30);
    for (const daysBefore of [0, 1, 30]) expect(sets({ id: ID, daysBefore })).toBe(true);
    for (const daysBefore of [-1, 31, 1.5, '2', null])
      expect({ daysBefore, taken: sets({ id: ID, daysBefore }) }).toEqual({
        daysBefore,
        taken: false,
      });
  });

  test('a moment is an instant with its offset, and nobody is named', () => {
    expect(sets({ id: ID, remindAt: '2027-01-08T09:00:00+03:00' })).toBe(true);
    for (const remindAt of ['2027-01-08', '2027-01-08T09:00:00', 'yarın', 0])
      expect({ remindAt, taken: sets({ id: ID, remindAt }) }).toEqual({ remindAt, taken: false });
    expect(sets({ id: ID, daysBefore: 1, userId: ID })).toBe(false);
    expect(sets({ daysBefore: 1 })).toBe(false);
    expect(Value.Check(ChangeItemReminderRequest, { daysBefore: 1, itemId: ID })).toBe(false);
  });
});
