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

/**
 * The gate with others where nobody has it alone or waits to, as a condition of a statement that reads something else: it
 * costs no round trip. What the statement reads is as old as its beginning. Whoever holds the gate already has it again.
 */
export const workspaceGateTried = (workspaceId: string): RawBuilder<boolean> =>
  sql<boolean>`pg_try_advisory_xact_lock_shared(hashtextextended(${workspaceId}, ${WORKSPACE_GATE}))`;

/**
 * The same for a statement that finds out which workspace it is about: that of the row, by its column. **Selected and never a
 * condition**: what is selected is worked out for the rows the statement answers alone, and a condition may be for others.
 */
export const workspaceGateTriedOfRow = (column: string): RawBuilder<boolean> =>
  sql<boolean>`pg_try_advisory_xact_lock_shared(hashtextextended(${sql.ref(column)}::text, ${WORKSPACE_GATE}))`;

/** In place of a workspace's id, where the statement names it by a column of the row it finds. */
export const WORKSPACE_OF_THE_ROW = Symbol('the workspace of the row');

export interface GateAsked {
  readonly workspace: unknown;
  readonly hold: GateHold;
  /** Whether the statement only tries, and does something else as well. */
  readonly tried: boolean;
}

/** How a statement asks for a workspace's gate, or nothing where it does not. */
export const gateAskedBy = (
  statement: string,
  parameters: readonly unknown[],
): GateAsked | undefined => {
  const key = parameters.indexOf(WORKSPACE_GATE);
  if (key < 0) return undefined;
  if (statement.includes(`::text, $${String(key + 1)})`))
    return { workspace: WORKSPACE_OF_THE_ROW, hold: 'with others', tried: true };
  if (key < 1) return undefined;
  const workspace = parameters[key - 1];
  if (statement.includes('pg_try_advisory_xact_lock_shared('))
    return { workspace, hold: 'with others', tried: true };
  if (statement.includes('pg_advisory_xact_lock_shared('))
    return { workspace, hold: 'with others', tried: false };
  return statement.includes('pg_advisory_xact_lock(')
    ? { workspace, hold: 'alone', tried: false }
    : undefined;
};
