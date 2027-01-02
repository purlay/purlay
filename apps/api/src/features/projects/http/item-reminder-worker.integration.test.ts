/**
 * A person's reminders told by the worker the build carries (D-522, `item-reminder-tell.ts`): when, once, to whom, what the inbox says,
 * and who learns nothing. Time is the test's. On a cloned database: a batch that fails is rolled back by a transaction of its own,
 * which the harness's one is not (D-46).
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
import { composition } from '../../../composition';
import { markLifted, suspendedOnceListed } from '../../../testing/suspension-world';
import type { ItemReminders } from '@purlay/types';
import type { PushWork } from '../../../platform/push-work';
import { noSeam, noSeams, type ModuleSeams } from '../../../platform/ports/module-seams';
import { aGrant } from '../../../testing/facts';
import { startedWith } from '../../../testing/projects-pass';
import { passAt } from '../../../testing/reminder-pass';
import { changed, inHours, kept, remind, suspended, toldOf } from '../../../testing/reminder-world';
import { inZone } from '../../../testing/repeat-world';
import { countStatements } from '../../../testing/statement-counter';
import {
  aWorld,
  anItem,
  deleted,
  person,
  restored,
  type World,
} from '../../../testing/trash-world';

setDefaultTimeout(30_000);

let cloned: ClonedDatabase;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);

// A pass walks every workspace there is: what one test left would be told in the next.
afterEach(async () => {
  await cloned.db.deleteFrom('work_item_reminders').execute();
});

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

/** What a pass that has nothing to say of itself says. */
const quietly = { failures: [], lines: [] };

/** A pass that failed at nothing; answers the topics it published on. */
const pass = async (moment: string): Promise<readonly string[]> => {
  const { topics, ...said } = await passAt(cloned.db, moment);
  expect(said).toEqual(quietly);
  return topics;
};

const archive = async (world: World, archived: boolean): Promise<void> => {
  const answer = await world.call('oz', 'PATCH', `/projects/${world.project.id}`, { archived });
  expect(answer.status).toBe(200);
};

/** Everything the workspace keeps that somebody else might read, but the inbox. */
const whatOthersMayRead = async (world: World): Promise<unknown> => ({
  trail: await cloned.db
    .selectFrom('audit_log')
    .selectAll()
    .where('workspace_id', '=', world.workspaceId)
    .orderBy('id')
    .execute(),
  log: await cloned.db
    .selectFrom('project_events')
    .selectAll()
    .where('workspace_id', '=', world.workspaceId)
    .orderBy('id')
    .execute(),
  items: await cloned.db
    .selectFrom('work_items')
    .selectAll()
    .where('workspace_id', '=', world.workspaceId)
    .orderBy('id')
    .execute(),
  facts: await cloned.db
    .selectFrom('outbox')
    .selectAll()
    .where('workspace_id', '=', world.workspaceId)
    .orderBy('id')
    .execute(),
});

