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
import {
  dayInZone,
  messageId as newId,
  projectHealth,
  zoneOfDays,
  type HealthReason,
  type ProjectEventCause,
  type ProjectEventHealth,
  type ProjectEventKind,
  type ProjectFacts,
} from '@purlay/types';
import type { Clock } from '../../platform/clock';
import { projectFactsOf, workspaceFactsOf } from './overview';
import { liveItems } from './live-items';
import type { ProjectsTx } from './schema';

/** What a write did to a project, which says why its health moved when it got better. */
export type ProjectTrigger =
  | {
      readonly kind: 'item';
      readonly itemId: string;
      /**
       * Its number in the project the line is written for: the one it had there for the project it left, which its row no longer
       * holds once it has moved (`null` for an item in no project).
       */
      readonly number: number | null;
      readonly container: boolean;
      /** Its state before and after: `null` for an item made or deleted. */
      readonly from: 'open' | 'done' | null;
      readonly to: 'open' | 'done' | null;
      /** Its due date moved: the two days, either `null` for a date set or cleared. */
      readonly due?: { readonly from: string | null; readonly to: string | null };
    }
  | { readonly kind: 'project_due'; readonly from: string | null; readonly to: string | null }
  | { readonly kind: 'archived' }
  | { readonly kind: 'restored' }
  | { readonly kind: 'date_check' };

/** One line to write, before its id, moment and project. */
export interface EventLine {
  readonly kind: ProjectEventKind;
  readonly fromHealth: ProjectEventHealth | null;
  readonly toHealth: ProjectEventHealth | null;
  readonly cause: ProjectEventCause | null;
  readonly causeRef: string | null;
  readonly fromDate: string | null;
  readonly toDate: string | null;
}

/** A project's health as judged on one day, with what the line about it names. */
export interface Judged {
  readonly health: ProjectEventHealth;
  readonly reason: HealthReason | null;
  /** The stage the reason names, by id; the item of `items_overdue` is looked up only when it is written. */
  readonly stageId: string | null;
  readonly dueOn: string | null;
}

/** The project's health on `day`: the overview's, with no work yet told apart (`groupOf` on the web). */
export const judge = (facts: ProjectFacts, day: string): Judged => {
  const health = projectHealth(facts, day);
  const empty = facts.tasks === 0 && health.health !== 'done' && health.reason === null;
  const reason = health.reason;
  const stageId =
    reason?.code === 'stage_overdue'
      ? (facts.openStages.find(
          (stage) => stage.title === reason.stage && stage.dueOn === reason.date,
        )?.id ?? null)
      : reason?.code === 'stage_due_soon'
        ? (health.currentStage?.id ?? null)
        : null;
  return { health: empty ? 'empty' : health.health, reason, stageId, dueOn: facts.dueOn };
};

const SEVERITY: Readonly<Record<ProjectEventHealth, number>> = {
  late: 2,
  at_risk: 1,
  on_track: 0,
  empty: 0,
  done: 0,
};

/** The rule that set a worse health, as a cause. */
const causeOfReason = (reason: HealthReason | null): ProjectEventCause | null => {
  switch (reason?.code) {
    case 'stage_overdue':
      return 'stage_overdue';
    case 'project_overdue':
      return 'project_overdue';
    case 'items_overdue':
      return 'item_overdue';
    case 'stage_due_soon':
      return 'stage_window';
    case 'project_due_soon':
      return 'project_window';
    // The log judges by dates alone (`projectFactsOf` reads no widened fact, D-382): neither rule is met there, and the log's
    // causes name none of them.
    case 'blocked_by_late':
    case 'short_of_time':
    case 'all_done':
    case undefined:
      return null;
  }
};

/** The change that made a health better: its cause and the item or stage it names. */
interface Clearing {
  readonly cause: ProjectEventCause | null;
  readonly ref: string | null;
}

const clearing = (cause: ProjectEventCause | null, ref: string | null = null): Clearing => ({
  cause,
  ref,
});

