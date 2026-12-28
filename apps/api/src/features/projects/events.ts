/**
 * A project's recorded week (dashboard v1.7 §1.2, D-375): each change that can move a project's health or its dates writes what
 * happened, in its own transaction, and the daily date check writes what the calendar moved. Nothing is rebuilt from today's
 * dates afterwards, so a week reads as it was lived.
 *
 * **The day a change is judged on** is the workspace's: today in its zone, else in UTC (`zoneOfDays`, D-375). One rule for
 * every writer of every project, so a user's change and the date check never disagree about the day and never flap at midnight;
 * the server sends the same zone with the session, and the screens and the exports put a moment on its day by the same
 * function (`dayInZone`).
 *
 * **The health before** is the last one recorded. A project with nothing recorded yet is judged against its health just before
 * the change (`watchProject`, read before the write), so its first line is a real change and never a "became on track" out of
 * nothing; with no change, nothing is written.
 *
 * **The lock** is a transaction-level advisory lock on the project, taken last of all, after every row the write holds
 * (`lock-order.ts`, level 5): two writers of one project take turns reading its last recorded health, so the second sees the
 * first's line and neither repeats nor skips one. It takes no row, so it waits on nothing that waits on it.
 */
import { dayInZone, messageId as newId, zoneOfDays, type ProjectEventHealth } from '@purlay/types';
import type { Clock } from '../../platform/clock';
import {
  dateLines,
  healthLine,
  judge,
  saidBy,
  type EventLine,
  type ProjectTrigger,
  type ProjectTriggers,
} from './health-lines';
import { liveItems } from './live-items';
import { projectFactsOf, workspaceFactsOf } from './overview';
import type { ProjectsTx } from './schema';

/** The project as a recorder reads it: its due date, archive, and the zone its days are judged in. */
interface Watched {
  readonly id: string;
  readonly dueOn: Date | null;
  readonly archived: boolean;
  readonly zone: string;
}

/** The projects of the workspace among `projectIds`, by id. */
const watchedRows = async (
  transaction: ProjectsTx,
  workspaceId: string,
  projectIds: readonly string[],
): Promise<ReadonlyMap<string, Watched>> => {
  if (projectIds.length === 0) return new Map();
  const rows = await transaction
    .selectFrom('projects')
    .innerJoin('workspaces', 'workspaces.id', 'projects.workspace_id')
    .select([
      'projects.id',
      'projects.due_on',
      'projects.archived_at',
      'workspaces.time_zone as workspaceZone',
    ])
    .where('projects.id', 'in', projectIds)
    .where('projects.workspace_id', '=', workspaceId)
    .execute();
  return new Map(
    rows.map((row) => [
      row.id,
      {
        id: row.id,
        dueOn: row.due_on,
        archived: row.archived_at !== null,
        zone: zoneOfDays(row.workspaceZone),
      },
    ]),
  );
};

/** The last health recorded of each project, by its index and one row each; a project with none recorded is not answered. */
const lastRecorded = async (
  transaction: ProjectsTx,
  projectIds: readonly string[],
): Promise<ReadonlyMap<string, ProjectEventHealth>> => {
  if (projectIds.length === 0) return new Map();
  const rows = await transaction
    .selectFrom('projects')
    .innerJoinLateral(
      (event) =>
        event
          .selectFrom('project_events')
          .select('project_events.to_health')
          .whereRef('project_events.project_id', '=', 'projects.id')
          .where('project_events.to_health', 'is not', null)
          .orderBy('project_events.occurred_at', 'desc')
          .orderBy('project_events.id', 'desc')
          .limit(1)
          .as('last'),
      (join) => join.onTrue(),
    )
    .select(['projects.id', 'last.to_health'])
    .where('projects.id', 'in', projectIds)
    .execute();
  return new Map(
    rows.flatMap((row) => (row.to_health === null ? [] : [[row.id, row.to_health] as const])),
  );
};

