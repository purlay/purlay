/**
 * An item that repeats, made on its day by the worker the build carries (D-521, `item-repeat-make.ts`): on which day in which zone, once,
 * for whom, under what, what the trail and the inbox say, and what becomes of one that cannot be made. Time is the test's. On a
 * cloned database: what a refused make wrote is rolled back by a transaction of its own, which the harness's one is not (D-46).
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
import {
  WORK_ITEMS_PER_PROJECT_MAX,
  addDays,
  daysToCome,
  type ItemRepeat,
  type ItemRepeatRule,
  type ItemRepeats,
  type WorkItem,
} from '@purlay/types';
import { aDayFromNow } from '../../../testing/doubles';
import { aGrant } from '../../../testing/facts';
import { passAt } from '../../../testing/repeat-pass';
import {
  askedAt,
  daysMade,
  inZone,
  madeBy,
  repeatNow,
  setToRepeat,
  toldIn,
  type Told,
} from '../../../testing/repeat-world';
import { countStatements } from '../../../testing/statement-counter';
import {
  aWorld,
  anItem,
  code,
  deleted,
  person,
  statusId,
  typeId,
  type World,
} from '../../../testing/trash-world';
import { REPEATS_PER_VISIT_MAX, dueRepeats } from '../item-repeat-due';

setDefaultTimeout(30_000);

let cloned: ClonedDatabase;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);

// A pass walks every workspace there is: what one test left would be made in the next.
afterEach(async () => {
  await cloned.db.deleteFrom('project_item_repeats').execute();
});

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

/** What a pass that has nothing to say of itself says. */
const quietly = { failures: [], lines: [] };

const change = async (
  world: World,
  repeat: ItemRepeat,
  moment: string,
  given: Record<string, unknown>,
): Promise<ItemRepeat> => {
  const answer = await askedAt(
    world,
    moment,
    'bob',
    'PATCH',
    `/projects/${world.project.id}/item-repeats/${repeat.id}`,
    { expectedUpdatedAt: repeat.updatedAt, ...given },
  );
  expect(code(answer)).toEqual([200, undefined]);
  return answer.body as ItemRepeat;
};

const listed = async (world: World, moment = '2026-09-10T12:00:00.000Z'): Promise<ItemRepeats> =>
  (await askedAt(world, moment, 'bob', 'GET', `/projects/${world.project.id}/item-repeats`))
    .body as ItemRepeats;

const suspend = async (world: World, name: string): Promise<void> => {
  await cloned.db
    .updateTable('users')
    .set({ suspended_at: new Date() })
    .where('id', '=', person(world, name).userId)
    .execute();
};

const leave = async (world: World, name: string): Promise<void> => {
  expect(
    (await world.call('oz', 'DELETE', `/members/${person(world, name).userId}`)).status,
  ).toBeLessThan(300);
};

/** Fills the project up to `room` items under its limit, as rows. */
const fillTheProject = async (world: World, room: number): Promise<void> => {
  const { held } = await cloned.db
    .selectFrom('work_items')
    .select((builder) => builder.fn.countAll<string>().as('held'))
    .where('project_id', '=', world.project.id)
    .executeTakeFirstOrThrow();
  await sql`
    insert into work_items (id, workspace_id, title, project_id, type_id, status_id, number, rank)
    select gen_random_uuid(), ${world.workspaceId}::uuid, 'Dolgu', ${world.project.id}::uuid,
           ${typeId(world.project, false)}::uuid, ${statusId(world.project, 'open')}::uuid, 10000 + n, 'a1'
      from generate_series(1, ${WORK_ITEMS_PER_PROJECT_MAX - Number(held) - room}::int) as n`.execute(
    cloned.db,
  );
};

const emptyTheProject = async (world: World): Promise<void> => {
  await cloned.db
    .deleteFrom('work_items')
    .where('project_id', '=', world.project.id)
    .where('title', '=', 'Dolgu')
    .execute();
};

