/** A test that stands still says what it waited for (#2937): each kind of wait made on purpose, and read back. */
import { afterAll, describe, expect, jest, spyOn, test } from 'bun:test';
import { sql } from 'kysely';
import pg from 'pg';
import {
  cloneIntegrationDatabase,
  closeIntegrationDatabase,
  integrationDatabase,
} from '../testing';
import { AGAIN_AFTER_MS, inLog, LOOK_AFTER_MS, stallWatch } from './stall-watch';

/** Long enough for the wait to have begun, short enough for this file. */
const SOON_MS = 150;

const databaseUrl = (): string => process.env['DATABASE_URL'] ?? '';

afterAll(async () => {
  await closeIntegrationDatabase();
});

/** What a look says: what this process knows, and the answers of the thread pool, the disk and the server. */
const PARTS = 4;

interface Look {
  readonly url?: string;
  /** One more where a connection is still opening: the server's second answer. */
  readonly parts?: number;
}

/** What is said of a test that stands, after what `first` does, until all of the look has been said. */
const saidOf = async (
  first = (): void => undefined,
  { url = databaseUrl(), parts = PARTS }: Look = {},
): Promise<string> => {
  const said: string[] = [];
  const whole = Promise.withResolvers<undefined>();
  const watch = stallWatch(
    url,
    (seen) => {
      said.push(seen);
      if (said.length === parts) whole.resolve(undefined);
    },
    SOON_MS,
  );
  watch.begin();
  first();
  await whole.promise;
  watch.end();
  return said.join('\n');
};

