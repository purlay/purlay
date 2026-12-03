/**
 * The recorded week as the dashboard reads it (dashboard v1.7 §1.1, D-375): the server's lines (`project-events`), each told by
 * what it says — got worse, back on track, finished, a date moved — under the Lead and Type filters, on the reader's day. Every
 * line stays its own row, newest first: a project that was at risk on Thursday and back on track on Monday shows both.
 */
import type {
  ProjectEvent,
  ProjectEventHealth,
  ProjectEventPage,
  ProjectEventProject,
} from '@purlay/types';
import { daysFrom, type DayOfInstant } from '../health-words';
import {
  groupOf as healthGroupOf,
  type DashboardFilters,
  type DashRow,
  type Delivered,
  type HealthFilter,
} from './model';

/** What a line says, as the card counts and the sheet's chips filter it. */
export type ChangeGroup = 'worse' | 'better' | 'fin' | 'date';
export const CHANGE_GROUPS: readonly ChangeGroup[] = ['worse', 'better', 'fin', 'date'];

export interface Change {
  readonly event: ProjectEvent;
  readonly project: ProjectEventProject;
  readonly group: ChangeGroup;
  /** The reader's day it happened on. */
  readonly day: string;
  /** For a finish after its due date, the days after it, counted on the reader's day; else `null`. */
  readonly lateDays: number | null;
}

const TROUBLED: ReadonlySet<ProjectEventHealth> = new Set(['late', 'at_risk']);

/** The group of a line, or none for a line the week does not tell (an archive, a restore, a move between calm healths). */
const groupOf = (event: ProjectEvent): ChangeGroup | null => {
  switch (event.kind) {
    case 'finished':
      return 'fin';
    case 'due_moved':
    case 'stage_due_moved':
      return 'date';
    case 'reopened':
      return 'worse';
    case 'health_changed':
      if (event.toHealth !== null && TROUBLED.has(event.toHealth)) return 'worse';
      return event.fromHealth !== null && TROUBLED.has(event.fromHealth) ? 'better' : null;
    case 'archived':
    case 'restored':
      return null;
  }
};

/**
 * The week's changes under the Lead and Type filters, newest first. `typeOf` is the Type filter's value of a project the
 * dashboard knows (`typeOf` of its counts); an archived one it does not know is matched by the template name its line names.
 */
export const changesOf = (
  page: ProjectEventPage,
  filters: Pick<DashboardFilters, 'lead' | 'type'>,
  typeOf: (projectId: string) => string | null,
  dayOf: DayOfInstant,
): readonly Change[] => {
  const projects = new Map(page.projects.map((project) => [project.id, project]));
  return page.events.flatMap((event): Change[] => {
    const project = projects.get(event.projectId);
    const group = groupOf(event);
    if (project === undefined || group === null) return [];
    if (filters.lead !== null && project.leadId !== filters.lead) return [];
    if (filters.type !== null && (typeOf(project.id) ?? project.templateName) !== filters.type)
      return [];
    const day = dayOf(event.occurredAt);
    const late =
      event.kind === 'finished' && event.toDate !== null ? daysFrom(event.toDate, day) : 0;
    return [{ event, project, group, day, lateDays: late > 0 ? late : null }];
  });
};

/** How many changes of each group. */
export const changeCounts = (changes: readonly Change[]): Readonly<Record<ChangeGroup, number>> => {
  const counts = { worse: 0, better: 0, fin: 0, date: 0 };
  for (const change of changes) counts[change.group] += 1;
  return counts;
};

/** The reader's day the log began, when it began after the week's first day: the week was recorded in part. */
export const recordedFrom = (
  page: ProjectEventPage,
  since: string,
  dayOf: DayOfInstant,
): string | null => {
  const day = dayOf(page.recordedSince);
  return day > since ? day : null;
};

/**
 * The projects the week delivered (dashboard v1.7 §2), one row a project at its newest finish, newest first: what the hero's
 * "Finished, last 7 days", This week's big figure and the Finished list all count, so each says the same number. The changes
 * already keep the Lead and Type filters; a health filter keeps a project whose health now is the one filtered (a project
 * reopened since is no longer done), and an archived one, whose health the overview no longer holds, only with no health filter.
 */
export const deliveredOf = (
  changes: readonly Change[],
  rows: readonly DashRow[],
  health: HealthFilter | null,
): readonly Delivered[] => {
  const known = new Map(rows.map(({ row }) => [row.projectId, row]));
  const seen = new Set<string>();
  return changes.flatMap((change): Delivered[] => {
    if (change.group !== 'fin' || seen.has(change.project.id)) return [];
    seen.add(change.project.id);
    const row = known.get(change.project.id);
    if (health !== null && (row === undefined || healthGroupOf(row) !== health)) return [];
    return [
      {
        projectId: change.project.id,
        name: change.project.name,
        day: change.day,
        dueOn: change.event.toDate,
        lateDays: change.lateDays,
        items: row?.totalItems ?? null,
        leadId: change.project.leadId,
      },
    ];
  });
};
