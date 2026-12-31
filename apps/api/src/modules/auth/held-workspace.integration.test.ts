/**
 * What is done in a workspace holds its gate with others (`person-locks.ts`, D-139): what ends the workspace, or anybody in
 * it, waits for the gate alone, and others at work there do not. Asked with `try`, so that nothing here waits but where the
 * waiting itself is tried.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import {
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  cloneIntegrationDatabase,
  closeIntegrationDatabase,
  WORKSPACE_GATE,
  sql,
  type ClonedDatabase,
  type Executor,
  type Transaction,
} from '@purlay/db';
import { fixedClock } from '../../platform/clock';
import type { MemberAtWork } from '../../platform/tenancy';
import { inWorkspace, noSeams } from '../../platform/ports/module-seams';
import { mintTurn } from '../../platform/workspace-turn';
import { somebodyWaits } from '../../testing/at-work';
import { aWorkspaceRow } from '../../testing/facts';
import { aSignedInUser } from '../../testing/signed-in';
import { ALONE_WITHIN_MS, holdWorkspace, holdWorkspacesAlone, throughGate } from './person-locks';
import { atomicallyAs, atomicallyIn, atomicallyInAsCaller } from './sessions';

const clock = fixedClock(new Date('2026-09-09T12:00:00.000Z'));
type Body = (transaction: Transaction) => Promise<unknown>;

describe('integration: a workspace is held while something is done in it', () => {
  let cloned: ClonedDatabase;
  let member: MemberAtWork;
  let sessionId: string;

  beforeAll(async () => {
    cloned = await cloneIntegrationDatabase();
  }, CLONE_HOOK_MS);

  beforeEach(async () => {
    const signedIn = await aSignedInUser(cloned.db, clock, 'at-work');
    ({ sessionId } = signedIn);
    member = { workspaceId: await aWorkspaceRow(cloned.db), userId: signedIn.userId };
    await cloned.db
      .insertInto('workspace_members')
      .values({ workspace_id: member.workspaceId, user_id: member.userId, role: 'admin' })
      .execute();
  });

  afterAll(async () => {
    await cloned.drop();
    await closeIntegrationDatabase();
  }, DROP_HOOK_MS);

  const free = async (lock: string, workspaceId: string): Promise<boolean> => {
    const { rows } = await sql<{ free: boolean }>`
      select ${sql.raw(lock)}(hashtextextended(${workspaceId}, ${WORKSPACE_GATE})) as free`.execute(
      cloned.db,
    );
    return rows[0]?.free === true;
  };

  /** Whether somebody else could end the workspace now, and whether they could work in it. */
  const others = async (): Promise<{ readonly end: boolean; readonly work: boolean }> => ({
    end: await free('pg_try_advisory_xact_lock', member.workspaceId),
    work: await free('pg_try_advisory_xact_lock_shared', member.workspaceId),
  });

  const ways = [
    {
      name: 'by the session that does it',
      run: async (body: Body, as: MemberAtWork = member): Promise<unknown> =>
        await atomicallyIn(cloned.db, clock, sessionId, as, body),
    },
    {
      name: 'by a job, which has no session',
      run: async (body: Body, as: MemberAtWork = member): Promise<unknown> =>
        await atomicallyInAsCaller(cloned.db, clock, as, body),
    },
  ];

  test.each(ways)('$name, until it is done', async ({ run }) => {
    expect(await run(others)).toEqual({ end: false, work: true });
    expect(await others()).toEqual({ end: true, work: true });
  });

  test('by a worker of a module, for the workspace it was handed', async () => {
    const turn = mintTurn({ workspaceId: member.workspaceId, modules: null });
    expect(await inWorkspace(noSeams, cloned.db, turn, others)).toEqual({ end: false, work: true });
    expect(await others()).toEqual({ end: true, work: true });
  });

  test('and not by what is a person’s own', async () => {
    expect(await atomicallyAs(cloned.db, clock, sessionId, others)).toEqual({
      end: true,
      work: true,
    });
  });

  test('alone, nobody else is let in, and only until it is done', async () => {
    const seen = await cloned.db.transaction().execute(async (transaction) => {
      await holdWorkspacesAlone(transaction, [member.workspaceId]);
      return await others();
    });
    expect(seen).toEqual({ end: false, work: false });
    expect(await others()).toEqual({ end: true, work: true });
  });

  /** A read that finds what it looks for, but only with the gate; answers each time it was asked, and whether after a wait. */
  const readBehindTheGate = async (): Promise<readonly boolean[]> => {
    const asked: boolean[] = [];
    await cloned.db.transaction().execute(async (transaction) => {
      const found = await throughGate(transaction, member.workspaceId, async (gate, waited) => {
        asked.push(waited);
        return await transaction
          .selectFrom('workspaces')
          .select('id')
          .where('id', '=', member.workspaceId)
          .where(gate)
          .executeTakeFirst();
      });
      expect(found).toEqual({ id: member.workspaceId });
      expect(await others()).toEqual({ end: false, work: true });
    });
    return asked;
  };

  test('by the read that tries the gate itself, asked once beside others at work', async () => {
    await cloned.db.transaction().execute(async (working) => {
      await holdWorkspace(working, member.workspaceId);
      expect(await readBehindTheGate()).toEqual([false]);
    });
  });

  test('by the read that tries the gate itself, asked again after the wait for who has it alone', async () => {
    let asked: Promise<readonly boolean[]> | undefined;
    await cloned.db.transaction().execute(async (ending) => {
      await holdWorkspacesAlone(ending, [member.workspaceId]);
      asked = readBehindTheGate();
      await somebodyWaits(cloned.db);
    });
    expect(await asked).toEqual([false, true]);
  });

  const CHANGES: readonly {
    readonly name: string;
    readonly change: (executor: Executor) => Promise<unknown>;
    readonly refusal: { readonly status: number; readonly body?: { readonly code: string } };
  }[] = [
    {
      name: 'their membership ended',
      change: async (executor) =>
        await executor
          .deleteFrom('workspace_members')
          .where('workspace_id', '=', member.workspaceId)
          .where('user_id', '=', member.userId)
          .execute(),
      refusal: { status: 404 },
    },
    {
      name: 'the workspace was deleted',
      change: async (executor) =>
        await executor
          .updateTable('workspaces')
          .set({ deleted_at: clock.now() })
          .where('id', '=', member.workspaceId)
          .execute(),
      refusal: { status: 404 },
    },
    {
      name: 'their role was lowered',
      change: async (executor) =>
        await executor
          .updateTable('workspace_members')
          .set({ role: 'member' })
          .where('workspace_id', '=', member.workspaceId)
          .where('user_id', '=', member.userId)
          .execute(),
      refusal: { status: 403, body: { code: 'FORBIDDEN' } },
    },
  ];

  test.each(
    ways.flatMap((way) => CHANGES.map((change) => ({ ...change, run: way.run, way: way.name }))),
  )(
    '$way: refused after the wait, with nothing done, when $name',
    async ({ run, change, refusal }) => {
      let done = false;
      let sent: Promise<unknown> | undefined;
      await cloned.db.transaction().execute(async (transaction) => {
        await holdWorkspacesAlone(transaction, [member.workspaceId]);
        sent = run(
          async () => {
            await Promise.resolve();
            done = true;
          },
          { ...member, role: 'admin' },
        ).catch((error: unknown) => error);
        await somebodyWaits(cloned.db);
        await change(transaction);
      });
      expect(await sent).toMatchObject(refusal);
      expect(done).toBe(false);
    },
  );

  test('whose role was raised meanwhile goes on', async () => {
    expect(
      await ways[0]?.run(async () => await Promise.resolve('done'), { ...member, role: 'member' }),
    ).toBe('done');
  });

  test('alone is refused as busy when those at work do not end in time', async () => {
    const refused = await cloned.db.transaction().execute(async (working) => {
      await holdWorkspace(working, member.workspaceId);
      return await cloned.db
        .transaction()
        .execute(async (ending) => {
          // Shorter than the three seconds, and so the one that counts.
          await sql`set local lock_timeout = '20ms'`.execute(ending);
          await holdWorkspacesAlone(ending, [member.workspaceId]);
        })
        .catch((error: unknown) => error);
    });
    expect(refused).toMatchObject({ status: 503, body: { code: 'DATABASE_UNAVAILABLE' } });
    expect(await others()).toEqual({ end: true, work: true });
  });

  /** Holds the workspace's row as the foreign keys of a message do, past the gate; answers how to let it go. */
  const aMessageWritten = async (): Promise<() => Promise<void>> => {
    const held = Promise.withResolvers<undefined>();
    const sent = Promise.withResolvers<undefined>();
    const done = cloned.db.transaction().execute(async (writing) => {
      await writing
        .selectFrom('workspaces')
        .select('id')
        .where('id', '=', member.workspaceId)
        .forKeyShare()
        .execute();
      held.resolve(undefined);
      await sent.promise;
    });
    await held.promise;
    return async () => {
      sent.resolve(undefined);
      await done;
    };
  };

  /** How long messages go on being sent: many times the limit below, so that only a wait with no end of its own outlasts them. */
  const MESSAGES_FOR_MS = 3_000;

  test('and when messages hold the row one after another, none of them for as long as the limit', async () => {
    let send = await aMessageWritten();
    const wait: { answered: boolean } = { answered: false };
    const refused = cloned.db
      .transaction()
      .execute(async (ending) => {
        // By itself it would begin anew with each message. Many times what one of them takes, on a busy machine too.
        await sql`set local lock_timeout = '500ms'`.execute(ending);
        await holdWorkspacesAlone(ending, [member.workspaceId]);
      })
      .catch((error: unknown) => error)
      .finally(() => {
        wait.answered = true;
      });
    // By time and not by count: how many fit into the limit is the machine's to say (#2807).
    const until = performance.now() + MESSAGES_FOR_MS;
    while (!wait.answered && performance.now() < until) {
      const next = await aMessageWritten();
      await send();
      send = next;
    }
    await send();
    expect(await refused).toMatchObject({ status: 503, body: { code: 'DATABASE_UNAVAILABLE' } });
    expect(await others()).toEqual({ end: true, work: true });
  });

  test('a wait that somebody ends before its time is not called busy', async () => {
    const ended = await cloned.db.transaction().execute(async (working) => {
      await holdWorkspace(working, member.workspaceId);
      const waiting = cloned.db
        .transaction()
        .execute(async (ending) => {
          await holdWorkspacesAlone(ending, [member.workspaceId]);
        })
        .catch((error: unknown) => error);
      await somebodyWaits(cloned.db);
      await sql`select pg_cancel_backend(pid) from pg_stat_activity
        where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0`.execute(
        cloned.db,
      );
      return await waiting;
    });
    expect(ended).toMatchObject({ code: '57014' });
  });

  test('the limit is one for all the workspaces, and is gone once they are held', async () => {
    const second = await aWorkspaceRow(cloned.db);
    const limits = await cloned.db.transaction().execute(async (transaction) => {
      const limit = async (): Promise<string | undefined> =>
        (
          await sql<{ now: string }>`select current_setting('statement_timeout') as now`.execute(
            transaction,
          )
        ).rows[0]?.now;
      await sql`set local statement_timeout = '7s'`.execute(transaction);
      await holdWorkspacesAlone(transaction, [second, member.workspaceId]);
      return {
        after: await limit(),
        first: await free('pg_try_advisory_xact_lock_shared', member.workspaceId),
        second: await free('pg_try_advisory_xact_lock_shared', second),
      };
    });
    expect(limits).toEqual({ after: '7s', first: false, second: false });
    expect(ALONE_WITHIN_MS).toBe(3_000);
  });
});