describe('integration: an item that repeats is made on its day (make:repeats)', () => {
  test('whole and once: under its item, its setter’s, its days from that day, done by nobody, and it says which repeat it is of', async () => {
    const world = await aWorld(cloned.db);
    const stage = await anItem(world, 'Operasyon', { typeId: typeId(world.project, true) }, 'lena');
    const item = await anItem(world, 'Haftalık rapor', {
      parentId: stage.id,
      dueOn: '2026-09-11',
      body: 'Sayılar',
    });
    await anItem(world, 'İğneyi çuvaldızı say', { parentId: item.id });
    const repeat = await setToRepeat(world, { fromItemId: item.id });
    const before = await repeatNow(cloned.db, repeat.id);

    expect(await passAt(cloned.db, '2026-09-09T23:59:59.000Z')).toMatchObject(quietly);
    expect(await madeBy(cloned.db, repeat.id)).toEqual([]);

    expect(await passAt(cloned.db, '2026-09-10T00:00:30.000Z')).toMatchObject(quietly);
    const bob = person(world, 'bob').userId;
    const trail = { repeat: repeat.id, day: '2026-09-10' };
    const [root, under, ...more] = await madeBy(cloned.db, repeat.id);
    expect(more).toEqual([]);
    expect(root).toMatchObject({
      title: 'Haftalık rapor',
      parentId: stage.id,
      createdBy: bob,
      updatedBy: null,
      dueOn: '2026-09-12',
      trail,
    });
    expect(under).toMatchObject({ title: 'İğneyi çuvaldızı say', parentId: root?.id, trail });
    expect(await daysMade(cloned.db, repeat.id)).toEqual(['2026-09-10']);
    // `updated_at` is moved by people alone: a change somebody has open is not refused for this.
    expect(await repeatNow(cloned.db, repeat.id)).toEqual({ ...before, nextOn: '2026-09-11' });
    const read = await askedAt(
      world,
      '2026-09-10T08:00:00.000Z',
      'mel',
      'GET',
      `/work-items/${root?.id ?? ''}`,
    );
    expect(read.body).toMatchObject({
      repeat: { id: repeat.id, occursOn: '2026-09-10', nextOn: '2026-09-11' },
      madeByRepeat: true,
    });
    // What is under it too; not the one a person made and set to repeat.
    const said = async (id: string | undefined, reader = 'mel'): Promise<unknown> =>
      (await askedAt(world, '2026-09-10T08:00:00.000Z', reader, 'GET', `/work-items/${id ?? ''}`))
        .body;
    expect(await said(under?.id)).toMatchObject({ madeByRepeat: true });
    expect(await said(item.id)).not.toHaveProperty('madeByRepeat');
    const guests = await said(root?.id, 'gul');
    expect(guests).toMatchObject({ id: root?.id });
    expect(guests).not.toHaveProperty('madeByRepeat');

    // Again, later that day, and with a clock set back a day: nothing.
    for (const moment of [
      '2026-09-10T00:01:30.000Z',
      '2026-09-10T23:59:00.000Z',
      '2026-09-09T10:00:00.000Z',
    ])
      expect(await passAt(cloned.db, moment)).toMatchObject(quietly);
    expect(await madeBy(cloned.db, repeat.id)).toHaveLength(2);

    // The repeat deleted, its item goes on saying what made it.
    await cloned.db.deleteFrom('project_item_repeats').where('id', '=', repeat.id).execute();
    const left = await said(root?.id);
    expect(left).toMatchObject({ madeByRepeat: true });
    expect(left).not.toHaveProperty('repeat');
  });

  test('a day that has its row already is not made again, whatever the repeat says is next', async () => {
    const world = await aWorld(cloned.db);
    const repeat = await setToRepeat(world);
    await cloned.db
      .insertInto('project_item_repeat_runs')
      .values({ repeat_id: repeat.id, occurs_on: '2026-09-10', workspace_id: world.workspaceId })
      .execute();
    expect(await passAt(cloned.db, '2026-09-10T01:00:00.000Z')).toMatchObject(quietly);
    expect(await madeBy(cloned.db, repeat.id)).toEqual([]);
    expect(await repeatNow(cloned.db, repeat.id)).toMatchObject({
      nextOn: '2026-09-11',
      refusal: null,
    });
  });

  // The last minute of a day and the first of the next, where the clocks change too: on the night of the change, or at midnight itself.
  test.each([
    ['UTC', '2026-09-09T23:59:00Z', '2026-09-10T00:00:00Z', '2026-09-10'],
    ['Europe/Istanbul', '2026-09-09T20:59:00Z', '2026-09-09T21:00:00Z', '2026-09-10'],
    ['Pacific/Kiritimati', '2026-09-10T09:59:00Z', '2026-09-10T10:00:00Z', '2026-09-11'],
    ['Pacific/Pago_Pago', '2026-09-10T10:59:00Z', '2026-09-10T11:00:00Z', '2026-09-10'],
    ['America/New_York', '2026-11-01T03:59:00Z', '2026-11-01T04:00:00Z', '2026-11-01'],
    ['America/New_York', '2026-11-02T04:59:00Z', '2026-11-02T05:00:00Z', '2026-11-02'],
    ['America/New_York', '2027-03-14T04:59:00Z', '2027-03-14T05:00:00Z', '2027-03-14'],
    ['America/New_York', '2027-03-15T03:59:00Z', '2027-03-15T04:00:00Z', '2027-03-15'],
    ['Asia/Beirut', '2027-03-27T21:59:00Z', '2027-03-27T22:00:00Z', '2027-03-28'],
  ])(
    'in %s its day begins at the workspace’s own midnight (%s, %s: %s)',
    async (zone, last, first, day) => {
      const world = await aWorld(cloned.db);
      await inZone(world, zone);
      // The spring after is further off than a session lasts.
      await cloned.db
        .updateTable('sessions')
        .set({ expires_at: aDayFromNow(new Date(first)) })
        .where('user_id', '=', person(world, 'bob').userId)
        .execute();
      const repeat = await setToRepeat(world, {
        moment: new Date(Date.parse(last) - 60_000).toISOString(),
      });
      await passAt(cloned.db, last);
      expect(await daysMade(cloned.db, repeat.id)).toEqual([]);
      await passAt(cloned.db, first);
      expect(await daysMade(cloned.db, repeat.id)).toEqual([day]);
    },
  );

  test('a zone changed after a day was made makes it no second time, either way', async () => {
    const world = await aWorld(cloned.db);
    await inZone(world, 'Europe/Istanbul');
    const repeat = await setToRepeat(world);
    await passAt(cloned.db, '2026-09-09T21:00:00.000Z');
    expect(await daysMade(cloned.db, repeat.id)).toEqual(['2026-09-10']);
    // It is the 9th again, then the 10th for a second time.
    await inZone(world, 'America/New_York');
    await passAt(cloned.db, '2026-09-09T21:01:00.000Z');
    await passAt(cloned.db, '2026-09-10T12:00:00.000Z');
    expect(await daysMade(cloned.db, repeat.id)).toEqual(['2026-09-10']);
    // And at once the 11th, which began there long ago.
    await inZone(world, 'Pacific/Kiritimati');
    await passAt(cloned.db, '2026-09-10T12:01:00.000Z');
    expect(await daysMade(cloned.db, repeat.id)).toEqual(['2026-09-10', '2026-09-11']);
    expect(await madeBy(cloned.db, repeat.id)).toHaveLength(2);
  });

  test('the 31st, the 30th and the 29th fall on a short month’s last day, and on their own again after it', async () => {
    const world = await aWorld(cloned.db);
    const monthly = (day: number): ItemRepeatRule => ({ unit: 'month', every: 1, day });
    const made = [];
    for (const day of [31, 30, 29])
      made.push(
        await setToRepeat(world, { rule: monthly(day), moment: '2027-01-28T12:00:00.000Z' }),
      );
    for (
      let at = Date.parse('2027-01-28T13:00:00.000Z');
      at < Date.parse('2027-05-01');
      at += 86_400_000
    )
      await passAt(cloned.db, new Date(at).toISOString());
    const days = [];
    for (const { id } of made) days.push(await daysMade(cloned.db, id));
    expect(days).toEqual([
      ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30'],
      ['2027-01-30', '2027-02-28', '2027-03-30', '2027-04-30'],
      ['2027-01-29', '2027-02-28', '2027-03-29', '2027-04-29'],
    ]);
  });

  test('after days of standing still it makes the newest one alone, its days counted from that one', async () => {
    const world = await aWorld(cloned.db);
    const item = await anItem(world, 'Yedek', { dueOn: '2026-09-10' });
    const daily = await setToRepeat(world, { fromItemId: item.id });
    const weekly = await setToRepeat(world, { rule: { unit: 'week', every: 1, weekdays: [1, 5] } });
    // Wednesday the 23rd: the Monday before is the 21st.
    await passAt(cloned.db, '2026-09-23T09:00:00.000Z');
    await passAt(cloned.db, '2026-09-23T09:01:00.000Z');
    expect(await daysMade(cloned.db, daily.id)).toEqual(['2026-09-23']);
    expect(await daysMade(cloned.db, weekly.id)).toEqual(['2026-09-21']);
    expect((await madeBy(cloned.db, daily.id)).map(({ dueOn }) => dueOn)).toEqual(['2026-09-24']);
    expect(await repeatNow(cloned.db, weekly.id)).toMatchObject({ nextOn: '2026-09-25' });
  });

  test('its last day is made, late too, and it has ended after it', async () => {
    const world = await aWorld(cloned.db);
    const repeat = await setToRepeat(world, { endsOn: '2026-09-11' });
    await passAt(cloned.db, '2026-09-15T09:00:00.000Z');
    await passAt(cloned.db, '2026-09-16T09:00:00.000Z');
    expect(await daysMade(cloned.db, repeat.id)).toEqual(['2026-09-11']);
    expect(await repeatNow(cloned.db, repeat.id)).toMatchObject({ nextOn: null });
  });

  test('a paused one makes nothing, and nothing of its pause afterwards', async () => {
    const world = await aWorld(cloned.db);
    const repeat = await setToRepeat(world);
    const paused = await change(world, repeat, '2026-09-09T13:00:00.000Z', { paused: true });
    await passAt(cloned.db, '2026-09-12T09:00:00.000Z');
    expect(await daysMade(cloned.db, repeat.id)).toEqual([]);
    await change(world, paused, '2026-09-13T09:00:00.000Z', { paused: false });
    await passAt(cloned.db, '2026-09-13T09:01:00.000Z');
    expect(await daysMade(cloned.db, repeat.id)).toEqual(['2026-09-13']);
  });

  test('an archived project’s, and those of a workspace deleted or without projects, wait; afterwards the newest one is made', async () => {
    const world = await aWorld(cloned.db);
    const repeat = await setToRepeat(world);
    const archive = async (at: Date | null): Promise<unknown> =>
      await cloned.db
        .updateTable('projects')
        .set({ archived_at: at })
        .where('id', '=', world.project.id)
        .execute();
    const remove = async (at: Date | null): Promise<unknown> =>
      await cloned.db
        .updateTable('workspaces')
        .set({ deleted_at: at })
        .where('id', '=', world.workspaceId)
        .execute();
    await archive(new Date());
    expect(await passAt(cloned.db, '2026-09-10T09:00:00.000Z')).toMatchObject(quietly);
    await archive(null);
    await remove(new Date());
    expect(await passAt(cloned.db, '2026-09-11T09:00:00.000Z')).toMatchObject(quietly);
    await remove(null);
    await aGrant(cloned.db, world.workspaceId, 'projects', 'off');
    expect(await passAt(cloned.db, '2026-09-12T09:00:00.000Z')).toMatchObject(quietly);
    await cloned.db
      .deleteFrom('workspace_modules')
      .where('workspace_id', '=', world.workspaceId)
      .execute();
    expect(await daysMade(cloned.db, repeat.id)).toEqual([]);
    expect(await repeatNow(cloned.db, repeat.id)).toMatchObject({ refusal: null });
    await passAt(cloned.db, '2026-09-13T09:00:00.000Z');
    expect(await daysMade(cloned.db, repeat.id)).toEqual(['2026-09-13']);
  });

  test('its item finished, in the trash or moved away, it is made at the top of the project', async () => {
    const world = await aWorld(cloned.db);
    const parents = [];
    for (const title of ['Biten', 'Silinen', 'Taşınan'])
      parents.push(await anItem(world, title, { typeId: typeId(world.project, true) }, 'lena'));
    const repeats: ItemRepeat[] = [];
    for (const parent of parents) {
      const item = await anItem(world, 'Rapor', { parentId: parent.id });
      repeats.push(await setToRepeat(world, { fromItemId: item.id }));
      expect(
        code(await world.call('oz', 'PATCH', `/work-items/${item.id}`, { parentId: null })),
      ).toEqual([200, undefined]);
    }
    const [finished, trashed, moved] = parents.map(({ id }) => id);
    await cloned.db
      .updateTable('work_items')
      .set({ state: 'done', status_id: statusId(world.project, 'done'), completed_at: new Date() })
      .where('id', '=', finished ?? '')
      .execute();
    await deleted(world, { id: trashed ?? '' });
    const other = (
      await world.call('oz', 'POST', '/projects', { templateId: 'staged-delivery', name: 'Öteki' })
    ).body as World['project'];
    expect(
      code(await world.call('oz', 'PATCH', `/work-items/${moved ?? ''}`, { projectId: other.id })),
    ).toEqual([200, undefined]);
    expect(await passAt(cloned.db, '2026-09-10T09:00:00.000Z')).toMatchObject(quietly);
    for (const { id } of repeats)
      expect((await madeBy(cloned.db, id)).map(({ parentId }) => parentId)).toEqual([null]);
  });
});

