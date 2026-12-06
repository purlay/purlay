/**
 * The Table's order (spec v1.7 §3): five columns sort, each reversed on a second press; the default is health, worst first,
 * grouped, and writes nothing to the address. Ties keep the health order, then the server's.
 */
import { describe, expect, test } from 'bun:test';
import type { OverviewRow } from '@purlay/types';
import {
  DEFAULT_SORT,
  isGrouped,
  leadKept,
  listedIn,
  nextSort,
  NO_LEAD,
  sortIn,
  sortRows,
  withSort,
  type TableSort,
} from './overview-filter';

const row = (given: Partial<OverviewRow> & { readonly projectId: string }): OverviewRow => ({
  name: given.projectId,
  leadId: null,
  health: 'on_track',
  reason: null,
  stage: null,
  stageDueOn: null,
  dueOn: null,
  date: null,
  daysOver: null,
  openItems: 1,
  overdueItems: 0,
  totalItems: 2,
  doneItems: 1,
  containerItems: 0,
  finishedAt: null,
  ...given,
});

const PEOPLE: Readonly<Record<string, string>> = {
  u1: 'Zeynep Arslan',
  u2: 'Çağla Demir',
  u3: 'Can Öztürk',
};
const nameOf = (leadId: string): string => PEOPLE[leadId] ?? '';

// In the server's order: late, at risk, on track, no work yet, done.
const ROWS: readonly OverviewRow[] = [
  row({
    projectId: 'late',
    name: 'Ofis taşıma',
    health: 'late',
    leadId: 'u1',
    dueOn: '2026-11-29',
    overdueItems: 2,
    openItems: 3,
  }),
  row({
    projectId: 'risk',
    name: 'İzmir şubesi',
    health: 'at_risk',
    leadId: null,
    dueOn: '2026-12-20',
    overdueItems: 1,
    openItems: 9,
  }),
  row({
    projectId: 'on',
    name: 'Çağrı merkezi',
    health: 'on_track',
    leadId: 'u2',
    dueOn: null,
    overdueItems: 0,
    openItems: 4,
  }),
  row({
    projectId: 'empty',
    name: 'Boş proje',
    health: 'on_track',
    reason: null,
    totalItems: 0,
    doneItems: 0,
    openItems: 0,
    leadId: 'u3',
    dueOn: '2026-12-10',
  }),
  row({
    projectId: 'done',
    name: 'Annual report',
    health: 'done',
    leadId: null,
    dueOn: '2026-11-01',
    openItems: 0,
  }),
];
const ids = (rows: readonly OverviewRow[]): readonly string[] => rows.map((each) => each.projectId);
const sorted = (sort: TableSort): readonly string[] => ids(sortRows(ROWS, sort, nameOf));

describe('the order of the Table', () => {
  test('by default it is the server’s, health worst first, and grouped', () => {
    expect(sorted(DEFAULT_SORT)).toEqual(['late', 'risk', 'on', 'empty', 'done']);
    expect(isGrouped(DEFAULT_SORT)).toBe(true);
    expect(isGrouped({ key: 'health', dir: 'desc' })).toBe(false);
    expect(isGrouped({ key: 'due', dir: 'asc' })).toBe(false);
  });

  test('health reversed is best first, flat', () => {
    expect(sorted({ key: 'health', dir: 'desc' })).toEqual(['done', 'empty', 'on', 'risk', 'late']);
  });

  test('project names follow the Turkish alphabet: Ç after C, İ after I, Ö after O', () => {
    expect(sorted({ key: 'project', dir: 'asc' })).toEqual(['done', 'empty', 'on', 'risk', 'late']);
    expect(sorted({ key: 'project', dir: 'desc' })).toEqual([
      'late',
      'risk',
      'on',
      'empty',
      'done',
    ]);
  });

  test('due date soonest first, no date last; reversed, exactly', () => {
    expect(sorted({ key: 'due', dir: 'asc' })).toEqual(['done', 'late', 'empty', 'risk', 'on']);
    expect(sorted({ key: 'due', dir: 'desc' })).toEqual(['on', 'risk', 'empty', 'late', 'done']);
  });

  test('lead A to Z by name, No lead last, ties by health', () => {
    expect(sorted({ key: 'lead', dir: 'asc' })).toEqual(['empty', 'on', 'late', 'risk', 'done']);
    expect(sorted({ key: 'lead', dir: 'desc' })).toEqual(['risk', 'done', 'late', 'on', 'empty']);
  });

  test('open items, most overdue first, then most open', () => {
    expect(sorted({ key: 'open', dir: 'asc' })).toEqual(['late', 'risk', 'on', 'empty', 'done']);
    expect(sorted({ key: 'open', dir: 'desc' })).toEqual(['empty', 'done', 'on', 'risk', 'late']);
  });
});

describe('the sort in the address', () => {
  test('the default writes nothing; any other is sort and dir', () => {
    const params = new URLSearchParams('view=table&sort=due&dir=desc');
    withSort(params, DEFAULT_SORT);
    expect(params.toString()).toBe('view=table');
    withSort(params, { key: 'due', dir: 'asc' });
    expect(params.toString()).toBe('view=table&sort=due&dir=asc');
  });

  test('it is read back, and anything unknown is the default', () => {
    expect(sortIn('?sort=lead&dir=desc')).toEqual({ key: 'lead', dir: 'desc' });
    expect(sortIn('?sort=open')).toEqual({ key: 'open', dir: 'asc' });
    expect(sortIn('?sort=nonsense&dir=up')).toEqual(DEFAULT_SORT);
    expect(sortIn('')).toEqual(DEFAULT_SORT);
  });

  test('a header pressed sorts by it; pressed again reverses; health back to worst first is grouped again', () => {
    expect(nextSort(DEFAULT_SORT, 'due')).toEqual({ key: 'due', dir: 'asc' });
    expect(nextSort({ key: 'due', dir: 'asc' }, 'due')).toEqual({ key: 'due', dir: 'desc' });
    expect(nextSort({ key: 'due', dir: 'desc' }, 'due')).toEqual({ key: 'due', dir: 'asc' });
    expect(nextSort(DEFAULT_SORT, 'health')).toEqual({ key: 'health', dir: 'desc' });
    expect(nextSort({ key: 'health', dir: 'desc' }, 'health')).toEqual(DEFAULT_SORT);
    expect(nextSort({ key: 'due', dir: 'desc' }, 'project')).toEqual({
      key: 'project',
      dir: 'asc',
    });
  });
});

describe('No lead', () => {
  test('the Lead filter keeps the projects led by that person, or with none', () => {
    expect(ids(ROWS.filter((each) => leadKept(each, NO_LEAD)))).toEqual(['risk', 'done']);
    expect(ids(ROWS.filter((each) => leadKept(each, 'u1')))).toEqual(['late']);
    expect(ROWS.every((each) => leadKept(each, null))).toBe(true);
  });
});

describe('what the Table lists', () => {
  test('a health tab and With overdue items narrow it, the order stays', () => {
    expect(ids(listedIn(ROWS, '?overdue=1'))).toEqual(['late', 'risk']);
    expect(ids(listedIn(ROWS, '?health=empty'))).toEqual(['empty']);
  });
});