/** What a writer reads of a project before it changes it: its health then, only while nothing is recorded of it yet. */
export interface ProjectWatch {
  readonly projectId: string;
  readonly baseline: ProjectEventHealth | null;
  /** The zone the baseline was judged in, which the line is judged in too, so a change of the zone between never splits them. */
  readonly zone: string;
}

/**
 * Read before a write that may move projects' health: whether anything is recorded of each, and if not, its health now, which
 * the first line is judged against. Nothing for an archived project, which has no health, or one of another workspace. The
 * watches come in the order of the projects' ids, in the same few statements however many there are.
 */
export const watchProjects = async (
  transaction: ProjectsTx,
  clock: Clock,
  workspaceId: string,
  projectIds: readonly string[],
): Promise<readonly ProjectWatch[]> => {
  const rows = await watchedRows(transaction, workspaceId, projectIds);
  const watched = [...rows.values()]
    .filter((project) => !project.archived)
    .toSorted((a, b) => (a.id < b.id ? -1 : 1));
  const recorded = await lastRecorded(
    transaction,
    watched.map(({ id }) => id),
  );
  const unrecorded = watched.filter(({ id }) => !recorded.has(id));
  const facts = await projectFactsOf(
    transaction,
    workspaceId,
    unrecorded.map(({ id, dueOn }) => ({ id, due_on: dueOn })),
  );
  return watched.map(({ id, zone }) => {
    const now = facts.get(id);
    return {
      projectId: id,
      baseline: now === undefined ? null : judge(now, dayInZone(zone, clock.now())).health,
      zone,
    };
  });
};

/** The watch of one project (`watchProjects`). */
export const watchProject = async (
  transaction: ProjectsTx,
  clock: Clock,
  workspaceId: string,
  projectId: string,
): Promise<ProjectWatch | null> =>
  (await watchProjects(transaction, clock, workspaceId, [projectId]))[0] ?? null;

/**
 * The projects' turns at their logs, by id: last of every lock the transaction takes (`lock-order.ts`, level 5). In one statement,
 * whose locks are asked for in the order it sorts its rows in: PostgreSQL evaluates a volatile function after the sort.
 */
const lockLogs = async (transaction: ProjectsTx, projectIds: readonly string[]): Promise<void> => {
  await transaction
    .selectFrom('projects')
    .select((eb) =>
      eb
        .fn('pg_advisory_xact_lock', [
          eb.fn('hashtextextended', [
            eb.fn('concat', [eb.cast(eb.val('project_events:'), 'text'), eb.ref('projects.id')]),
            eb.lit(0),
          ]),
        ])
        .as('locked'),
    )
    .where('projects.id', 'in', projectIds)
    .orderBy('projects.id')
    .execute();
};

/** The open task overdue first in each project, whose key and title the line of an overdue project names (design §6.26). */
const firstOverdueItems = async (
  transaction: ProjectsTx,
  projectIds: readonly string[],
  day: string,
): Promise<ReadonlyMap<string, string>> => {
  if (projectIds.length === 0) return new Map();
  const rows = await transaction
    .selectFrom(liveItems())
    .innerJoin('project_types', 'project_types.id', 'work_items.type_id')
    .distinctOn('work_items.project_id')
    .select(['work_items.project_id', 'work_items.id'])
    .where('work_items.project_id', 'in', projectIds)
    .where('work_items.state', '=', 'open')
    .where((eb) => eb('work_items.due_on', '<', eb.cast<Date>(eb.val(day), 'date')))
    .where('project_types.contains', '=', false)
    .orderBy('work_items.project_id')
    .orderBy('work_items.due_on')
    .orderBy('work_items.id')
    .execute();
  return new Map(
    rows.flatMap((row) => (row.project_id === null ? [] : [[row.project_id, row.id] as const])),
  );
};