/** mulberry32: the same repeats for the same seed. */
const randomOf = (seed: number): ((under: number) => number) => {
  let state = seed;
  return (under): number => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) % under;
  };
};

describe('integration: what is said to come is what the passes make', () => {
  const SEEDS = 30;
  const SAID = 3;
  const noonOf = (day: string): string => `${day}T12:00:00.000Z`;

  const aRule = (random: (under: number) => number): ItemRepeatRule => {
    const every = 1 + random(3);
    if (random(3) === 0) return { unit: 'day', every };
    if (random(2) === 0) return { unit: 'month', every, day: 1 + random(31) };
    const weekdays = [1, 2, 3, 4, 5, 6, 7].filter(() => random(2) === 0);
    return { unit: 'week', every, weekdays: weekdays.length === 0 ? [3] : weekdays };
  };
  /** The days said of a repeat as it is read, on a day of the workspace. */
  const saidOf = (
    { rule, startsOn, endsOn, nextOn, madeOn }: ItemRepeat,
    today: string,
  ): readonly string[] =>
    daysToCome({ rhythm: { rule, startsOn, endsOn }, dueOn: nextOn, madeOn, today }, SAID);

  test('whatever was missed, made already, changed or paused before', async () => {
    const world = await aWorld(cloned.db);
    // The walk's days end well before this one, whatever the seeds choose.
    const pastTheWalk = aDayFromNow(new Date('2045-01-01'));
    await sql`update sessions set expires_at = ${pastTheWalk}`.execute(cloned.db);
    const seen = { missed: 0, madeToday: 0, resumed: 0, changed: 0, ended: 0 };
    for (let seed = 1; seed <= SEEDS; seed += 1) {
      await cloned.db.deleteFrom('project_item_repeats').execute();
      const random = randomOf(seed);
      let today = addDays('2027-01-20', random(60));
      const set = await setToRepeat(world, { moment: noonOf(today), rule: aRule(random) });
      const read = async (): Promise<ItemRepeat> =>
        (
          await askedAt(
            world,
            noonOf(today),
            'bob',
            'GET',
            `/projects/${world.project.id}/item-repeats/${set.id}`,
          )
        ).body as ItemRepeat;
      let now = set;
      for (let turn = 0; turn < 3; turn += 1) {
        // Days go by with nobody at work, or the day it has comes.
        today = random(2) === 0 ? addDays(today, random(40)) : (now.nextOn ?? today);
        if (random(2) === 0) await passAt(cloned.db, noonOf(today));
        now = await read();
        if (random(3) === 0) {
          now = await change(world, now, noonOf(today), { paused: true });
          today = addDays(today, random(3) * 5);
          now = await change(world, now, noonOf(today), { paused: false });
          seen.resumed += 1;
        }
        if (random(3) === 0) {
          now = await change(world, now, noonOf(today), {
            rule: aRule(random),
            endsOn: random(2) === 0 ? null : addDays(today, 100 + random(60)),
          });
          seen.changed += 1;
        }
      }
      if (now.madeOn === today) seen.madeToday += 1;
      if (now.nextOn !== null && now.nextOn < today) seen.missed += 1;
      const said = saidOf(now, today);
      if (said.length < SAID) seen.ended += 1;
      const before = await daysMade(cloned.db, set.id);
      for (const day of said) {
        // A day past the last pass is made on its own day; a late one today.
        if (day > today) {
          await passAt(cloned.db, noonOf(addDays(day, -1)));
          today = day;
        }
        await passAt(cloned.db, noonOf(today));
      }
      const made = (await daysMade(cloned.db, set.id)).filter((day) => !before.includes(day));
      expect({ seed, made }).toEqual({ seed, made: [...said] });
    }
    // The walk came by each of them.
    expect(Object.values(seen).every((times) => times > 0)).toBe(true);
  });
});

