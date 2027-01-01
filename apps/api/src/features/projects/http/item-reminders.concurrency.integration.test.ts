/**
 * A person's reminders set at the same moment (D-522): both limits hold, a request sent twice makes one, and the second of two is
 * answered or refused by its code, never by the database as a 500. On a cloned database, because commit order is the behaviour under
 * test and the harness's one rolled-back transaction has none (D-46).
 *
 * @needs-modules projects
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  sql,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  type ClonedDatabase,
} from '@purlay/db';
import {
  ITEM_REMINDERS_KEPT_MAX,
  ITEM_REMINDERS_PER_ITEM_MAX,
  ITEM_REMINDERS_PER_WORKSPACE_MAX,
  type WorkItem,
} from '@purlay/types';
import { composition } from '../../../composition';
import { holdWorkspace, holdWorkspacesAlone } from '../../../modules/auth/person-locks';
import { eraseAccount } from '../../../modules/users/erasure';
import { AppError } from '../../../platform/errors';
import { fixedClock } from '../../../platform/clock';
import { withoutRequest } from '../../../platform/logging';
import type { WorkspaceContext } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import { memberAtWork, somebodyWaits } from '../../../testing/at-work';
import { NOW } from '../../../testing/doubles';
import { deliverPending } from '../../../testing/fact-delivery';
import { anId } from '../../../testing/make-world';
import {
  aWorld,
  anItem,
  deleted,
  person,
  type Answer,
  type World,
} from '../../../testing/trash-world';
import { changeItemReminder, removeItemReminder, setItemReminder } from '../item-reminder-changes';
import { liveItems } from '../live-items';
import type { ProjectsTx } from '../schema';
import { PASSWORDS_ONLY } from '../../../testing/passwords-only';

let cloned: ClonedDatabase;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

const CLOCK = fixedClock(NOW);
const LATER = new Date(NOW.getTime() + 60_000);
const inHours = (hours: number): string =>
  new Date(NOW.getTime() + hours * 3_600_000).toISOString();

type Write = (transaction: ProjectsTx, context: WorkspaceContext) => Promise<string>;

/** A write in a transaction of its own, `before` its commit; answers what it did, or its refusal. */
const written = async (
  world: World,
  who: string,
  write: Write,
  before: () => Promise<void> = () => Promise.resolve(),
): Promise<string> =>
  await withoutRequest(
    async () =>
      await atomicallyOn(cloned.db)(async (transaction: ProjectsTx) => {
        const { userId } = person(world, who);
        const did = await write(
          transaction,
          await memberAtWork(transaction, userId, world.workspaceId),
        );
        await before();
        return did;
      }),
  ).catch((error: unknown) => (error instanceof AppError ? error.body.code : String(error)));

/** `second` asks while `first` has written and not committed: it waits for it, and reads what it left. Answers both. */
const inTurn = async (
  world: World,
  first: Write,
  second: Write,
): Promise<readonly (string | undefined)[]> => {
  let other: Promise<string> | undefined;
  const one = await written(world, 'bob', first, async () => {
    other = written(world, 'bob', second);
    await somebodyWaits(cloned.db);
  });
  return [one, await other];
};

const set =
  (item: WorkItem, remindAt: string, id = anId()): Write =>
  async (transaction, context) => {
    const { made, reminder } = await setItemReminder(transaction, CLOCK, context, item.id, {
      id,
      remindAt,
    });
    return `${made ? 'made' : 'found'} ${reminder.id}`;
  };

const changeTo =
  (item: WorkItem, id: string, remindAt: string): Write =>
  async (transaction, context) =>
    (await changeItemReminder(transaction, CLOCK, context, item.id, id, { remindAt })).id;

/** One of bob's, set and committed. */
const aSetReminder = async (world: World, item: WorkItem): Promise<{ readonly id: string }> => {
  const id = anId();
  expect(await written(world, 'bob', set(item, inHours(400), id))).toBe(`made ${id}`);
  return { id };
};

const countOf = async (world: World, who = 'bob'): Promise<number> =>
  (
    await cloned.db
      .selectFrom('work_item_reminders')
      .select('id')
      .where('workspace_id', '=', world.workspaceId)
      .where('user_id', '=', person(world, who).userId)
      .execute()
  ).length;

/** `count` of bob's, four on an item, on items of their own. */
const fill = async (world: World, count: number, state: 'open' | 'done'): Promise<void> => {
  await sql`
    with made as (
      insert into work_items (id, workspace_id, title, state, completed_at)
      select gen_random_uuid(), ${world.workspaceId}::uuid, 'Dolgu ' || n, ${state}::work_item_state,
             case when ${state} = 'done' then ${NOW}::timestamptz end
        from generate_series(1, ${Math.ceil(count / 4)}::int) as n
      returning id
    )
    insert into work_item_reminders (id, workspace_id, user_id, item_id, remind_at)
    select gen_random_uuid(), ${world.workspaceId}::uuid, ${person(world, 'bob').userId}::uuid, made.id,
           ${NOW}::timestamptz + interval '1 hour' * k
      from made cross join generate_series(1, 4) as k
     limit ${count}::int`.execute(cloned.db);
};

