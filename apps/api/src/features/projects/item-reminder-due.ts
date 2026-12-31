/**
 * Which reminders on items are to be told now (D-522): the first read of the worker (`item-reminder-tell.ts`), asked every minute of
 * every workspace. It takes no lock and decides nothing: each is judged again under its own, by the rule the API answers with.
 *
 * - **A workspace with none to look at** is one statement on two partial indexes, and nearly every workspace is one.
 * - **At a moment** that has come: each of them, wherever its item is now, for one whose item sleeps is dropped then.
 * - **Before a due date**: those that would be told as things stand. When is worked out from the date and never kept, so every one of the
 *   workspace is looked at, and one that sleeps costs a lookup of its item and is not listed. `momentBeforeDue` is asked once, for the
 *   last day whose hour has come; the rest is a comparison of days. Whether there is any is asked first, of the reminders and their
 *   items alone: nearly always there is none, and the statement that asks for projects and people too takes several times as long.
 * - **Whatever the statistics know** (D-366): an item is looked up by its key for each reminder that follows a date, and a project and a
 *   person only for those that are due. That is held by the statement's shape: what is due is a subquery of its own.
 */
import type { AliasedSelectQueryBuilder } from '@purlay/db';
import { addDays, dayInZone, momentBeforeDue, zoneOfDays } from '@purlay/types';
import { membershipReachesModule } from '../../platform/tenancy';
import { PROJECTS_MODULE } from './assignable';
import { itemLookedUp } from './live-items';
import type { ProjectsDb } from './schema';

/** The most of either kind one visit tells, so that the other workspaces have their turn; the rest are the next pass's. */
export const REMINDERS_PER_VISIT_MAX = 5_000;

/** A reminder by its key: an id alone is one person's in one workspace. */
export interface DueReminder {
  readonly user_id: string;
  readonly id: string;
}

/** The last day on which the hour of reminders has come in the zone. */
const lastDayTold = (zone: string, now: Date): string => {
  const today = dayInZone(zone, now);
  return momentBeforeDue(zone, today, 0).getTime() <= now.getTime() ? today : addDays(today, -1);
};

/** One of the list: when its time came, by which those of both kinds are told in one order. */
interface Listed extends DueReminder {
  readonly at: Date;
}

const dueAtMoment = async (
  executor: ProjectsDb,
  workspaceId: string,
  now: Date,
): Promise<readonly Listed[]> => {
  const rows = await executor
    .selectFrom('work_item_reminders')
    .select(['user_id', 'id', 'remind_at'])
    .where('workspace_id', '=', workspaceId)
    .where('remind_at', 'is not', null)
    .where('remind_at', '<=', now)
    .orderBy('remind_at')
    .orderBy('user_id')
    .orderBy('id')
    .limit(REMINDERS_PER_VISIT_MAX)
    .execute();
  return rows.flatMap(({ remind_at: at, ...key }) => (at === null ? [] : [{ ...key, at }]));
};

interface DueByDate extends DueReminder {
  readonly project_id: string | null;
  /** The day it is told on, as `2026-12-31`. */
  readonly day: string;
}

/**
 * What is due by its item's date, before anything is asked of its project or person: `offset 0` keeps the planner from asking it of
 * every reminder.
 */
const dueByDate = (
  database: ProjectsDb,
  workspaceId: string,
  zone: string,
  now: Date,
): AliasedSelectQueryBuilder<DueByDate, 'due'> =>
  database
    .selectFrom('work_item_reminders as reminder')
    .innerJoinLateral(
      (builder) => itemLookedUp(workspaceId, builder.ref('reminder.item_id')).as('item'),
      (join) => join.onTrue(),
    )
    .select(['reminder.user_id', 'reminder.id', 'item.project_id'])
    .select((select) =>
      select
        .cast<string>(
          select('item.due_on', '-', select.ref('reminder.days_before').$castTo<Date>()),
          'text',
        )
        .as('day'),
    )
    .where('reminder.workspace_id', '=', workspaceId)
    .where('reminder.days_before', 'is not', null)
    .where('item.state', '=', 'open')
    .where('reminder.told_for', 'is distinct from', (where) => where.ref('item.due_on'))
    .where((where) =>
      where(
        where('item.due_on', '-', where.ref('reminder.days_before').$castTo<Date>()),
        '<=',
        where.cast<Date>(where.val(lastDayTold(zone, now)), 'date'),
      ),
    )
    .offset(0)
    .as('due');

/** Whether any reminder of the workspace is due by its item's date, its project and person aside. */
const anyDueByDate = async (...asked: Parameters<typeof dueByDate>): Promise<boolean> => {
  const [database] = asked;
  const found = await database
    .selectFrom(dueByDate(...asked))
    .select('due.id')
    .limit(1)
    .executeTakeFirst();
  return found !== undefined;
};

const dueBeforeDate = async (
  executor: ProjectsDb,
  workspaceId: string,
  zone: string,
  now: Date,
): Promise<readonly Listed[]> => {
  const rows = await executor
    .selectFrom(dueByDate(executor, workspaceId, zone, now))
    .select(['due.user_id', 'due.id', 'due.day'])
    .where((where) =>
      where.not(
        where.exists(
          where
            .selectFrom('projects')
            .select('projects.id')
            .whereRef('projects.id', '=', 'due.project_id')
            .where('projects.archived_at', 'is not', null)
            .offset(0),
        ),
      ),
    )
    .where((where) =>
      where.exists(
        where
          .selectFrom('workspace_members')
          .innerJoin('users', 'users.id', 'workspace_members.user_id')
          .select('users.id')
          .where('workspace_members.workspace_id', '=', workspaceId)
          .whereRef('workspace_members.user_id', '=', 'due.user_id')
          .where('users.deleted_at', 'is', null)
          .where('users.suspended_at', 'is', null)
          .where(membershipReachesModule(PROJECTS_MODULE))
          .offset(0),
      ),
    )
    .orderBy('due.day')
    .orderBy('due.user_id')
    .orderBy('due.id')
    .limit(REMINDERS_PER_VISIT_MAX)
    .execute();
  return rows.map(({ day, ...key }) => ({ ...key, at: momentBeforeDue(zone, day, 0) }));
};

/** The reminders of the workspace to tell now, or to drop: of both kinds together, the oldest first. */
export const dueReminders = async (
  executor: ProjectsDb,
  workspaceId: string,
  now: Date,
): Promise<readonly DueReminder[]> => {
  const workspace = await executor
    .selectFrom('workspaces')
    .select('time_zone')
    .select((builder) => [
      builder
        .exists(
          builder
            .selectFrom('work_item_reminders')
            .select('id')
            .where('workspace_id', '=', workspaceId)
            .where('remind_at', 'is not', null)
            .where('remind_at', '<=', now),
        )
        .as('at_moment'),
      builder
        .exists(
          builder
            .selectFrom('work_item_reminders')
            .select('id')
            .where('workspace_id', '=', workspaceId)
            .where('days_before', 'is not', null),
        )
        .as('before_date'),
    ])
    .where('id', '=', workspaceId)
    .executeTakeFirst();
  if (workspace === undefined) return [];
  const atMoment =
    workspace.at_moment === true ? await dueAtMoment(executor, workspaceId, now) : [];
  if (workspace.before_date !== true) return atMoment;
  const zone = zoneOfDays(workspace.time_zone);
  if (!(await anyDueByDate(executor, workspaceId, zone, now))) return atMoment;
  const beforeDate = await dueBeforeDate(executor, workspaceId, zone, now);
  return [...atMoment, ...beforeDate].toSorted(
    (one, other) => one.at.getTime() - other.at.getTime(),
  );
};