describe('integration: whom what repeats is made for, and who is told', () => {
  const givenTo = async (world: World, name: string): Promise<WorkItem> =>
    await anItem(world, 'Yedek al', { assigneeId: person(world, name).userId });

  test('whom it is given to is told once that it is theirs, by nobody; its setter too; and nobody else', async () => {
    const world = await aWorld(cloned.db);
    const his = await setToRepeat(world, { fromItemId: (await givenTo(world, 'bob')).id });
    const guests = await setToRepeat(world, { fromItemId: (await givenTo(world, 'gul')).id });
    await setToRepeat(world);
    await cloned.db.deleteFrom('inbox_entries').execute();
    const { topics } = await passAt(cloned.db, '2026-09-10T09:00:00.000Z');
    await passAt(cloned.db, '2026-09-10T09:01:00.000Z');
    const told = await toldIn(world);
    const expected: Told[] = [];
    for (const [to, { id }] of [
      ['bob', his],
      ['gul', guests],
    ] as const)
      expected.push({
        to,
        kind: 'work_item_repeated',
        actor: null,
        subject: (await madeBy(cloned.db, id))[0]?.id ?? '',
        params: { title: 'Yedek al' },
      });
    expect(told.toSorted((a, b) => a.to.localeCompare(b.to))).toEqual(expected);
    // Their tabs alone hear of it, after the commit.
    expect(topics.toSorted()).toEqual(
      ['bob', 'gul'].map((name) => `user:${person(world, name).userId}`).toSorted(),
    );
  });

  test('several items at once are one notice, which says how many more there are', async () => {
    const world = await aWorld(cloned.db);
    const item = await givenTo(world, 'mel');
    for (const title of ['Bir', 'İki'])
      await anItem(world, title, { parentId: item.id, assigneeId: person(world, 'mel').userId });
    await setToRepeat(world, { fromItemId: item.id });
    await cloned.db.deleteFrom('inbox_entries').execute();
    await passAt(cloned.db, '2026-09-10T09:00:00.000Z');
    expect(await toldIn(world)).toMatchObject([
      { to: 'mel', params: { title: 'Yedek al', others: 2 } },
    ]);
  });

  test('somebody suspended, gone or no longer let in is left out of it and told nothing; the trail and the list say so', async () => {
    const world = await aWorld(cloned.db);
    const field = (
      await world.call('oz', 'POST', `/projects/${world.project.id}/fields`, {
        id: '01995c80-0000-7000-8000-0000000000f1',
        name: 'Onaylayan',
        kind: 'person',
      })
    ).body as { readonly id: string };
    const item = await givenTo(world, 'mel');
    const child = await anItem(world, 'Kontrol', {
      parentId: item.id,
      assigneeId: person(world, 'ada').userId,
    });
    expect(
      code(
        await world.call('oz', 'PATCH', `/work-items/${child.id}`, {
          fieldValues: { [field.id]: person(world, 'mel').userId },
        }),
      ),
    ).toEqual([200, undefined]);
    const repeat = await setToRepeat(world, { fromItemId: item.id });
    const guests = await setToRepeat(world, { fromItemId: (await givenTo(world, 'gul')).id });
    await suspend(world, 'mel');
    await leave(world, 'ada');
    await cloned.db
      .updateTable('workspace_members')
      .set({ guest_expires_at: new Date(1) })
      .where('workspace_id', '=', world.workspaceId)
      .where('user_id', '=', person(world, 'gul').userId)
      .execute();
    await cloned.db.deleteFrom('inbox_entries').execute();
    const list = await listed(world);
    expect(list.repeats.map(({ assigneeId, left }) => [assigneeId, left])).toEqual([
      [null, [{ kind: 'person', count: 3 }]],
      [null, [{ kind: 'person', count: 1 }]],
    ]);

    expect(await passAt(cloned.db, '2026-09-10T09:00:00.000Z')).toMatchObject(quietly);
    for (const { id } of [repeat, guests]) {
      const made = await madeBy(cloned.db, id);
      expect(made.length).toBeGreaterThan(0);
      for (const row of made) {
        expect(row.assigneeId).toBeNull();
        expect(row.trail).toMatchObject({ repeat: id, left: 'person' });
      }
    }
    expect(await toldIn(world)).toEqual([]);
    const named = await cloned.db
      .selectFrom('work_item_field_values')
      .select('work_item_id')
      .where('workspace_id', '=', world.workspaceId)
      .where('work_item_id', '<>', child.id)
      .execute();
    expect(named).toEqual([]);

    // Back, they are given the next one.
    await cloned.db
      .updateTable('users')
      .set({ suspended_at: null })
      .where('id', '=', person(world, 'mel').userId)
      .execute();
    await passAt(cloned.db, '2026-09-11T09:00:00.000Z');
    expect((await toldIn(world)).map(({ to }) => to)).toEqual(['mel']);
  });

  test.each([
    ['suspended', suspend],
    ['gone', leave],
    [
      'a guest now',
      async (world: World, name: string): Promise<void> => {
        await cloned.db
          .updateTable('workspace_members')
          .set({ access_kind: 'guest', guest_since: new Date(0), guest_modules: ['projects'] })
          .where('workspace_id', '=', world.workspaceId)
          .where('user_id', '=', person(world, name).userId)
          .execute();
      },
    ],
  ] as const)('its setter %s, it goes on, and what it makes is nobody’s', async (_, becomes) => {
    const world = await aWorld(cloned.db);
    const repeat = await setToRepeat(world);
    await becomes(world, 'bob');
    expect(await passAt(cloned.db, '2026-09-10T09:00:00.000Z')).toMatchObject(quietly);
    expect(await madeBy(cloned.db, repeat.id)).toMatchObject([
      { createdBy: null, updatedBy: null },
    ]);
  });

  test('one that holds others is made though its setter leads the project no more', async () => {
    const world = await aWorld(cloned.db);
    const stage = await anItem(world, 'Sürüm', { typeId: typeId(world.project, true) }, 'lena');
    const repeat = await setToRepeat(world, { fromItemId: stage.id, who: 'lena' });
    await cloned.db
      .updateTable('projects')
      .set({ lead_id: person(world, 'mel').userId })
      .where('id', '=', world.project.id)
      .execute();
    expect(await passAt(cloned.db, '2026-09-10T09:00:00.000Z')).toMatchObject(quietly);
    expect(await madeBy(cloned.db, repeat.id)).toHaveLength(1);
  });
});

