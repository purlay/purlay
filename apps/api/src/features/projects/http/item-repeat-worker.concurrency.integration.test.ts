/**
 * The worker that makes what repeats beside everybody it can meet (D-521, `lock-order.ts`), in both orders: another server's, a change, a
 * delete, an archiving, the project's delete, its item's way to the trash, its setter's departure, the workspace's deletion and the
 * end of its Projects. Whichever comes second waits and finds what the first left; the database ends neither, no day is made twice, and one
 * cut off at its last step has made nothing.
 *
 * It is the build's own worker that runs. Where it comes first it is stopped at its last write, by a lock this file holds, until
 * PostgreSQL says that the other one waits too; no time is waited for. On a cloned database, because commit order is the behaviour
 * under test and the harness's one rolled-back transaction has none (D-46).
 *
 * @needs-modules projects
 */
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  setDefaultTimeout,
  test,
} from 'bun:test';
import {
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  cloneIntegrationDatabase,
  sql,
  type ClonedDatabase,
  type Transaction,
} from '@purlay/db';
import type { ItemRepeat } from '@purlay/types';
import { holdWorkspace } from '../../../modules/auth/person-locks';
import { applyEntitlements } from '../../../modules/entitlements/apply';
import { eraseAccount } from '../../../modules/users/erasure';
import { requireDeletionMembership } from '../../../platform/tenancy';
import { noWorkspaceChannels } from '../../../modules/workspaces/channels-port';
import { askToDelete } from '../../../modules/workspaces/deletion';
import { removeMember } from '../../../modules/workspaces/members';
import { fixedClock } from '../../../platform/clock';
import { hookList } from '../../../platform/hooks';
import { withoutRequest } from '../../../platform/logging';
import { atomicallyOn } from '../../../platform/transactions';
import { inTurn, noInbox, racingWriter, type RacingWriter } from '../../../testing/in-turn';
import { makeClock, makePermissions } from '../../../testing/make-world';
import { passAt } from '../../../testing/repeat-pass';
import {
  daysMade,
  madeBy,
  processAt,
  repeatNow,
  setToRepeat,
  toldIn,
  type MadeRow,
} from '../../../testing/repeat-world';
import { aWorld, anItem, code, person, typeId, type World } from '../../../testing/trash-world';
import { deleteItemRepeat, updateItemRepeat } from '../item-repeat-changes';
import { deleteProject, updateProject } from '../projects';
import { deleteWorkItem } from '../trash';
import { PASSWORDS_ONLY } from '../../../testing/passwords-only';

setDefaultTimeout(60_000);

const DUE = '2026-09-10T00:00:30.000Z';
const clock = fixedClock(new Date(DUE));

let cloned: ClonedDatabase;

/** The lock the worker's last write waits for while this file holds it. */
const LAST_STEP = 2278;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  await sql
    .raw(
      `create function stop_at_the_last_step() returns trigger language plpgsql as $$
       begin perform pg_advisory_xact_lock_shared(${String(LAST_STEP)}); return new; end $$;
       create trigger stop_at_the_last_step after update of next_on on project_item_repeats
         for each row when (new.next_on is distinct from old.next_on) execute function stop_at_the_last_step();`,
    )
    .execute(cloned.db);
}, CLONE_HOOK_MS);

afterEach(async () => {
  await cloned.db.deleteFrom('project_item_repeats').execute();
});

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

/** A pass: what it counted as failed or had to say, or that it had nothing to. */
const pass: RacingWriter = async () => {
  const { failures, lines } = await passAt(cloned.db, DUE);
  return failures.length + lines.length === 0 ? 'quiet' : JSON.stringify([failures, lines]);
};

/** Until so many sessions wait for a lock; asked on a connection of its own. Answers who they are. */
const untilWaiting = async (count: number): Promise<readonly number[]> =>
  await cloned.withFreshPool(async (watcher) => {
    const deadline = performance.now() + 10_000;
    for (;;) {
      const { rows } = await sql<{ readonly pid: number }>`
        select pid from pg_stat_activity
         where datname = current_database() and wait_event_type = 'Lock'`.execute(watcher);
      if (rows.length >= count) return rows.map(({ pid }) => pid);
      if (performance.now() > deadline)
        throw new Error(`${String(rows.length)} wait, not ${String(count)}`);
    }
  });

/** Holds the worker at its last write, everything of the day written, while `meanwhile` runs; then lets it go on. */
const atTheLastStep = async <Answer>(meanwhile: () => Promise<Answer>): Promise<Answer> =>
  await cloned.withFreshPool(
    async (holder) =>
      await holder.connection().execute(async (held) => {
        await sql`select pg_advisory_lock(${sql.lit(LAST_STEP)})`.execute(held);
        try {
          return await meanwhile();
        } finally {
          await sql`select pg_advisory_unlock(${sql.lit(LAST_STEP)})`.execute(held);
        }
      }),
  );

