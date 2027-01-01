/**
 * The order in which the rows of a person's sign-in are locked, for everything that writes more than one kind of them.
 * Two acts that keep to it wait for each other; two that do not can each hold what the other waits for, and the database
 * then ends one of them, which answers 500 (#2600).
 *
 * 1. The server administrators' lock (`serializeServerAdministrators`).
 * 2. The person's **sessions**, by id: one, or all of them with `holdSessionsOf`. Ending them all keeps to it by itself.
 * 3. The **links sent to the address** (`magic-link:` in `verifications`) and the **challenges of passkey sign-ins**
 *    (`passkey-sign-in:`), since whoever spends one holds it before a session is made; the counters, passports and native
 *    sign-in codes.
 * 4. The **workspaces** they are in, by id; an erasure also those they were in, which can let them in again.
 * 5. The person's **`users` row**. A session is made under it, so none is made for an account that is being erased or suspended.
 * 6. Their other **one-time rows** in `verifications` (a password reset, a second step, an identity that waits for a
 *    code), the setup's link for the administrator's address, then everything else that is theirs.
 *
 * A request that writes the trail names its session there, which locks it: one that takes a workspace or the person's row
 * takes its session first, by opening its transaction with `atomicallyAs`. A test that finds a row of the trail written
 * otherwise fails, whichever test it is (`packages/db/src/testing/session-order.ts`).
 *
 * At 4 a workspace is two things, taken in this order: its **gate** (`packages/db/src/workspace-gate.ts`), then its **row**.
 *
 * - What is done in a workspace goes through the gate before anybody named in it at 5, and before any row of theirs or any
 *   row that says them: an item given to them, a channel they are added to, a notice they are told by. Everybody at work
 *   holds it at once. `atomicallyIn` takes it after the session and then asks again whether the member and the workspace
 *   still stand; what has no session, or learns which workspace it is about on the way, takes it with `holdWorkspace`. A new
 *   message, whoever writes it, takes it with `throughGate`, in the first statement it makes anyway.
 * - What ends the workspace, or somebody's place in it, has the gate to itself and then the row for update
 *   (`holdWorkspacesAlone` takes both), which the count of its owners is made under: an erasure, a removal and a departure,
 *   a change of access by the directory or an administrator, the workspace's deletion and its purge.
 * - The gate and not the row alone, because a newcomer is let past whoever waits for a row and not past whoever waits at the
 *   gate: under steady work the ending never had its turn (D-139). So who comes while one waits there, waits too, and that
 *   wait is bounded, the row's with the gate's (`ALONE_WITHIN_MS`).
 * - The row for update and not for no key update: a message with a file holds the counters of its channel's members and
 *   writes the workspace's row last, and it is their keys on the row that keep it and a removal of one of them in one order.
 *
 * What else chat writes that names nobody (a reaction, an edit) does not go through the gate: its foreign keys hold the row,
 * and without a pause between them an ending is refused as busy.
 * A new message and projects' every write do, and a test that finds one that did not fails (`packages/db/src/testing/session-order.ts`).
 *
 * The hourly sweep (`sweepEmailSignIns`) takes rows of every kind in no order at all, so it steps over a held one and never
 * waits. The library's own sweep of `verifications` in the middle of a request is off for the same reason.
 *
 * `ingress/http/erasure-order.integration.test.ts` drives every writer beside an erasure and a password reset, and what
 * names or reaches somebody else beside the end of their account, of their membership and of the workspace.
 */
import {
  isLockTimeout,
  isStatementCanceled,
  sql,
  workspaceGate,
  workspaceGateTried,
  type Executor,
  type RawBuilder,
  type Transaction,
} from '@purlay/db';
import { AppError } from '../../platform/errors';

/**
 * How long whoever ends a place in a workspace, or the workspace, waits for those at work in it, all the workspaces they need
 * together, the gates and the rows. Every write that comes after waits behind them, each with a connection of the pool in its
 * hand, so the wait is kept short enough that one workspace's does not become everybody's; the longest write there is, a
 * change of 500 items, ends well within it.
 */
export const ALONE_WITHIN_MS = 3_000;

const workspaceBusy = (): AppError =>
  new AppError({
    code: 'DATABASE_UNAVAILABLE',
    message: 'A lot is being changed in the workspace right now. Try again shortly.',
  });

/**
 * Goes through the workspace's gate with everybody else at work there, until the transaction ends. What was read of the
 * workspace, or of anybody in it, before this is as old as the wait: it is read again after.
 */
export const holdWorkspace = async (
  transaction: Transaction,
  workspaceId: string,
): Promise<void> => {
  await workspaceGate(workspaceId, 'with others').execute(transaction);
};

/**
 * `holdWorkspace` without a round trip of its own, for what is written so often that one is felt: `read` is the first thing
 * the transaction asks of the workspace, with `gate` among its conditions, and finds nothing where somebody has the gate alone
 * or waits to. Then the gate is waited for with no row in hand, and `read` asks again, `waited`: what was known before the
 * transaction is as old as the wait too, and is `read`'s to ask again. Finding nothing for a reason of its own costs the same.
 */
