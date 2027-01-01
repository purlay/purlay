/**
 * The worker that tells reminders (D-522, `lock-order.ts`) beside everybody it can meet, in both orders: another server's, the person's own
 * change and removal, their item's writers, its delete for good, their departure, their erasure, a change of their role and the workspace's
 * deletion. A reminder is told once or not at all, the database ends nobody, and one cut off at its last step has told nothing.
 *
 * It is the build's own worker that runs. Where it comes first it is stopped as it writes the line, by a lock this file holds; no time is
 * waited for. On a cloned database, because commit order is the behaviour under test (D-46).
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
} from '@purlay/db';
import type { ItemReminder, WorkItem } from '@purlay/types';
import { holdWorkspace } from '../../../modules/auth/person-locks';
import { eraseAccount } from '../../../modules/users/erasure';
import { noWorkspaceChannels } from '../../../modules/workspaces/channels-port';
import { askToDelete } from '../../../modules/workspaces/deletion';
import { removeMember } from '../../../modules/workspaces/members';
import { AppError } from '../../../platform/errors';
import { fixedClock } from '../../../platform/clock';
import { hookList } from '../../../platform/hooks';
import { withoutRequest } from '../../../platform/logging';
import { requireDeletionMembership } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import { memberAtWork } from '../../../testing/at-work';
import { NOW } from '../../../testing/doubles';
import { aGrant } from '../../../testing/facts';
import { inTurn, racingWriter, type RacingWriter } from '../../../testing/in-turn';
import { anId, makeClock } from '../../../testing/make-world';
import { passAt } from '../../../testing/reminder-pass';
import { inHours, kept, remind, toldOf } from '../../../testing/reminder-world';
import { watchStatements } from '../../../testing/statement-counter';
import { aWorld, anItem, person, type World } from '../../../testing/trash-world';
import { changeItemReminder, removeItemReminder } from '../item-reminder-changes';
import type { ProjectsTx } from '../schema';
import { PASSWORDS_ONLY } from '../../../testing/passwords-only';

setDefaultTimeout(60_000);

const DUE = inHours(1);
/** What the statement that lists those at a moment begins with. */
const LISTING = 'select "user_id", "id"';

/** Of each of those who write at the same time. */
const ROUNDS = 25;

let cloned: ClonedDatabase;

/** The lock the worker waits for as it writes a line, while this file holds it. */
const LAST_STEP = 2279;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  // One that waits where none may is refused and said, in place of waiting until the test's own limit. No other session is open yet.
  await sql
    .raw(
      `do $$ begin execute format('alter database %I set lock_timeout = %L', current_database(), '10s'); end $$;
       set lock_timeout = '10s';`,
    )
    .execute(cloned.db);
  await sql
    .raw(
      `create function stop_at_the_line() returns trigger language plpgsql as $$
       begin perform pg_advisory_xact_lock_shared(${String(LAST_STEP)}); return new; end $$;
       create trigger stop_at_the_line after insert on inbox_entries
         for each row when (new.kind = 'work_item_reminder') execute function stop_at_the_line();`,
    )
    .execute(cloned.db);
}, CLONE_HOOK_MS);

afterEach(async () => {
  await cloned.db.deleteFrom('work_item_reminders').execute();
});

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

/** A pass: that it had nothing to say, or what it counted as failed and said. */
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

/** Holds the worker as it writes its line while `meanwhile` runs; then lets it go on. */
const atTheLine = async <Answer>(meanwhile: () => Promise<Answer>): Promise<Answer> =>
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

/** The worker first, up to its line; `other` waits for it; then both to their ends. */
const workerFirst = async (other: RacingWriter): Promise<readonly [string, string]> => {
  const [worker, second] = await atTheLine(async () => {
    const running = pass();
    await untilWaiting(1);
    const waiting = other();
    await untilWaiting(2);
    // Not awaited here: neither ends before the lock is given back.
    return [running, waiting] as const;
  });
  return [await worker, await second];
};

/** The worker first, up to its line; `other` does all it does meanwhile, and waits for nothing. */
const besideTheWorker = async (other: RacingWriter): Promise<readonly [string, string]> => {
  const [worker, second] = await atTheLine(async () => {
    const running = pass();
    await untilWaiting(1);
    return [running, await other()] as const;
  });
  return [await worker, second];
};

/** `first` up to its commit; the worker does all it does meanwhile, and waits for nothing. */
const workerBeside = async (first: RacingWriter): Promise<readonly [string, string]> => {
  let worker = 'never ran';
  const answer = await first(async () => {
    worker = await pass();
  });
  return [answer, worker];
};