/** The worker first, up to its last write; `other` started, and waiting behind it; then both to their ends. */
const workerFirst = async (other: RacingWriter): Promise<readonly [string, string]> => {
  const [worker, second] = await atTheLastStep(async () => {
    const running = pass();
    await untilWaiting(1);
    const waiting = other();
    await untilWaiting(2);
    // Not awaited here: neither ends before the lock is given back.
    return [running, waiting] as const;
  });
  return [await worker, await second];
};

const removes =
  (world: World): RacingWriter =>
  async (hold) =>
    await racingWriter(cloned, world, async (transaction, context) => {
      await removeMember(
        transaction,
        clock,
        context,
        person(world, 'bob').userId,
        noWorkspaceChannels,
        () => Promise.resolve(),
        PASSWORDS_ONLY,
      );
      return 'done';
    })(hold);

/** A transaction no request of the workspace's owner is behind. */
const writer =
  (write: Parameters<ReturnType<typeof atomicallyOn>>[0]): RacingWriter =>
  async (hold) =>
    await withoutRequest(
      async () =>
        await atomicallyOn(cloned.db)(async (transaction) => {
          await write(transaction);
          await hold?.();
          return 'done';
        }),
    ).catch(String);

interface Scene {
  readonly world: World;
  readonly repeat: ItemRepeat;
  /** The item it goes under. */
  readonly stageId: string;
}

/** Bob's, given to him, under a stage. */
const aScene = async (): Promise<Scene> => {
  const world = await aWorld(cloned.db);
  const stage = await anItem(world, 'Operasyon', { typeId: typeId(world.project, true) }, 'lena');
  const item = await anItem(world, 'Rapor', {
    parentId: stage.id,
    assigneeId: person(world, 'bob').userId,
  });
  const repeat = await setToRepeat(world, { fromItemId: item.id });
  await cloned.db.deleteFrom('inbox_entries').execute();
  return { world, repeat, stageId: stage.id };
};

/** What is there of the day afterwards. */
interface Left {
  readonly made: readonly Partial<MadeRow>[];
  readonly told: number;
}

interface Meeting {
  readonly what: string;
  readonly other: (scene: Scene) => RacingWriter;
  /** After the day was made; by default the item stands, and it is Bob's. */
  readonly afterDay: (scene: Scene) => Left;
  readonly beforeDay: (scene: Scene) => Left;
}

const bobsOwn = ({ world, stageId }: Scene): Left => {
  const bob = person(world, 'bob').userId;
  return { made: [{ parentId: stageId, createdBy: bob, assigneeId: bob }], told: 1 };
};
const nobodys = ({ stageId }: Scene): Left => ({
  made: [{ parentId: stageId, createdBy: null, assigneeId: null }],
  told: 0,
});
const nothing = (): Left => ({ made: [], told: 0 });

