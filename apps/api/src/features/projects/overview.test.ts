import { describe, expect, test } from 'bun:test';
import type { OverviewRow } from '@purlay/types';
import { orderOverview } from './overview';

let made = 0;
const aRow = (row: Partial<OverviewRow> & Pick<OverviewRow, 'name' | 'health'>): OverviewRow => ({
  projectId: `00000000-0000-4000-8000-${String((made += 1)).padStart(12, '0')}`,
  leadId: null,
  reason: null,
  stage: null,
  stageDueOn: null,
  dueOn: null,
  date: null,
  daysOver: null,
  openItems: 1,
  overdueItems: 0,
  totalItems: 1,
  doneItems: 0,
  containerItems: 0,
  finishedAt: null,
  ...row,
});

const namesOf = (rows: readonly OverviewRow[]): readonly string[] => rows.map((row) => row.name);

describe('the overview’s order', () => {
  test('groups Late, At risk, On track, Done, whatever order the projects came in', () => {
    const rows = [
      aRow({ name: 'Done', health: 'done' }),
      aRow({ name: 'On track', health: 'on_track' }),
      aRow({ name: 'At risk', health: 'at_risk' }),
      aRow({ name: 'Late', health: 'late', date: '2026-11-20', daysOver: 9 }),
    ];
    expect(namesOf(orderOverview(rows, 'en'))).toEqual(['Late', 'At risk', 'On track', 'Done']);
  });

  test('Late by most days over', () => {
    const rows = [
      aRow({ name: 'One day', health: 'late', date: '2026-11-28', daysOver: 1 }),
      aRow({ name: 'Eight days', health: 'late', date: '2026-11-21', daysOver: 8 }),
      aRow({ name: 'Four days', health: 'late', date: '2026-11-25', daysOver: 4 }),
    ];
    expect(namesOf(orderOverview(rows, 'en'))).toEqual(['Eight days', 'Four days', 'One day']);
  });

  test('At risk and On track by the soonest date, the undated last', () => {
    const rows = [
      aRow({ name: 'Undated risk', health: 'at_risk' }),
      aRow({ name: 'Risk in a week', health: 'at_risk', date: '2026-12-06', daysOver: -7 }),
      aRow({ name: 'Risk past', health: 'at_risk', date: '2026-11-20', daysOver: 9 }),
      aRow({ name: 'Undated track', health: 'on_track' }),
      aRow({ name: 'Track in March', health: 'on_track', date: '2027-03-01', daysOver: -92 }),
      aRow({ name: 'Track in December', health: 'on_track', date: '2026-12-13', daysOver: -14 }),
    ];
    expect(namesOf(orderOverview(rows, 'en'))).toEqual([
      'Risk past',
      'Risk in a week',
      'Undated risk',
      'Track in December',
      'Track in March',
      'Undated track',
    ]);
  });

  test('Done by name, in the order the reader’s language sorts names', () => {
    const names = ['izmir', 'Iğdır', 'çay', 'cuma', 'ışık', 'İş'];
    const rows = names.map((name) => aRow({ name, health: 'done' }));
    expect(namesOf(orderOverview(rows, 'tr'))).toEqual([
      'cuma',
      'çay',
      'Iğdır',
      'ışık',
      'İş',
      'izmir',
    ]);
    expect(namesOf(orderOverview(rows, 'en'))).toEqual([
      'çay',
      'cuma',
      'Iğdır',
      'İş',
      'izmir',
      'ışık',
    ]);
  });

  test('equals fall back to the name and then the id, so one set of projects has one order', () => {
    const twinA = aRow({ name: 'Twin', health: 'on_track', date: '2026-12-13' });
    const twinB = aRow({ name: 'Twin', health: 'on_track', date: '2026-12-13' });
    const alpha = aRow({ name: 'Alpha', health: 'on_track', date: '2026-12-13' });
    const lateTie = aRow({ name: 'Zed', health: 'late', date: '2026-11-21', daysOver: 8 });
    const lateFirst = aRow({ name: 'Ada', health: 'late', date: '2026-11-21', daysOver: 8 });
    const ordered = orderOverview([twinB, lateTie, twinA, alpha, lateFirst], 'en');
    expect(ordered).toEqual([lateFirst, lateTie, alpha, twinA, twinB]);
    expect(orderOverview([twinA, twinB, alpha, lateFirst, lateTie], 'en')).toEqual(ordered);
  });

  test('leaves the rows it was given as they were', () => {
    const rows = [aRow({ name: 'B', health: 'done' }), aRow({ name: 'A', health: 'done' })];
    orderOverview(rows, 'en');
    expect(namesOf(rows)).toEqual(['B', 'A']);
  });
});