describe('integration: a repeat that cannot be made', () => {
  test('a full project: kept, said once to its setter, tried after a growing wait, and made when there is room', async () => {
    const world = await aWorld(cloned.db);
    const item = await anItem(world, 'Rapor');
    await anItem(world, 'Ek', { parentId: item.id });
    const big = await setToRepeat(world, { fromItemId: item.id });
    const small = await setToRepeat(world);
    await fillTheProject(world, 1);
    expect(await passAt(cloned.db, '2026-09-10T00:01:00.000Z')).toMatchObject(quietly);
    // The one that has room is made, though it comes after.
    expect(await daysMade(cloned.db, small.id)).toEqual(['2026-09-10']);
    expect(await daysMade(cloned.db, big.id)).toEqual([]);
    expect(await madeBy(cloned.db, big.id)).toEqual([]);
    expect(await repeatNow(cloned.db, big.id)).toEqual({
      nextOn: '2026-09-10',
      refusal: 'PROJECT_ITEMS_LIMIT',
      refusedAt: '2026-09-10T00:01:00.000Z',
      updatedAt: big.updatedAt,
    });
    expect((await listed(world)).repeats.find(({ id }) => id === big.id)?.refusal).toEqual({
      at: '2026-09-10T00:01:00.000Z',
      reason: 'PROJECT_ITEMS_LIMIT',
    });
    expect(await toldIn(world)).toEqual([
      {
        to: 'bob',
        kind: 'item_repeat_refused',
        actor: null,
        subject: world.project.id,
        params: { title: 'Rapor', reason: 'PROJECT_ITEMS_LIMIT' },
      },
    ]);
    // Read and cleared: a second one would not be folded into it.
    await cloned.db.deleteFrom('inbox_entries').execute();

    // Five minutes, then twice as long each time, then every hour; the minute before, it is not tried.
    const triedAt = async (minute: number): Promise<string> => {
      const moment = new Date(Date.parse('2026-09-10T00:00:00Z') + minute * 60_000).toISOString();
      await passAt(cloned.db, moment);
      const { refusedAt } = await repeatNow(cloned.db, big.id);
      return refusedAt === moment ? 'tried' : 'waits';
    };
    for (const minute of [6, 12, 24, 48, 96, 156, 216])
      expect([await triedAt(minute - 1), await triedAt(minute)]).toEqual(['waits', 'tried']);
    expect(await toldIn(world)).toEqual([]);

    await emptyTheProject(world);
    await passAt(cloned.db, '2026-09-10T06:40:00.000Z');
    expect(await daysMade(cloned.db, big.id)).toEqual(['2026-09-10']);
    expect(await repeatNow(cloned.db, big.id)).toMatchObject({
      nextOn: '2026-09-11',
      refusal: null,
      refusedAt: null,
    });
  });

  test('what a person changes is tried at once, and the next day’s takes the place of the one that was refused', async () => {
    const world = await aWorld(cloned.db);
    const changedOne = await setToRepeat(world);
    const left = await setToRepeat(world);
    await fillTheProject(world, 0);
    await passAt(cloned.db, '2026-09-10T00:01:00.000Z');
    await emptyTheProject(world);
    await change(world, changedOne, '2026-09-10T00:02:00.000Z', { endsOn: '2026-12-31' });
    await passAt(cloned.db, '2026-09-10T00:03:00.000Z');
    expect(await daysMade(cloned.db, changedOne.id)).toEqual(['2026-09-10']);
    expect(await daysMade(cloned.db, left.id)).toEqual([]);
    await passAt(cloned.db, '2026-09-11T05:00:00.000Z');
    expect(await daysMade(cloned.db, left.id)).toEqual(['2026-09-11']);
  });

  test('a status at its hard limit, a project with no type of the kind, a workspace that is full, and a later release’s: each by its reason', async () => {
    const reasonOf = async (
      spoil: (world: World, repeat: ItemRepeat) => Promise<unknown>,
    ): Promise<unknown> => {
      const world = await aWorld(cloned.db);
      const repeat = await setToRepeat(world);
      await spoil(world, repeat);
      expect(await passAt(cloned.db, '2026-09-10T00:01:00.000Z')).toMatchObject(quietly);
      const { refusal, nextOn } = await repeatNow(cloned.db, repeat.id);
      expect(nextOn).toBe('2026-09-10');
      expect((await toldIn(world)).map(({ to, kind }) => [to, kind])).toEqual([
        ['bob', 'item_repeat_refused'],
      ]);
      await cloned.db.deleteFrom('project_item_repeats').execute();
      return refusal;
    };
    expect(
      await reasonOf(async (world) => {
        await cloned.db
          .updateTable('project_statuses')
          .set({ wip_limit: 1, wip_mode: 'hard' })
          .where('id', '=', statusId(world.project, 'open'))
          .execute();
      }),
    ).toBe('WIP_LIMIT_REACHED');
    expect(
      await reasonOf(async (world) => {
        await cloned.db
          .deleteFrom('work_items')
          .where('project_id', '=', world.project.id)
          .execute();
        await cloned.db
          .deleteFrom('project_types')
          .where('project_id', '=', world.project.id)
          .where('contains', '=', false)
          .execute();
      }),
    ).toBe('VALIDATION_FAILED');
    expect(
      await reasonOf(async (world) => {
        await cloned.db
          .insertInto('workspace_quotas')
          .values({
            workspace_id: world.workspaceId,
            kind: 'projects:items',
            limit_value: 1,
            reason: 'test',
            changed_at: new Date(0),
          })
          .execute();
      }),
    ).toBe('WORK_ITEMS_LIMIT');
    for (const later of [{ rule: '{"unit":"moon"}' }, { definition: '{"v":2,"items":[]}' }])
      expect(
        await reasonOf(async (_, repeat) => {
          await cloned.db
            .updateTable('project_item_repeats')
            .set(later)
            .where('id', '=', repeat.id)
            .execute();
        }),
      ).toBe('ITEM_REPEAT_UNREADABLE');
  });

  test('several of one project refused are one notice, which says how many more there are, each person’s own', async () => {
    const world = await aWorld(cloned.db);
    for (const title of ['Bir', 'İki', 'Üç'])
      await setToRepeat(world, { fromItemId: (await anItem(world, title)).id });
    await setToRepeat(world, { who: 'mel' });
    const late = await anItem(world, 'Dört');
    await fillTheProject(world, 0);
    await passAt(cloned.db, '2026-09-10T00:01:00.000Z');
    const reason = 'PROJECT_ITEMS_LIMIT';
    const told = await toldIn(world);
    expect(told.map(({ to }) => to).toSorted()).toEqual(['bob', 'mel']);
    expect(told.find(({ to }) => to === 'bob')).toMatchObject({
      subject: world.project.id,
      params: { reason, others: 2 },
    });
    expect(told.find(({ to }) => to === 'mel')?.params).toEqual({
      title: 'Haftalık rapor',
      reason,
    });

    // One more, once that was read, is told with those that still cannot be made.
    await cloned.db.updateTable('inbox_entries').set({ read_at: new Date() }).execute();
    const { id } = await setToRepeat(world, {
      fromItemId: late.id,
      moment: '2026-09-09T13:00:00Z',
    });
    await passAt(cloned.db, '2026-09-10T00:02:00.000Z');
    expect(await repeatNow(cloned.db, id)).toMatchObject({ refusal: reason });
    expect((await toldIn(world)).at(-1)).toMatchObject({
      to: 'bob',
      params: { title: 'Dört', reason, others: 3 },
    });
  });

  test('its setter gone, the project’s lead is told; with neither, nobody', async () => {
    const world = await aWorld(cloned.db);
    const other = await aWorld(cloned.db);
    for (const each of [world, other]) {
      await setToRepeat(each);
      await leave(each, 'bob');
      await fillTheProject(each, 0);
    }
    await suspend(other, 'lena');
    await passAt(cloned.db, '2026-09-10T00:01:00.000Z');
    expect((await toldIn(world)).map(({ to }) => to)).toEqual(['lena']);
    expect(await toldIn(other)).toEqual([]);
  });
});