/** What is written of one project: its lines in order, and the numbers its writer knows of the items they name. */
interface ProjectLines {
  readonly project: Watched;
  readonly lines: readonly EventLine[];
  readonly known?: ReadonlyMap<string, number | null>;
}

/**
 * The number each item the lines name has in the line's project: kept on the line (0020), so with its project's key the line
 * still names the item once it is deleted, and a deleted task's moved date is never read as the project's own. `known` gives the
 * number of the item a write changed, which the writer read before it moved (G9.6 E1); any other is read from the items still in
 * the project, never from one that has left it, whose number is another project's. Its title is never kept (0022): a person may
 * rename an item to take what it said out of it, and a line must not bring that back.
 */
const subjectsOf = async (
  transaction: ProjectsTx,
  workspaceId: string,
  groups: readonly ProjectLines[],
): Promise<(group: ProjectLines, ref: string) => number | null> => {
  const refs = [
    ...new Set(
      groups.flatMap(({ lines, known }) =>
        lines.flatMap(({ causeRef }) =>
          causeRef === null || known?.has(causeRef) === true ? [] : [causeRef],
        ),
      ),
    ),
  ];
  const items =
    refs.length === 0
      ? []
      : await transaction
          .selectFrom(liveItems())
          .select(['id', 'number', 'project_id'])
          .where('workspace_id', '=', workspaceId)
          .where('id', 'in', refs)
          .execute();
  const read = new Map(items.map((item) => [`${item.project_id ?? ''} ${item.id}`, item.number]));
  return ({ project, known }, ref) =>
    known?.has(ref) === true
      ? (known.get(ref) ?? null)
      : (read.get(`${project.id} ${ref}`) ?? null);
};

/** How many lines one statement writes at most: fourteen values a row, far under the database's limit on parameters. */
const LINES_PER_STATEMENT = 1000;

const insertLines = async (
  transaction: ProjectsTx,
  clock: Clock,
  workspaceId: string,
  groups: readonly ProjectLines[],
  actorId: string | null,
  dedupe: (projectId: string) => string | null = () => null,
): Promise<number> => {
  const now = clock.now();
  const written = groups.filter(({ lines }) => lines.length > 0);
  if (written.length === 0) return 0;
  const numberOf = await subjectsOf(transaction, workspaceId, written);
  const rows = written.flatMap((group) => {
    // Each kind of line a millisecond after the one before it, in its id alone, so a page in id order reads them as written: the
    // moved dates before the health they moved.
    const kinds = [...new Set(group.lines.map(({ kind }) => kind))];
    return group.lines.map((line) => ({
      id: newId(new Date(now.getTime() + kinds.indexOf(line.kind))),
      workspace_id: workspaceId,
      project_id: group.project.id,
      occurred_at: now,
      kind: line.kind,
      from_health: line.fromHealth,
      to_health: line.toHealth,
      cause: line.cause,
      cause_ref: line.causeRef,
      subject_number: line.causeRef === null ? null : numberOf(group, line.causeRef),
      from_date: line.fromDate,
      to_date: line.toDate,
      actor_id: actorId,
      dedupe_key: dedupe(group.project.id),
    }));
  });
  let inserted = 0;
  for (let from = 0; from < rows.length; from += LINES_PER_STATEMENT) {
    const result = await transaction
      .insertInto('project_events')
      .values(rows.slice(from, from + LINES_PER_STATEMENT))
      .onConflict((conflict) => conflict.column('dedupe_key').doNothing())
      .executeTakeFirst();
    inserted += Number(result.numInsertedOrUpdatedRows ?? 0);
  }
  return inserted;
};

/** A project to judge again: its health as last recorded, and what the write did to it, in the order it was done. */
interface ToJudge {
  readonly project: Watched;
  readonly previous: ProjectEventHealth;
  readonly triggers: ProjectTriggers;
}

