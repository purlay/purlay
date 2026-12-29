/**
 * An item that repeats, made on its day (D-521): the work of `make:repeats` (`workers.ts`) in one workspace.
 *
 * - **Once.** A day is claimed by its row in `project_item_repeat_runs`, whose key is the repeat and the day, in the transaction that
 *   makes the items and moves the repeat to its next day: all of a day or none of it, whatever is cut off, run twice or run in
 *   two processes at once.
 * - **The newest day that has come**, once, however many were missed (`dayOnOrBefore`); its days are counted from that day.
 * - **As the project stands now** (`item-template-fit.ts`): what is gone is left out, and with it whoever is suspended or has left. Under its
 *   item while one can be made there, else at the top. The items are its setter's while they are a full member (`item-maker.ts`).
 * - **One transaction for each**, so that one that cannot be made takes no other with it, and the people of the workspace have their
 *   turn at its row between two of them.
 * - **What cannot be made is kept and said once**: `refused_at` with `refusal`, and a notice to whoever set it, or to the project's
 *   lead. It is tried again after a wait that grows (`item-repeat-due.ts`), and nobody has to press anything.
 * - **Never `updated_at`**, which is moved by people alone.
 * - **Locks** (`lock-order.ts`): the workspace's row, everybody the repeat names, the project's row, the repeat's, the item it goes under,
 *   then what any make holds. A change of the repeat takes the project's row first too, so it is before the day or after it. What was
 *   listed is compared under the repeat's lock, and one that somebody changed since is left to the next pass.
 */
import {
  DatabaseUnavailableError,
  isDeadlock,
  isLockTimeout,
  isStatementCanceled,
} from '@purlay/db';
import {
  addDays,
  dayInZone,
  dayOnOrAfter,
  dayOnOrBefore,
  messageId,
  zoneOfDays,
} from '@purlay/types';
import type { WorkerContext } from '../../modules/workers/module-workers';
import type { Clock } from '../../platform/clock';
import { AppError } from '../../platform/errors';
import type { WorkspaceSeam } from '../../platform/ports/module-seams';
import type { WorkspaceScope } from '../../platform/ports/record-ref';
import { dayOf } from './dates';
import { absentMaking, fullMemberAmong } from './item-maker';
import { dueRepeats, type DueRepeat } from './item-repeat-due';
import {
  REPEAT_COLUMNS,
  dayIn,
  definitionIn,
  parentsNow,
  readable,
  repeatUnreadable,
} from './item-repeats';
import { fittedUnderLocks, itemsOfDefinition } from './item-template-make';
import { repeatRefusedNotice, repeatedNotice, trailOfRepeat } from './item-trail';
import { lockWorkspace } from './lock-order';
import { createWorkItems } from './make-items';
import { gathered } from './many/notices';
import type { ProjectsTx } from './schema';

/** The rows it needed were held too long by somebody else: kept as a refusal so that it waits its turn, and said to nobody. */
const BUSY = 'BUSY';
/** What nobody foresaw: logged and counted, and tried again as any other. */
const UNFORESEEN = 'ERROR';

/**
 * The refusals of a make that a person can mend, by the code of each, as it is kept and answered: the project or the workspace
 * is full, a status is at its hard limit, the project has no type of the kind left, or a later release wrote the repeat.
 */
const FORESEEN: ReadonlySet<string> = new Set([
  'PROJECT_ITEMS_LIMIT',
  'WORK_ITEMS_LIMIT',
  'WIP_LIMIT_REACHED',
  'VALIDATION_FAILED',
  'ITEM_REPEAT_UNREADABLE',
]);

/** Lines a visit writes about repeats that failed as nobody foresaw; the rest are counted alone. */
const FAILED_LINES_MAX = 5;

/** The database, or the module's share of it, is not to be had: no other repeat would fare better. */
const isAway = (error: unknown): boolean =>
  error instanceof DatabaseUnavailableError ||
  (error instanceof AppError && error.body.code === 'DATABASE_UNAVAILABLE');

