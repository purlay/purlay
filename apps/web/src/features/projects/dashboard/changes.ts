/**
 * The recorded week as the dashboard reads it (dashboard v1.7 §1.1, D-375): the server's lines (`project-events`), each told by
 * what it says — got worse, back on track, finished, a date moved — under the Lead and Type filters, on the reader's day. Every
 * line stays its own row, newest first: a project that was at risk on Thursday and back on track on Monday shows both.
 */
import { Value } from '@sinclair/typebox/value';
import {
  ProjectEvent,
  type ProjectEventHealth,
  type ProjectEventPage,
  type ProjectEventPageReceived,
  type ProjectEventProject,
} from '@purlay/types';
import type { DayOfInstant } from '../health-words';
import {
  groupOf as healthGroupOf,
  type DashboardFilters,
  type DashRow,
  type Delivered,
  type HealthFilter,
  daysLateOf,
  isDelivered,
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
    case 'item_due_moved':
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
    const lateDays = event.kind === 'finished' ? daysLateOf(event.toDate, day) : null;
    return [{ event, project, group, day, lateDays }];
  });
};

/** One page of the week, after the line `before`; the first without it, each line not yet read. */
export type WeekPageReader = (before: string | undefined) => Promise<ProjectEventPageReceived>;

/**
 * The most pages one week is read in: at the server's page of 500, twenty thousand lines, far past a busy workspace's week. A
 * walk that would go further is refused, so the week is said to be unreadable rather than cut short in silence.
 */
export const WEEK_PAGES_MAX = 40;

/** A line this client can read: one of a kind, health or cause added after it was built is passed over, never the week. */
const isKnown = (line: unknown): line is ProjectEvent => Value.Check(ProjectEvent, line);

/**
 * The whole week, every page of it in turn, newest first: a busy week (a bulk change of due dates is a line an item) passes one
 * page, and a card or an export counting from the first alone would leave the rest out. Each project and person once. The lines
 * this client does not know are left out after the walk, so a page made only of them never ends it early.
 */
export const wholeWeek = async (read: WeekPageReader): Promise<ProjectEventPage> => {
  const first = await read(undefined);
  const lines: unknown[] = [...first.events];
  const projects = new Map(first.projects.map((project) => [project.id, project]));
  const people = new Map(first.people.map((person) => [person.id, person]));
  const asked = new Set<string>();
  let cursor = first.nextCursor;
  for (let pages = 1; cursor !== null; pages++) {
    if (pages >= WEEK_PAGES_MAX) throw new Error('The week has more pages than one week can hold.');
    if (asked.has(cursor)) throw new Error('The week’s pages came back to a cursor already read.');
    asked.add(cursor);
    const next = await read(cursor);
    // A page with nothing on it ends the walk: there is nothing older.
    if (next.events.length === 0) break;
    lines.push(...next.events);
    for (const project of next.projects) projects.set(project.id, project);
    for (const person of next.people) people.set(person.id, person);
    cursor = next.nextCursor;
  }
  const byId = (a: { readonly id: string }, b: { readonly id: string }): number =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  return {
    recordedSince: first.recordedSince,
    events: lines.filter(isKnown),
    projects: [...projects.values()].toSorted(byId),
    people: [...people.values()].toSorted(byId),
    nextCursor: null,
  };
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
 * "Finished, last 7 days", This week's big figure, the Finished list and the exports all count, so each says the same number.
 * A project counts by the one rule "Done this month" counts by (`isDelivered`): it is done now, so one reopened since its finish
 * is not delivered. An archived one, whose health the overview no longer holds, is judged by its lines: delivered unless a reopen
 * came after its finish, and only with no health filter. The changes already keep the Lead and Type filters; a health filter
 * keeps a project whose health now is the one filtered.
 */
export const deliveredOf = (
  changes: readonly Change[],
  rows: readonly DashRow[],
  health: HealthFilter | null,
): readonly Delivered[] => {
  const known = new Map(rows.map(({ row }) => [row.projectId, row]));
  // Newest first, so a project's first line among its finishes and reopens says where it stands.
  const judged = new Set<string>();
  return changes.flatMap((change): Delivered[] => {
    const projectId = change.project.id;
    const reopen = change.event.kind === 'reopened';
    if ((change.group !== 'fin' && !reopen) || judged.has(projectId)) return [];
    judged.add(projectId);
    const row = known.get(projectId);
    if (reopen || (row !== undefined && !isDelivered(row))) return [];
    if (health !== null && (row === undefined || healthGroupOf(row) !== health)) return [];
    return [
      {
        projectId,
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
