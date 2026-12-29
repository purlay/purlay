/**
 * Which items that repeat are to be made now (D-521): the first read of the worker (`item-repeat-make.ts`), asked every minute of
 * every workspace, and nearly always answered with none.
 *
 * - **A day has come** when it has begun in the workspace's zone. The statement asks for the days of the farthest zone ahead, on
 *   the table's own index, and the days of the workspace's are told apart here: PostgreSQL's list of zones is not the runtime's.
 * - **One that was refused** is tried again after a wait that grows with how long it has been due: five minutes at first, twice as
 *   long each time, and an hour at the most. It is worked out from the day and the moment of the last try, so nothing counts tries.
 *   Those tried for the first time come first, so that no number of refused ones keeps another waiting.
 */
import { ITEM_REPEATS_PER_WORKSPACE_MAX, addDays, dayInZone, zoneOfDays } from '@purlay/types';
import { dayIn } from './item-repeats';
import type { ProjectsDb } from './schema';

/**
 * The most repeats of one workspace a pass tries, so that every workspace has its turn within a pass (`perWorkspaceWorker`); the rest
 * are the next pass's.
 */
export const REPEATS_PER_VISIT_MAX = 100;

const MINUTE_MS = 60_000;
/** The first wait after a refusal, and the longest: what stands in the way is mostly mended by a person, within a day of work. */
const REFUSED_WAIT_MIN_MS = 5 * MINUTE_MS;
const REFUSED_WAIT_MAX_MS = 60 * MINUTE_MS;

/** A repeat as it was listed: what tells, under its lock, whether it is still the one to make. */
export interface DueRepeat {
  readonly id: string;
  readonly project_id: string;
  readonly updated_at: Date;
  readonly next_on: Date | null;
  readonly refused_at: Date | null;
}

/** A day begins at most fourteen hours before it does in UTC, and at most twelve after; an hour more on either side. */
const DAY_BEGINS_EARLIEST_MS = -15 * 60 * MINUTE_MS;
const DAY_BEGINS_LATEST_MS = 13 * 60 * MINUTE_MS;

/** The moment a day begins in a zone, to the minute, whatever its clocks do on it: looked for with the one rule of days there is. */
export const dayBeginsAt = (zone: string, day: string): number => {
  const midnight = Date.parse(`${day}T00:00:00.000Z`);
  let before = midnight + DAY_BEGINS_EARLIEST_MS;
  let within = midnight + DAY_BEGINS_LATEST_MS;
  while (within - before > MINUTE_MS) {
    const between = before + Math.floor((within - before) / (2 * MINUTE_MS)) * MINUTE_MS;
    if (dayInZone(zone, between) < day) before = between;
    else within = between;
  }
  return within;
};

/** Whether it may be tried now: never refused since a person changed it or it was made, or its wait is over. */
export const mayBeTried = (
  { next_on: nextOn, refused_at: refusedAt }: Pick<DueRepeat, 'next_on' | 'refused_at'>,
  zone: string,
  now: Date,
): boolean => {
  if (refusedAt === null || nextOn === null) return true;
  const wasDueFor = refusedAt.getTime() - dayBeginsAt(zone, dayIn(nextOn));
  const wait = Math.min(Math.max(wasDueFor, REFUSED_WAIT_MIN_MS), REFUSED_WAIT_MAX_MS);
  // A refusal of a moment to come was written before the clock was set back: nothing is waited for by it.
  return now < refusedAt || now.getTime() >= refusedAt.getTime() + wait;
};

/** The repeats of the workspace to make now, the oldest day first, at most `REPEATS_PER_VISIT_MAX`. One statement. */
export const dueRepeats = async (
  executor: ProjectsDb,
  workspaceId: string,
  now: Date,
): Promise<readonly DueRepeat[]> => {
  const farthestDay = addDays(now.toISOString().slice(0, 10), 1);
  const rows = await executor
    .selectFrom('project_item_repeats as repeat')
    .innerJoin('projects', 'projects.id', 'repeat.project_id')
    .innerJoin('workspaces', 'workspaces.id', 'repeat.workspace_id')
    .select([
      'repeat.id',
      'repeat.project_id',
      'repeat.updated_at',
      'repeat.next_on',
      'repeat.refused_at',
      'workspaces.time_zone',
    ])
    .where('repeat.workspace_id', '=', workspaceId)
    .where((where) =>
      where('repeat.next_on', '<=', where.cast<Date>(where.val(farthestDay), 'date')),
    )
    .where('repeat.paused_at', 'is', null)
    .where('projects.archived_at', 'is', null)
    .orderBy('repeat.next_on')
    .orderBy('repeat.id')
    .limit(ITEM_REPEATS_PER_WORKSPACE_MAX)
    .execute();
  const due = rows.filter((row) => {
    const zone = zoneOfDays(row.time_zone);
    return (
      row.next_on !== null &&
      dayIn(row.next_on) <= dayInZone(zone, now) &&
      mayBeTried(row, zone, now)
    );
  });
  return [
    ...due.filter((row) => row.refused_at === null),
    ...due.filter((row) => row.refused_at !== null),
  ].slice(0, REPEATS_PER_VISIT_MAX);
};