/** Two writers crossed, and this one gave way: the next pass tries it again, and nothing is written. */
const gaveWay = (error: unknown): boolean =>
  isDeadlock(error) || (error instanceof AppError && error.body.code === 'REFERENCED_ITEM_BUSY');

const refusalOf = (error: unknown): string => {
  if (isLockTimeout(error) || isStatementCanceled(error)) return BUSY;
  return error instanceof AppError && FORESEEN.has(error.body.code) ? error.body.code : UNFORESEEN;
};

/** Whether it is as it was listed: not made, changed, paused, or tried by another process meanwhile. */
const isAsListed = (row: Omit<DueRepeat, 'project_id'>, listed: DueRepeat): boolean =>
  row.updated_at.getTime() === listed.updated_at.getTime() &&
  row.next_on?.getTime() === listed.next_on?.getTime() &&
  row.refused_at?.getTime() === listed.refused_at?.getTime();

/** The project's row, held before a repeat's, as every writer of its repeats holds it. */
const holdProject = async (transaction: ProjectsTx, projectId: string): Promise<void> => {
  await transaction
    .selectFrom('projects')
    .select('id')
    .where('id', '=', projectId)
    .forNoKeyUpdate()
    .execute();
};

/** The repeat's row, held, if it is still as it was listed and its project in use. The caller holds its project, or writes nothing else. */
const holdAsListed = async (transaction: ProjectsTx, listed: DueRepeat): Promise<boolean> => {
  const row = await transaction
    .selectFrom('project_item_repeats as repeat')
    .innerJoin('projects', 'projects.id', 'repeat.project_id')
    .select(['repeat.id', 'repeat.updated_at', 'repeat.next_on', 'repeat.refused_at'])
    .where('repeat.id', '=', listed.id)
    .where('projects.archived_at', 'is', null)
    .forUpdate('repeat')
    .executeTakeFirst();
  return row !== undefined && isAsListed(row, listed);
};

/** The day it is now in a workspace the module may still act for, read under its row; null for one deleted, or that lost projects. */
const dayHere = async (
  transaction: ProjectsTx,
  entitled: WorkerContext['entitled'],
  workspaceId: string,
  now: Date,
): Promise<string | null> => {
  const workspace = await transaction
    .selectFrom('workspaces')
    .select('time_zone')
    .where('id', '=', workspaceId)
    .where('deleted_at', 'is', null)
    .where(entitled.has('workspaces.id'))
    .executeTakeFirst();
  return workspace === undefined ? null : dayInZone(zoneOfDays(workspace.time_zone), now);
};

/** Writes the day as made; false where it was already, which its key alone decides. */
const claimDay = async (
  transaction: ProjectsTx,
  workspaceId: string,
  repeatId: string,
  day: string,
  now: Date,
): Promise<boolean> => {
  const claimed = await transaction
    .insertInto('project_item_repeat_runs')
    .values({ repeat_id: repeatId, occurs_on: day, workspace_id: workspaceId, made_at: now })
    .onConflict((conflict) => conflict.columns(['repeat_id', 'occurs_on']).doNothing())
    .returning('repeat_id')
    .executeTakeFirst();
  return claimed !== undefined;
};

