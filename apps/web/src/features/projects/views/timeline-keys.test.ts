import { describe, expect, test } from 'bun:test';
import { daysAfterKey } from './timeline-keys';

const none = { shift: false, alt: false };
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
    expect(daysAfterKey(bar, 'ArrowRight', { shift: true, alt: false })).toEqual({
      startsOn: '2026-12-17',
      dueOn: '2026-12-21',
    });
    expect(
      daysAfterKey({ startsOn: null, dueOn: '2026-12-30' }, 'ArrowRight', {
        shift: true,
        alt: false,
      }),
    ).toEqual({ startsOn: null, dueOn: '2027-01-06' });
  });

  test('Alt moves the due day alone, so the bar grows or shrinks', () => {
    expect(daysAfterKey(bar, 'ArrowRight', { shift: false, alt: true })).toEqual({
      startsOn: '2026-12-10',
      dueOn: '2026-12-15',
    });
    expect(daysAfterKey(bar, 'ArrowLeft', { shift: true, alt: true })).toEqual({
      startsOn: '2026-12-10',
      dueOn: '2026-12-07',
    });
  });

  test('moves nothing for an item with no day, an Alt on one with no due day, or another key', () => {
    expect(daysAfterKey({ startsOn: null, dueOn: null }, 'ArrowRight', none)).toBeNull();
    expect(
      daysAfterKey({ startsOn: '2026-12-10', dueOn: null }, 'ArrowRight', {
        shift: false,
        alt: true,
      }),
    ).toBeNull();
    expect(daysAfterKey(bar, 'ArrowDown', none)).toBeNull();
  });
});