describe('integration: a repeat nobody foresaw the trouble of', () => {
  /** Makes every make of this title fail in the database, as a defect of ours or a broken row would. */
  const spoiling = async (body: string, work: () => Promise<void>): Promise<void> => {
    await sql
      .raw(
        `create function spoil() returns trigger language plpgsql as $$ begin ${body} return new; end $$;
         create trigger spoil before insert on work_items for each row when (new.title = 'Bozuk') execute function spoil();`,
      )
      .execute(cloned.db);
    try {
      await work();
    } finally {
      await sql.raw('drop trigger spoil on work_items; drop function spoil();').execute(cloned.db);
    }
  };

  /** Set to repeat before the trigger stands. */
  const aBrokenOne = async (world: World): Promise<ItemRepeat> =>
    await setToRepeat(world, { fromItemId: (await anItem(world, 'Bozuk')).id });

  test('it is logged by its ids and counted, waits its turn, and the others and the other workspaces are made', async () => {
    const [world, other] = [await aWorld(cloned.db), await aWorld(cloned.db)];
    const broken: ItemRepeat[] = [];
    for (let count = 0; count < 7; count += 1) broken.push(await aBrokenOne(world));
    const good = [await setToRepeat(world), await setToRepeat(other)];
    await spoiling("raise exception 'broken';", async () => {
      const { failures, lines } = await passAt(cloned.db, '2026-09-10T00:01:00.000Z');
      for (const { id } of good) expect(await daysMade(cloned.db, id)).toEqual(['2026-09-10']);
      expect(failures).toHaveLength(7);
      expect(lines).toHaveLength(5);
      expect(lines[0]).toMatchObject({
        level: 'error',
        worker: 'make:repeats',
        workspaceId: world.workspaceId,
      });
      expect(broken.map(({ id }) => id)).toContain(lines[0]?.['repeatId'] as string);
      expect(JSON.stringify(lines.map((line) => ({ ...line, err: null })))).not.toContain('Bozuk');
      for (const { id } of broken) {
        expect(await daysMade(cloned.db, id)).toEqual([]);
        expect(await repeatNow(cloned.db, id)).toMatchObject({ refusal: 'ERROR' });
      }
      expect((await passAt(cloned.db, '2026-09-10T00:02:00.000Z')).failures).toEqual([]);
    });
    await passAt(cloned.db, '2026-09-10T00:06:00.000Z');
    for (const { id } of broken) expect(await daysMade(cloned.db, id)).toEqual(['2026-09-10']);
  });

  test('one that ran past a time limit waits its turn and is said to nobody; the first refusal after it is', async () => {
    const world = await aWorld(cloned.db);
    const slow = await aBrokenOne(world);
    await spoiling("raise exception using errcode = '57014';", async () => {
      expect(await passAt(cloned.db, '2026-09-10T00:01:00.000Z')).toMatchObject(quietly);
    });
    expect(await repeatNow(cloned.db, slow.id)).toMatchObject({ refusal: 'BUSY' });
    expect(await toldIn(world)).toEqual([]);
    await fillTheProject(world, 0);
    await passAt(cloned.db, '2026-09-10T00:06:00.000Z');
    expect(await toldIn(world)).toMatchObject([{ to: 'bob', kind: 'item_repeat_refused' }]);
  });

  test('a time limit between two refusals changes neither what is said of it nor to whom it was said', async () => {
    const world = await aWorld(cloned.db);
    const repeat = await aBrokenOne(world);
    await fillTheProject(world, 0);
    await passAt(cloned.db, '2026-09-10T00:01:00.000Z');
    await cloned.db.deleteFrom('inbox_entries').execute();
    await emptyTheProject(world);
    await spoiling("raise exception using errcode = '57014';", async () => {
      await passAt(cloned.db, '2026-09-10T00:06:00.000Z');
    });
    expect(await repeatNow(cloned.db, repeat.id)).toMatchObject({
      refusal: 'PROJECT_ITEMS_LIMIT',
      refusedAt: '2026-09-10T00:06:00.000Z',
    });
    await fillTheProject(world, 0);
    await passAt(cloned.db, '2026-09-10T00:12:00.000Z');
    expect(await repeatNow(cloned.db, repeat.id)).toMatchObject({
      refusedAt: '2026-09-10T00:12:00.000Z',
    });
    expect(await toldIn(world)).toEqual([]);
  });

  test('one the database ended as a deadlock’s victim is written nothing of, and made by the next pass', async () => {
    const world = await aWorld(cloned.db);
    const victim = await aBrokenOne(world);
    await spoiling("raise exception using errcode = '40P01';", async () => {
      expect(await passAt(cloned.db, '2026-09-10T00:01:00.000Z')).toMatchObject(quietly);
    });
    expect(await repeatNow(cloned.db, victim.id)).toMatchObject({ refusal: null, refusedAt: null });
    await passAt(cloned.db, '2026-09-10T00:02:00.000Z');
    expect(await daysMade(cloned.db, victim.id)).toEqual(['2026-09-10']);
  });
});