/** The health line each project's current facts make against what was recorded, with its overdue item looked up; by project. */
const judgedLines = async (
  transaction: ProjectsTx,
  workspaceId: string,
  day: string,
  judging: readonly ToJudge[],
): Promise<ReadonlyMap<string, EventLine>> => {
  const facts = await projectFactsOf(
    transaction,
    workspaceId,
    judging.map(({ project }) => ({ id: project.id, due_on: project.dueOn })),
  );
  const lines = new Map<string, EventLine>();
  for (const each of judging) {
    const read = facts.get(each.project.id);
    if (read === undefined) continue;
    const next = judge(read, day);
    const line = healthLine(each.previous, next, saidBy(each.previous, next.health, each.triggers));
    if (line !== null) lines.set(each.project.id, line);
  }
  const overdue = [...lines].filter(([, line]) => line.cause === 'item_overdue');
  const items = await firstOverdueItems(
    transaction,
    overdue.map(([projectId]) => projectId),
    day,
  );
  for (const [projectId, line] of overdue)
    lines.set(projectId, { ...line, causeRef: items.get(projectId) ?? null });
  return lines;
};

/** What a write did to a project it watched: everything it did there, in the order it was done. */
export interface ProjectChange {
  readonly watch: ProjectWatch;
  readonly triggers: ProjectTriggers;
}

/**
 * Records what a write did to projects, at the end of the write's transaction: every moved date, and one change of health a
 * project against the last one recorded (or its watch's, while nothing is). `actorId` is who made the change, nobody for a loop.
 * The same few statements however many projects and changes there are.
 */
export const recordProjectChanges = async (
  transaction: ProjectsTx,
  clock: Clock,
  actorId: string | null,
  workspaceId: string,
  changes: readonly ProjectChange[],
): Promise<void> => {
  const rows = await watchedRows(
    transaction,
    workspaceId,
    changes.map(({ watch }) => watch.projectId),
  );
  const recording = changes.flatMap((change) => {
    const project = rows.get(change.watch.projectId);
    return project === undefined || project.archived ? [] : [{ ...change, project }];
  });
  const [first] = recording;
  if (first === undefined) return;
  const ids = recording.map(({ project }) => project.id);
  await lockLogs(transaction, ids);
  const recorded = await lastRecorded(transaction, ids);
  // One day for all: the zone is the workspace's.
  const health = await judgedLines(
    transaction,
    workspaceId,
    dayInZone(first.watch.zone, clock.now()),
    recording.flatMap(({ project, watch, triggers }) => {
      const previous = recorded.get(project.id) ?? watch.baseline;
      return previous === null ? [] : [{ project, previous, triggers }];
    }),
  );
  await insertLines(
    transaction,
    clock,
    workspaceId,
    recording.map(({ project, triggers }) => {
      const line = health.get(project.id);
      return {
        project,
        lines: [...triggers.flatMap(dateLines), ...(line === undefined ? [] : [line])],
        known: new Map(
          triggers.flatMap((trigger) =>
            trigger.kind === 'item' ? [[trigger.itemId, trigger.number] as const] : [],
          ),
        ),
      };
    }),
    actorId,
  );
};

/** What a write did to one project (`recordProjectChanges`). */
export const recordProjectChange = async (
  transaction: ProjectsTx,
  clock: Clock,
  actorId: string | null,
  workspaceId: string,
  watch: ProjectWatch | null,
  trigger: ProjectTrigger,
): Promise<void> => {
  if (watch === null) return;
  await recordProjectChanges(transaction, clock, actorId, workspaceId, [
    { watch, triggers: [trigger] },
  ]);
};

/**
 * Records a project's archive or its restore by `actorId`, with what the same write did to its due date. While archived a
 * project has no health and the date check passes it by, so the calendar may have moved it meanwhile: a restore judges it again
 * against the last health recorded and writes the change as the restore's, so the next writer is not credited with it. With
 * nothing recorded yet there is nothing to judge against, and the next write reads its baseline as ever (`watchProject`).
 */