const causeOfTrigger = (trigger: ProjectTrigger, next: ProjectEventHealth): Clearing => {
  if (next === 'empty') return clearing('no_items');
  // A project's moved date has a line of its own with its two days (`dateLines`).
  if (trigger.kind === 'project_due') return clearing('due_moved');
  if (trigger.kind !== 'item') return clearing(null);
  if (trigger.from === 'open' && trigger.to === 'done')
    return clearing(trigger.container ? 'stage_closed' : 'items_done', trigger.itemId);
  if (trigger.from === 'done' && trigger.to === 'open')
    return clearing('item_reopened', trigger.itemId);
  if (trigger.due === undefined) return clearing(null);
  // A stage's or a task's moved date has a line of its own with its two days (`dateLines`): the health line names whose it was.
  return clearing('due_moved', trigger.itemId);
};

/**
 * The line a change of health makes, or none when the health stayed: a finish when it became done, a reopen when it left done,
 * else a change; its cause is the rule behind a worse health, or the change that cleared a better one.
 */
export const healthLine = (
  previous: ProjectEventHealth,
  next: Judged,
  trigger: ProjectTrigger,
): EventLine | null => {
  if (previous === next.health) return null;
  // Between no work yet and on track nothing is news: neither needs a decision.
  const calm = (health: ProjectEventHealth): boolean => health === 'on_track' || health === 'empty';
  if (calm(previous) && calm(next.health)) return null;
  const kind: ProjectEventKind =
    next.health === 'done' ? 'finished' : previous === 'done' ? 'reopened' : 'health_changed';
  // A finish and a reopen are said by what did them; a health that got worse otherwise by the rule behind it.
  const worse = kind === 'health_changed' && SEVERITY[next.health] > SEVERITY[previous];
  const { cause, ref } = worse
    ? clearing(causeOfReason(next.reason), next.stageId)
    : causeOfTrigger(trigger, next.health);
  return {
    kind,
    fromHealth: previous,
    toHealth: next.health,
    cause,
    causeRef: ref,
    // A moved date's days are on its own line (`dateLines`), never on the health it moved.
    fromDate: null,
    // A finish keeps the date it was due by, so its days late survive a later move of the date.
    toDate: kind === 'finished' ? next.dueOn : null,
  };
};

/**
 * Whether a date moved: it had one and now has another, or none. A first date is set, not moved, and is no news to the week:
 * planning a project sets every date once, and a "moved from none" line each would bury the real moves (r5 PM 1).
 */
const movedFrom = (from: string | null, to: string | null): boolean => from !== null && from !== to;

/** The lines a write's dates make, whatever the health did: a project's, a stage's or a task's due date moved. */
export const dateLines = (trigger: ProjectTrigger): readonly EventLine[] => {
  const moved = (
    kind: 'due_moved' | 'stage_due_moved' | 'item_due_moved',
    from: string | null,
    to: string | null,
    ref: string | null,
  ): EventLine => ({
    kind,
    fromHealth: null,
    toHealth: null,
    cause: null,
    causeRef: ref,
    fromDate: from,
    toDate: to,
  });
  if (trigger.kind === 'project_due' && movedFrom(trigger.from, trigger.to))
    return [moved('due_moved', trigger.from, trigger.to, null)];
  if (
    trigger.kind === 'item' &&
    trigger.due !== undefined &&
    movedFrom(trigger.due.from, trigger.due.to)
  )
    return [
      moved(
        trigger.container ? 'stage_due_moved' : 'item_due_moved',
        trigger.due.from,
        trigger.due.to,
        trigger.itemId,
      ),
    ];
  return [];
};

/** The project as a recorder reads it: its due date, archive, and the zone its days are judged in. */
interface Watched {
  readonly id: string;
  readonly workspaceId: string;
  readonly dueOn: Date | null;
  readonly archived: boolean;
  readonly zone: string;
}

const watchedRow = async (
  transaction: ProjectsTx,
  workspaceId: string,
  projectId: string,
): Promise<Watched | undefined> => {
  const row = await transaction
    .selectFrom('projects')
    .innerJoin('workspaces', 'workspaces.id', 'projects.workspace_id')
    .select([
      'projects.id',
      'projects.due_on',
      'projects.archived_at',
      'workspaces.time_zone as workspaceZone',
    ])
    .where('projects.id', '=', projectId)
    .where('projects.workspace_id', '=', workspaceId)
    .executeTakeFirst();
  return row === undefined
    ? undefined
    : {
        id: row.id,
        workspaceId,
        dueOn: row.due_on,
        archived: row.archived_at !== null,
        zone: zoneOfDays(row.workspaceZone),
      };
};

