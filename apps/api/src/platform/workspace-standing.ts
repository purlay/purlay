/**
 * Whether a workspace stands, asked in one place (D-568, D-569, #2518). No other file writes a condition on a workspace's
 * deletion or suspension, but for the few that `workspace-standing.test.ts` lists with their reason; it reads the source for
 * the others. A new door chooses one of the three.
 *
 * `alias` is the name the query knows `workspaces` by. It is left out only where the query reads that table alone and
 * names its columns bare.
 */
import { sql, type Executor, type RawBuilder } from '@purlay/db';
import { DAY_MS } from './clock';
import { AppError } from './errors';

/**
 * How long nothing is removed by age from a workspace whose suspension was lifted: what fell due meanwhile would otherwise go
 * with the first hourly run, before anybody inside had a day to keep it.
 */
export const KEPT_AFTER_LIFT_DAYS = 7;

const column = (alias: string | undefined, name: string): RawBuilder<Date | null> =>
  sql.ref(alias === undefined ? name : `${alias}.${name}`);

/**
 * For the server's console, bookkeeping, sign-in, the rules about who owns, and a lock the guard follows: asks only
 * whether it exists, whether or not it is open. Each use says why, in the test's list.
 */
export const existingWorkspace = (alias?: string): RawBuilder<boolean> =>
  sql<boolean>`${column(alias, 'deleted_at')} is null`;

/** One that exists and that the server's administrator has closed: for what waits until it is lifted, and for saying so. */
export const suspendedWorkspace = (alias?: string): RawBuilder<boolean> =>
  sql<boolean>`(${existingWorkspace(alias)} and ${column(alias, 'suspended_at')} is not null)`;

/** For whoever reads, writes, is told or is sent something inside: asks whether it is open to those inside. */
export const openWorkspace = (alias?: string): RawBuilder<boolean> =>
  sql<boolean>`(${existingWorkspace(alias)} and ${column(alias, 'suspended_at')} is null)`;

/**
 * For a removal by age: asks whether what is in it may be removed, which cannot be taken back. Not while it is closed, and
 * not for `KEPT_AFTER_LIFT_DAYS` after.
 */
export const retainableWorkspace = (now: Date, alias?: string): RawBuilder<boolean> =>
  sql<boolean>`(${openWorkspace(alias)} and (${column(alias, 'suspension_lifted_at')} is null
    or ${column(alias, 'suspension_lifted_at')} <= ${new Date(now.getTime() - KEPT_AFTER_LIFT_DAYS * DAY_MS)}))`;

/** Whether a suspension of it was lifted after `since`: what fell due before then fell due while nobody could see it. */
export const liftedAfter = (since: RawBuilder<unknown>, alias?: string): RawBuilder<boolean> =>
  sql<boolean>`coalesce(${column(alias, 'suspension_lifted_at')} > ${since}, false)`;

/**
 * The workspace of a row a worker has just claimed, asked in a statement of its own: the claim read one snapshot, taken before
 * its gate was got, and a suspension committed between the two is not in it. `undefined` where it is not open; `missed` where
 * `since` passed while it was suspended.
 */
export const openSince = async (
  executor: Executor,
  workspaceId: string,
  since: Date,
): Promise<{ readonly missed: boolean } | undefined> =>
  await executor
    .selectFrom('workspaces')
    .select(liftedAfter(sql`${since}`).as('missed'))
    .where('id', '=', workspaceId)
    .where(openWorkspace())
    .executeTakeFirst();

/**
 * One of the questions above, asked of the workspace a row belongs to: `workspaceId` is the row's column, or the id. The
 * question names the table `workspaces`.
 */
export const inWorkspaceThat = (
  workspaceId: RawBuilder<unknown>,
  standing: RawBuilder<boolean>,
): RawBuilder<boolean> =>
  sql<boolean>`exists (select 1 from workspaces where workspaces.id = ${workspaceId} and ${standing})`;

/** What a statement selects beside a membership, for a refusal that says why: both are there or neither is. */
export const SUSPENSION_COLUMNS = [
  'workspaces.suspended_at',
  'workspaces.suspension_reason',
] as const;

/**
 * Refuses a suspended workspace to somebody who is in it, with the administrator's reason (D-569). Only once the membership is
 * known: a stranger learns nothing of it, and an act on somebody else's behalf does not hand the caller this error
 * (`refusesTheWorkspace`).
 */
export const requireNotSuspended = (
  workspaceId: string,
  row: { readonly suspended_at: Date | null; readonly suspension_reason: string | null },
): void => {
  if (row.suspended_at === null) return;
  throw new AppError({
    code: 'WORKSPACE_SUSPENDED',
    message: 'The administrator of this server has suspended this workspace.',
    details: {
      workspaceId,
      suspendedAt: new Date(row.suspended_at).toISOString(),
      // The table holds a suspension to its reason.
      reason: row.suspension_reason ?? '',
    },
  });
};

/**
 * Whether the guard refused the workspace as such: this person has none there, or it is suspended. For a door that says
 * something of its own to both, since it began from a channel or a report and not from the workspace, or answers somebody else.
 */
export const refusesTheWorkspace = (error: unknown): error is AppError =>
  error instanceof AppError &&
  (error.body.code === 'WORKSPACE_NOT_FOUND' || error.body.code === 'WORKSPACE_SUSPENDED');