/** Makes the newest day of a repeat that has come, with all that goes with it, and gives it its next one. */
const makeDay = async (
  transaction: ProjectsTx,
  clock: Clock,
  seam: WorkspaceSeam,
  entitled: WorkerContext['entitled'],
  { workspaceId }: WorkspaceScope,
  listed: DueRepeat,
): Promise<void> => {
  await lockWorkspace(transaction, { workspaceId });
  const now = clock.now();
  const today = await dayHere(transaction, entitled, workspaceId, now);
  if (today === null) return;
  // Read before its lock for whom it names, who come before its project.
  const row = await transaction
    .selectFrom('project_item_repeats')
    .select(REPEAT_COLUMNS)
    .where('id', '=', listed.id)
    .where('workspace_id', '=', workspaceId)
    .executeTakeFirst();
  if (row === undefined || !isAsListed(row, listed)) return;
  const nextOn = dayOf(row.next_on);
  if (nextOn === null || nextOn > today) return;
  const read = readable(row);
  if (read === null) throw repeatUnreadable();
  const maker = absentMaking(
    workspaceId,
    row.created_by,
    async (_, given) => await seam.notifyMany(gathered(given.map(repeatedNotice))),
  );
  const fitted = await fittedUnderLocks(transaction, maker, row.project_id, read.stored, {});
  if (!(await holdAsListed(transaction, listed))) return;
  const rhythm = { rule: read.rule, startsOn: dayIn(row.starts_on), endsOn: dayOf(row.ends_on) };
  const day = dayOnOrBefore(rhythm, today);
  if (day !== null && (await claimDay(transaction, workspaceId, row.id, day, now))) {
    const parentId = (await parentsNow(transaction, row.project_id, [read], true)).get(row.id);
    const { items } = await createWorkItems(
      transaction,
      clock,
      maker,
      itemsOfDefinition(fitted, {
        id: messageId(now),
        choices: parentId === undefined ? {} : { parentId },
        day,
        now,
        trail: trailOfRepeat(row.id, day, fitted.left),
      }),
    );
    await transaction
      .updateTable('project_item_repeat_runs')
      .set({ item_id: items[0].id })
      .where('repeat_id', '=', row.id)
      .where('occurs_on', '=', (value) => value.cast<Date>(value.val(day), 'date'))
      .execute();
  }
  await transaction
    .updateTable('project_item_repeats')
    .set({ next_on: dayOnOrAfter(rhythm, addDays(today, 1)), refused_at: null, refusal: null })
    .where('id', '=', row.id)
    .execute();
};

/** Who hears that repeats of a project cannot be made: whoever set each, or the project's lead once they may not act here. */
const recipientsOf = async (
  transaction: ProjectsTx,
  workspaceId: string,
  leadId: string | null,
  setters: readonly (string | null)[],
): Promise<readonly (string | undefined)[]> => {
  const people = [...new Set([...setters, leadId])].filter((id) => id !== null);
  const here = await fullMemberAmong(transaction, workspaceId, people);
  return setters.map((setter) =>
    [setter, leadId].filter((id) => id !== null).find((id) => here.has(id)),
  );
};

/**
 * Says that a repeat cannot be made, for the first time. The inbox keeps one unread notice of a project to a person, so it speaks for every
 * repeat of the project that they are to hear of and that cannot be made now: this one by its title, and how many more.
 * The project's row is held, so that two processes refusing two of them count both.
 */
const sayRefused = async (
  transaction: ProjectsTx,
  seam: WorkspaceSeam,
  { workspaceId }: WorkspaceScope,
  repeatId: string,
  projectId: string,
  refusal: string,
): Promise<void> => {
  const refused = await transaction
    .selectFrom('project_item_repeats as repeat')
    .innerJoin('projects', 'projects.id', 'repeat.project_id')
    .select(['repeat.id', 'repeat.created_by', 'projects.lead_id'])
    .where('repeat.project_id', '=', projectId)
    .where('repeat.refusal', 'is not', null)
    .where('repeat.refusal', '<>', BUSY)
    .execute();
  const leadId = refused[0]?.lead_id ?? null;
  const setters = refused.map((row) => row.created_by);
  const recipients = await recipientsOf(transaction, workspaceId, leadId, setters);
  const recipientId = recipients[refused.findIndex((row) => row.id === repeatId)];
  if (recipientId === undefined) return;
  const { definition } = await transaction
    .selectFrom('project_item_repeats')
    .select('definition')
    .where('id', '=', repeatId)
    .executeTakeFirstOrThrow();
  await seam.notify(
    repeatRefusedNotice(recipientId, {
      projectId,
      title: definitionIn({ definition })?.items[0]?.title,
      reason: refusal,
      others: recipients.filter((id) => id === recipientId).length - 1,
    }),
  );
};

