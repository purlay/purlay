/**
 * Which reminders on items are to be told now (D-522): the first read of the worker (`item-reminder-tell.ts`), asked every minute of
 * every workspace. It takes no lock and decides nothing: each is judged again under its own, by the rule the API answers with.
 *
 * - **A workspace with none to look at** is one statement on two partial indexes, and nearly every workspace is one.
 * - **At a moment** that has come: each of them, wherever its item is now, for one whose item sleeps is dropped then.
 * - **Before a due date**: those that would be told as things stand. When is worked out from the date and never kept, so every one of the
 *   workspace is looked at, and one that sleeps costs a lookup of its item and is not listed. `momentBeforeDue` is asked once, for the
 *   last day whose hour has come; the rest is a comparison of days.
 * - **Whatever the statistics know** (D-366): an item is looked up by its key for each reminder, and a project and a person for the few
 *   that are due, never joined.
 */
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

const dueAtMoment = async (
  executor: ProjectsDb,
  workspaceId: string,
  now: Date,
): Promise<readonly DueReminder[]> =>
  await executor
    .selectFrom('work_item_reminders')
    .select(['user_id', 'id'])
    .where('workspace_id', '=', workspaceId)
    .where('remind_at', 'is not', null)
    .where('remind_at', '<=', now)
    .orderBy('remind_at')
    .orderBy('user_id')
    .orderBy('id')
    .limit(REMINDERS_PER_VISIT_MAX)
    .execute();

const dueBeforeDate = async (
  executor: ProjectsDb,
  workspaceId: string,
  lastDay: string,
): Promise<readonly DueReminder[]> =>
  await executor
    .selectFrom('work_item_reminders as reminder')
    .innerJoinLateral(
      (builder) => itemLookedUp(workspaceId, builder.ref('reminder.item_id')).as('item'),
      (join) => join.onTrue(),
    )
    .select(['reminder.user_id', 'reminder.id'])
    .where('reminder.workspace_id', '=', workspaceId)
    .where('reminder.days_before', 'is not', null)
    .where('item.state', '=', 'open')
    .where('reminder.told_for', 'is distinct from', (where) => where.ref('item.due_on'))
    .where((where) =>
      where(
        where('item.due_on', '-', where.ref('reminder.days_before').$castTo<Date>()),
        '<=',
        where.cast<Date>(where.val(lastDay), 'date'),
      ),
    )
    // `offset 0` keeps each a lookup by its key, for the few that are left, whatever the planner thinks of the tables.
    .where((where) =>
      where.not(
        where.exists(
          where
            .selectFrom('projects')
            .select('projects.id')
            .whereRef('projects.id', '=', 'item.project_id')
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
          .whereRef('workspace_members.user_id', '=', 'reminder.user_id')
          .where('users.deleted_at', 'is', null)
          .where('users.suspended_at', 'is', null)
          .where(membershipReachesModule(PROJECTS_MODULE))
          .offset(0),
      ),
    )
    .orderBy((order) =>
      order('item.due_on', '-', order.ref('reminder.days_before').$castTo<Date>()),
    )
    .orderBy('reminder.user_id')
    .orderBy('reminder.id')
    .limit(REMINDERS_PER_VISIT_MAX)
    .execute();

/** The reminders of the workspace to tell now, or to drop: those at a moment and then those before a date, each the oldest first. */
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
  const lastDay = lastDayTold(zoneOfDays(workspace.time_zone), now);
  return [...atMoment, ...(await dueBeforeDate(executor, workspaceId, lastDay))];
};
