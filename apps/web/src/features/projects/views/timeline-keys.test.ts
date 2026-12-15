import { describe, expect, test } from 'bun:test';
import { daysAfterKey, resizedDays } from './timeline-keys';

const none = { shift: false, alt: false, mod: false };
const alt = { shift: false, alt: true, mod: false };
const mod = { shift: false, alt: false, mod: true };
const bar = { startsOn: '2026-12-10', dueOn: '2026-12-14' };

describe('daysAfterKey', () => {
  test('moves both days a day, keeping the length', () => {
    expect(daysAfterKey(bar, 'ArrowRight', none)).toEqual({
      startsOn: '2026-12-11',
      dueOn: '2026-12-15',
    });
    expect(daysAfterKey(bar, 'ArrowLeft', none)).toEqual({
      startsOn: '2026-12-09',
      dueOn: '2026-12-13',
    });
  });

  test('Shift moves a week, across a month', () => {
    expect(daysAfterKey(bar, 'ArrowRight', { ...none, shift: true })).toEqual({
      startsOn: '2026-12-17',
      dueOn: '2026-12-21',
    });
    expect(
      daysAfterKey({ startsOn: null, dueOn: '2026-12-30' }, 'ArrowRight', { ...none, shift: true }),
    ).toEqual({ startsOn: null, dueOn: '2027-01-06' });
  });

  test('Alt moves the due day alone, so the bar grows or shrinks, never past its start', () => {
    expect(daysAfterKey(bar, 'ArrowRight', alt)).toEqual({
      startsOn: '2026-12-10',
      dueOn: '2026-12-15',
    });
    expect(daysAfterKey(bar, 'ArrowLeft', { ...alt, shift: true })).toEqual({
      startsOn: '2026-12-10',
      dueOn: '2026-12-10',
    });
  });

  test('Ctrl or ⌘ moves the start alone, a week with Shift, never past the due day', () => {
    expect(daysAfterKey(bar, 'ArrowLeft', mod)).toEqual({
      startsOn: '2026-12-09',
      dueOn: '2026-12-14',
    });
    expect(daysAfterKey(bar, 'ArrowRight', { ...mod, shift: true })).toEqual({
      startsOn: '2026-12-14',
      dueOn: '2026-12-14',
    });
  });

  test('moves nothing for an item with no day, an end it has no day for, Ctrl or ⌘ with Alt, or another key', () => {
    expect(daysAfterKey({ startsOn: null, dueOn: null }, 'ArrowRight', none)).toBeNull();
    expect(daysAfterKey({ startsOn: '2026-12-10', dueOn: null }, 'ArrowRight', alt)).toBeNull();
    expect(daysAfterKey({ startsOn: null, dueOn: '2026-12-10' }, 'ArrowRight', mod)).toBeNull();
    expect(daysAfterKey(bar, 'ArrowRight', { ...mod, alt: true })).toBeNull();
    expect(daysAfterKey(bar, 'ArrowDown', none)).toBeNull();
  });
});

describe('resizedDays', () => {
  test('moves one end and keeps the other', () => {
    expect(resizedDays(bar, 'start', -3)).toEqual({ startsOn: '2026-12-07', dueOn: '2026-12-14' });
    expect(resizedDays(bar, 'end', 20)).toEqual({ startsOn: '2026-12-10', dueOn: '2027-01-03' });
  });

  test('stops an end on the other, so the bar keeps a day, and a stop where it was is no move', () => {
    expect(resizedDays(bar, 'start', 9)).toEqual({ startsOn: '2026-12-14', dueOn: '2026-12-14' });
    expect(resizedDays(bar, 'end', -9)).toEqual({ startsOn: '2026-12-10', dueOn: '2026-12-10' });
    const day = { startsOn: '2026-12-10', dueOn: '2026-12-10' };
    expect(resizedDays(day, 'start', 1)).toBeNull();
    expect(resizedDays(day, 'end', -1)).toBeNull();
    expect(resizedDays(bar, 'end', 0)).toBeNull();
  });

  test('an end with no day of its own is not moved; one whose other end has none moves freely', () => {
    expect(resizedDays({ startsOn: null, dueOn: '2026-12-14' }, 'start', -1)).toBeNull();
    expect(resizedDays({ startsOn: '2026-12-10', dueOn: null }, 'end', 1)).toBeNull();
    expect(resizedDays({ startsOn: '2026-12-10', dueOn: null }, 'start', 30)).toEqual({
      startsOn: '2027-01-09',
      dueOn: null,
    });
    expect(resizedDays({ startsOn: null, dueOn: '2026-12-14' }, 'end', -30)).toEqual({
      startsOn: null,
      dueOn: '2026-11-14',
    });
  });
});
