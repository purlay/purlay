/**
 * The order in which the rows of a person's sign-in are locked, for everything that writes more than one kind of them.
 * Two acts that keep to it wait for each other; two that do not can each hold what the other waits for, and the database
 * then ends one of them, which answers 500 (#2600).
 *
 * 1. The server administrators' lock (`serializeServerAdministrators`).
 * 2. The person's **sessions**, by id: one, or all of them with `holdSessionsOf`. Whoever ends them all takes 2 to 5 with
 *    `holdSessionsWith`, and then ends them with `endSessionsOf`: a session may be made until the row at 5 is held, and to wait
 *    for that one then is the wrong way round, since its own request holds it and wants the row (#3183).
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
 *   message, whoever writes it, takes it with `throughGate`, in the first statement it makes anyway, and what is written of a
 *   message that is there (an edit, a reaction, a pin, its deletion, a mark of one's own on it) in the one that finds it
 *   (chat's `holdMessageById`): neither pays a round trip for it.
 * - What ends the workspace, or somebody's place in it, has the gate to itself and then the row for update
 *   (`holdWorkspacesAlone` takes both), which the count of its owners is made under: an erasure, a removal and a departure,
 *   a change of access by the directory or an administrator, the workspace's deletion and its purge.
 * - The gate and not the row alone, because a newcomer is let past whoever waits for a row and not past whoever waits at the
 *   gate: under steady work the ending never had its turn (D-139). So who comes while one waits there, waits too, and that
 *   wait is bounded, the row's with the gate's (`ALONE_WITHIN_MS`).
 * - The row for update and not for no key update: a message with a file holds the counters of its channel's members and
 *   writes the workspace's row last, and it is their keys on the row that keep it and a removal of one of them in one order.
 *
 * **A row that names nobody is no way round the gate**, since its foreign keys lock the workspace and whoever wrote it, when it
 * is written and not before. An edit holds its message and then wants the workspace; a reaction holds the account of whoever
 * reacts and then wants the message. With a hand-over, which has the workspace and wants the accounts of its owners, the three
 * waited in a circle (#3198); a thread resolved, which holds the message's author by the notice and then wants the workspace,
 * and the erasure of that author needed no third.
 * So every message, what is written of one and projects' every write go through the gate, and a test that finds one that did not
 * fails (`packages/db/src/testing/session-order.ts`). The marks of what was read need none: they want neither the workspace nor
 * an account. **Not held to it yet**: what chat writes of a channel and not of a message (who is in it, its bookmarks, an
 * incident) and a message put off to be sent later.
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

interface HeldSessions<T> {
  /** Every session the person has, each of them held. */
  readonly sessionIds: readonly string[];
  /** What `rest` answered. */
  readonly rest: T;
}

/** How often the locks are taken before the act is refused as busy. */
const HOLDING_ATTEMPTS_MAX = 10;

/**
 * The person's sessions, held without waiting for any; nothing where somebody else has one of them. The held ones are counted
 * against all of them and not joined to them: the planner may not know yet how many there are, and then compares each with each.
 */
const sessionsHeldNow = async (
  transaction: Transaction,
  userId: string,
): Promise<readonly string[] | undefined> => {
  const theirs = await transaction
    .with('free', (query) =>
      query
        .selectFrom('sessions')
        .select('id')
        .where('user_id', '=', userId)
        .forUpdate()
        .skipLocked(),
    )
    .selectNoFrom((eb) => [
      eb
        .selectFrom('free')
        .select(sql<string[]>`coalesce(array_agg(id), '{}')`.as('ids'))
        .as('held'),
      eb
        .selectFrom('sessions')
        .select(sql<number>`count(*)::int`.as('count'))
        .where('user_id', '=', userId)
        .as('all'),
    ])
    .executeTakeFirstOrThrow();
  const held = theirs.held ?? [];
  return held.length === theirs.all ? held : undefined;
};

/**
 * Holds every session of the person and then what comes after them in the order: `rest`, which ends with the person's row
 * where the act takes it. For whoever ends the sessions after: none is waited for then.
 *
 * A session made while `rest` waited is taken if it is free. One that is at work is not waited for: its request may want what
 * is held here. All of it is let go, and taken again in the order with that one among them. So `rest` may run more than
 * once, each time as if it never had: it does nothing outside the database.
 */
export const holdSessionsWith = async <T>(
  transaction: Transaction,
  userId: string,
  rest: () => Promise<T>,
): Promise<HeldSessions<T>> => {
  // The name does not say `sessions`: a raw statement that does is refused where the sign-in library writes.
  await sql`savepoint before_the_person`.execute(transaction);
  for (let attempt = 0; attempt < HOLDING_ATTEMPTS_MAX; attempt += 1) {
    await holdSessionsOf(transaction, userId);
    const answer = await rest();
    const sessionIds = await sessionsHeldNow(transaction, userId);
    if (sessionIds !== undefined) return { sessionIds, rest: answer };
    await sql`rollback to savepoint before_the_person`.execute(transaction);
  }
  // Nothing is changed, and it may be asked again.
  throw new AppError({
    code: 'DATABASE_UNAVAILABLE',
    message: 'This account is busy right now. Try again shortly.',
  });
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
 * Ends every session of the person, or every one but `keeping`, and says which. All of them are held by now, and the person's
 * row with them (`holdSessionsWith`): there is none to wait for.
 */
export const endSessionsOf = async (
  executor: Executor,
  userId: string,
  keeping?: string,
): Promise<readonly string[]> => {
  const theirs = executor.deleteFrom('sessions').where('user_id', '=', userId);
  const ended = await (keeping === undefined ? theirs : theirs.where('id', '<>', keeping))
    .returning('id')
    .execute();
  return ended.map((session) => session.id);
};