export const throughGate = async <T>(
  executor: Executor,
  workspaceId: string,
  read: (gate: RawBuilder<boolean>, waited: boolean) => Promise<T | undefined>,
): Promise<T | undefined> => {
  const gate = workspaceGateTried(workspaceId);
  const found = await read(gate, false);
  if (found !== undefined) return found;
  await workspaceGate(workspaceId, 'with others').execute(executor);
  return await read(gate, true);
};

const holdRowForUpdate = async (transaction: Transaction, workspaceId: string): Promise<void> => {
  await transaction
    .selectFrom('workspaces')
    .select('id')
    .where('id', '=', workspaceId)
    .forUpdate()
    .execute();
};

/**
 * Has the workspaces to itself until the transaction ends, their gates and then their rows, each in the order of the ids:
 * nobody is at work there, and who comes waits. Refused as busy when those at work do not end within `ALONE_WITHIN_MS`, with
 * nothing done: a person asks again, and a job's next run does. Never after `holdWorkspace` in one transaction: two that did
 * would each wait for the other to leave. A limit the connection has already, where it is shorter, stays the limit.
 *
 * The rows are waited for here and under the same limit, since what does not go through the gate holds them by its keys, and
 * whoever waited for a row without an end would keep everybody else before the gate meanwhile. The limit is the statement's
 * and not the lock's (`lock_timeout`): that one begins anew for each of those who hold the row, and under a stream of messages
 * there is always another.
 */
export const holdWorkspacesAlone = async (
  transaction: Transaction,
  workspaceIds: readonly string[],
): Promise<void> => {
  const { rows } = await sql<{ statement: string; shortest: number | null }>`
    select current_setting('statement_timeout') as statement,
      min(extract(epoch from setting::interval)::float8 * 1000) as shortest
    from unnest(array[current_setting('statement_timeout'), current_setting('lock_timeout')]) as setting
    where setting::interval > interval '0'`.execute(transaction);
  const before = rows[0] ?? { statement: '0', shortest: null };
  const within = Math.min(before.shortest ?? ALONE_WITHIN_MS, ALONE_WITHIN_MS);
  const waitingUntil = performance.now() + within;
  const inTime = async (hold: () => Promise<unknown>): Promise<void> => {
    // Never 0, which is no limit at all.
    const left = Math.max(1, Math.ceil(waitingUntil - performance.now()));
    await sql`select set_config('statement_timeout', ${String(left)}, true)`.execute(transaction);
    await hold();
  };
  const inOrder = [...workspaceIds].sort();
  try {
    for (const workspaceId of inOrder)
      await inTime(async () => await workspaceGate(workspaceId, 'alone').execute(transaction));
    for (const workspaceId of inOrder)
      await inTime(async () => {
        await holdRowForUpdate(transaction, workspaceId);
      });
  } catch (error) {
    // The database says the same of a statement somebody ended for another reason: that one ends before the time is up.
    const timeIsUp = isStatementCanceled(error) && performance.now() >= waitingUntil;
    throw timeIsUp || isLockTimeout(error) ? workspaceBusy() : error;
  }
  // The limit is the workspaces' alone: a wait for a row after them is the pool's to bound, as every other is.
  await sql`select set_config('statement_timeout', ${before.statement}, true)`.execute(transaction);
};

/** Holds every session of the person until the transaction ends. */
export const holdSessionsOf = async (transaction: Transaction, userId: string): Promise<void> => {
  await transaction
    .selectFrom('sessions')
    .select('id')
    .where('user_id', '=', userId)
    .orderBy('id')
    .forUpdate()
    .execute();
};

/**
 * Holds the person's row alone until the transaction ends: against everything that ends or changes the account, and every
 * session made for it. What was read of the account before is read again after.
 */
export const holdPersonRow = async (executor: Executor, userId: string): Promise<void> => {
  await executor.selectFrom('users').select('id').where('id', '=', userId).forUpdate().execute();
};

/**
 * Holds the account against an erasure and a suspension until the transaction ends, or says that it is erased or suspended.
 * Others may hold it so too; whoever ends it takes the row `for update`, which alone waits for these.
 */
export const holdLivePerson = async (executor: Executor, userId: string): Promise<boolean> =>
  (await executor
    .selectFrom('users')
    .select('id')
    .where('id', '=', userId)
    .where('deleted_at', 'is', null)
    .where('suspended_at', 'is', null)
    .forKeyShare()
    .executeTakeFirst()) !== undefined;

/**
 * Ends every session of the person, or every one but `keeping`, and says which. They are locked by id before they go: a
 * delete by the person alone takes them as they lie in the table.
 */
export const endSessionsOf = async (
  executor: Executor,
  userId: string,
  keeping?: string,
): Promise<readonly string[]> => {
  const ended = await executor
    .deleteFrom('sessions')
    .where('id', 'in', (query) => {
      const theirs = query.selectFrom('sessions').select('id').where('user_id', '=', userId);
      return (keeping === undefined ? theirs : theirs.where('id', '<>', keeping))
        .orderBy('id')
        .forUpdate();
    })
    .returning('id')
    .execute();
  return ended.map((session) => session.id);
};