/** How many of this database's transactions PostgreSQL has ended as a deadlock's victim: this file's alone, and there are to be none. */
const databaseEnded = async (): Promise<number> =>
  await cloned.withFreshPool(async (watcher) => {
    const { rows } = await sql<{ readonly deadlocks: number }>`
      select deadlocks::int as deadlocks from pg_stat_database where datname = current_database()`.execute(
      watcher,
    );
    return rows[0]?.deadlocks ?? Number.NaN;
  });

interface Scene {
  readonly world: World;
  readonly item: WorkItem;
  readonly reminder: ItemReminder;
}

const aScene = async (remindAt = DUE): Promise<Scene> => {
  const world = await aWorld(cloned.db);
  const item = await anItem(world, 'Rapor', { dueOn: '2026-09-09' });
  return { world, item, reminder: await remind(world, item, { remindAt }) };
};

/** The same, of the kind before a due date, whose hour is past already: as one is whose date moved near. */
const aSceneBeforeDate = async (): Promise<Scene> => {
  const scene = await aScene();
  await cloned.db
    .updateTable('work_item_reminders')
    .set({ remind_at: null, days_before: 0 })
    .where('workspace_id', '=', scene.world.workspaceId)
    .execute();
  return scene;
};

/** A transaction of bob's own, as a request of his would be. */
const bobs =
  (
    world: World,
    write: (
      transaction: ProjectsTx,
      context: Awaited<ReturnType<typeof memberAtWork>>,
    ) => Promise<unknown>,
  ): RacingWriter =>
  async (hold) =>
    await withoutRequest(
      async () =>
        await atomicallyOn(cloned.db)(async (transaction: ProjectsTx) => {
          await write(
            transaction,
            await memberAtWork(transaction, person(world, 'bob').userId, world.workspaceId),
          );
          await hold?.();
          return 'done';
        }),
    ).catch((error: unknown) => (error instanceof AppError ? error.body.code : String(error)));

const changes = ({ world, item, reminder }: Scene): RacingWriter =>
  bobs(world, async (transaction, context) => {
    await changeItemReminder(transaction, fixedClock(NOW), context, item.id, reminder.id, {
      remindAt: inHours(48),
    });
  });

const removes = ({ world, item, reminder }: Scene): RacingWriter =>
  bobs(world, async (transaction, context) => {
    await removeItemReminder(transaction, context, item.id, reminder.id);
  });

/** A writer that goes through the workspace's gate and writes rows by hand. */
const writes =
  (world: World, write: (transaction: ProjectsTx) => Promise<unknown>): RacingWriter =>
  async (hold) =>
    await withoutRequest(
      async () =>
        await atomicallyOn(cloned.db)(async (transaction: ProjectsTx) => {
          await holdWorkspace(transaction, world.workspaceId);
          await write(transaction);
          await hold?.();
          return 'done';
        }),
    ).catch(String);

describe('integration: the worker of reminders beside another server', () => {
  test('two at once: the second waits for nothing, tells nothing, and the line is one', async () => {
    const { world } = await aScene();
    expect(await besideTheWorker(pass)).toEqual(['quiet', 'quiet']);
    expect(await toldOf(world)).toHaveLength(1);
    expect(await kept(cloned.db, world)).toEqual([]);
  });

  test('three at once over many reminders of the same people and items: each line once, and none refused', async () => {
    const scenes = [await aScene(), await aSceneBeforeDate()];
    for (const { world, item } of scenes)
      for (let count = 0; count < 12; count += 1) {
        const other = count % 3 === 0 ? item : await anItem(world, `İş ${String(count)}`);
        await remind(
          world,
          other,
          { remindAt: inHours(0.5 + count / 100) },
          count % 2 === 0 ? 'mel' : 'gul',
        );
        await remind(world, other, { remindAt: inHours(0.6 + count / 100) }, 'lena');
      }
    expect(await Promise.all([pass(), pass(), pass()])).toEqual(['quiet', 'quiet', 'quiet']);
    // What gave way to another server is the next pass's.
    expect(await pass()).toBe('quiet');
    for (const { world } of scenes) {
      const told = (await toldOf(world)).map(({ to, item }) => `${to} ${item}`);
      expect(new Set(told).size).toBe(told.length);
      expect((await kept(cloned.db, world)).filter(({ toldFor }) => toldFor === null)).toEqual([]);
    }
  });

  test('cut off at its line it has told nothing and ended nothing; the next pass tells it, once', async () => {
    const { world } = await aScene();
    await atTheLine(async () => {
      const running = pass();
      const [pid] = await untilWaiting(1);
      await sql`select pg_cancel_backend(${pid}::int)`.execute(cloned.db);
      expect(await running).not.toBe('quiet');
    });
    expect(await toldOf(world)).toEqual([]);
    expect(await kept(cloned.db, world)).toHaveLength(1);
    expect(await pass()).toBe('quiet');
    expect(await pass()).toBe('quiet');
    expect(await toldOf(world)).toHaveLength(1);
  });
});

