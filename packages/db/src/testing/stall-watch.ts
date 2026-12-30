/**
 * What a test that stands still was waiting for, said in the run's own log (#2937).
 *
 * A test that ends at its five seconds says only that. The next one says more: one look, a second before the limit, at
 * what this process has open with the database, whether its event loop and its thread pool still answer, how much
 * processor it had, and what the server says of every connection. When the test then ends, how long after the look: one
 * that had stood for seconds and goes on within milliseconds was woken by the look, and had missed what it waited for.
 *
 * One timer a test and no beat: a beat would wake a loop that sleeps past what is ready, and hide it.
 */
import { scrypt } from 'node:crypto';
import { availableParallelism, loadavg } from 'node:os';
import { promisify } from 'node:util';
import pg from 'pg';

/** A second before a test's limit, so that it is said while the test still stands. */
export const LOOK_AFTER_MS = 4_000;

/** How long the server is given to answer the look: together with it, less than a test's limit. */
const ANSWER_WITHIN_MS = 500;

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

interface Backend {
  readonly pid: number;
  readonly database: string;
  readonly state: string;
  readonly wait: string | null;
  readonly ms: string;
  readonly blockers: readonly number[];
  readonly query: string;
}

/** Every connection that is not idle, this process's and its neighbours', the oldest transaction first. */
const BACKENDS = `
  select pid, datname as database, state, wait_event_type || ':' || wait_event as wait,
         round(extract(epoch from clock_timestamp() - state_change) * 1000)::text as ms,
         pg_blocking_pids(pid) as blockers, query
    from pg_stat_activity
   where backend_type = 'client backend' and pid <> pg_backend_pid() and state <> 'idle'
   order by xact_start limit 12`;

const backendSaid = ({ pid, database, state, wait, ms, blockers, query }: Backend): string => {
  const behind = blockers.length === 0 ? '' : `, behind ${blockers.join(' and ')}`;
  return `  ${String(pid)} on ${database}: ${state} for ${ms} ms, ${wait ?? 'not waiting'}${behind}: ${shown(query)}`;
};

/** What the server says of its connections, asked on one of the look's own: the pools may be what is full. */
const server = async (connectionString: string): Promise<string> => {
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
    return rows.length === 0
      ? 'server: every connection is idle'
      : ['server:', ...rows.map(backendSaid)].join('\n');
  } catch (error) {
    return `server: could not be asked (${error instanceof Error ? error.message : String(error)})`;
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
        'the thread pool and the server are asked now: one that says nothing below did not answer',
      ].join('\n'),
    );
    await Promise.all([threadPool().then(say), server(connectionString).then(say)]);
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