const lastRecorded = async (
  transaction: ProjectsTx,
  projectId: string,
): Promise<ProjectEventHealth | null> => {
  const row = await transaction
    .selectFrom('project_events')
    .select('to_health')
    .where('project_id', '=', projectId)
    .where('to_health', 'is not', null)
    .orderBy('occurred_at', 'desc')
    .orderBy('id', 'desc')
    .limit(1)
    .executeTakeFirst();
  return row?.to_health ?? null;
};

/** What a writer reads of a project before it changes it: its health then, only while nothing is recorded of it yet. */
export interface ProjectWatch {
  readonly projectId: string;
  readonly baseline: ProjectEventHealth | null;
  /** The zone the baseline was judged in, which the line is judged in too, so a change of the zone between never splits them. */
  readonly zone: string;
}

/**
 * Read before a write that may move a project's health: whether anything is recorded of it, and if not, its health now, which
 * the first line is judged against. Nothing for an archived project, which has no health, or one of another workspace.
 */
export const watchProject = async (
  transaction: ProjectsTx,
  clock: Clock,
  workspaceId: string,
  projectId: string,
): Promise<ProjectWatch | null> => {
  const project = await watchedRow(transaction, workspaceId, projectId);
  if (project === undefined || project.archived) return null;
  if ((await lastRecorded(transaction, projectId)) !== null)
    return { projectId, baseline: null, zone: project.zone };
  const facts = await projectFactsOf(transaction, workspaceId, {
    id: projectId,
    due_on: project.dueOn,
  });
  return {
    projectId,
    baseline: judge(facts, dayInZone(project.zone, clock.now())).health,
    zone: project.zone,
  };
};

/** The project's turn at its log: last of every lock the transaction takes (`lock-order.ts`, level 5). */
const lockLog = async (transaction: ProjectsTx, projectId: string): Promise<void> => {
  await transaction
    .selectNoFrom((eb) =>
      eb
        .fn('pg_advisory_xact_lock', [
          eb.fn('hashtextextended', [eb.val(`project_events:${projectId}`), eb.lit(0)]),
        ])
        .as('locked'),
    )
    .execute();
};

/** The open task overdue first, whose key and title the line of an overdue project names (design §6.26). */
const firstOverdueItem = async (
  transaction: ProjectsTx,
  projectId: string,
  day: string,
): Promise<string | null> => {
  const row = await transaction
    .selectFrom(liveItems())
    .innerJoin('project_types', 'project_types.id', 'work_items.type_id')
    .select('work_items.id')
    .where('work_items.project_id', '=', projectId)
    .where('work_items.state', '=', 'open')
    .where((eb) => eb('work_items.due_on', '<', eb.cast<Date>(eb.val(day), 'date')))
    .where('project_types.contains', '=', false)
    .orderBy('work_items.due_on')
    .orderBy('work_items.id')
    .limit(1)
    .executeTakeFirst();
  return row?.id ?? null;
};

/**
 * The number each item the lines name has in the line's project: kept on the line (0020), so with its project's key the line
 * still names the item once it is deleted, and a deleted task's moved date is never read as the project's own. `known` gives the
 * number of the item a write changed, which the writer read before it moved (G9.6 E1); any other is read from the items still in
 * the project, never from one that has left it, whose number is another project's. Its title is never kept (0022): a person may
 * rename an item to take what it said out of it, and a line must not bring that back.
 */
const subjectsOf = async (
  transaction: ProjectsTx,
  project: Watched,
  lines: readonly EventLine[],
  known: ReadonlyMap<string, number | null>,
): Promise<ReadonlyMap<string, number | null>> => {
  const refs = [
    ...new Set(
      lines.flatMap((line) =>
        line.causeRef === null || known.has(line.causeRef) ? [] : [line.causeRef],
      ),
    ),
  ];
  if (refs.length === 0) return known;
  const items = await transaction
    .selectFrom(liveItems())
    .select(['id', 'number'])
    .where('workspace_id', '=', project.workspaceId)
    .where('project_id', '=', project.id)
    .where('id', 'in', refs)
    .execute();
  return new Map([...known, ...items.map((item) => [item.id, item.number] as const)]);
};