describe('integration: the worker of reminders beside their person', () => {
  test('one moved to later once it was listed is not told, and is told at its new time', async () => {
    const scene = await aScene();
    const { world } = scene;
    let listed = 0;
    const db = watchStatements(cloned.db, async (text) => {
      if (!text.includes(LISTING)) return;
      listed += 1;
      expect(await changes(scene)()).toBe('done');
    });
    const { failures, lines } = await passAt(db, DUE);
    expect({ listed, failures, lines }).toEqual({ listed: 1, failures: [], lines: [] });
    expect(await toldOf(world)).toEqual([]);
    expect(await kept(cloned.db, world)).toHaveLength(1);
    await passAt(cloned.db, inHours(48));
    expect(await toldOf(world)).toHaveLength(1);
  });

  test('a change that waited for the telling finds it told and gone, by the code of one that is not there', async () => {
    const scene = await aScene();
    expect(await workerFirst(changes(scene))).toEqual(['quiet', 'ITEM_REMINDER_NOT_FOUND']);
    expect(await toldOf(scene.world)).toHaveLength(1);
  });

  test('a change of one before a due date that waited for the telling is made, and is told again in its new time', async () => {
    const scene = await aSceneBeforeDate();
    expect(await workerFirst(changes(scene))).toEqual(['quiet', 'done']);
    expect(await toldOf(scene.world)).toHaveLength(1);
    expect(await kept(cloned.db, scene.world)).toEqual([{ of: 'bob', toldFor: null }]);
  });

  test('a change or a removal that is not committed is waited for by nobody, and what it leaves is what counts', async () => {
    for (const [act, left] of [
      [changes, 1],
      [removes, 0],
    ] as const) {
      const scene = await aScene();
      expect(await workerBeside(act(scene))).toEqual(['done', 'quiet']);
      expect(await pass()).toBe('quiet');
      expect(await toldOf(scene.world)).toEqual([]);
      expect(await kept(cloned.db, scene.world)).toHaveLength(left);
    }
  });

  test('a removal that waited for the telling is no error, and the line stays', async () => {
    const scene = await aScene();
    expect(await workerFirst(removes(scene))).toEqual(['quiet', 'done']);
    expect(await toldOf(scene.world)).toHaveLength(1);
  });
});