describe('integration: a reminder at a moment', () => {
  test('is told at its moment and not before, once, by nobody, and is gone', async () => {
    const world = await aWorld(cloned.db);
    const item = await anItem(world, 'Iğdır raporu');
    await remind(world, item, { remindAt: inHours(2) });
    await pass('2026-09-09T13:59:59.000Z');
    expect(await toldOf(world)).toEqual([]);
    await pass(inHours(2));
    const told = [{ to: 'bob', actor: null, item: item.id, params: { title: 'Iğdır raporu' } }];
    expect(await toldOf(world)).toEqual(told);
    expect(await kept(cloned.db, world)).toEqual([]);
    await pass('2026-09-09T14:01:00.000Z');
    expect(await toldOf(world)).toEqual(told);
  });

  test('nobody else sees that it was told: no trail, log, fact or change of the item, and one person’s tabs alone hear', async () => {
    const world = await aWorld(cloned.db);
    const item = await anItem(world, 'Rapor', { assigneeId: person(world, 'mel').userId });
    await remind(world, item, { remindAt: inHours(1) });
    const before = await whatOthersMayRead(world);
    const others = await cloned.db
      .selectFrom('inbox_entries')
      .selectAll()
      .where('workspace_id', '=', world.workspaceId)
      .execute();
    const topics = await pass(inHours(1));
    expect(await whatOthersMayRead(world)).toEqual(before);
    expect(topics).toHaveLength(1);
    expect(topics[0]).toContain(person(world, 'bob').userId);
    expect(
      await cloned.db
        .selectFrom('inbox_entries')
        .selectAll()
        .where('workspace_id', '=', world.workspaceId)
        .where('kind', '<>', 'work_item_reminder')
        .execute(),
    ).toEqual(others);
  });

  test('after days of standing still each item is one line, late, whoever has several on it', async () => {
    const world = await aWorld(cloned.db);
    const [one, other] = [await anItem(world, 'Bir'), await anItem(world, 'İki')];
    for (const hours of [1, 2, 30]) await remind(world, one, { remindAt: inHours(hours) });
    await remind(world, other, { remindAt: inHours(3) });
    await remind(world, other, { remindAt: inHours(3) }, 'mel');
    await remind(world, other, { remindAt: inHours(24 * 9) });
    await pass(inHours(24 * 5));
    expect((await toldOf(world)).map(({ to, item }) => [to, item]).toSorted()).toEqual(
      [
        ['bob', one.id],
        ['bob', other.id],
        ['mel', other.id],
      ].toSorted(),
    );
    // What is to come stays.
    expect(await kept(cloned.db, world)).toEqual([{ of: 'bob', toldFor: null }]);
  });

  test('after a stop the inbox has them by their moment, the latest on top, whatever their kind and however they were set', async () => {
    const world = await aWorld(cloned.db);
    for (const hours of [3, 6, 1, 5, 2])
      await remind(world, await anItem(world, `Saat ${String(hours)}`), {
        remindAt: inHours(hours),
      });
    // Nine of the day after: between the sixth hour and the thirtieth.
    await remind(world, await anItem(world, 'Saat 21', { dueOn: '2026-09-10' }), { daysBefore: 0 });
    await remind(world, await anItem(world, 'Saat 30'), { remindAt: inHours(30) });
    await pass(inHours(100));
    const { body } = await world.call('bob', 'GET', '/inbox');
    const { data } = body as { readonly data: readonly { readonly params: { title: string } }[] };
    expect(data.map(({ params }) => params.title)).toEqual(
      [30, 21, 6, 5, 3, 2, 1].map((hours) => `Saat ${String(hours)}`),
    );
  });

  test('whose item is finished, in the trash or in an archived project as its moment comes is dropped, and never told later', async () => {
    type Away = (world: World, id: string) => Promise<string>;
    type Back = (world: World, id: string, deletionId: string) => Promise<void>;
    const WAYS: readonly (readonly [Away, Back])[] = [
      [
        async (world, id): Promise<string> => {
          await changed(world, { id }, { state: 'done' });
          return '';
        },
        async (world, id): Promise<void> => {
          await changed(world, { id }, { state: 'open' });
        },
      ],
      [
        async (world, id): Promise<string> => await deleted(world, { id }),
        async (world, _, deletionId): Promise<void> => {
          await restored(world, deletionId);
        },
      ],
      [
        async (world): Promise<string> => {
          await archive(world, true);
          return '';
        },
        async (world): Promise<void> => {
          await archive(world, false);
        },
      ],
    ];
    for (const [away, back] of WAYS) {
      const world = await aWorld(cloned.db);
      const item = await anItem(world, 'Rapor');
      await remind(world, item, { remindAt: inHours(1) });
      await remind(world, item, { remindAt: inHours(48) });
      const deletionId = await away(world, item.id);
      expect(await pass(inHours(1))).toEqual([]);
      expect(await kept(cloned.db, world)).toHaveLength(1);
      await back(world, item.id, deletionId);
      await pass(inHours(2));
      expect(await toldOf(world)).toEqual([]);
      // The one whose moment was still to come is told in its time.
      await pass(inHours(48));
      expect(await toldOf(world)).toHaveLength(1);
    }
  });
});

