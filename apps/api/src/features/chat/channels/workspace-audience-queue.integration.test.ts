/**
 * Who waits for a project's frame is asked in groups, one read at a time, and nobody waits longer than one delivery may
 * take (D-514). Where the workspace asks nothing of how people sign in, a session is told apart by its member alone, so
 * sessions here are many ids of one member.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  cloneIntegrationDatabase,
  closeIntegrationDatabase,
  sql,
  type ClonedDatabase,
  type Executor,
} from '@purlay/db';
import { systemClock } from '../../../platform/clock';
import { FRAME_DELIVERY_MS } from '../../../platform/module-budget';
import { aSignedInUser } from '../../../testing/signed-in';
import { countStatements } from '../../../testing/statement-counter';
import { aUniqueSlug } from '../../../testing/users';
import { projectFrames, type DeliveryLimits } from './workspace-audience';

let cloned: ClonedDatabase;
let db: Executor;
let workspaceId: string;
let userId: string;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  db = cloned.db;
  ({ userId } = await aSignedInUser(db, systemClock, 'sirada'));
  ({ id: workspaceId } = await db
    .insertInto('workspaces')
    .values({ name: 'Kalabalık', slug: aUniqueSlug('crowded') })
    .returning('id')
    .executeTakeFirstOrThrow());
  await db
    .insertInto('workspace_members')
    .values({ workspace_id: workspaceId, user_id: userId, role: 'member' })
    .execute();
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
  await closeIntegrationDatabase();
}, DROP_HOOK_MS);

/** What the clock of a busy machine may add to the limit before a late answer is a longer wait. */
const SLACK_MS = 700;

interface Answer {
  readonly outcome: string;
  readonly waitedMs: number;
}

const audienceOf = (database: Executor, limits?: DeliveryLimits) => {
  const projector = projectFrames(
    database,
    systemClock,
    () => {
      throw new Error('a workspace without a sign-in policy reads no session lifetime');
    },
    () => Promise.reject(new Error('a project’s frame is not asked session by session')),
    limits,
  );
  return async (signal = AbortSignal.timeout(20_000)): Promise<Answer> => {
    const asked = performance.now();
    const outcome = await Promise.resolve(
      projector(
        { sessionId: crypto.randomUUID(), userId },
        [],
        {
          event: 'PROJECT_CHANGED',
          data: { workspaceId, projectId: crypto.randomUUID(), what: 'fields' },
          ts: 1,
        },
        signal,
      ),
    ).then(
      (answer) => ('frame' in answer ? 'told' : 'closed'),
      (error: unknown) => (error instanceof Error ? error.name : 'failed'),
    );
    return { outcome, waitedMs: performance.now() - asked };
  };
};

const many = async (count: number, ask: () => Promise<Answer>): Promise<readonly Answer[]> =>
  await Promise.all(Array.from({ length: count }, async () => await ask()));

const outcomes = (answers: readonly Answer[]): readonly string[] => [
  ...new Set(answers.map((answer) => answer.outcome)),
];

/** Holds the table every read starts from until the returned function is called. */
const holdWorkspaces = async (): Promise<() => Promise<void>> => {
  const held = Promise.withResolvers<undefined>();
  const release = Promise.withResolvers<undefined>();
  const holder = db.transaction().execute(async (transaction) => {
    await sql`lock table workspaces in access exclusive mode`.execute(transaction);
    held.resolve(undefined);
    await release.promise;
  });
  await held.promise;
  return async () => {
    release.resolve(undefined);
    await holder;
  };
};

/** The first read's answer is held until the test lets it through, or fails it. */
const gated = (
  database: Executor,
): {
  readonly db: Executor;
  readonly reached: Promise<undefined>;
  readonly pass: () => void;
  readonly fail: (error: Error) => void;
} => {
  const reached = Promise.withResolvers<undefined>();
  const gate = Promise.withResolvers<undefined>();
  let reads = 0;
  const db = database.withPlugin({
    transformQuery: (args) => args.node,
    transformResult: async (args) => {
      reads += 1;
      if (reads === 1) {
        reached.resolve(undefined);
        await gate.promise;
      }
      return args.result;
    },
  });
  return {
    db,
    reached: reached.promise,
    pass: (): void => {
      gate.resolve(undefined);
    },
    fail: (error): void => {
      gate.reject(error);
    },
  };
};

describe('integration: who waits for a project’s frame', () => {
  test('more than one group is all answered, a hundred sessions to a read', async () => {
    const counted = countStatements(db);
    const ask = audienceOf(counted.db);

    const answers = await many(250, ask);

    expect(answers).toHaveLength(250);
    expect(outcomes(answers)).toEqual(['told']);
    expect(counted.count()).toBe(3);
  });

  test('one read at a time: who asks while one runs shares the next', async () => {
    const counted = countStatements(db);
    const ask = audienceOf(counted.db);
    const answers: Promise<Answer>[] = [];
    for (let one = 0; one < 4; one += 1) {
      answers.push(ask());
      // A turn of its own, in which a second read would start if it could.
      await Promise.resolve();
    }

    expect(outcomes(await Promise.all(answers))).toEqual(['told']);
    expect(counted.count()).toBe(2);
  });

  test(
    'with the table held, nobody waits longer than a delivery may take and nobody is left waiting',
    async () => {
      const counted = countStatements(db);
      const ask = audienceOf(counted.db);
      const release = await holdWorkspaces();
      try {
        const answers = await many(250, ask);

        expect(outcomes(answers)).toEqual(['TimeoutError']);
        expect(Math.max(...answers.map((answer) => answer.waitedMs))).toBeLessThan(
          FRAME_DELIVERY_MS + SLACK_MS,
        );
      } finally {
        await release();
      }
      const before = counted.count();
      expect((await ask()).outcome).toBe('told');
      // One read, and nobody from before in it: the abandoned one may answer in the same while.
      expect(counted.count() - before).toBeLessThanOrEqual(2);
    },
    4 * FRAME_DELIVERY_MS,
  );

  test('a read that fails refuses those behind it, who are not asked in their turn', async () => {
    const counted = countStatements(db);
    const held = gated(counted.db);
    const ask = audienceOf(held.db);
    const first = many(250, ask);
    await held.reached;
    const late = ask();

    held.fail(new RangeError('the read failed'));

    expect(outcomes([...(await first), await late])).toEqual(['RangeError']);
    expect(counted.count()).toBe(1);
  });

  test('who has waited their limit behind a slow read is refused, and is not asked afterwards', async () => {
    const counted = countStatements(db);
    const held = gated(counted.db);
    // A read that may take far longer than anybody waits: only their own limit can end the wait.
    const ask = audienceOf(held.db, { readMs: 30_000, waitMs: 200 });
    const answers = await many(250, ask);

    expect(outcomes(answers)).toEqual(['TimeoutError']);
    held.pass();
    expect((await ask()).outcome).toBe('told');
    expect(counted.count()).toBe(2);
  });

  test('a caller that gives up is refused with its own reason, and one that already had is not asked', async () => {
    const counted = countStatements(db);
    const ask = audienceOf(counted.db);
    const already = await ask(AbortSignal.abort(new DOMException('gone', 'AbortError')));
    expect(already.outcome).toBe('AbortError');

    const caller = new AbortController();
    const leaving = ask(caller.signal);
    const staying = ask();
    caller.abort(new DOMException('gone', 'AbortError'));

    expect((await leaving).outcome).toBe('AbortError');
    expect((await staying).outcome).toBe('told');
    expect(counted.count()).toBe(1);
  });
});
