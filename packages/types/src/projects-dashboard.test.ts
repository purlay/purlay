import { describe, expect, test } from 'bun:test';
import { Value } from '@sinclair/typebox/value';
import {
  DASHBOARD_HISTORY_WEEKS,
  DashboardQuery,
  dashboardWindow,
  dayWithin,
  isTimeZone,
  statusKinds,
} from './projects-dashboard';

const status = (
  id: string,
  position: number,
  category: 'open' | 'done' = 'open',
  glyph: string = category === 'done' ? 'check' : 'half',
): { id: string; position: number; category: 'open' | 'done'; glyph: string } => ({
  id,
  position,
  category,
  glyph,
});

describe('statusKinds', () => {
  test('one open status is to do, whatever it is called', () => {
    const kinds = statusKinds([status('a', 0), status('z', 1, 'done')]);
    expect(kinds.get('a')).toBe('todo');
    expect(kinds.has('z')).toBe(false);
  });

  test('two open statuses are to do and in progress, by their place', () => {
    const kinds = statusKinds([status('b', 1), status('a', 0), status('z', 2, 'done')]);
    expect(kinds.get('a')).toBe('todo');
    expect(kinds.get('b')).toBe('doing');
  });

  test('of four open statuses the first is to do, the last in review and the two between in progress', () => {
    const kinds = statusKinds([
      status('a', 0),
      status('b', 1),
      status('c', 2),
      status('d', 3),
      status('z', 4, 'done'),
    ]);
    expect([...['a', 'b', 'c', 'd'].map((id) => kinds.get(id))]).toEqual([
      'todo',
      'doing',
      'doing',
      'review',
    ]);
  });

  test('every open status with the not-started look is to do, so a backlog before the to do column counts with it', () => {
    const kinds = statusKinds([
      status('backlog', 0, 'open', 'dashed'),
      status('todo', 1, 'open', 'dashed'),
      status('doing', 2),
      status('review', 3),
      status('done', 4, 'done'),
    ]);
    expect(['backlog', 'todo', 'doing', 'review'].map((id) => kinds.get(id))).toEqual([
      'todo',
      'todo',
      'doing',
      'review',
    ]);
  });

  test('a done status between open ones does not change their places', () => {
    const kinds = statusKinds([
      status('a', 0),
      status('z', 1, 'done'),
      status('b', 2),
      status('c', 3),
    ]);
    expect(kinds.get('c')).toBe('review');
  });
});

describe('isTimeZone', () => {
  test('takes a zone the runtime knows, and UTC', () => {
    for (const zone of ['Europe/Istanbul', 'Pacific/Honolulu', 'Pacific/Auckland', 'UTC'])
      expect(isTimeZone(zone)).toBe(true);
  });

  test('refuses what is not a zone', () => {
    for (const zone of [
      '',
      'Mars/Olympus',
      'Europe/Istanbul; drop table',
      '+03:00',
      'x'.repeat(80),
    ])
      expect(isTimeZone(zone)).toBe(false);
  });
});

describe('dashboardWindow', () => {
  test('history starts twelve weeks back, the week is seven days with today, the calendar runs to the sixth Sunday', () => {
    // 2026-12-01 is a Tuesday: its Monday is Nov 30, six weeks of it end on Sunday Jan 10. "Last 7 days" is Nov 25 to Dec 1,
    // seven calendar days with today (from Nov 24 it would be eight).
    expect(dashboardWindow('2026-12-01')).toEqual({
      from: '2026-09-08',
      since: '2026-11-25',
      dueTo: '2027-01-10',
    });
    expect(DASHBOARD_HISTORY_WEEKS).toBe(12);
  });

  test('on a Sunday the calendar still starts on its own Monday', () => {
    expect(dashboardWindow('2026-12-06').dueTo).toBe('2027-01-10');
  });
});

describe('dayWithin', () => {
  test('holds both ends of the window, across a month and a year', () => {
    expect(dayWithin('2026-12-25', '2026-12-25', '2027-01-03')).toBe(true);
    expect(dayWithin('2027-01-01', '2026-12-25', '2027-01-03')).toBe(true);
    expect(dayWithin('2027-01-03', '2026-12-25', '2027-01-03')).toBe(true);
  });

  test('leaves out the day before the window and the day after it', () => {
    expect(dayWithin('2026-12-24', '2026-12-25', '2027-01-03')).toBe(false);
    expect(dayWithin('2027-01-04', '2026-12-25', '2027-01-03')).toBe(false);
  });

  test('takes no day that is not a calendar day, even between the ends', () => {
    expect(dayWithin('2026-02-30', '2026-02-01', '2026-03-31')).toBe(false);
    expect(dayWithin('2026-2-15', '2026-02-01', '2026-03-31')).toBe(false);
  });
});

describe('DashboardQuery', () => {
  test('needs today and the zone, and nothing else', () => {
    expect(Value.Check(DashboardQuery, { today: '2026-12-01', zone: 'Europe/Istanbul' })).toBe(
      true,
    );
    expect(Value.Check(DashboardQuery, { today: '2026-12-01' })).toBe(false);
    expect(
      Value.Check(DashboardQuery, { today: '2026-12-01', zone: 'UTC', since: '2026-11-01' }),
    ).toBe(false);
  });
});