describe('integration: a test that stands still', () => {
  test('behind a lock: which statement, for how long, and who holds it', async () => {
    const key = 293_701;
    const said = await integrationDatabase()
      .connection()
      .execute(async (holder) => {
        const { rows } = await sql<{ pid: number }>`
          select pg_backend_pid() as pid from pg_advisory_lock(${key})`.execute(holder);
        const waiting = sql`select pg_advisory_lock(${key}), pg_advisory_unlock(${key})`.execute(
          integrationDatabase(),
        );
        const seen = await saidOf();
        await sql`select pg_advisory_unlock(${key})`.execute(holder);
        await waiting;
        return { seen, holder: String(rows[0]?.pid) };
      });
    expect(said.seen).toContain('running, 0 behind it: select pg_advisory_lock($1)');
    expect(said.seen).toMatch(
      new RegExp(`active for \\d+ ms, Lock:advisory, behind ${said.holder}: select pg_advisory`),
    );
  });

  /**
   * Runs `during` with a connection the server has begun and cannot finish: its database is being renamed in a transaction
   * that stays open until `letGo`. A lock and no delay of the server's (`post_auth_delay`): that is one sleep, and any
   * neighbour's CREATE or DROP DATABASE ends it, because it signals every connection.
   */
  const whileOneOpens = async (
    during: (pid: string, letGo: () => Promise<void>) => Promise<void>,
  ): Promise<void> => {
    const cloned = await cloneIntegrationDatabase();
    const database = new URL(cloned.connectionString).pathname.slice(1);
    const holder = new pg.Client({ connectionString: databaseUrl() });
    const client = new pg.Client({ connectionString: cloned.connectionString });
    try {
      await holder.connect();
      await holder.query(`begin; alter database "${database}" rename to "${database}_held"`);
      const opened = client.connect();
      let pid: string | undefined;
      while (pid === undefined) {
        const { rows } = await holder.query<{ pid: string }>(
          `select pid::text from pg_locks where locktype = 'object' and not granted
              and pg_backend_pid() = any(pg_blocking_pids(pid))`,
        );
        pid = rows[0]?.pid;
      }
      const letGo = async (): Promise<void> => {
        await holder.query('rollback');
        await opened;
      };
      await during(pid, letGo);
      await letGo();
    } finally {
      await holder.end();
      await client.end();
      await cloned.drop();
    }
  };

  /** For how long that connection has been opening, at each look that saw it; the neighbours' are not asked for. */
  const agesOf = (pid: string, said: string): number[] => {
    const line = new RegExp(
      `^  ${pid} on no database yet: starting for (\\d+) ms, Lock:object, behind \\d+: locks: .*object RowExclusiveLock waited for`,
      'gm',
    );
    return [...said.matchAll(line)].map(([, ms]) => Number(ms));
  };

  test('for a connection that is still opening: since when, its locks, and that it is there half a second later', async () => {
    await whileOneOpens(async (pid) => {
      const said = await saidOf(undefined, { parts: PARTS + 1 });
      expect(said).toMatch(/server, 500 ms later: [1-9]\d* of \d+ still opening/);
      const [first = 0, second = 0, ...more] = agesOf(pid, said);
      expect(first).toBeGreaterThan(0);
      expect(second - first).toBeGreaterThanOrEqual(AGAIN_AFTER_MS - 1);
      expect(more).toEqual([]);
    });
  });

  test('a connection that was only passing is not there the second time', async () => {
    await whileOneOpens(async (pid, letGo) => {
      // The watch keeps the timers it finds when it is made: its pause before the second look ends when the connection is open.
      const { setTimeout: later } = globalThis;
      globalThis.setTimeout = ((run: () => void, ms: number) =>
        ms === AGAIN_AFTER_MS ? letGo().then(run) : later(run, ms)) as unknown as typeof setTimeout;
      const handBack = (): void => {
        globalThis.setTimeout = later;
      };
      const said = await saidOf(handBack, { parts: PARTS + 1 }).finally(handBack);
      expect(said).toMatch(/server, 500 ms later: \d+ of [1-9]\d* still opening/);
      expect(agesOf(pid, said)).toHaveLength(1);
    });
  });

  test('for a connection of a pool that has lent them all', async () => {
    const { promise: enough, resolve: letGo } = Promise.withResolvers<undefined>();
    const lent = Array.from({ length: 4 }, async () => {
      await integrationDatabase()
        .connection()
        .execute(() => enough);
    });
    const fifth = sql`select 1`.execute(integrationDatabase());
    const said = await saidOf();
    letGo(undefined);
    await Promise.all([...lent, fifth]);
    expect(said).toContain('4 of at most 4 lent, 0 still opening, 1 waiting for one');
  });

  test('for nothing the database knows of: the pools, the threads and the server say so', async () => {
    const said = await saidOf();
    expect(said).toContain('pools: nothing lent, opening or waited for');
    expect(said).toMatch(/thread pool: answered in \d+ ms/);
    expect(said).toMatch(/disk: made and removed a directory in \d+ ms/);
    expect(said).toMatch(/^server:/m);
    expect(said).toMatch(/it ended \d+ ms after the look$/);
  });

  test('because its own loop was held: how late the look came, and the processor it used', async () => {
    const said = await saidOf(() => {
      const until = performance.now() + SOON_MS * 3;
      while (performance.now() < until);
    });
    const [, after = '0'] = /not ended after (\d+) ms/.exec(said) ?? [];
    expect(Number(after)).toBeGreaterThanOrEqual(SOON_MS * 3);
  });

  test('a server that cannot be asked is said, and fails nothing', async () => {
    const said = await saidOf(undefined, { url: 'postgres://nobody@127.0.0.1:1/none' });
    expect(said).toContain('server: could not be asked');
    // A name with two addresses fails with one error for both, whose own message is empty.
    const named = await saidOf(undefined, { url: 'postgres://nobody@localhost:1/none' });
    expect(named).toMatch(/server: could not be asked \(.*ECONNREFUSED/);
  });

  test('a connection of the look’s own that is lost after its answer ends nothing', async () => {
    const { end } = pg.Client.prototype as unknown as { end: () => Promise<void> };
    const lost = Promise.withResolvers<undefined>();
    const ending = spyOn(pg.Client.prototype, 'end').mockImplementation(async function (
      this: pg.Client,
    ): Promise<void> {
      this.emit('error', new Error('terminating connection due to administrator command'));
      lost.resolve(undefined);
      await end.call(this);
    });
    try {
      const said = await saidOf();
      // Later than the answer where a neighbour was opening one: the look then asks a second time.
      await lost.promise;
      expect(said).toMatch(/^server:/m);
      expect(said).not.toContain('failed');
    } finally {
      ending.mockRestore();
    }
  });

  test('a look that fails is said, and does not fail the test it looks at', async () => {
    const failed = Promise.withResolvers<string>();
    let full = true;
    const watch = stallWatch(
      databaseUrl(),
      (seen) => {
        if (!full) {
          failed.resolve(seen);
          return;
        }
        full = false;
        throw new Error('the log takes nothing');
      },
      SOON_MS,
    );
    watch.begin();
    expect(await failed.promise).toBe('the look itself failed: Error: the log takes nothing');
    watch.end();
  });

  test('nothing is said of a test that ends in time', () => {
    jest.useFakeTimers();
    try {
      const said: string[] = [];
      const watch = stallWatch(databaseUrl(), (seen) => {
        said.push(seen);
      });
      watch.begin();
      jest.advanceTimersByTime(LOOK_AFTER_MS - 1);
      watch.end();
      jest.advanceTimersByTime(LOOK_AFTER_MS);
      expect(said).toEqual([]);
      // The control: one that has not ended by then is looked at.
      watch.begin();
      jest.advanceTimersByTime(LOOK_AFTER_MS);
      expect(said).toHaveLength(1);
      watch.end();
    } finally {
      jest.useRealTimers();
    }
  });

  test('every line in the log carries the watch’s name', () => {
    const written: string[] = [];
    inLog((line) => written.push(line))('pools: none\nserver: idle');
    expect(written).toEqual(['stall-watch: pools: none\nstall-watch: server: idle\n']);
  });

  test('the preload puts the watch around every test: a run with one that never ends has it in its log', async () => {
    // In a database of its own: the statement that stands holds a snapshot for its seven seconds, and a neighbour's
    // CREATE INDEX CONCURRENTLY in the same database waits for that to end.
    const cloned = await cloneIntegrationDatabase();
    try {
      const run = Bun.spawnSync(
        ['bun', '--no-env-file', 'test', 'packages/db/src/testing/stall-watch-probe.test.ts'],
        {
          cwd: new URL('../../../..', import.meta.url).pathname,
          env: {
            ...process.env,
            PURLAY_STALL_PROBE: '1',
            DATABASE_URL: cloned.connectionString,
          },
        },
      );
      const said = run.stdout.toString() + run.stderr.toString();
      expect(run.exitCode).toBe(1);
      expect(said).toContain('this test timed out after 5000ms');
      expect(said).toContain('stall-watch: a test has not ended after');
      expect(said).toContain('running, 0 behind it: select pg_sleep(7)');
      expect(said).toContain(
        `on ${new URL(cloned.connectionString).pathname.slice(1)}: active for`,
      );
      expect(said).toMatch(/stall-watch: it ended \d+ ms after the look/);
    } finally {
      await cloned.drop();
    }
  }, 60_000);
});
