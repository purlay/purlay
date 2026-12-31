/**
 * What a leased connection still sends once its holder's deadline has passed (#2661, D-82), and what becomes of a connection
 * that broke in somebody's hands. On a real server: whether anything was committed is asked of it.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { sql } from 'kysely';
import pg from 'pg';
import { executorOnPool, leasingExecutor, type DatabasePool, type Transaction } from './client';
import {
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  cloneIntegrationDatabase,
  closeIntegrationDatabase,
  type ClonedDatabase,
} from './testing';

const PAST = new Error('past its deadline');

let cloned: ClonedDatabase;
beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  await sql`create table written (n integer)`.execute(cloned.db);
}, CLONE_HOOK_MS);
afterAll(async () => {
  await cloned.drop();
  await closeIntegrationDatabase();
}, DROP_HOOK_MS);
beforeEach(async () => {
  await sql`truncate written`.execute(cloned.db);
});

const written = async (): Promise<number> =>
  (await sql`select n from written`.execute(cloned.db)).rows.length;

const write = async (transaction: Transaction, n: number): Promise<unknown> =>
  await sql`insert into written values (${n})`.execute(transaction);

interface Request {
  readonly database: DatabasePool;
  readonly passes: () => void;
  /** Every statement given to the driver, in order. */
  readonly sent: readonly string[];
}

/** A pool of one, and an executor on it whose deadline passes when the test says. */
const aRequest = async (
  body: (request: Request, pool: DatabasePool) => Promise<void>,
  { noConnectionFree = false } = {},
): Promise<void> => {
  const pool = new pg.Pool({ connectionString: cloned.connectionString, max: 1 });
  const sent: string[] = [];
  pool.on('connect', (client) => {
    client.on('error', () => undefined);
    const query = client.query.bind(client) as (...given: unknown[]) => unknown;
    client.query = ((...given: unknown[]) => {
      sent.push(String(given[0]));
      return query(...given);
    }) as typeof client.query;
  });
  pool.on('error', () => undefined);
  const database = executorOnPool(pool, 0, () => undefined);
  const controller = new AbortController();
  try {
    const leasing = leasingExecutor(database, () =>
      Promise.resolve({ signal: controller.signal, release: (): void => undefined }),
    );
    const passes = (): void => {
      // Where the cancellation would go nothing answers, as on a server that has no connection left to give.
      if (noConnectionFree) pool.options.connectionString = 'postgres://nobody@127.0.0.1:1/none';
      controller.abort(PAST);
    };
    await body({ database: leasing, passes, sent }, database);
  } finally {
    await database.destroy();
  }
};

const thrown = async (work: Promise<unknown>): Promise<unknown> =>
  await work.then(
    () => undefined,
    (error: unknown) => error,
  );

describe.each([
  { name: 'with a connection free to cancel by', noConnectionFree: false },
  { name: 'with no connection free', noConnectionFree: true },
])('integration: once the deadline has passed, $name', ({ noConnectionFree }) => {
  test('between two statements, the second is not sent and nothing is committed', async () => {
    await aRequest(
      async ({ database, passes, sent }) => {
        const done = database.transaction().execute(async (transaction) => {
          await write(transaction, 1);
          passes();
          await write(transaction, 2);
        });
        expect(await thrown(done)).toBe(PAST);
        expect(sent.map((statement) => statement.split(' ')[0])).toEqual([
          'begin',
          'insert',
          'rollback',
        ]);
      },
      { noConnectionFree },
    );
    expect(await written()).toBe(0);
  });

  test('after the last statement, no commit is sent', async () => {
    await aRequest(
      async ({ database, passes, sent }) => {
        const done = database.transaction().execute(async (transaction) => {
          await write(transaction, 1);
          passes();
        });
        expect(await thrown(done)).toBe(PAST);
        expect(sent.at(-1)).toBe('rollback');
        expect(sent).not.toContain('commit');
      },
      { noConnectionFree },
    );
    expect(await written()).toBe(0);
  });

  test('what goes on although a statement was refused commits nothing either', async () => {
    await aRequest(
      async ({ database, passes }) => {
        const done = database.transaction().execute(async (transaction) => {
          await write(transaction, 1);
          passes();
          await thrown(write(transaction, 2));
          return 'done';
        });
        expect(await thrown(done)).toBe(PAST);
      },
      { noConnectionFree },
    );
    expect(await written()).toBe(0);
  });

  test('the connection is the next holder’s, with nothing left of the transaction', async () => {
    await aRequest(
      async ({ database, passes }, pool) => {
        await thrown(
          database.transaction().execute(async (transaction) => {
            await write(transaction, 1);
            passes();
          }),
        );
        await pool.transaction().execute(async (transaction) => await write(transaction, 3));
      },
      { noConnectionFree },
    );
    expect(await written()).toBe(1);
  });
});

describe('integration: a connection that broke in somebody’s hands', () => {
  test.each(['a statement', 'a transaction'])('by %s: the next holder has another', async (by) => {
    await aRequest(async ({ database }, pool) => {
      const end = sql`select pg_terminate_backend(pg_backend_pid())`;
      const broken =
        by === 'a statement'
          ? end.execute(database)
          : database.transaction().execute(async (transaction) => await end.execute(transaction));
      // Asked for before the first gives its connection back, so it is handed over at once.
      const next = sql<{ one: number }>`select 1 as one`.execute(pool);
      expect(await thrown(broken)).toBeInstanceOf(Error);
      expect((await next).rows).toEqual([{ one: 1 }]);
    });
  });

  test('ended between two statements: the next holder has another', async () => {
    await aRequest(async ({ database }, pool) => {
      const broken = database.transaction().execute(async (transaction) => {
        const { rows } = await sql<{ pid: number }>`select pg_backend_pid() as pid`.execute(
          transaction,
        );
        await sql`select pg_terminate_backend(${rows[0]?.pid}, 2000)`.execute(cloned.db);
        await write(transaction, 1);
      });
      const next = sql<{ one: number }>`select 1 as one`.execute(pool);
      expect(await thrown(broken)).toBeInstanceOf(Error);
      expect((await next).rows).toEqual([{ one: 1 }]);
    });
    expect(await written()).toBe(0);
  });
});
