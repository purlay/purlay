/**
 * The recorded week as the dashboard reads it (dashboard v1.7 §1.1, D-375): each line grouped by what it says, kept under the
 * Lead and Type filters, put on the reader's day, a late finish counted by the one rule, and a week that began before the log
 * said to be recorded in part.
 */
import { describe, expect, test } from 'bun:test';
import type { ProjectEvent, ProjectEventPage } from '@purlay/types';
import { changeCounts, changesOf, recordedFrom } from './changes';

const PROJECT = '0199155c-a001-7b7f-8c11-2a4d3f9e1b70';
const OTHER = '0199155c-a002-7b7f-8c11-2a4d3f9e1b70';
const LEAD = '0199155c-a003-7b7f-8c11-2a4d3f9e1b70';
const dayOf = (instant: string): string => instant.slice(0, 10);

const line = (n: number, given: Partial<ProjectEvent>): ProjectEvent => ({
  id: `0199155c-b${String(n).padStart(3, '0')}-7b7f-8c11-2a4d3f9e1b70`,
  projectId: PROJECT,
  occurredAt: '2026-12-01T09:00:00.000Z',
  kind: 'health_changed',
  fromHealth: 'on_track',
  toHealth: 'late',
  cause: 'project_overdue',
  subject: null,
  fromDate: null,
  toDate: null,
  actorId: null,
  ...given,
});

const page = (events: readonly ProjectEvent[]): ProjectEventPage => ({
  recordedSince: '2026-11-01T00:00:00.000Z',
  events: [...events],
  projects: [
    {
      id: PROJECT,
      name: 'Kurulum',
      key: 'KUR',
      leadId: LEAD,
      templateName: 'Product',
      archived: false,
    },
    { id: OTHER, name: 'Eski', key: 'ESK', leadId: null, templateName: null, archived: true },
  ],
  people: [],
  nextCursor: null,
});

const ALL = { lead: null, type: null } as const;

describe('the recorded week', () => {
  test('each line is told by what it says: worse, back on track, finished, a date moved; an archive is not a change of the week', () => {
    const changes = changesOf(
      page([
        line(6, { kind: 'archived', fromHealth: null, toHealth: null, cause: null }),
        line(5, {
          kind: 'due_moved',
          fromHealth: null,
          toHealth: null,
          cause: null,
          fromDate: '2026-12-14',
          toDate: '2026-11-30',
        }),
        line(4, {
          kind: 'finished',
          fromHealth: 'late',
          toHealth: 'done',
          cause: 'items_done',
          toDate: '2026-11-26',
        }),
        line(3, { fromHealth: 'late', toHealth: 'on_track', cause: 'stage_closed' }),
        line(2, { fromHealth: 'at_risk', toHealth: 'late' }),
        line(1, {
          kind: 'reopened',
          fromHealth: 'done',
          toHealth: 'at_risk',
          cause: 'item_reopened',
        }),
      ]),
      ALL,
      () => null,
      dayOf,
    );
    expect(changes.map((change) => change.group)).toEqual([
      'date',
      'fin',
      'better',
      'worse',
      'worse',
    ]);
    expect(changeCounts(changes)).toEqual({ worse: 2, better: 1, fin: 1, date: 1 });
  });

  test('a finish after its due date counts its days late on the reader’s day; one on time has none', () => {
    const [late, onTime] = changesOf(
      page([
        line(2, {
          kind: 'finished',
          toHealth: 'done',
          occurredAt: '2026-11-30T22:30:00.000Z',
          toDate: '2026-11-26',
        }),
        line(1, { kind: 'finished', toHealth: 'done', toDate: '2026-12-04' }),
      ]),
      ALL,
      () => null,
      // The reader is three hours ahead: 22:30 on Nov 30 is Dec 1 for them.
      (instant) => (instant.startsWith('2026-11-30T22') ? '2026-12-01' : instant.slice(0, 10)),
    );
    expect(late?.day).toBe('2026-12-01');
    expect(late?.lateDays).toBe(5);
    expect(onTime?.lateDays).toBeNull();
  });

  test('the Lead and Type filters keep a project’s lines, an archived one’s by what its line says of it', () => {
    const events = [line(2, { projectId: OTHER }), line(1, {})];
    const typeOf = (projectId: string): string | null => (projectId === PROJECT ? 'staged' : null);
    expect(changesOf(page(events), { lead: LEAD, type: null }, typeOf, dayOf)).toHaveLength(1);
    expect(changesOf(page(events), { lead: null, type: 'staged' }, typeOf, dayOf)).toHaveLength(1);
    expect(changesOf(page(events), { lead: null, type: 'Product' }, typeOf, dayOf)).toHaveLength(0);
    expect(
      changesOf(page(events), ALL, typeOf, dayOf).map((change) => change.project.archived),
    ).toEqual([true, false]);
  });

  test('a week that began before the log is recorded from the log’s first day; one inside it is whole', () => {
    expect(
      recordedFrom({ ...page([]), recordedSince: '2026-11-30T08:00:00.000Z' }, '2026-11-25', dayOf),
    ).toBe('2026-11-30');
    expect(recordedFrom(page([]), '2026-11-25', dayOf)).toBeNull();
  });
});
