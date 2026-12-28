/**
 * Holds every test that writes an audit trail to the order of `apps/api/src/modules/auth/person-locks.ts`. A row of the
 * trail that names a session locks it, so its transaction must have taken that session before, and before it locked or
 * wrote anything else. One that did not waits for an erasure or a password reset that waits for it, and the database ends
 * one of the two, which answers 500.
 *
 * It reads the statements as the driver is given them: any test that reaches a new handler holds it to this, and nothing
 * of it is in what ships. `watch-session-order.ts` puts it there.
 */

import { AsyncLocalStorage } from 'node:async_hooks';

/** Set while `withRollback` runs: what is prepared and what is tried share one transaction there. */
export const testsOwnTransaction = new AsyncLocalStorage<true>();

/** What a transaction, or an act inside a test's own, has done so far, as far as the order is concerned. */
interface Watched {
  /** The first lock or write that was not of a session. */
  other: string | undefined;
  /** Each session held by its id, and each person all of whose sessions are, with what was locked before it. */
  readonly held: Map<unknown, string | undefined>;
  /** A test's own transaction makes its people and its rows before the request it tries: only that they are held can be asked. */
  testsOwn: boolean;
}

export const watchTransaction = (): Watched => ({
  other: undefined,
  held: new Map(),
  testsOwn: testsOwnTransaction.getStore() === true,
});

const act = new AsyncLocalStorage<Watched>();

/**
 * Runs what joins a test's own transaction as the transaction it would have been: it begins with nothing held, whatever the
 * act before it held. What joins inside of it is part of it.
 */
export const asAnActOfItsOwn = async <T>(body: () => Promise<T>): Promise<T> =>
  act.getStore() === undefined
    ? await act.run({ ...watchTransaction(), testsOwn: false }, body)
    : await body();

/** Whom a statement of the transaction is judged with: the act it is part of, where it is one of a test's own. */
export const actOf = (transaction: Watched): Watched =>
  transaction.testsOwn ? (act.getStore() ?? transaction) : transaction;

const TRAIL = /^\s*insert into "(?:audit_log|server_audit_log)" \(([^)]*)\)/i;
const LOCKS = /\bfor (?:no key )?update\b|\bfor (?:key )?share\b/i;
const WRITES = /^\s*(?:insert|update|delete|merge)\b/i;
const SESSIONS = /\b(?:from|join)\s+"?sessions"?(?![\w"])/i;

const shown = (statement: string): string => statement.replaceAll(/\s+/g, ' ').trim().slice(0, 120);

/** What is wrong with a row of the trail that names this session and this person, or nothing. */
const wrongWith = (watched: Watched, session: unknown, actor: unknown): string | undefined => {
  const holds = [session, actor].filter((key) => watched.held.has(key));
  if (holds.length === 0) return 'the trail names a session its transaction does not hold';
  const before = holds.map((key) => watched.held.get(key));
  if (watched.testsOwn || before.includes(undefined)) return undefined;
  return `the session the trail names was taken after another lock: ${before[0] ?? ''}`;
};

/** Follows one statement of the transaction, and says what is wrong with it, or nothing. */
export const followStatement = (
  watched: Watched,
  statement: string,
  parameters: readonly unknown[],
): string | undefined => {
  const trail = TRAIL.exec(statement)?.[1];
  if (trail !== undefined) {
    const columns = trail.split(',').map((column) => column.trim().replaceAll('"', ''));
    const session = columns.indexOf('session_id');
    const actor = columns.indexOf('actor_user_id');
    if (session < 0) return undefined;
    for (let row = 0; row < parameters.length; row += columns.length) {
      const named = parameters[row + session];
      if (named === null || named === undefined) continue;
      const wrong = wrongWith(watched, named, parameters[row + actor]);
      if (wrong !== undefined) return wrong;
    }
    return undefined;
  }
  if (/^\s*insert into "sessions"/i.test(statement)) watched.testsOwn = true;
  else if (SESSIONS.test(statement) && LOCKS.test(statement)) {
    for (const key of parameters) if (!watched.held.has(key)) watched.held.set(key, watched.other);
  } else if (LOCKS.test(statement) || WRITES.test(statement)) watched.other ??= shown(statement);
  return undefined;
};
