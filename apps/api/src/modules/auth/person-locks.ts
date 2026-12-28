/**
 * The order in which the rows of a person's sign-in are locked, for everything that writes more than one kind of them.
 * Two acts that keep to it wait for each other; two that do not can each hold what the other waits for, and the database
 * then ends one of them, which answers 500 (#2600).
 *
 * 1. The server administrators' lock (`serializeServerAdministrators`).
 * 2. The person's **sessions**, by id: one, or all of them with `holdSessionsOf`. Ending them all keeps to it by itself.
 * 3. The **links sent to the address** (`magic-link:` in `verifications`), since whoever spends one holds it before a
 *    session is made; the counters, passports and native sign-in codes.
 * 4. The **workspaces** they are in, by id; an erasure also those they were in, which can let them in again.
 * 5. The person's **`users` row**. A session is made under it, so none is made for an account that is being erased or suspended.
 * 6. Their other **one-time rows** in `verifications` (a password reset, a second step, an identity that waits for a
 *    code), the setup's link for the administrator's address, then everything else that is theirs.
 *
 * A request that writes the trail names its session there, which locks it: one that takes a workspace or the person's row
 * takes its session first, by opening its transaction with `atomicallyAs`. A test that finds a row of the trail written
 * otherwise fails, whichever test it is (`packages/db/src/testing/session-order.ts`).
 *
 * What is done in a workspace takes the workspace at 4 before anybody named in it at 5, and before any row of theirs or any
 * row that says them: an item given to them, a channel they are added to, a notice they are told by. It is held for key
 * share, which every such write of the workspace may hold at once, and which an erasure, a removal and the workspace's
 * deletion wait for and are waited for by. `atomicallyIn` takes it with the session, in one statement; what has no session,
 * or learns which workspace it is about on the way, takes it with `holdWorkspace`. Who needs the row for more (a count
 * under it, a change of it) asks for that before anybody named, too.
 *
 * The hourly sweep (`sweepEmailSignIns`) takes rows of every kind in no order at all, so it steps over a held one and never
 * waits. The library's own sweep of `verifications` in the middle of a request is off for the same reason.
 *
 * `ingress/http/erasure-order.integration.test.ts` drives every writer beside an erasure and a password reset, and what
 * names or reaches somebody else beside the end of their account, of their membership and of the workspace.
 */
import type { Executor, Transaction } from '@purlay/db';

/** Holds the workspace against its deletion and against the end of anybody in it, until the transaction ends. */
export const holdWorkspace = async (
  transaction: Transaction,
  workspaceId: string,
): Promise<void> => {
  await transaction
    .selectFrom('workspaces')
    .select('id')
    .where('id', '=', workspaceId)
    .forKeyShare()
    .execute();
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
