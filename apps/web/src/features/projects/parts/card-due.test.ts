import { describe, expect, test } from 'bun:test';
import { dueState } from './card-due';

const TODAY = '2026-12-11';

describe('a card’s due day (Board design v1, card anatomy)', () => {
  test('an open item past its day is late, by the days it is late', () => {
    expect(dueState('2026-12-08', TODAY, true)).toEqual({ kind: 'late', days: 3 });
    expect(dueState('2026-12-10', TODAY, true)).toEqual({ kind: 'late', days: 1 });
  });

  test('due today is today; within three days is soon; later is only a day', () => {
    expect(dueState(TODAY, TODAY, true)).toEqual({ kind: 'today' });
    expect(dueState('2026-12-12', TODAY, true)).toEqual({ kind: 'soon' });
    expect(dueState('2026-12-14', TODAY, true)).toEqual({ kind: 'soon' });
    expect(dueState('2026-12-15', TODAY, true)).toEqual({ kind: 'later' });
  });

  test('a finished item’s day is only a day, past or not', () => {
    expect(dueState('2026-12-01', TODAY, false)).toEqual({ kind: 'later' });
    expect(dueState(TODAY, TODAY, false)).toEqual({ kind: 'later' });
  });

  test('across a month and a year, days are calendar days', () => {
    expect(dueState('2026-11-30', '2026-12-01', true)).toEqual({ kind: 'late', days: 1 });
    expect(dueState('2027-01-02', '2026-12-31', true)).toEqual({ kind: 'soon' });
  });
});
