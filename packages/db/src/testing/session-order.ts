/**
 * Holds every test to the order of `apps/api/src/modules/auth/person-locks.ts`, in two rules.
 *
 * - **The session first.** A row of the trail that names a session locks it, so its transaction must have taken that session
 *   before, and before it locked or wrote anything else. One that did not waits for an erasure or a password reset that waits
 *   for it, and the database ends one of the two, which answers 500.
 * - **The workspace's gate before its rows.** Every table projects owns is of a workspace, so what a transaction locks or
 *   writes there, it takes after a workspace's gate (`workspace-gate.ts`), which an erasure and a removal wait for. The tables
 *   are read from `TABLE_OWNERS`, which a table that is not in it does not compile without and which is held to the database.
 *   Of chat's the messages and what is written of one are held to it (#2757, #3198). The gate is taken before the workspace's
 *   row, and nobody who holds it with others asks for it alone. Who holds a person's account for update is past the gates: an
 *   erasure takes those of every workspace that knows the person first, and for some there is none.
 *
 * It reads the statements as the driver is given them: any test that reaches a new handler holds it to this, and nothing
 * of it is in what ships. `watch-session-order.ts` puts it there.
 *
 * What it does not see, and a review still has to: a write by one statement outside a transaction; a write no test reaches;
 * whether the gate taken is that of the workspace the row is in, since a statement seldom says which that is; and whether what
 * is of no workspace (a person, a membership) was locked before the gate, or a session after it.
 */

import { AsyncLocalStorage } from 'node:async_hooks';
import { TABLE_OWNERS } from '../table-owners';
import { gateAskedBy, WORKSPACE_OF_THE_ROW, type GateHold } from '../workspace-gate';

/** Set while `withRollback` runs: what is prepared and what is tried share one transaction there. */
export const testsOwnTransaction = new AsyncLocalStorage<true>();

const programsTransaction = new AsyncLocalStorage<true>();

/** Runs what opens a transaction as the program does (`openTransaction`), and not as a test that prepares or holds something. */
export const asTheProgram = async <T>(open: () => Promise<T>): Promise<T> =>
  await programsTransaction.run(true, open);

/** What is held, which a rollback to a savepoint lets go as far as it was taken after it. */
interface Locks {
  /** The first lock or write that was not of a session. */
  readonly other: string | undefined;
  /** Each session held by its id, and each person all of whose sessions are, with what was locked before it. */
  readonly held: ReadonlyMap<unknown, string | undefined>;
  /** How each workspace's gate is held, by the workspace's id. */
  readonly gates: ReadonlyMap<unknown, GateHold>;
  /** The first lock of a workspace's row. */
  readonly workspaceRow: string | undefined;
  /** Whether a person's account is held for update, as whoever ends it holds it. */
  readonly endsAPerson: boolean;
}

/** What a transaction, or an act inside a test's own, has done so far, as far as the order is concerned. */
interface Watched {
  locks: Locks;
  /** What was held at each savepoint, by its name. */
  readonly savepoints: Map<string, Locks>;
  /** A test's own transaction makes its people and its rows before the request it tries: only that they are held can be asked. */
  testsOwn: boolean;
  /** The program opened it, so the gate is asked for: not what a test prepares or holds, nor one statement by itself. */
  readonly programs: boolean;
}

const NOTHING_HELD: Locks = {
  other: undefined,
  held: new Map(),
  gates: new Map(),
  workspaceRow: undefined,
  endsAPerson: false,
};

export const watchTransaction = (): Watched => ({
  locks: NOTHING_HELD,
  savepoints: new Map(),
  testsOwn: testsOwnTransaction.getStore() === true,
  programs: programsTransaction.getStore() === true,
});

/** A statement by itself holds nothing while it asks for the next thing. */
export const watchStatement = (): Watched => ({ ...watchTransaction(), programs: false });

const act = new AsyncLocalStorage<Watched>();

/**
 * Runs what joins a test's own transaction as the transaction it would have been: it begins with nothing held, whatever the
 * act before it held. What joins inside of it is part of it.
 */
export const asAnActOfItsOwn = async <T>(body: () => Promise<T>): Promise<T> =>
  act.getStore() === undefined
    ? await act.run({ ...watchTransaction(), testsOwn: false, programs: true }, body)
    : await body();

/** Whom a statement of the transaction is judged with: the act it is part of, where it is one of a test's own. */
export const actOf = (transaction: Watched): Watched =>
  transaction.testsOwn ? (act.getStore() ?? transaction) : transaction;