describe('integration: a reminder before the due date', () => {
  const NEW_YORK = 'America/New_York';

  test('is told at nine in the workspace’s zone so many days before, once, with the date; and waits for another', async () => {
    const world = await aWorld(cloned.db);
    await inZone(world, NEW_YORK);
    const item = await anItem(world, 'Fatura', { dueOn: '2026-09-15' });
    await remind(world, item, { daysBefore: 2 });
    // 09:00 in New York is 13:00 UTC in September.
    await pass('2026-09-13T12:59:59.000Z');
    expect(await toldOf(world)).toEqual([]);
    await pass('2026-09-13T13:00:00.000Z');
    const told = [
      {
        to: 'bob',
        actor: null,
        item: item.id,
        params: { title: 'Fatura', dueOn: '2026-09-15' },
      },
    ];
    expect(await toldOf(world)).toEqual(told);
    expect(await kept(cloned.db, world)).toEqual([{ of: 'bob', toldFor: '2026-09-15' }]);
    for (const later of [
      '2026-09-13T13:01:00.000Z',
      '2026-09-15T13:00:00.000Z',
      '2026-10-01T13:00:00.000Z',
    ])
      await pass(later);
    expect(await toldOf(world)).toEqual(told);
    const { body } = await world.call('bob', 'GET', `/work-items/${item.id}/reminders`);
    expect((body as ItemReminders).reminders).toMatchObject([{ tellsAt: null }]);
  });

  test('the item’s day is the workspace’s, east and west of the date line', async () => {
    for (const [zone, before, moment] of [
      ['Pacific/Kiritimati', '2026-09-13T18:59:00.000Z', '2026-09-13T19:00:00.000Z'],
      ['Pacific/Pago_Pago', '2026-09-14T19:59:00.000Z', '2026-09-14T20:00:00.000Z'],
    ] as const) {
      const world = await aWorld(cloned.db);
      await inZone(world, zone);
      const item = await anItem(world, 'Yedek', { dueOn: '2026-09-14' });
      await remind(world, item, { daysBefore: 0 });
      await pass(before);
      expect({ zone, told: await toldOf(world) }).toEqual({ zone, told: [] });
      await pass(moment);
      expect(await toldOf(world)).toHaveLength(1);
    }
  });

  test('a date that moves is followed: told for the new one, by one change or by many, and not again for one it was told for', async () => {
    const world = await aWorld(cloned.db);
    const item = await anItem(world, 'Teklif', { dueOn: '2026-09-12' });
    await remind(world, item, { daysBefore: 1 });
    await changed(world, item, { dueOn: '2026-09-20' });
    await pass('2026-09-11T09:00:00.000Z');
    expect(await toldOf(world)).toEqual([]);
    await pass('2026-09-19T09:00:00.000Z');
    expect(await toldOf(world)).toMatchObject([{ params: { dueOn: '2026-09-20' } }]);
    // Away and back before the other date was told for: it was told for this one.
    await changed(world, item, { dueOn: '2026-10-20' });
    await pass('2026-09-19T09:01:00.000Z');
    await changed(world, item, { dueOn: null });
    await pass('2026-09-19T09:02:00.000Z');
    await changed(world, item, { dueOn: '2026-09-20' });
    await pass('2026-09-19T09:03:00.000Z');
    expect(await kept(cloned.db, world)).toEqual([{ of: 'bob', toldFor: '2026-09-20' }]);
    // By a change of many, so near that its moment is past: told at once, for the date it has.
    const many = await world.call('oz', 'POST', '/work-items/changes', {
      changes: [{ itemId: item.id, set: { dueOn: '2026-09-19' } }],
    });
    expect(many.status).toBe(200);
    await pass('2026-09-19T09:04:00.000Z');
    // One line of the item while it is unread, the newer.
    expect(await toldOf(world)).toMatchObject([{ params: { dueOn: '2026-09-19' } }]);
    expect(await kept(cloned.db, world)).toEqual([{ of: 'bob', toldFor: '2026-09-19' }]);
  });

  test('sleeps while its item is finished, in the trash or archived, and is told once it wakes', async () => {
    const world = await aWorld(cloned.db);
    const item = await anItem(world, 'Teklif', { dueOn: '2026-09-12' });
    await remind(world, item, { daysBefore: 1 });
    await changed(world, item, { state: 'done' });
    await pass('2026-09-11T09:00:00.000Z');
    await changed(world, item, { state: 'open' });
    const deletionId = await deleted(world, item);
    await pass('2026-09-11T09:01:00.000Z');
    await restored(world, deletionId);
    await archive(world, true);
    await pass('2026-09-11T09:02:00.000Z');
    expect(await toldOf(world)).toEqual([]);
    expect(await kept(cloned.db, world)).toEqual([{ of: 'bob', toldFor: null }]);
    await archive(world, false);
    await pass('2026-09-11T09:03:00.000Z');
    expect(await toldOf(world)).toHaveLength(1);
  });

  test('of one id, as two people may have it, each is its own: the one told ends no other’s', async () => {
    const world = await aWorld(cloned.db);
    const item = await anItem(world, 'Rapor', { dueOn: '2026-09-10' });
    for (const [first, second] of [
      [{ remindAt: inHours(1) }, { remindAt: inHours(48) }],
      [{ daysBefore: 0 }, { daysBefore: 0 }],
    ] as const) {
      const { id } = await remind(world, item, first);
      const same = await world.call('mel', 'POST', `/work-items/${item.id}/reminders`, {
        id,
        ...second,
      });
      expect(same.status).toBe(201);
    }
    await pass(inHours(1));
    expect((await kept(cloned.db, world)).filter(({ of }) => of === 'mel')).toHaveLength(2);
    // Mel's own is told in its time; a mark on Bob's says nothing of hers, whom somebody suspended keeps waiting.
    await suspended(world, 'mel', new Date(inHours(2)));
    await pass('2026-09-10T09:00:00.000Z');
    const left = await kept(cloned.db, world);
    expect(left).toContainEqual({ of: 'bob', toldFor: '2026-09-10' });
    expect(left).toContainEqual({ of: 'mel', toldFor: null });
    await suspended(world, 'mel', null);
    await pass('2026-09-11T12:00:00.000Z');
    expect((await toldOf(world)).filter(({ to }) => to === 'mel')).toHaveLength(1);
    expect(await kept(cloned.db, world)).toHaveLength(2);
  });

  test('beside one at the same moment it is one line, and both are done with', async () => {
    const world = await aWorld(cloned.db);
    const item = await anItem(world, 'Teklif', { dueOn: '2026-09-12' });
    await remind(world, item, { daysBefore: 1 });
    await remind(world, item, { daysBefore: 2 });
    await remind(world, item, { remindAt: '2026-09-11T09:00:00.000Z' });
    expect(await pass('2026-09-11T09:00:00.000Z')).toHaveLength(1);
    expect(await toldOf(world)).toHaveLength(1);
    expect(await kept(cloned.db, world)).toEqual([
      { of: 'bob', toldFor: '2026-09-12' },
      { of: 'bob', toldFor: '2026-09-12' },
    ]);
  });
});

