/**
 * What a test that stands still was waiting for, said in the run's own log (#2937).
 *
 * A test that ends at its five seconds says only that. The next one says more: one look, a second before the limit, at
 * what this process has open with the database, whether its event loop, its thread pool and the disk still answer, how
 * much processor it had, and what the server says of every connection. When the test then ends, how long after the look:
 * one that had stood for seconds and goes on within milliseconds was woken by the look, and had missed what it waited for.
 *
 * The first connection to a fresh clone makes a file on the server (`pg_internal.init`), which PostgreSQL names no wait
 * for. A disk that takes no new file therefore reads as a connection that is `starting` and waits for nothing: such a one
 * is looked at twice, and the look makes a directory of its own to say whether the disk took that.
 *
 * One timer a test and no beat: a beat would wake a loop that sleeps past what is ready, and hide it.
 */
import { scrypt } from 'node:crypto';
import { mkdtemp, rmdir } from 'node:fs/promises';
import { availableParallelism, loadavg, tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import pg from 'pg';

/** A second before a test's limit, so that it is said while the test still stands. */
export const LOOK_AFTER_MS = 4_000;

/** How long the server is given to answer the look: together with it, less than a test's limit. */
const ANSWER_WITHIN_MS = 500;

/** How long after the first look a connection that was still opening is looked at again. */
export const AGAIN_AFTER_MS = 500;

const STATEMENT_SHOWN = 160;

/** A pool as the driver keeps it: which connections it has, and what each is running, is not in its types. */
interface PoolInside extends pg.Pool {
  readonly _clients: readonly {
    readonly _connecting: boolean;
    readonly _activeQuery?: { readonly text?: string } | null;
    readonly _queryQueue: readonly unknown[];
  }[];
}

/** The pools somebody has asked for a connection and nobody has ended. */
const poolsInUse = new Set<PoolInside>();

/** Remembers each pool from its first connection on. Called once, by the preload. */
export const rememberPools = (): void => {
  const pool = pg.Pool.prototype as unknown as { connect: (...given: unknown[]) => unknown };
  const { connect } = pool;
  pool.connect = function (this: PoolInside, ...given: unknown[]): unknown {
    if (!poolsInUse.has(this)) {
      for (const known of poolsInUse) if (known.ended) poolsInUse.delete(known);
      poolsInUse.add(this);
    }
    return connect.apply(this, given);
  };
};

const shown = (statement: string): string =>
  statement.replaceAll(/\s+/g, ' ').trim().slice(0, STATEMENT_SHOWN);

const databaseOf = ({ options }: pg.Pool): string =>
  options.connectionString === undefined
    ? (options.database ?? 'unnamed')
    : new URL(options.connectionString).pathname.slice(1);

/** What each pool waits for or has lent; a pool whose connections all lie idle says nothing. */
const poolsAtWork = (): string[] =>
  [...poolsInUse].flatMap((pool) => {
    const lent = pool.totalCount - pool.idleCount;
    if (pool.ended || (lent === 0 && pool.waitingCount === 0)) return [];
    const opening = pool._clients.filter((client) => client._connecting).length;
    const running = pool._clients.flatMap(({ _activeQuery, _queryQueue }) =>
      _activeQuery === null || _activeQuery === undefined
        ? []
        : [`  running, ${String(_queryQueue.length)} behind it: ${shown(_activeQuery.text ?? '')}`],
    );
    return [
      `pool of ${databaseOf(pool)}: ${String(lent)} of at most ${String(pool.options.max)} lent, ` +
        `${String(opening)} still opening, ${String(pool.waitingCount)} waiting for one`,
      ...running,
    ];
  });

/** Whether the threads that hash a password still take work. */
const threadPool = async (): Promise<string> => {
  const asked = performance.now();
  await promisify(scrypt)('look', 'look', 16);
  return `thread pool: answered in ${(performance.now() - asked).toFixed(0)} ms`;
};

/** Whether the disk takes a new entry: what a first connection to a clone, a clone, a drop and a `git` all need of it. */
const disk = async (): Promise<string> => {
  const asked = performance.now();
  await rmdir(await mkdtemp(join(tmpdir(), 'stall-watch-')));
  return `disk: made and removed a directory in ${(performance.now() - asked).toFixed(0)} ms`;
};

interface Backend {
  readonly pid: number;
  /** None while it opens: the server says the database once the connection is ready. */
  readonly database: string | null;
  readonly state: string;
  readonly wait: string | null;
  readonly ms: string;
  readonly blockers: readonly number[];
  readonly locks: readonly string[];
  readonly query: string;
}

/**
 * Every connection that is not idle, this process's and its neighbours': those still opening first, with their locks, then
 * the oldest transaction. One that opens has changed no state yet, so its time is counted from its start.
 */
const BACKENDS = `
  select pid, datname as database, state, wait_event_type || ':' || wait_event as wait,
         round(extract(epoch from clock_timestamp() - coalesce(state_change, backend_start)) * 1000)::text as ms,
         pg_blocking_pids(pid) as blockers, query,
         array(select concat_ws(' ', locktype, mode, case when granted then 'held' else 'waited for' end)
                 from pg_locks where pg_locks.pid = activity.pid and state = 'starting' order by 1) as locks
    from pg_stat_activity activity
   where backend_type = 'client backend' and pid <> pg_backend_pid() and state <> 'idle'
   order by state = 'starting' desc, xact_start limit 12`;

const isOpening = ({ state }: Backend): boolean => state === 'starting';

const backendSaid = (backend: Backend): string => {
  const { pid, database, state, wait, ms, blockers, locks, query } = backend;
  const behind = blockers.length === 0 ? '' : `, behind ${blockers.join(' and ')}`;
  const about = isOpening(backend) ? `locks: ${locks.join(', ') || 'none'}` : shown(query);
  return `  ${String(pid)} on ${database ?? 'no database yet'}: ${state} for ${ms} ms, ${wait ?? 'not waiting'}${behind}: ${about}`;
};

/** Why the server was not asked: a name with two addresses fails with an error whose own message is empty. */
const reasonOf = (error: unknown): string =>
  error instanceof AggregateError ? error.errors.map(String).join('; ') : String(error);

/**
 * What the server says of its connections, asked on one of the look's own: the pools may be what is full. A connection
 * that was still opening is asked after once more: most are only passing, and the one that stands is there both times.
 */
const server = async (
  connectionString: string,
  say: (seen: string) => void,
  pause: (ms: number) => Promise<void>,
): Promise<void> => {
  const client = new pg.Client({
    connectionString,
    connectionTimeoutMillis: ANSWER_WITHIN_MS,
    query_timeout: ANSWER_WITHIN_MS,
  });
  // A connection lost after its answer is nobody's: without a listener it would end the run.
  client.on('error', () => undefined);
  try {
    await client.connect();
    const { rows } = await client.query<Backend>(BACKENDS);
    say(
      rows.length === 0
        ? 'server: every connection is idle'
        : ['server:', ...rows.map(backendSaid)].join('\n'),
    );
    const opening = new Set(rows.filter(isOpening).map(({ pid }) => pid));
    if (opening.size === 0) return;
    await pause(AGAIN_AFTER_MS);
    const again = await client.query<Backend>(BACKENDS);
    const still = again.rows.filter((backend) => isOpening(backend) && opening.has(backend.pid));
    say(
      [
        `server, ${String(AGAIN_AFTER_MS)} ms later: ${String(still.length)} of ${String(opening.size)} still opening`,
        ...still.map(backendSaid),
      ].join('\n'),
    );
  } catch (error) {
    say(`server: could not be asked (${reasonOf(error)})`);
  } finally {
    void client.end();
  }
};

export interface StallWatch {
  /** Before each test. */
  readonly begin: () => void;
  /** After each test, one that ran out of its time included. */
  readonly end: () => void;
}

/** Writes what is seen so that every line of it is found by the watch's name. */
export const inLog =
  (write: (line: string) => unknown) =>
  (seen: string): void => {
    write(`${seen.replaceAll(/^/gm, 'stall-watch: ')}\n`);
  };

/** Looks once at a test that has not ended `after` ms from its beginning, and hands what it saw to `say`. */
export const stallWatch = (
  connectionString: string,
  say: (seen: string) => void,
  after = LOOK_AFTER_MS,
): StallWatch => {
  // The test may set the clock and the timers it finds; these are the ones from before it.
  const { setTimeout: later, clearTimeout: forget } = globalThis;
  const pause = async (ms: number): Promise<void> => {
    await new Promise<void>((resolve) => {
      later(resolve, ms);
    });
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lookedAt: number | undefined;

  const look = async (began: number, processor: NodeJS.CpuUsage): Promise<void> => {
    lookedAt = performance.now();
    const { user, system } = process.cpuUsage(processor);
    const pools = poolsAtWork();
    say(
      [
        `a test has not ended after ${(lookedAt - began).toFixed(0)} ms (asked for ${String(after)}; more is a loop that was held)`,
        `processor: this process used ${((user + system) / 1000).toFixed(0)} ms of it; load ${(loadavg()[0] ?? 0).toFixed(1)} on ${String(availableParallelism())} cores`,
        ...(pools.length === 0 ? ['pools: nothing lent, opening or waited for'] : pools),
        'the thread pool, the disk and the server are asked now: one that says nothing below did not answer',
      ].join('\n'),
    );
    await Promise.all([
      threadPool().then(say),
      disk().then(say),
      server(connectionString, say, pause),
    ]);
  };

  return {
    begin: (): void => {
      const began = performance.now();
      const processor = process.cpuUsage();
      lookedAt = undefined;
      timer = later(() => {
        // Whatever becomes of the look, the test it looks at is not to fail for it.
        look(began, processor).catch((error: unknown) => {
          say(`the look itself failed: ${String(error)}`);
        });
      }, after);
    },
    end: (): void => {
      forget(timer);
      if (lookedAt === undefined) return;
      say(`it ended ${(performance.now() - lookedAt).toFixed(0)} ms after the look`);
      lookedAt = undefined;
    },
  };
};