const TRAIL = /^\s*insert into "(?:audit_log|server_audit_log)" \(([^)]*)\)/i;
const LOCKS = /\bfor (?:no key )?update\b|\bfor (?:key )?share\b/i;
const WRITES = /^\s*(?:insert|update|delete|merge)\b/i;
const SESSIONS = /\b(?:from|join)\s+"?sessions"?(?![\w"])/i;
const WORKSPACE_ROW = /\bfrom\s+"?workspaces"?(?![\w"])/i;
const SAVEPOINT = /^\s*(rollback to )?savepoint (\w+)/i;
const PERSON_FOR_UPDATE = /\bfrom\s+"?users"?(?![\w"]).*\bfor update\b/is;

/**
 * Of chat, the messages and what somebody writes of one: each holds the message, a membership or the writer's account and then
 * wants the workspace by its keys, where whoever ends a place in it has that and wants one of those (#3198). And they come
 * without a pause where many write, and an ending needs its turn among them (#2757). Not in it: a reminder, which the sweep of
 * expired guests takes stepping over every held row, the workspace's too, so that it never waits.
 */
const OF_A_MESSAGE = [
  'messages',
  'mentions',
  'message_versions',
  'content_reports',
  'hidden_messages',
  'pinned_messages',
  'reactions',
  'saved_messages',
  'thread_follows',
] as const satisfies readonly (keyof typeof TABLE_OWNERS)[];

const OF_PROJECTS = Object.entries(TABLE_OWNERS)
  .filter(([, owner]) => owner === 'projects')
  .map(([table]) => table);
const OF_A_WORKSPACE = [...OF_PROJECTS, ...OF_A_MESSAGE].join('|');
/** What a statement writes, in a part named by `with` as well, and what a locking one locks. */
const WRITES_IN_A_WORKSPACE = new RegExp(
  `\\b(?:insert into|update|delete from|merge into)\\s+"?(?:${OF_A_WORKSPACE})"?(?![\\w"])`,
  'i',
);
const READS_OF_PROJECTS = new RegExp(`\\bfrom\\s+"?(?:${OF_PROJECTS.join('|')})"?(?![\\w"])`, 'i');
const READS_OF_A_MESSAGE = new RegExp(
  `\\bfrom\\s+"?(?:${OF_A_MESSAGE.join('|')})"?(?![\\w"])`,
  'i',
);
/** The jobs that follow chat's messages over all workspaces at once: they take what is free, and want nothing after it. */
const WAITS_FOR_NOBODY = /\b(?:skip locked|nowait)\b/i;

const locksInAWorkspace = (statement: string): boolean =>
  LOCKS.test(statement) &&
  (READS_OF_PROJECTS.test(statement) ||
    (READS_OF_A_MESSAGE.test(statement) && !WAITS_FOR_NOBODY.test(statement)));

const shown = (statement: string): string => statement.replaceAll(/\s+/g, ' ').trim().slice(0, 120);

/** What is wrong with a row of the trail that names this session and this person, or nothing. */
const wrongWith = (watched: Watched, session: unknown, actor: unknown): string | undefined => {
  const { held } = watched.locks;
  const holds = [session, actor].filter((key) => held.has(key));
  if (holds.length === 0) return 'the trail names a session its transaction does not hold';
  const before = holds.map((key) => held.get(key));
  if (watched.testsOwn || before.includes(undefined)) return undefined;
  return `the session the trail names was taken after another lock: ${before[0] ?? ''}`;
};

/** Follows a workspace's gate, and says what is wrong with how it is taken, or nothing. */
const followGate = (watched: Watched, workspace: unknown, hold: GateHold): string | undefined => {
  const { gates, workspaceRow } = watched.locks;
  // Whoever got the gate by the row it found has that of the workspace it goes on to name.
  const held = gates.get(workspace) ?? gates.get(WORKSPACE_OF_THE_ROW);
  if (held === undefined && workspaceRow !== undefined && watched.programs)
    return `a workspace’s gate was taken after its row: ${workspaceRow}`;
  // A test's own transaction writes the messages it prepares and then ends whom it tries, which no request does in one.
  if (held === 'with others' && hold === 'alone' && !watched.testsOwn)
    return 'a workspace’s gate held with others was asked for alone, which two at once would wait for in a circle';
  watched.locks = {
    ...watched.locks,
    gates: new Map([...gates, [workspace, held === 'alone' ? held : hold]]),
  };
  return undefined;
};

/** Keeps what is held at a savepoint, and goes back to it as the database does; answers whether the statement was one. */
const followSavepoint = (watched: Watched, statement: string): boolean => {
  const [, back, name] = SAVEPOINT.exec(statement) ?? [];
  if (name === undefined) return false;
  if (back === undefined) watched.savepoints.set(name, watched.locks);
  else watched.locks = watched.savepoints.get(name) ?? watched.locks;
  return true;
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
  const gate = gateAskedBy(statement, parameters);
  if (gate !== undefined) {
    // One that only tries is followed as if it had got it: who did not, asks in a statement of its own before going on.
    const wrong = followGate(watched, gate.workspace, gate.hold);
    if (wrong !== undefined || !gate.tried) return wrong;
  }
  if (followSavepoint(watched, statement)) return undefined;
  const { other, held, gates, workspaceRow, endsAPerson } = watched.locks;
  const locks = LOCKS.test(statement);
  const writesInAWorkspace = WRITES_IN_A_WORKSPACE.test(statement);
  const writes = writesInAWorkspace || WRITES.test(statement);
  if (/^\s*insert into "sessions"/i.test(statement)) watched.testsOwn = true;
  else if (locks && SESSIONS.test(statement)) {
    const taken = parameters.filter((key) => !held.has(key)).map((key) => [key, other] as const);
    watched.locks = { ...watched.locks, held: new Map([...held, ...taken]) };
  } else if (locks || writes) {
    const aRowOfItsOwn = locks && WORKSPACE_ROW.test(statement) ? shown(statement) : undefined;
    const ends = endsAPerson || PERSON_FOR_UPDATE.test(statement);
    watched.locks = {
      ...watched.locks,
      other: other ?? shown(statement),
      workspaceRow: workspaceRow ?? aRowOfItsOwn,
      endsAPerson: ends,
    };
    const inAWorkspace = writesInAWorkspace || locksInAWorkspace(statement);
    if (inAWorkspace && gates.size === 0 && !ends && watched.programs)
      return `a workspace’s rows were taken without its gate: ${shown(statement)}`;
  }
  return undefined;
};
