/**
 * A workspace's gate: a transaction's advisory lock, one per workspace, which whoever works in the workspace holds with
 * others and whoever ends it, or somebody's place in it, holds alone (`modules/auth/person-locks.ts` of the API says when).
 *
 * A lock of its own and not the workspace's row, because of who waits: PostgreSQL lets a newcomer have a row's `for key
 * share` past somebody who waits for it `for update`, so under steady work the one who ends a place never had a turn. An
 * advisory lock keeps a queue: whoever comes after the one who waits, waits too (D-139).
 *
 * The key is here, below the API, since the tests' watch over the driver (`testing/session-order.ts`) knows the gate by it.
 */
import { sql, type RawBuilder } from 'kysely';

/** What sets the gate's keys apart from every other advisory lock on a hashed id. */
export const WORKSPACE_GATE = 26_910_139;

export type GateHold = 'with others' | 'alone';

/** The one statement that takes the gate, and nothing with it: what it guards is read by a later one, or is as old as the wait. */
export const workspaceGate = (workspaceId: string, hold: GateHold): RawBuilder<unknown> =>
  hold === 'alone'
    ? sql`select pg_advisory_xact_lock(hashtextextended(${workspaceId}, ${WORKSPACE_GATE}))`
    : sql`select pg_advisory_xact_lock_shared(hashtextextended(${workspaceId}, ${WORKSPACE_GATE}))`;

/** How a statement takes a workspace's gate, or nothing where it does not. */
export const gateHoldOf = (
  statement: string,
  parameters: readonly unknown[],
): GateHold | undefined => {
  if (!parameters.includes(WORKSPACE_GATE)) return undefined;
  if (statement.includes('pg_advisory_xact_lock_shared(')) return 'with others';
  return statement.includes('pg_advisory_xact_lock(') ? 'alone' : undefined;
};