describe('integration: what a pass costs', () => {
  test('nothing due is one statement for the workspace', async () => {
    const world = await aWorld(cloned.db);
    await setToRepeat(world);
    const counted = countStatements(cloned.db);
    expect(
      await dueRepeats(counted.db, world.workspaceId, new Date('2026-09-09T12:00:00Z')),
    ).toEqual([]);
    expect(counted.count()).toBe(1);
  });

  test('a repeat of fifty items is made in as many statements as one of one', async () => {
    const world = await aWorld(cloned.db);
    const statementsFor = async (fromItemId: string): Promise<number> => {
      const repeat = await setToRepeat(world, { fromItemId });
      const counted = countStatements(cloned.db);
      expect(await passAt(counted.db, '2026-09-10T09:00:00.000Z')).toMatchObject(quietly);
      expect(await daysMade(cloned.db, repeat.id)).toEqual(['2026-09-10']);
      return counted.count();
    };
    const one = await statementsFor((await anItem(world, 'Bir')).id);
    const parent = await anItem(world, 'Elli bir');
    for (let count = 0; count < 50; count += 1)
      await anItem(world, `Alt ${String(count)}`, { parentId: parent.id });
    // The items under it are written in a statement of their own, and so are the few things only they have.
    expect((await statementsFor(parent.id)) - one).toBeLessThanOrEqual(5);
  });

  /** Copies a repeat's row so many times, as it was before anything was made of it. */
  const copied = async (repeat: ItemRepeat, count: number, refusal?: string): Promise<void> => {
    await sql`
      insert into project_item_repeats
             (id, workspace_id, project_id, definition, rule, starts_on, next_on, created_by, refused_at, refusal)
      select gen_random_uuid(), workspace_id, project_id, definition, rule, starts_on, next_on, created_by,
             case when ${refusal ?? null}::text is null then null else '2026-09-10T00:01:00Z'::timestamptz end,
             ${refusal ?? null}::text
        from project_item_repeats, generate_series(1, ${count}::int) where id = ${repeat.id}::uuid`.execute(
      cloned.db,
    );
  };

  test('however many were refused, one not yet tried is among the first', async () => {
    const world = await aWorld(cloned.db);
    const repeat = await setToRepeat(world);
    await copied(repeat, REPEATS_PER_VISIT_MAX, 'PROJECT_ITEMS_LIMIT');
    const due = await dueRepeats(cloned.db, world.workspaceId, new Date('2026-09-10T09:00:00Z'));
    expect(due).toHaveLength(REPEATS_PER_VISIT_MAX);
    expect(due[0]?.id).toBe(repeat.id);
  });

  test('a visit makes so many and leaves the rest to the next pass, and starts on no other once it is to end', async () => {
    const world = await aWorld(cloned.db);
    const repeat = await setToRepeat(world);
    await copied(repeat, REPEATS_PER_VISIT_MAX + 5);
    const made = async (): Promise<number> =>
      (
        await cloned.db
          .selectFrom('project_item_repeat_runs')
          .select('repeat_id')
          .where('workspace_id', '=', world.workspaceId)
          .where('occurs_on', '=', (value) => value.cast<Date>(value.val('2026-09-10'), 'date'))
          .execute()
      ).length;
    // The others are passed over, so every look at that clock is this one's.
    await cloned.db
      .updateTable('workspaces')
      .set({ deleted_at: new Date() })
      .where('id', '<>', world.workspaceId)
      .where('deleted_at', 'is', null)
      .execute();
    // A clock on which every look is a tenth of the deadline later: the pass is to end within a few of them.
    let looks = 0;
    const { failures } = await passAt(cloned.db, '2026-09-10T09:00:00.000Z', {
      elapsed: () => (looks += 1) * 6_000,
    });
    expect(failures).toEqual([]);
    const first = await made();
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(10);
    await passAt(cloned.db, '2026-09-10T09:01:00.000Z');
    expect(await made()).toBe(first + REPEATS_PER_VISIT_MAX);
    await passAt(cloned.db, '2026-09-10T09:02:00.000Z');
    expect(await made()).toBe(REPEATS_PER_VISIT_MAX + 6);
  });
});