const insertLines = async (
  transaction: ProjectsTx,
  clock: Clock,
  project: Watched,
  lines: readonly EventLine[],
  actorId: string | null,
  dedupe: (line: EventLine) => string | null,
  known: ReadonlyMap<string, number | null> = new Map(),
): Promise<number> => {
  if (lines.length === 0) return 0;
  const now = clock.now();
  const subjects = await subjectsOf(transaction, project, lines, known);
  const inserted = await transaction
    .insertInto('project_events')
    .values(
      lines.map((line, index) => ({
        // Each line a millisecond after the last in its id alone, so a page in id order reads them as written: the moved
        // date before the health it moved.
        id: newId(new Date(now.getTime() + index)),
        workspace_id: project.workspaceId,
        project_id: project.id,
        occurred_at: now,
        kind: line.kind,
        from_health: line.fromHealth,
        to_health: line.toHealth,
        cause: line.cause,
        cause_ref: line.causeRef,
        subject_number: line.causeRef === null ? null : (subjects.get(line.causeRef) ?? null),
        from_date: line.fromDate,
        to_date: line.toDate,
        actor_id: actorId,
        dedupe_key: dedupe(line),
      })),
    )
    .onConflict((conflict) => conflict.column('dedupe_key').doNothing())
    .executeTakeFirst();
  return Number(inserted.numInsertedOrUpdatedRows ?? 0);
};

/** The health line a project's current facts make against what was recorded, with its overdue item looked up. */
const judgedLine = async (
  transaction: ProjectsTx,
  project: Watched,
  previous: ProjectEventHealth,
  day: string,
  trigger: ProjectTrigger,
): Promise<EventLine | null> => {
  const facts = await projectFactsOf(transaction, project.workspaceId, {
    id: project.id,
    due_on: project.dueOn,
  });
  const line = healthLine(previous, judge(facts, day), trigger);
  if (line?.cause !== 'item_overdue') return line;
  return { ...line, causeRef: await firstOverdueItem(transaction, project.id, day) };
};

/**
 * Records what a write did to a project, at the end of the write's transaction: a moved date, and a change of health against
 * the last one recorded (or the `watch`'s, while nothing is). `actorId` is who made the change, nobody for a loop.
 */
export const recordProjectChange = async (
  transaction: ProjectsTx,
  clock: Clock,
  actorId: string | null,
  workspaceId: string,
  watch: ProjectWatch | null,
  trigger: ProjectTrigger,
): Promise<void> => {
  if (watch === null) return;
  const project = await watchedRow(transaction, workspaceId, watch.projectId);
  if (project === undefined || project.archived) return;
  await lockLog(transaction, project.id);
  const previous = (await lastRecorded(transaction, project.id)) ?? watch.baseline;
  const day = dayInZone(watch.zone, clock.now());
  const health =
    previous === null ? null : await judgedLine(transaction, project, previous, day, trigger);
  await insertLines(
    transaction,
    clock,
    project,
    [...dateLines(trigger), ...(health === null ? [] : [health])],
    actorId,
    () => null,
    trigger.kind === 'item' ? new Map([[trigger.itemId, trigger.number]]) : new Map(),
  );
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
  const project = await watchedRow(transaction, workspaceId, projectId);
  if (project === undefined) return;
  await lockLog(transaction, project.id);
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
    await insertLines(transaction, clock, project, [...moved, archive], actorId, () => null);
    return;
  }
  const previous = await lastRecorded(transaction, project.id);
  const health =
    previous === null
      ? null
      : await judgedLine(transaction, project, previous, dayInZone(project.zone, clock.now()), {
          kind: 'restored',
        });
  await insertLines(
    transaction,
    clock,
    project,
    [archive, ...moved, ...(health === null ? [] : [health])],
    actorId,
    () => null,
  );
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
  const recorded = new Map(
    (
      await transaction
        .selectFrom('project_events')
        .distinctOn('project_id')
        .select(['project_id', 'to_health'])
        .where('workspace_id', '=', workspaceId)
        .where('to_health', 'is not', null)
        .orderBy('project_id')
        .orderBy('occurred_at', 'desc')
        .orderBy('id', 'desc')
        .execute()
    ).map((row) => [row.project_id, row.to_health]),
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
      workspaceId,
      dueOn: row.due_on,
      archived: false,
      zone,
    };
    await lockLog(transaction, row.id);
    const confirmed = (await lastRecorded(transaction, row.id)) ?? previous;
    const line = await judgedLine(transaction, project, confirmed, day, { kind: 'date_check' });
    if (line === null) continue;
    written += await insertLines(
      transaction,
      clock,
      project,
      [line],
      null,
      () => `${row.id}:date_check:${day}`,
    );
  }
  return written;
};
