/**
 * The recorded week as the Overview reads it (dashboard v1.7 §1.2, D-375): the lines of the seven days to the viewer's `today`
 * in their `zone`, newest first, with the projects and people they name, and when the workspace's log began. One read of the
 * week's lines with what they draw, whatever their number (a week is bounded: a few lines a project).
 *
 * The validator is the content's own, as the snapshot's is (`snapshot.ts`): a hash of every row the page draws from, the line,
 * its project, its subject and its author, so a renamed stage or project answers `200` and a date check that wrote nothing
 * answers `304`. A line names its item as it is called now, or by the number it recorded once the item is deleted (0020, 0022:
 * never by a title it kept). The dashboard's own validator does not read the log and is not touched by it.
 */
import { createHash } from 'node:crypto';
import {
  PROJECT_EVENTS_PAGE_MAX,
  addDays,
  itemKeyOf,
  type ProjectEvent,
  type ProjectEventCause,
  type ProjectEventHealth,
  type ProjectEventKind,
  type ProjectEventPage,
  type ProjectEventProject,
  type ProjectEventSubject,
  type User,
} from '@purlay/types';
import type { WorkspaceContext } from '../../platform/tenancy';
import { dayOf } from './dates';
import { liveItems } from './live-items';
import type { ProjectsDb } from './schema';

/** One line of the week with everything the page draws of it. */
interface WeekLine {
  readonly id: string;
  readonly projectId: string;
  readonly occurredAt: Date;
  readonly kind: ProjectEventKind;
  readonly fromHealth: ProjectEventHealth | null;
  readonly toHealth: ProjectEventHealth | null;
  readonly cause: ProjectEventCause | null;
  readonly fromDate: Date | null;
  readonly toDate: Date | null;
  readonly actorId: string | null;
  readonly subjectId: string | null;
  readonly subjectNumber: number | null;
  readonly subjectTitle: string | null;
  /** The key of the project the item is in now, which may not be the line's. */
  readonly subjectProjectKey: string | null;
  /** The item the line names, by id, and its number as the line recorded it: what names a deleted one, with the project's key. */
  readonly causeRef: string | null;
  readonly recordedNumber: number | null;
  readonly projectName: string;
  readonly projectKey: string;
  readonly leadId: string | null;
  readonly templateName: string | null;
  readonly archivedAt: Date | null;
  readonly actorUsername: string | null;
  readonly actorName: string | null;
  readonly actorAvatar: string | null;
}

/** The week the viewer asks for, read once: what the validator hashes and what the page is made of. */
export interface Week {
  readonly recordedSince: Date;
  readonly lines: readonly WeekLine[];
}

/** When the workspace's log began: the later of the log's start and the workspace's making. */
const recordedSinceOf = async (executor: ProjectsDb, context: WorkspaceContext): Promise<Date> => {
  const row = await executor
    .selectFrom('workspaces')
    .select((builder) => [
      builder
        .fn<Date>('greatest', [
          'workspaces.created_at',
          builder.selectFrom('project_events_since').select('recorded_since').limit(1),
        ])
        .as('since'),
    ])
    .where('workspaces.id', '=', context.workspaceId)
    .executeTakeFirstOrThrow();
  return new Date(row.since);
};