const MEETINGS: readonly Meeting[] = [
  {
    what: 'a pause',
    other: ({ world, repeat }) =>
      racingWriter(cloned, world, async (transaction, context) => {
        await updateItemRepeat(
          transaction,
          clock,
          context,
          makePermissions,
          world.project.id,
          repeat.id,
          { expectedUpdatedAt: repeat.updatedAt, paused: true },
        );
        return 'done';
      }),
    afterDay: bobsOwn,
    beforeDay: nothing,
  },
  {
    what: 'a change',
    other: ({ world, repeat }) =>
      racingWriter(cloned, world, async (transaction, context) => {
        await updateItemRepeat(
          transaction,
          clock,
          context,
          makePermissions,
          world.project.id,
          repeat.id,
          // The day is due by the new rule as well: what the worker read before is no longer what it is to make.
          {
            expectedUpdatedAt: repeat.updatedAt,
            rule: { unit: 'week', every: 1, weekdays: [1, 2, 3, 4, 5, 6, 7] },
          },
        );
        return 'done';
      }),
    afterDay: bobsOwn,
    beforeDay: nothing,
  },
  {
    what: 'its delete',
    other: ({ world, repeat }) =>
      racingWriter(cloned, world, async (transaction, context) => {
        await deleteItemRepeat(
          transaction,
          clock,
          context,
          makePermissions,
          world.project.id,
          repeat.id,
        );
        return 'done';
      }),
    afterDay: bobsOwn,
    beforeDay: nothing,
  },
  {
    what: 'the project’s archiving',
    other: ({ world }) =>
      racingWriter(cloned, world, async (transaction, context) => {
        await updateProject(
          transaction,
          clock,
          context,
          makePermissions,
          noInbox,
          world.project.id,
          { archived: true },
        );
        return 'done';
      }),
    afterDay: bobsOwn,
    beforeDay: nothing,
  },
  {
    what: 'the project’s delete',
    other: ({ world }) =>
      racingWriter(cloned, world, async (transaction, context) => {
        await deleteProject(transaction, clock, context, makePermissions, world.project.id);
        return 'done';
      }),
    afterDay: () => ({ made: [], told: 1 }),
    beforeDay: nothing,
  },
  {
    what: 'the deletion of the item it goes under',
    other: ({ world, stageId }) =>
      racingWriter(cloned, world, async (transaction, context) => {
        await deleteWorkItem(transaction, clock, context, makePermissions, stageId, noInbox);
        return 'done';
      }),
    afterDay: bobsOwn,
    beforeDay: (scene) => ({
      ...bobsOwn(scene),
      made: bobsOwn(scene).made.map((item) => ({ ...item, parentId: null })),
    }),
  },
  {
    what: 'its setter’s removal',
    other: ({ world }) => removes(world),
    afterDay: bobsOwn,
    beforeDay: nobodys,
  },
  {
    what: 'its setter’s erasure',
    other: ({ world }) =>
      writer(async (transaction) => {
        const bob = person(world, 'bob');
        // As they are signed in now: an old session may not.
        await eraseAccount(transaction, makeClock, bob, bob.username, hookList(), PASSWORDS_ONLY);
      }),
    // Their inbox goes with them; what of theirs is taken off an item is the hooks' work, which are not run here.
    afterDay: ({ stageId }) => ({ made: [{ parentId: stageId }], told: 0 }),
    beforeDay: nobodys,
  },
  {
    what: 'the workspace’s deletion',
    other: ({ world }) =>
      writer(async (transaction) => {
        const { name } = await transaction
          .selectFrom('workspaces')
          .select('name')
          .where('id', '=', world.workspaceId)
          .executeTakeFirstOrThrow();
        await askToDelete(
          transaction,
          clock,
          await requireDeletionMembership(
            transaction,
            person(world, 'oz').userId,
            world.workspaceId,
          ),
          name,
          noWorkspaceChannels,
        );
      }),
    afterDay: bobsOwn,
    beforeDay: nothing,
  },
  {
    what: 'the end of its Projects',
    other: ({ world }) =>
      writer(async (transaction) => {
        await applyEntitlements(
          transaction,
          clock,
          { mode: 'open', carried: [{ id: 'projects', requires: [], entitlement: 'grant' }] },
          { source: 'operator', userId: null },
          [{ workspaceId: world.workspaceId, module: 'projects', state: 'off' }],
        );
      }),
    afterDay: bobsOwn,
    beforeDay: nothing,
  },
];