describe('integration: whoever no longer gets in learns nothing', () => {
  /** A guest and a member with one of each kind, both due an hour from now or before. */
  const aScene = async (): Promise<World> => {
    const world = await aWorld(cloned.db);
    const item = await anItem(world, 'Gizli', { dueOn: '2026-09-10' });
    for (const who of ['gul', 'bob']) {
      await remind(world, item, { remindAt: inHours(1) }, who);
      await remind(world, item, { daysBefore: 0 }, who);
    }
    return world;
  };
  const DUE = '2026-09-10T09:00:00.000Z';
  const guest = async (world: World, given: Record<string, unknown>): Promise<void> => {
    await cloned.db
      .updateTable('workspace_members')
      .set(given)
      .where('workspace_id', '=', world.workspaceId)
      .where('user_id', '=', person(world, 'gul').userId)
      .execute();
  };

  test('a guest who is let in is told as a member is', async () => {
    const world = await aScene();
    await pass(DUE);
    expect((await toldOf(world)).map(({ to }) => to).toSorted()).toEqual(['bob', 'gul']);
  });

  test('a guest whose time is over, or who is no longer let into projects', async () => {
    for (const given of [
      { guest_expires_at: new Date('2020-01-01T00:00:00.000Z') },
      { guest_modules: ['chat'] },
    ]) {
      const world = await aScene();
      await guest(world, given);
      const topics = await pass(DUE);
      expect((await toldOf(world)).map(({ to }) => to)).toEqual(['bob']);
      expect(topics.join()).not.toContain(person(world, 'gul').userId);
      // The one at a moment is dropped; the other sleeps, and is told when they are back in time to be.
      expect((await kept(cloned.db, world)).filter(({ of }) => of === 'gul')).toEqual([
        { of: 'gul', toldFor: null },
      ]);
      await guest(world, { guest_expires_at: null, guest_modules: ['projects'] });
      await pass('2026-09-10T09:01:00.000Z');
      expect((await toldOf(world)).filter(({ to }) => to === 'gul')).toHaveLength(1);
    }
  });

  test('somebody suspended, erased or removed, before the fact of it is delivered', async () => {
    const world = await aScene();
    await suspended(world, 'bob', new Date());
    await pass(DUE);
    expect((await toldOf(world)).map(({ to }) => to)).toEqual(['gul']);
    await suspended(world, 'bob', null);
    await cloned.db
      .updateTable('users')
      .set({ deleted_at: new Date() })
      .where('id', '=', person(world, 'bob').userId)
      .execute();
    await pass(DUE);
    const other = await aScene();
    const removed = await other.call('oz', 'DELETE', `/members/${person(other, 'bob').userId}`);
    expect(removed.status).toBe(204);
    await pass(DUE);
    for (const each of [world, other])
      expect((await toldOf(each)).map(({ to }) => to)).toEqual(['gul']);
  });

  test('a workspace deleted, or without projects, is told nothing; what waited is told once it has them again', async () => {
    const world = await aScene();
    const remove = async (at: Date | null): Promise<unknown> =>
      await cloned.db
        .updateTable('workspaces')
        .set({ deleted_at: at })
        .where('id', '=', world.workspaceId)
        .execute();
    await remove(new Date());
    await pass(DUE);
    await remove(null);
    await aGrant(cloned.db, world.workspaceId, 'projects', 'off');
    await pass(DUE);
    expect(await toldOf(world)).toEqual([]);
    expect(await kept(cloned.db, world)).toHaveLength(4);
    await cloned.db
      .deleteFrom('workspace_modules')
      .where('workspace_id', '=', world.workspaceId)
      .execute();
    await pass(DUE);
    expect(await toldOf(world)).toHaveLength(2);
  });
});