describe('integration: items that repeat in a suspended workspace (D-569)', () => {
  test('nothing is made in a workspace suspended between the listing and its visit, and after 31 days one item is, not 31', async () => {
    const closed = await aWorld(cloned.db);
    const open = await aWorld(cloned.db);
    const repeats = [await setToRepeat(closed), await setToRepeat(open)] as const;
    const due = '2026-09-10T00:00:30.000Z';
    const before = await repeatNow(cloned.db, repeats[0].id);
    const entitledFor = suspendedOnceListed(
      composition.entitledFor,
      closed.workspaceId,
      new Date(due),
    );
    expect(await passAt(cloned.db, due, { entitledFor })).toMatchObject(quietly);
    expect(await madeBy(cloned.db, repeats[0].id)).toEqual([]);
    // Nothing is written on it either: no refusal, and its day stands.
    expect(await repeatNow(cloned.db, repeats[0].id)).toEqual(before);
    expect(await daysMade(cloned.db, repeats[1].id)).toEqual(['2026-09-10']);

    const later = '2026-10-11T00:00:30.000Z';
    await markLifted(cloned.db, closed.workspaceId, new Date(later));
    expect(await passAt(cloned.db, later)).toMatchObject(quietly);
    expect(await daysMade(cloned.db, repeats[0].id)).toHaveLength(1);
  });
});