describe('integration: two reminders of a person at the same moment (D-522)', () => {
  test('one request sent twice, and one moment asked for twice, make one: the second answers the first’s', async () => {
    const world = await aWorld(cloned.db);
    const item = await anItem(world, 'Rapor');
    const id = anId();
    expect(await inTurn(world, set(item, inHours(1), id), set(item, inHours(1), id))).toEqual([
      `made ${id}`,
      `found ${id}`,
    ]);
    const first = anId();
    expect(await inTurn(world, set(item, inHours(2), first), set(item, inHours(2)))).toEqual([
      `made ${first}`,
      `found ${first}`,
    ]);
    expect(await countOf(world)).toBe(2);
  });

  test('through the application, all at once: one is made and every other answer is that one', async () => {
    const world = await aWorld(cloned.db);
    const item = await anItem(world, 'Rapor');
    const answers = await Promise.all(
      Array.from({ length: 6 }, () =>
        world.call('bob', 'POST', `/work-items/${item.id}/reminders`, {
          id: anId(),
          remindAt: inHours(3),
        }),
      ),
    );
    expect(answers.map(({ status }) => status).toSorted()).toEqual([200, 200, 200, 200, 200, 201]);
    expect(new Set(answers.map(({ body }) => (body as { id: string }).id)).size).toBe(1);
    expect(await countOf(world)).toBe(1);
  });

  test('the last place on an item, among a workspace’s open items and in all they keep is one’s', async () => {
    const onItem = await aWorld(cloned.db);
    const item = await anItem(onItem, 'Rapor');
    for (let n = 1; n < ITEM_REMINDERS_PER_ITEM_MAX; n += 1)
      expect(await written(onItem, 'bob', set(item, inHours(n)))).toStartWith('made');
    const inWorkspace = await aWorld(cloned.db);
    await fill(inWorkspace, ITEM_REMINDERS_PER_WORKSPACE_MAX - 1, 'open');
    const inAll = await aWorld(cloned.db);
    await fill(inAll, ITEM_REMINDERS_KEPT_MAX - 1, 'done');
    for (const [world, one, other, most] of [
      [onItem, item, item, ITEM_REMINDERS_PER_ITEM_MAX],
      [
        inWorkspace,
        await anItem(inWorkspace, 'Bir'),
        await anItem(inWorkspace, 'İki'),
        ITEM_REMINDERS_PER_WORKSPACE_MAX,
      ],
      [inAll, await anItem(inAll, 'Bir'), await anItem(inAll, 'İki'), ITEM_REMINDERS_KEPT_MAX],
    ] as const) {
      const [first, second] = await inTurn(world, set(one, inHours(10)), set(other, inHours(11)));
      expect(first).toStartWith('made');
      expect(second).toBe('ITEM_REMINDERS_LIMIT');
      expect(await countOf(world)).toBe(most);
    }
  });

  test('two changed to one moment: the second is refused on its field, and both are there', async () => {
    const world = await aWorld(cloned.db);
    const item = await anItem(world, 'Rapor');
    const [one, other] = [anId(), anId()];
    await written(world, 'bob', set(item, inHours(1), one));
    await written(world, 'bob', set(item, inHours(2), other));
    expect(
      await inTurn(world, changeTo(item, one, inHours(5)), changeTo(item, other, inHours(5))),
    ).toEqual([one, 'VALIDATION_FAILED']);
    expect(await countOf(world)).toBe(2);
  });

  test('one removed twice at once, and a set beside another person’s, wait for nobody or end by their code', async () => {
    const world = await aWorld(cloned.db);
    const item = await anItem(world, 'Rapor');
    const id = anId();
    await written(world, 'bob', set(item, inHours(1), id));
    const remove: Write = async (transaction, context) => {
      await removeItemReminder(transaction, context, item.id, id);
      return 'removed';
    };
    expect((await inTurn(world, remove, remove))[0]).toBe('removed');
    expect(await countOf(world)).toBe(0);
    // Another person's set is made while bob's is not committed: nobody waits for somebody else's reminder.
    let beside: string | undefined;
    await written(world, 'bob', set(item, inHours(1), id), async () => {
      beside = await written(world, 'ada', set(item, inHours(1), id));
    });
    expect(beside).toBe(`made ${id}`);
  });

  test('a set that waits for its item keeps no change of the person’s role waiting, which would close a circle with the item’s writer', async () => {
    const world = await aWorld(cloned.db);
    const item = await anItem(world, 'Rapor');
    const { id } = await aSetReminder(world, item);
    for (const write of [set(item, inHours(1)), changeTo(item, id, inHours(5))]) {
      let late: Promise<string> | undefined;
      await withoutRequest(async () => {
        await atomicallyOn(cloned.db)(async (transaction: ProjectsTx) => {
          await holdWorkspace(transaction, world.workspaceId);
          await transaction
            .selectFrom(liveItems())
            .select('id')
            .where('work_items.id', '=', item.id)
            .forUpdate()
            .execute();
          late = written(world, 'bob', write);
          await somebodyWaits(cloned.db);
          // What a change of their role takes, which holds the workspace's row that this write of the item asks for next.
          const membership = await cloned.db
            .selectFrom('workspace_members')
            .select('role')
            .where('workspace_id', '=', world.workspaceId)
            .where('user_id', '=', person(world, 'bob').userId)
            .forUpdate()
            .noWait()
            .execute();
          expect(membership).toHaveLength(1);
        });
      });
      expect(await late).not.toContain('error');
    }
    expect(await countOf(world)).toBe(2);
  });

  test('who is removed while they set one leaves none behind, and who was removed first is refused', async () => {
    const world = await aWorld(cloned.db);
    const item = await anItem(world, 'Rapor');
    const { userId } = person(world, 'bob');
    let leaving: Promise<Answer> | undefined;
    const during = await written(world, 'bob', set(item, inHours(1)), async () => {
      leaving = world.call('oz', 'DELETE', `/members/${userId}`);
      await somebodyWaits(cloned.db);
    });
    expect(during).toStartWith('made');
    expect((await leaving)?.status).toBe(204);
    // Written before they were gone, it is there until the fact of their leaving is delivered, which is after it.
    expect(await countOf(world)).toBe(1);
    await withoutRequest(async () => {
      await deliverPending(cloned.db, composition, { clock: fixedClock(LATER) });
    });
    expect(await countOf(world)).toBe(0);

    const other = await aWorld(cloned.db);
    const theirs = await anItem(other, 'Rapor');
    let late: Promise<Answer> | undefined;
    await withoutRequest(async () => {
      await atomicallyOn(cloned.db)(async (transaction) => {
        await holdWorkspacesAlone(transaction, [other.workspaceId]);
        await transaction
          .deleteFrom('workspace_members')
          .where('workspace_id', '=', other.workspaceId)
          .where('user_id', '=', person(other, 'bob').userId)
          .execute();
        late = other.call('bob', 'POST', `/work-items/${theirs.id}/reminders`, {
          id: anId(),
          remindAt: inHours(1),
        });
        await somebodyWaits(cloned.db);
      });
    });
    expect((await late)?.status).toBe(404);
    expect(await countOf(other)).toBe(0);
  });

  test('an account erased while a reminder is set takes it too, and who was erased first is refused', async () => {
    const world = await aWorld(cloned.db);
    const item = await anItem(world, 'Rapor');
    const erase = async (who: string, before: () => Promise<void>): Promise<void> => {
      const { userId, sessionId } = person(world, who);
      const { username } = await cloned.db
        .selectFrom('users')
        .select('username')
        .where('id', '=', userId)
        .executeTakeFirstOrThrow();
      await withoutRequest(async () => {
        await atomicallyOn(cloned.db)(async (transaction) => {
          const caller = { userId, sessionId };
          await eraseAccount(
            transaction,
            CLOCK,
            caller,
            username,
            composition.userErased,
            PASSWORDS_ONLY,
          );
          await before();
        });
      });
    };
    let erasing: Promise<void> | undefined;
    const during = await written(world, 'bob', set(item, inHours(1)), async () => {
      erasing = erase('bob', () => Promise.resolve());
      await somebodyWaits(cloned.db);
    });
    expect(during).toStartWith('made');
    await erasing;
    expect(await countOf(world)).toBe(0);
    let late: Promise<Answer> | undefined;
    await erase('mel', async () => {
      late = world.call('mel', 'POST', `/work-items/${item.id}/reminders`, {
        id: anId(),
        remindAt: inHours(1),
      });
      await somebodyWaits(cloned.db);
    });
    expect((await late)?.status).toBe(401);
    expect(await countOf(world, 'mel')).toBe(0);
  });

  test('a set that meets its item deleted for good finds no item, and leaves no reminder', async () => {
    const world = await aWorld(cloned.db);
    const item = await anItem(world, 'Silinecek');
    let late: Promise<string> | undefined;
    await withoutRequest(async () => {
      await atomicallyOn(cloned.db)(async (transaction: ProjectsTx) => {
        await holdWorkspace(transaction, world.workspaceId);
        await transaction.deleteFrom('work_items').where('id', '=', item.id).execute();
        late = written(world, 'bob', set(item, inHours(1)));
        await somebodyWaits(cloned.db);
      });
    });
    expect(await late).toBe('WORK_ITEM_NOT_FOUND');
    const other = await anItem(world, 'Çöpe giden');
    await written(world, 'bob', set(other, inHours(1)));
    await deleted(world, other);
    expect(await written(world, 'bob', set(other, inHours(2)))).toBe('WORK_ITEM_NOT_FOUND');
  });
});