describe('integration: the worker of what repeats beside somebody else', () => {
  for (const { what, other, afterDay, beforeDay } of MEETINGS) {
    const leaves = async (scene: Scene, { made, told }: Left): Promise<void> => {
      expect(await madeBy(cloned.db, scene.repeat.id)).toMatchObject([...made]);
      expect(await toldIn(scene.world)).toHaveLength(told);
    };

    test(`the day first, then ${what}`, async () => {
      const scene = await aScene();
      expect(await workerFirst(other(scene))).toEqual(['quiet', 'done']);
      await leaves(scene, afterDay(scene));
      // And no second time.
      expect(await pass()).toBe('quiet');
      await leaves(scene, afterDay(scene));
    });

    test(`${what} first, then the day`, async () => {
      const scene = await aScene();
      expect(await inTurn(cloned, other(scene), pass)).toEqual({
        queued: true,
        first: 'done',
        second: 'quiet',
      });
      await leaves(scene, beforeDay(scene));
    });
  }

  test('a change that waited for the day keeps it as made: its next one is after it, by the rule as it is now', async () => {
    const { world, repeat } = await aScene();
    const everySecondDay = racingWriter(cloned, world, async (transaction, context) => {
      await updateItemRepeat(
        transaction,
        clock,
        context,
        makePermissions,
        world.project.id,
        repeat.id,
        { expectedUpdatedAt: repeat.updatedAt, rule: { unit: 'day', every: 2 } },
      );
      return 'done';
    });
    expect(await workerFirst(everySecondDay)).toEqual(['quiet', 'done']);
    // Every second day from the 10th, on which it was changed: that day was made meanwhile, so the 12th.
    expect(await repeatNow(cloned.db, repeat.id)).toMatchObject({ nextOn: '2026-09-12' });
  });

  test('two servers at once: one makes the day, and the other finds it made', async () => {
    const { world, repeat } = await aScene();
    expect(await workerFirst(pass)).toEqual(['quiet', 'quiet']);
    expect(await madeBy(cloned.db, repeat.id)).toHaveLength(1);
    expect(await daysMade(cloned.db, repeat.id)).toEqual(['2026-09-10']);
    expect(await toldIn(world)).toHaveLength(1);
  });

  test('three servers at once over many repeats and two workspaces: each day once, and none refused', async () => {
    const scenes = [await aScene(), await aScene()];
    const repeats = scenes.map(({ repeat }) => repeat.id);
    for (const { world } of scenes)
      for (let count = 0; count < 8; count += 1) repeats.push((await setToRepeat(world)).id);
    expect(await Promise.all([pass(), pass(), pass()])).toEqual(['quiet', 'quiet', 'quiet']);
    // One that gave way to another server is that server's, or the next pass's.
    expect(await pass()).toBe('quiet');
    for (const id of repeats) {
      expect(await madeBy(cloned.db, id)).toHaveLength(1);
      expect(await repeatNow(cloned.db, id)).toMatchObject({ nextOn: '2026-09-11', refusal: null });
    }
  });

  test('the item it goes under deleted for good at that moment: it is made at the top', async () => {
    const { world, repeat, stageId } = await aScene();
    // The item it was read from goes to the top, and stays.
    const { id } = await cloned.db
      .selectFrom('work_items')
      .select('id')
      .where('parent_id', '=', stageId)
      .executeTakeFirstOrThrow();
    const moved = await world.call('oz', 'PATCH', `/work-items/${id}`, { parentId: null });
    expect(code(moved)).toEqual([200, undefined]);
    const purge = writer(async (transaction) => {
      await holdWorkspace(transaction, world.workspaceId);
      await transaction.deleteFrom('work_items').where('id', '=', stageId).execute();
    });
    expect(await inTurn(cloned, purge, pass)).toEqual({
      queued: true,
      first: 'done',
      second: 'quiet',
    });
    expect(await madeBy(cloned.db, repeat.id)).toMatchObject([{ parentId: null }]);
  });

  test('one another server has just tried and refused is not tried again by the one that waited', async () => {
    const { world, repeat } = await aScene();
    const refusedAt = async (moment: string, transaction: Transaction): Promise<void> => {
      await transaction
        .updateTable('project_item_repeats')
        .set({ refused_at: new Date(moment), refusal: 'PROJECT_ITEMS_LIMIT' })
        .where('id', '=', repeat.id)
        .execute();
    };
    await writer(async (transaction) => {
      await refusedAt('2026-09-09T23:00:00.000Z', transaction);
    })();
    const triesAndRefuses = writer(async (transaction) => {
      await holdWorkspace(transaction, world.workspaceId);
      await transaction
        .selectFrom('projects')
        .select('id')
        .where('id', '=', world.project.id)
        .forNoKeyUpdate()
        .execute();
      await refusedAt(DUE, transaction);
    });
    expect(await inTurn(cloned, triesAndRefuses, pass)).toEqual({
      queued: true,
      first: 'done',
      second: 'quiet',
    });
    expect(await madeBy(cloned.db, repeat.id)).toEqual([]);
    expect(await repeatNow(cloned.db, repeat.id)).toMatchObject({ refusedAt: DUE });
  });

  test('a process told to stop in the middle of a visit ends what it is making and begins no other; the next one makes the rest', async () => {
    const { world, repeat } = await aScene();
    const repeats = [repeat.id];
    for (let count = 0; count < 3; count += 1) repeats.push((await setToRepeat(world)).id);
    const made = async (): Promise<number> => {
      let count = 0;
      for (const id of repeats) count += (await madeBy(cloned.db, id)).length;
      return count;
    };
    const { stop, failures } = processAt(cloned.db, DUE);
    const stopping = await atTheLastStep(async () => {
      await untilWaiting(1);
      // Handed over in an object: awaited here it would wait for the lock this holds.
      return { ended: stop() };
    });
    await stopping.ended;
    expect(failures).toEqual([]);
    expect(await made()).toBe(1);
    expect(await pass()).toBe('quiet');
    expect(await made()).toBe(repeats.length);
  });

  test('cut off at its last step it has made nothing and told nobody; the next pass makes all of it', async () => {
    const { world, repeat } = await aScene();
    await atTheLastStep(async () => {
      const running = pass();
      const [pid] = await untilWaiting(1);
      await sql`select pg_cancel_backend(${pid}::int)`.execute(cloned.db);
      expect(await running).toBe('quiet');
    });
    expect(await madeBy(cloned.db, repeat.id)).toEqual([]);
    expect(await daysMade(cloned.db, repeat.id)).toEqual([]);
    expect(await toldIn(world)).toEqual([]);
    expect(await repeatNow(cloned.db, repeat.id)).toMatchObject({ nextOn: '2026-09-10' });

    expect((await passAt(cloned.db, '2026-09-10T00:10:00.000Z')).failures).toEqual([]);
    expect(await madeBy(cloned.db, repeat.id)).toHaveLength(1);
    expect(await toldIn(world)).toHaveLength(1);
  });
});