describe('integration: telling that fails', () => {
  /** Has the inbox refuse every line of an item of this title, as a defect of ours or a broken row would. */
  const spoiling = async (raise: string, work: () => Promise<void>): Promise<void> => {
    await sql
      .raw(
        `create function spoil() returns trigger language plpgsql as $$ begin ${raise} return new; end $$;
         create trigger spoil before insert on inbox_entries for each row when (new.params ->> 'title' = 'Bozuk') execute function spoil();`,
      )
      .execute(cloned.db);
    try {
      await work();
    } finally {
      await sql
        .raw('drop trigger spoil on inbox_entries; drop function spoil();')
        .execute(cloned.db);
    }
  };

  test('one that cannot be told keeps no other waiting, is counted, logged without its person or item, and told by the next pass that can', async () => {
    const world = await aWorld(cloned.db);
    const broken = await anItem(world, 'Bozuk');
    const good = [await anItem(world, 'Bir'), await anItem(world, 'İki')];
    for (const item of [broken, ...good]) await remind(world, item, { remindAt: inHours(1) });
    await spoiling("raise exception 'broken';", async () => {
      const { failures, lines } = await passAt(cloned.db, inHours(1));
      expect(failures).toHaveLength(1);
      expect(lines).toMatchObject([
        { level: 'error', worker: 'deliver:item-reminders', workspaceId: world.workspaceId },
      ]);
      const written = JSON.stringify(lines);
      for (const secret of [person(world, 'bob').userId, broken.id, 'Bozuk'])
        expect(written).not.toContain(secret);
      expect((await toldOf(world)).map(({ item }) => item).toSorted()).toEqual(
        good.map(({ id }) => id).toSorted(),
      );
      expect(await kept(cloned.db, world)).toHaveLength(1);
    });
    await pass(inHours(2));
    expect(await toldOf(world)).toHaveLength(3);
    expect(await kept(cloned.db, world)).toEqual([]);
  });

  test('one that gave way to another writer is no failure: the next pass tells it', async () => {
    const world = await aWorld(cloned.db);
    await remind(world, await anItem(world, 'Bozuk'), { remindAt: inHours(1) });
    await spoiling("raise exception 'gave way' using errcode = '40P01';", async () => {
      await pass(inHours(1));
      expect(await kept(cloned.db, world)).toHaveLength(1);
    });
    await pass(inHours(1));
    expect(await toldOf(world)).toHaveLength(1);
  });

  test('a module stopped as it tells has told nobody, and its reminders wait', async () => {
    const world = await aWorld(cloned.db);
    const item = await anItem(world, 'Rapor', { dueOn: '2026-09-10' });
    await remind(world, item, { remindAt: inHours(1) });
    await remind(world, item, { daysBefore: 0 });
    const DUE = '2026-09-10T09:00:00.000Z';
    // The sink of a stopped module writes nothing and says so (D-296).
    const stopped: ModuleSeams = {
      ...noSeams,
      bind: () => ({
        written: () => [],
        seam: { ...noSeam, notifyMany: () => Promise.resolve([]) },
      }),
    };
    const { failures } = await passAt(cloned.db, DUE, {
      seamsFor: () => stopped,
    });
    expect(failures).toEqual([]);
    expect(await kept(cloned.db, world)).toEqual([
      { of: 'bob', toldFor: null },
      { of: 'bob', toldFor: null },
    ]);
    await pass(DUE);
    expect(await toldOf(world)).toHaveLength(1);
  });
});