/** The lines written from the first day's midnight to the day after the last's, where the viewer is, newest first. */
export const weekOf = async (
  executor: ProjectsDb,
  context: WorkspaceContext,
  today: string,
  zone: string,
): Promise<Week> => {
  const lines = await executor
    .selectFrom('project_events as line')
    .innerJoin('projects', 'projects.id', 'line.project_id')
    .leftJoin(liveItems('subject'), (join) =>
      join
        .onRef('subject.id', '=', 'line.cause_ref')
        .onRef('subject.workspace_id', '=', 'line.workspace_id'),
    )
    // The project the item is in now, whose key names it while it exists: it may have moved since the line was written.
    .leftJoin('projects as subject_project', 'subject_project.id', 'subject.project_id')
    .leftJoin('users as actor', 'actor.id', 'line.actor_id')
    .select([
      'line.id',
      'line.project_id as projectId',
      'line.occurred_at as occurredAt',
      'line.kind',
      'line.from_health as fromHealth',
      'line.to_health as toHealth',
      'line.cause',
      'line.from_date as fromDate',
      'line.to_date as toDate',
      'line.actor_id as actorId',
      'subject.id as subjectId',
      'subject.number as subjectNumber',
      'subject.title as subjectTitle',
      'subject_project.key as subjectProjectKey',
      'line.cause_ref as causeRef',
      'line.subject_number as recordedNumber',
      'projects.name as projectName',
      'projects.key as projectKey',
      'projects.lead_id as leadId',
      'projects.template_name as templateName',
      'projects.archived_at as archivedAt',
      'actor.username as actorUsername',
      'actor.display_name as actorName',
      'actor.avatar_url as actorAvatar',
    ])
    .where('line.workspace_id', '=', context.workspaceId)
    // `timezone(zone, local)` is the moment a local midnight is where the viewer is.
    .where((eb) =>
      eb.and([
        eb(
          'line.occurred_at',
          '>=',
          eb.fn<Date>('timezone', [eb.val(zone), eb.cast(eb.val(addDays(today, -6)), 'timestamp')]),
        ),
        eb(
          'line.occurred_at',
          '<',
          eb.fn<Date>('timezone', [eb.val(zone), eb.cast(eb.val(addDays(today, 1)), 'timestamp')]),
        ),
      ]),
    )
    .orderBy('line.id', 'desc')
    .execute();
  return { recordedSince: await recordedSinceOf(executor, context), lines };
};

/** The week's validator: every row the page draws from, with the week asked for and the log's start. */
export const weekVersion = (week: Week, today: string, zone: string): string =>
  createHash('sha256')
    .update(JSON.stringify([today, zone, week.recordedSince.toISOString(), week.lines]))
    .digest('hex')
    .slice(0, 32);

const keyOf = (projectKey: string | null, number: number | null): string | null =>
  projectKey === null || number === null ? null : itemKeyOf(projectKey, number);

/**
 * The item a line names: as it is called now while it exists, by its key in the project it is in now; else a deleted one by the
 * number the line recorded for it in the line's project, with no title (0022); `null` for a line that names none (the project's
 * own).
 */
const subjectOf = (line: WeekLine): ProjectEventSubject | null => {
  if (line.subjectId !== null)
    return {
      id: line.subjectId,
      deleted: false,
      number: line.subjectNumber,
      key: keyOf(line.subjectProjectKey, line.subjectNumber),
      title: line.subjectTitle ?? '',
    };
  if (line.causeRef === null) return null;
  return {
    id: line.causeRef,
    deleted: true,
    number: line.recordedNumber,
    key: keyOf(line.projectKey, line.recordedNumber),
    title: null,
  };
};

const byId = <Row extends { readonly id: string }>(a: Row, b: Row): number =>
  a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

/** A page of the week, newest first, after the line `before`, with the projects and people it names. */
export const weekPage = (
  week: Week,
  page: { readonly before?: string | undefined; readonly limit?: number | undefined },
): ProjectEventPage => {
  const limit = page.limit ?? PROJECT_EVENTS_PAGE_MAX;
  const before = page.before;
  const after = before === undefined ? week.lines : week.lines.filter((line) => line.id < before);
  const shown = after.slice(0, limit);
  const events = shown.map((line): ProjectEvent => ({
    id: line.id,
    projectId: line.projectId,
    occurredAt: new Date(line.occurredAt).toISOString(),
    kind: line.kind,
    fromHealth: line.fromHealth,
    toHealth: line.toHealth,
    cause: line.cause,
    subject: subjectOf(line),
    fromDate: dayOf(line.fromDate),
    toDate: dayOf(line.toDate),
    actorId: line.actorId,
  }));
  const projects = new Map<string, ProjectEventProject>();
  // Former members too: a line keeps naming who made it after they left, as the trail does.
  const people = new Map<string, User>();
  for (const line of shown) {
    projects.set(line.projectId, {
      id: line.projectId,
      name: line.projectName,
      key: line.projectKey,
      leadId: line.leadId,
      templateName: line.templateName,
      archived: line.archivedAt !== null,
    });
    if (line.actorId !== null)
      people.set(line.actorId, {
        id: line.actorId,
        username: line.actorUsername ?? '',
        displayName: line.actorName ?? '',
        avatarUrl: line.actorAvatar,
      });
  }
  return {
    recordedSince: week.recordedSince.toISOString(),
    events,
    projects: [...projects.values()].toSorted(byId),
    people: [...people.values()].toSorted(byId),
    nextCursor: after.length > limit ? (shown.at(-1)?.id ?? null) : null,
  };
};
