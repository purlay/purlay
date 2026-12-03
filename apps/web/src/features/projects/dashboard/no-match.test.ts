import { describe, expect, test } from 'bun:test';
import type { OverviewRow } from '@purlay/types';
import { headCounts, joinRows, type DashboardFilters, type DashRow } from './model';
import { noMatchOf } from './no-match';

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
  openItems: 0,
  overdueItems: 0,
  totalItems: 1,
  doneItems: 0,
  containerItems: 0,
  finishedAt: null,
  ...given,
});

/** Zeynep leads two active projects (a Staged delivery late, a Simple list on track) and one done Software team. */
const ROWS: readonly OverviewRow[] = [
  row({ projectId: 'a', leadId: 'zeynep', health: 'late' }),
  row({ projectId: 'b', leadId: 'zeynep' }),
  row({ projectId: 'c', leadId: 'zeynep', health: 'done' }),
  row({ projectId: 'd', leadId: 'ali', health: 'at_risk' }),
  row({ projectId: 'e', leadId: 'ali' }),
  row({ projectId: 'f' }),
];
const TYPES: Readonly<Record<string, string>> = {
  a: 'staged-delivery',
  b: 'simple-list',
  c: 'software-team',
  d: 'software-team',
  e: 'software-team',
  f: 'simple-list',
};
const JOINED: readonly DashRow[] = joinRows(ROWS, {
  projects: ROWS.map((each) => ({
    projectId: each.projectId,
    templateName: null,
    templateId: TYPES[each.projectId] ?? null,
    finished: [],
    created: [],
    due: [],
    noDue: 0,
    status: { todo: 0, doing: 0, review: 0 },
    overdue: [],
    stages: [],
    next: null,
    lateForStage: { count: 0, first: null },
  })),
  people: [],
  today: '2026-12-01',
  zone: 'UTC',
  window: { from: '2026-09-08', since: '2026-11-24', dueTo: '2026-12-01' },
});
const shown = (filters: DashboardFilters): number => headCounts(JOINED, filters).shown;
const of = (given: Partial<DashboardFilters>): DashboardFilters => ({
  lead: null,
  type: null,
  health: null,
  ...given,
});

describe('a filter that keeps nothing', () => {
  test('filters that keep something call for no card, nor does no filter at all', () => {
    expect(noMatchOf(JOINED, of({}), shown)).toBeNull();
    expect(noMatchOf(JOINED, of({ lead: 'zeynep', type: 'simple-list' }), shown)).toBeNull();
    expect(noMatchOf(JOINED, of({ lead: 'zeynep', health: 'late' }), shown)).toBeNull();
  });

  test('Lead and Type keeping nothing: the whole body, the lead named with her active projects, both ways out counted', () => {
    expect(noMatchOf(JOINED, of({ lead: 'zeynep', type: 'software-team' }), shown)).toBeNull();
    expect(noMatchOf(JOINED, of({ lead: 'ali', type: 'simple-list' }), shown)).toEqual({
      place: 'whole',
      why: { kind: 'leadType', lead: 'ali', count: 2 },
      closest: [
        { filter: 'lead', count: 2 },
        { filter: 'type', count: 2 },
      ],
    });
  });

  test('the health alone emptying a lead’s projects: under the hero, and the sentence names that health', () => {
    expect(noMatchOf(JOINED, of({ lead: 'ali', health: 'late' }), shown)).toEqual({
      place: 'underHero',
      why: { kind: 'leadHealth', lead: 'ali', count: 2, health: 'late' },
      closest: [
        { filter: 'lead', count: 1 },
        { filter: 'health', count: 2 },
      ],
    });
  });

  test('a health alone that keeps nothing: under the hero, the plain sentence, no link that is only Clear filters', () => {
    const none = JOINED.filter(({ row: each }) => each.health !== 'late');
    expect(noMatchOf(none, of({ health: 'late' }), shown)).toEqual({
      place: 'underHero',
      why: { kind: 'every' },
      closest: [],
    });
  });

  test('Lead, Type and a health: the Type sentence is not said when the Type alone keeps something', () => {
    const found = noMatchOf(
      JOINED,
      of({ lead: 'zeynep', type: 'simple-list', health: 'late' }),
      shown,
    );
    expect(found?.place).toBe('underHero');
    expect(found?.why).toEqual({ kind: 'every' });
  });

  test('a lead of no project says so; done and no work yet are never the adjective of an active project', () => {
    expect(noMatchOf(JOINED, of({ lead: 'nobody', type: 'simple-list' }), shown)?.why).toEqual({
      kind: 'leadsNone',
      lead: 'nobody',
    });
    expect(noMatchOf(JOINED, of({ lead: 'ali', health: 'done' }), shown)?.why).toEqual({
      kind: 'every',
    });
    expect(noMatchOf(JOINED, of({ lead: 'ali', health: 'empty' }), shown)?.why).toEqual({
      kind: 'every',
    });
  });

  test('a lead whose projects are all done is not said to lead 0 active projects', () => {
    const done = JOINED.filter(({ row: each }) => each.projectId === 'c');
    expect(noMatchOf(done, of({ lead: 'zeynep', type: 'simple-list' }), shown)?.why).toEqual({
      kind: 'every',
    });
  });

  test('No lead is no person: the plain sentence', () => {
    expect(noMatchOf(JOINED, of({ lead: 'none', type: 'software-team' }), shown)?.why).toEqual({
      kind: 'every',
    });
  });

  test('a way out that shows nothing is not offered', () => {
    // The only Staged delivery is gone: without the Lead, the Type still keeps nothing.
    const rows = JOINED.filter(({ row: each }) => each.projectId !== 'a');
    const fewer = (filters: DashboardFilters): number => headCounts(rows, filters).shown;
    const found = noMatchOf(rows, of({ lead: 'ali', type: 'staged-delivery' }), fewer);
    expect(found?.closest).toEqual([{ filter: 'type', count: 2 }]);
  });
});