describe('integration: the worker of reminders beside everybody else', () => {
  test('a write of the item keeps no telling waiting, nor a telling a write of the item', async () => {
    const holdsItem = ({ world, item }: Scene): RacingWriter =>
      writes(world, async (transaction) => {
        await transaction
          .updateTable('work_items')
          .set({ title: 'Yeni ad' })
          .where('id', '=', item.id)
          .execute();
      });
    const first = await aScene();
    expect(await workerBeside(holdsItem(first))).toEqual(['done', 'quiet']);
    expect(await toldOf(first.world)).toMatchObject([{ params: { title: 'Rapor' } }]);
    const second = await aScene();
    expect(await besideTheWorker(holdsItem(second))).toEqual(['quiet', 'done']);
    expect(await toldOf(second.world)).toHaveLength(1);
  });

  test('the workspace deleted, or without projects, once its reminders were listed: nobody is told, and they wait', async () => {
    const ends = [
      async ({ workspaceId }: World): Promise<unknown> =>
        await cloned.db
          .updateTable('workspaces')
          .set({ deleted_at: new Date(DUE) })
          .where('id', '=', workspaceId)
          .execute(),
      async ({ workspaceId }: World): Promise<void> => {
        await aGrant(cloned.db, workspaceId, 'projects', 'off');
      },
    ];
    for (const end of ends) {
      const { world } = await aScene();
      let listed = 0;
      const db = watchStatements(cloned.db, async (text) => {
        if (!text.includes(LISTING)) return;
        listed += 1;
        await end(world);
      });
      const { failures, lines } = await passAt(db, DUE);
      expect({ listed, failures, lines }).toEqual({ listed: 1, failures: [], lines: [] });
      expect(await toldOf(world)).toEqual([]);
      expect(await kept(cloned.db, world)).toHaveLength(1);
      await cloned.db.deleteFrom('work_item_reminders').execute();
    }
  });

  test('its item deleted for good: after the telling, or before it and nobody is told', async () => {
    const purges = ({ world, item }: Scene): RacingWriter =>
      writes(world, async (transaction) => {
        await transaction.deleteFrom('work_items').where('id', '=', item.id).execute();
      });
    const first = await aScene();
    expect(await workerFirst(purges(first))).toEqual(['quiet', 'done']);
    expect(await toldOf(first.world)).toHaveLength(1);
    const second = await aScene();
    expect(await workerBeside(purges(second))).toEqual(['done', 'quiet']);
    expect(await toldOf(second.world)).toEqual([]);
  });

  test('while it waits for a person it holds no reminder, so a change of their role closes no circle through one', async () => {
    const { world, reminder } = await aScene();
    const { userId } = person(world, 'bob');
    // What a change of their role holds: the workspace's row, then their membership (`changeRole`).
    let telling: Promise<string> | undefined;
    await withoutRequest(async () => {
      await atomicallyOn(cloned.db)(async (transaction) => {
        await transaction
          .selectFrom('workspace_members')
          .select('role')
          .where('workspace_id', '=', world.workspaceId)
          .where('user_id', '=', userId)
          .forUpdate()
          .execute();
        telling = pass();
        await untilWaiting(1);
        const free = await cloned.db
          .selectFrom('work_item_reminders')
          .select('id')
          .where('id', '=', reminder.id)
          .forUpdate()
          .noWait()
          .execute();
        expect(free).toHaveLength(1);
      });
    });
    expect(await telling).toBe('quiet');
    expect(await toldOf(world)).toHaveLength(1);
  });

  test('their removal, their erasure and the workspace’s deletion: after the telling, or before it and nobody is told', async () => {
    const clock = fixedClock(new Date(DUE));
    const erases =
      ({ world }: Scene): RacingWriter =>
      async (hold) =>
        await withoutRequest(
          async () =>
            await atomicallyOn(cloned.db)(async (transaction) => {
              const bob = person(world, 'bob');
              await eraseAccount(
                transaction,
                makeClock,
                bob,
                bob.username,
                hookList(),
                PASSWORDS_ONLY,
              );
              await hold?.();
              return 'done';
            }),
        ).catch(String);
    const deletes =
      ({ world }: Scene): RacingWriter =>
      async (hold) =>
        await withoutRequest(
          async () =>
            await atomicallyOn(cloned.db)(async (transaction) => {
              const { name } = await transaction
                .selectFrom('workspaces')
                .select('name')
                .where('id', '=', world.workspaceId)
                .executeTakeFirstOrThrow();
              const owner = await requireDeletionMembership(
                transaction,
                person(world, 'oz').userId,
                world.workspaceId,
              );
              await askToDelete(transaction, clock, owner, name, noWorkspaceChannels);
              await hold?.();
              return 'done';
            }),
        ).catch(String);
    const leaves = ({ world }: Scene): RacingWriter =>
      racingWriter(cloned, world, async (transaction, context) => {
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
      });
    // An erased person's inbox goes with them.
    for (const [what, ends, told] of [
      ['removal', leaves, 1],
      ['erasure', erases, 0],
      ['deletion', deletes, 1],
    ] as const) {
      const first = await aScene();
      expect([what, ...(await workerFirst(ends(first)))]).toEqual([what, 'quiet', 'done']);
      expect(await toldOf(first.world)).toHaveLength(told);
      const second = await aScene();
      expect({ what, ...(await inTurn(cloned, ends(second), pass)) }).toEqual({
        what,
        queued: true,
        first: 'done',
        second: 'quiet',
      });
      expect(await toldOf(second.world)).toEqual([]);
    }
  });

  test('it closes no circle with a change of a role, a write that names a person and their own change, met at every step', async () => {
    const world = await aWorld(cloned.db);
    const items = [(await anItem(world, 'Bir')).id, (await anItem(world, 'İki')).id];
    const people = [person(world, 'bob').userId, person(world, 'mel').userId];
    const { workspaceId } = world;
    const ended: string[] = [];
    let passing = true;
    /** Takes the rows each statement names, in that order, over and over beside the others: what a writer of the build holds, and no more. */
    const holding = async (...steps: readonly ReturnType<typeof sql>[]): Promise<void> => {
      while (passing)
        await cloned.db
          .transaction()
          .execute(async (transaction) => {
            for (const step of steps) await step.execute(transaction);
          })
          .catch((error: unknown) => {
            ended.push(String(error));
          });
    };
    const telling = async (): Promise<void> => {
      for (let round = 0; round < ROUNDS && ended.length === 0; round += 1) {
        await sql`
          insert into work_item_reminders (id, workspace_id, user_id, item_id, remind_at)
          select gen_random_uuid(), ${workspaceId}::uuid, person, item, ${inHours(0)}::timestamptz + random() * interval '1 hour'
            from unnest(${people}::uuid[]) as person, unnest(${items}::uuid[]) as item`.execute(
          cloned.db,
        );
        const said = await pass();
        if (said !== 'quiet') ended.push(said);
      }
      passing = false;
    };
    await Promise.all([
      telling(),
      ...people.flatMap((userId, at) => [
        // Giving somebody an item (`assignable.ts`, then the item).
        holding(
          sql`select from workspace_members where workspace_id = ${workspaceId}::uuid and user_id = ${userId}::uuid for key share`,
          sql`select from work_items where id = ${items[at]}::uuid for update`,
        ),
        // Changing their role (`changeRole`).
        holding(
          sql`select from workspaces where id = ${workspaceId}::uuid for update`,
          sql`select from workspace_members where workspace_id = ${workspaceId}::uuid and user_id = ${userId}::uuid for update`,
        ),
        // Their own change of a reminder (`changeItemReminder`).
        holding(
          sql`select from work_items where id = ${items[at]}::uuid for key share`,
          sql`select from work_item_reminders where workspace_id = ${workspaceId}::uuid and user_id = ${userId}::uuid
               and item_id = ${items[at]}::uuid order by id for update`,
        ),
      ]),
    ]);
    expect(ended).toEqual([]);
    // One the worker gave way with would be left over, and one its person held at the time is the next pass's.
    expect(await pass()).toBe('quiet');
    expect(await kept(cloned.db, world)).toEqual([]);
    expect(await databaseEnded()).toBe(0);
  });

  test('all at once, again and again: nobody is ended by the database, and what is asked of the server is answered', async () => {
    const world = await aWorld(cloned.db);
    const items = [await anItem(world, 'Bir'), await anItem(world, 'İki')];
    const [bob, mel] = [person(world, 'bob').userId, person(world, 'mel').userId];
    const answers = new Map<number, number>();
    const asked = async (...request: Parameters<World['call']>): Promise<void> => {
      const { status } = await world.call(...request);
      answers.set(status, (answers.get(status) ?? 0) + 1);
    };
    const said: string[] = [];
    /** Each goes on by itself, so they meet at every step there is and not at one. */
    const again = async (act: (round: number) => Promise<void>): Promise<void> => {
      for (let round = 0; round < ROUNDS; round += 1) await act(round);
    };
    const anyOf = (round: number): string => String(items[round % items.length]?.id);
    await Promise.all([
      again(async () => {
        await sql`
          insert into work_item_reminders (id, workspace_id, user_id, item_id, remind_at)
          select gen_random_uuid(), ${world.workspaceId}::uuid, person, item, ${NOW}::timestamptz + random() * interval '1 hour'
            from unnest(array[${bob}, ${mel}]::uuid[]) as person,
                 unnest(array[${items[0]?.id}, ${items[1]?.id}]::uuid[]) as item`.execute(
          cloned.db,
        );
        said.push(await pass());
      }),
      again(async () => {
        said.push(await pass());
      }),
      ...[0, 1, 2].map(async (writer) => {
        await again(async (round) => {
          const assigneeId = [bob, mel, null][(round + writer) % 3] ?? null;
          await asked('oz', 'PATCH', `/work-items/${anyOf(round + writer)}`, { assigneeId });
        });
      }),
      again(async (round) => {
        const role = round % 2 === 0 ? 'admin' : 'member';
        await asked('oz', 'PATCH', `/members/${bob}`, { role });
        await asked('oz', 'PATCH', `/members/${mel}`, { role });
      }),
      again(async (round) => {
        const id = anId();
        const path = `/work-items/${anyOf(round)}/reminders`;
        await asked('bob', 'POST', path, { id, remindAt: inHours(100 + round) });
        await asked('bob', 'PATCH', `${path}/${id}`, { remindAt: inHours(900 + round) });
        await asked('bob', 'DELETE', `${path}/${id}`);
      }),
      again(async () => {
        await asked('mel', 'POST', '/inbox/read', { all: true });
      }),
    ]);
    expect([...answers.keys()].filter((status) => status >= 500)).toEqual([]);
    expect(new Set(said)).toEqual(new Set(['quiet']));
    expect(await databaseEnded()).toBe(0);
    expect(await pass()).toBe('quiet');
    // Those of the person's own that a change of their role refused are still to come; none that was due is left.
    const due = await cloned.db
      .selectFrom('work_item_reminders')
      .select('id')
      .where('remind_at', '<=', new Date(DUE))
      .execute();
    expect(due).toEqual([]);
  });
});