describe('integration: what telling costs and hands on', () => {
  test('a device is told as of every pushed notice: one push for each line, in the transaction that wrote it', async () => {
    const world = await aWorld(cloned.db);
    const item = await anItem(world, 'Rapor');
    await remind(world, item, { remindAt: inHours(1) });
    const captured: PushWork[] = [];
    const { dependencies } = startedWith(cloned.db, inHours(1), {
      capture: (_, __, work) => {
        captured.push(...work);
        return Promise.resolve();
      },
      toldInbox: () => undefined,
    });
    await passAt(cloned.db, inHours(1), { seamsFor: dependencies.seamsFor });
    expect(captured).toMatchObject([
      {
        source: 'inbox',
        module: 'projects',
        kind: 'work_item_reminder',
        userId: person(world, 'bob').userId,
      },
    ]);
  });

  test('a hundred and fifty are told in as many statements as one', async () => {
    const world = await aWorld(cloned.db);
    const statementsFor = async (count: number): Promise<number> => {
      await sql`
        with made as (
          insert into work_items (id, workspace_id, title)
          select gen_random_uuid(), ${world.workspaceId}::uuid, 'İş ' || n from generate_series(1, ${count}::int) as n
          returning id
        )
        insert into work_item_reminders (id, workspace_id, user_id, item_id, remind_at)
        select gen_random_uuid(), ${world.workspaceId}::uuid, ${person(world, 'bob').userId}::uuid, id, ${inHours(1)}::timestamptz
          from made`.execute(cloned.db);
      const counted = countStatements(cloned.db);
      expect(await passAt(counted.db, inHours(1))).toMatchObject(quietly);
      expect(await kept(cloned.db, world)).toEqual([]);
      return counted.count();
    };
    const one = await statementsFor(1);
    expect(await statementsFor(150)).toBe(one);
    expect(await toldOf(world)).toHaveLength(151);
  });
});

describe('integration: item reminders of a suspended workspace (D-569)', () => {
  test('a workspace suspended between the listing and its visit keeps its reminder, another’s is told, and it is once lifted', async () => {
    const closed = await aWorld(cloned.db);
    const open = await aWorld(cloned.db);
    for (const world of [closed, open])
      await remind(world, await anItem(world, 'Rapor'), { remindAt: inHours(1) });
    const entitledFor = suspendedOnceListed(
      composition.entitledFor,
      closed.workspaceId,
      new Date(inHours(1)),
    );
    expect(await passAt(cloned.db, inHours(1), { entitledFor })).toMatchObject(quietly);
    expect(await toldOf(closed)).toEqual([]);
    expect(await kept(cloned.db, closed)).toHaveLength(1);
    expect(await toldOf(open)).toHaveLength(1);

    await markLifted(cloned.db, closed.workspaceId, new Date(inHours(2)));
    await pass(inHours(2));
    expect(await toldOf(closed)).toHaveLength(1);
    expect(await kept(cloned.db, closed)).toEqual([]);
  });
});