export const recordArchive = async (
  transaction: ProjectsTx,
  clock: Clock,
  actorId: string,
  workspaceId: string,
  projectId: string,
  kind: 'archived' | 'restored',
  due: { readonly from: string | null; readonly to: string | null },
): Promise<void> => {
  const project = (await watchedRows(transaction, workspaceId, [projectId])).get(projectId);
  if (project === undefined) return;
  await lockLogs(transaction, [projectId]);
  const archive: EventLine = {
    kind,
    fromHealth: null,
    toHealth: null,
    cause: null,
    causeRef: null,
    fromDate: null,
    toDate: null,
  };
  const moved = dateLines({ kind: 'project_due', ...due });
  if (kind === 'archived') {
    const lines = [...moved, archive];
    await insertLines(transaction, clock, workspaceId, [{ project, lines }], actorId);
    return;
  }
  const previous = (await lastRecorded(transaction, [projectId])).get(projectId);
  const health =
    previous === undefined
      ? undefined
      : (
          await judgedLines(transaction, workspaceId, dayInZone(project.zone, clock.now()), [
            { project, previous, triggers: [{ kind: 'restored' }] },
          ])
        ).get(projectId);
  const lines = [archive, ...moved, ...(health === undefined ? [] : [health])];
  await insertLines(transaction, clock, workspaceId, [{ project, lines }], actorId);
};

/**
 * The daily date check of one workspace: each active project judged on its own today, and a line written where the calendar
 * moved its health past what was last recorded (a date passed, a stage came within the window), with no actor and one key a
 * project and day, so a check run again the same day writes nothing more. It deletes nothing: a line lives as long as its
 * project (0022).
 *
 * Every project is judged from one read of the workspace's facts; only those whose health differs are taken in turn and judged
 * again under their lock, so a user's change committed in between is never recorded twice.
 */
export const checkDates = async (
  transaction: ProjectsTx,
  clock: Clock,
  workspaceId: string,
): Promise<number> => {
  const now = clock.now();
  const projects = await transaction
    .selectFrom('projects')
    .innerJoin('workspaces', 'workspaces.id', 'projects.workspace_id')
    .select(['projects.id', 'projects.due_on', 'workspaces.time_zone as workspaceZone'])
    .where('projects.workspace_id', '=', workspaceId)
    .where('projects.archived_at', 'is', null)
    .orderBy('projects.id')
    .execute();
  const recorded = await lastRecorded(
    transaction,
    projects.map(({ id }) => id),
  );
  const facts = await workspaceFactsOf(transaction, workspaceId, projects);
  let written = 0;
  for (const row of projects) {
    const zone = zoneOfDays(row.workspaceZone);
    const day = dayInZone(zone, now);
    const projectFacts = facts.get(row.id);
    if (projectFacts === undefined) continue;
    const today = judge(projectFacts, day).health;
    // With nothing recorded, the calendar's move is the one from yesterday to today, the same facts on two days.
    const previous =
      recorded.get(row.id) ??
      judge(projectFacts, dayInZone(zone, new Date(now.getTime() - 86_400_000))).health;
    if (previous === today) continue;
    const project: Watched = {
      id: row.id,
      dueOn: row.due_on,
      archived: false,
      zone,
    };
    await lockLogs(transaction, [row.id]);
    const confirmed = (await lastRecorded(transaction, [row.id])).get(row.id) ?? previous;
    const line = (
      await judgedLines(transaction, workspaceId, day, [
        { project, previous: confirmed, triggers: [{ kind: 'date_check' }] },
      ])
    ).get(row.id);
    if (line === undefined) continue;
    written += await insertLines(
      transaction,
      clock,
      workspaceId,
      [{ project, lines: [line] }],
      null,
      (projectId) => `${projectId}:date_check:${day}`,
    );
  }
  return written;
};