/**
 * Keeps why it could not be made, and says so the first time. One that was `BUSY` waits, and goes on saying what it was refused for
 * before: that somebody held its rows for a moment mends nothing, and is nothing to hear the rest of again.
 */
const refuseDay = async (
  transaction: ProjectsTx,
  clock: Clock,
  seam: WorkspaceSeam,
  turn: WorkspaceScope,
  listed: DueRepeat,
  refusal: string,
): Promise<void> => {
  // Its row may be what one that was `BUSY` waited for, and it is said to nobody.
  if (refusal !== BUSY) await holdProject(transaction, listed.project_id);
  if (!(await holdAsListed(transaction, listed))) return;
  const { refusal: before } = await transaction
    .selectFrom('project_item_repeats')
    .select('refusal')
    .where('id', '=', listed.id)
    .executeTakeFirstOrThrow();
  await transaction
    .updateTable('project_item_repeats')
    .set({ refused_at: clock.now(), refusal: refusal === BUSY ? (before ?? BUSY) : refusal })
    .where('id', '=', listed.id)
    .execute();
  const wasSaid = before !== null && before !== BUSY;
  if (refusal === BUSY || wasSaid) return;
  await sayRefused(transaction, seam, turn, listed.id, listed.project_id, refusal);
};

type Visit = Pick<
  WorkerContext,
  'database' | 'clock' | 'entitled' | 'inWorkspace' | 'log' | 'signal' | 'stopping' | 'countFailure'
>;

/** Counts a repeat that failed as nobody foresaw, and writes a line for the first ones of a visit. */
type Failed = (listed: DueRepeat, error: unknown) => void;

/** After a make that threw: writes why, so that the repeat waits its turn; or throws what no other repeat would fare better with. */
const afterRefusal = async (
  turn: WorkspaceScope,
  { clock, inWorkspace, signal }: Visit,
  listed: DueRepeat,
  error: unknown,
  failed: Failed,
): Promise<void> => {
  // Cut off by the pass's deadline, which is not the repeat's fault; or nothing can be written now, a refusal either.
  signal?.throwIfAborted();
  if (isAway(error)) throw error;
  if (gaveWay(error)) return;
  const refusal = refusalOf(error);
  if (refusal === UNFORESEEN) failed(listed, error);
  try {
    await inWorkspace(turn, async (transaction, seam) => {
      await refuseDay(transaction, clock, seam, turn, listed, refusal);
    });
  } catch (unwritten) {
    // Its row is held by somebody, say: the next pass tries it as it was, and the ones after it have their turn in this one.
    signal?.throwIfAborted();
    if (isAway(unwritten)) throw unwritten;
    failed(listed, unwritten);
  }
};

/** One visit: every repeat of the workspace that is due, each by itself, until none is left or the pass is to end. */
export const makeDueRepeats = async (turn: WorkspaceScope, visit: Visit): Promise<void> => {
  const { database, clock, entitled, inWorkspace, log, stopping, countFailure } = visit;
  let failures = 0;
  const failed: Failed = ({ id }, error) => {
    countFailure();
    failures += 1;
    if (failures <= FAILED_LINES_MAX)
      log.error('an item that repeats could not be made; it is tried again', {
        workspaceId: turn.workspaceId,
        repeatId: id,
        err: error,
      });
  };
  for (const listed of await dueRepeats(database, turn.workspaceId, clock.now())) {
    if (stopping()) return;
    try {
      await inWorkspace(turn, async (transaction, seam) => {
        await makeDay(transaction, clock, seam, entitled, turn, listed);
      });
    } catch (error) {
      await afterRefusal(turn, visit, listed, error, failed);
    }
  }
};
