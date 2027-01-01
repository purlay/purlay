/**
 * Reminders on items through the real application (D-522): a person's alone, whoever asks and however; when each is told, worked out
 * from the item as it stands; what is refused as one is set; and the limits. Two requests at the same moment are
 * `item-reminders.concurrency.integration.test.ts`'.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { Value } from '@sinclair/typebox/value';
import { closeIntegrationDatabase, sql, withRollback, type Executor } from '@purlay/db';
import {
  ITEM_REMINDERS_KEPT_MAX,
  ITEM_REMINDERS_PER_ITEM_MAX,
  ITEM_REMINDERS_PER_WORKSPACE_MAX,
  ItemReminder,
  ItemReminders,
  MyItemReminders,
  type ProjectDetail,
  type WorkItem,
} from '@purlay/types';
import { composition } from '../../../composition';
import { createApp } from '../../../ingress/http/app';
import { eraseAccount } from '../../../modules/users/erasure';
import { fixedClock } from '../../../platform/clock';
import { inProcessBackplane, type InspectableEventBus } from '../../../realtime/bus';
import { NOW, testDependencies } from '../../../testing/doubles';
import { anId } from '../../../testing/make-world';
import {
  aWorld,
  anItem,
  code,
  deleted,
  nextClock,
  person,
  restored,
  type Answer,
  type World,
} from '../../../testing/trash-world';
import { PASSWORDS_ONLY } from '../../../testing/passwords-only';

afterAll(closeIntegrationDatabase);

const MINUTE = 60_000;
const DAY = 86_400_000;
/** `NOW` is noon of 9 September 2026, UTC. */
const at = (ms: number): string => new Date(NOW.getTime() + ms).toISOString();
const TOMORROW = at(DAY);

const set = async (
  world: World,
  who: string,
  item: Pick<WorkItem, 'id'>,
  body: Record<string, unknown>,
): Promise<Answer> =>
  await world.call(who, 'POST', `/work-items/${item.id}/reminders`, { id: anId(), ...body });

const aReminder = async (
  world: World,
  who: string,
  item: Pick<WorkItem, 'id'>,
  body: Record<string, unknown> = { remindAt: TOMORROW },
): Promise<ItemReminder> => {
  const answer = await set(world, who, item, body);
  expect({ body, answer: code(answer) }).toEqual({ body, answer: [201, undefined] });
  expect(Value.Check(ItemReminder, answer.body)).toBe(true);
  return answer.body as ItemReminder;
};

const onItem = async (
  world: World,
  who: string,
  item: Pick<WorkItem, 'id'>,
): Promise<readonly ItemReminder[]> => {
  const answer = await world.call(who, 'GET', `/work-items/${item.id}/reminders`);
  expect(answer.status).toBe(200);
  expect(Value.Check(ItemReminders, answer.body)).toBe(true);
  return (answer.body as ItemReminders).reminders;
};

const mine = async (
  world: World,
  who: string,
  items?: 'open' | 'finished',
): Promise<MyItemReminders['reminders']> => {
  const query = items === undefined ? '' : `?items=${items}`;
  const answer = await world.call(who, 'GET', `/item-reminders${query}`);
  expect(answer.status).toBe(200);
  expect(Value.Check(MyItemReminders, answer.body)).toBe(true);
  return (answer.body as MyItemReminders).reminders;
};

const patch = async (
  world: World,
  item: Pick<WorkItem, 'id'>,
  body: Record<string, unknown>,
): Promise<void> => {
  expect(code(await world.call('oz', 'PATCH', `/work-items/${item.id}`, body))).toEqual([
    200,
    undefined,
  ]);
};

const archive = async (world: World, archived: boolean): Promise<void> => {
  const answer = await world.call('oz', 'PATCH', `/projects/${world.project.id}`, { archived });
  expect(answer.status).toBe(200);
};

const zone = async (world: World, name: string | null): Promise<void> => {
  await world.db
    .updateTable('workspaces')
    .set({ time_zone: name })
    .where('id', '=', world.workspaceId)
    .execute();
};

const fieldsOf = (answer: Answer): unknown =>
  (answer.body as { error: { details?: { fields?: unknown } } }).error.details?.fields;

const rowsOf = async (db: Executor, world: World): Promise<readonly { id: string }[]> =>
  await db
    .selectFrom('work_item_reminders')
    .selectAll()
    .where('workspace_id', '=', world.workspaceId)
    .orderBy('id')
    .execute();

/** `count` reminders of a person as rows, `each` on an item of its own made for them. */
const fill = async (
  world: World,
  who: string,
  count: number,
  state: 'open' | 'done',
  each = 5,
): Promise<void> => {
  await sql`
    with made as (
      insert into work_items (id, workspace_id, title, state, completed_at)
      select gen_random_uuid(), ${world.workspaceId}::uuid, 'Dolgu ' || n, ${state}::work_item_state,
             case when ${state} = 'done' then ${NOW}::timestamptz end
        from generate_series(1, ${Math.ceil(count / each)}::int) as n
      returning id
    )
    insert into work_item_reminders (id, workspace_id, user_id, item_id, remind_at)
    select gen_random_uuid(), ${world.workspaceId}::uuid, ${person(world, who).userId}::uuid, made.id,
           ${NOW}::timestamptz + interval '1 hour' * k
      from made cross join generate_series(1, ${each}::int) as k
     limit ${count}::int`.execute(world.db);
};

describe('integration: a person’s reminder on an item (D-522)', () => {
  test('is set at a moment or days before the due date, read on the item and over the workspace, changed, and removed', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = await anItem(world, 'Teklifi gönder', { dueOn: '2026-09-20' });
      const loose = await anItem(world, 'Projesiz', { projectId: undefined });
      const relative = await aReminder(world, 'bob', item, { daysBefore: 2 });
      expect(relative).toMatchObject({
        itemId: item.id,
        remindAt: null,
        daysBefore: 2,
        tellsAt: '2026-09-18T09:00:00.000Z',
      });
      const fixed = await aReminder(world, 'bob', item, { remindAt: at(3 * DAY) });
      expect(fixed).toMatchObject({
        remindAt: at(3 * DAY),
        daysBefore: null,
        tellsAt: at(3 * DAY),
      });
      const other = await aReminder(world, 'bob', loose, { remindAt: at(5 * DAY) });
      // The soonest first, whichever was set first.
      expect((await onItem(world, 'bob', item)).map(({ id }) => id)).toEqual([
        fixed.id,
        relative.id,
      ]);
      expect(await mine(world, 'bob')).toEqual([
        {
          ...fixed,
          item: {
            title: 'Teklifi gönder',
            projectId: world.project.id,
            number: item.number,
            dueOn: '2026-09-20',
          },
        },
        { ...other, item: { title: 'Projesiz', projectId: null, number: null, dueOn: null } },
        {
          ...relative,
          item: {
            title: 'Teklifi gönder',
            projectId: world.project.id,
            number: item.number,
            dueOn: '2026-09-20',
          },
        },
      ]);
      const path = `/work-items/${item.id}/reminders/${fixed.id}`;
      const changed = await world.call('bob', 'PATCH', path, { daysBefore: 0 });
      expect(changed.status).toBe(200);
      expect(changed.body).toEqual({
        ...fixed,
        remindAt: null,
        daysBefore: 0,
        tellsAt: '2026-09-20T09:00:00.000Z',
      });
      expect(await world.call('bob', 'DELETE', path)).toMatchObject({ status: 204, body: null });
      expect((await onItem(world, 'bob', item)).map(({ id }) => id)).toEqual([relative.id]);
    });
  });

  test('follows the due date and the workspace’s zone, sleeps without a date, and is told again only for another date', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = await anItem(world, 'Rapor', { dueOn: '2026-10-26' });
      const { id } = await aReminder(world, 'bob', item, { daysBefore: 1 });
      const tellsAt = async (): Promise<string | null | undefined> =>
        (await onItem(world, 'bob', item))[0]?.tellsAt;
      // The clocks of Berlin go back on 25 October: nine there is eight in UTC, and seven the day before.
      await zone(world, 'Europe/Berlin');
      expect(await tellsAt()).toBe('2026-10-25T08:00:00.000Z');
      await patch(world, item, { dueOn: '2026-10-25' });
      expect(await tellsAt()).toBe('2026-10-24T07:00:00.000Z');
      await zone(world, 'Pacific/Kiritimati');
      expect(await tellsAt()).toBe('2026-10-23T19:00:00.000Z');
      await zone(world, null);
      await patch(world, item, { dueOn: null });
      expect(await tellsAt()).toBeNull();
      // Still in the list, last: it wakes with a date.
      expect((await mine(world, 'bob')).map((row) => row.id)).toEqual([id]);
      await patch(world, item, { dueOn: '2026-09-30' });
      await db
        .updateTable('work_item_reminders')
        .set({ told_for: '2026-09-30' })
        .where('id', '=', id)
        .execute();
      expect(await tellsAt()).toBeNull();
      await patch(world, item, { dueOn: '2026-10-02' });
      expect(await tellsAt()).toBe('2026-10-01T09:00:00.000Z');
      // Moved so near that the moment is past: it is told as soon as the server gets to it.
      await patch(world, item, { dueOn: '2026-09-09' });
      expect(await tellsAt()).toBe('2026-09-08T09:00:00.000Z');
    });
  });

  test('changed to other days after it was told, it is told for the date it was told for', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = await anItem(world, 'Rapor', { dueOn: '2026-09-30' });
      const { id } = await aReminder(world, 'bob', item, { daysBefore: 5 });
      await db
        .updateTable('work_item_reminders')
        .set({ told_for: '2026-09-30' })
        .where('id', '=', id)
        .execute();
      const path = `/work-items/${item.id}/reminders/${id}`;
      // The same again is no change, and does not have it told twice.
      expect((await world.call('bob', 'PATCH', path, { daysBefore: 5 })).body).toMatchObject({
        tellsAt: null,
      });
      expect((await world.call('bob', 'PATCH', path, { daysBefore: 1 })).body).toMatchObject({
        tellsAt: '2026-09-29T09:00:00.000Z',
      });
    });
  });

  test('sent again it is the one there is: by its id, or for the same moment or days under another', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = await anItem(world, 'Rapor', { dueOn: '2026-09-20' });
      const id = anId();
      const first = await set(world, 'bob', item, { id, remindAt: TOMORROW });
      expect(first.status).toBe(201);
      const again = await set(world, 'bob', item, { id, remindAt: TOMORROW });
      expect([again.status, again.body]).toEqual([200, first.body]);
      const pressedTwice = await set(world, 'bob', item, { remindAt: TOMORROW });
      expect([pressedTwice.status, pressedTwice.body]).toEqual([200, first.body]);
      const days = await aReminder(world, 'bob', item, { daysBefore: 3 });
      const daysAgain = await set(world, 'bob', item, { daysBefore: 3 });
      expect([daysAgain.status, daysAgain.body]).toEqual([200, days]);
      // The answer was lost and the moment has come by: it is still there to answer, not past to refuse.
      await db
        .updateTable('work_item_reminders')
        .set({ remind_at: at(-MINUTE) })
        .where('id', '=', id)
        .execute();
      expect((await set(world, 'bob', item, { id, remindAt: at(-MINUTE) })).status).toBe(200);
      expect(await rowsOf(db, world)).toHaveLength(2);
      // The id on another item of theirs would answer for the wrong one.
      const elsewhere = await anItem(world, 'Öteki');
      const wrong = await set(world, 'bob', elsewhere, { id, remindAt: TOMORROW });
      expect(code(wrong)).toEqual([400, 'VALIDATION_FAILED']);
      expect(Object.keys(fieldsOf(wrong) as object)).toEqual(['id']);
      // Nor is one changed into another they have.
      const both = await world.call('bob', 'PATCH', `/work-items/${item.id}/reminders/${id}`, {
        daysBefore: 3,
      });
      expect(code(both)).toEqual([400, 'VALIDATION_FAILED']);
      expect(Object.keys(fieldsOf(both) as object)).toEqual(['daysBefore']);
    });
  });

  test('is refused on its field when the time is none, is not ahead, or the item has no date to count from', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = await anItem(world, 'Rapor', { dueOn: '2026-09-09' });
      const soon = await anItem(world, 'Yarına', { dueOn: '2026-09-10' });
      const undated = await anItem(world, 'Tarihsiz');
      const refused = async (
        on: WorkItem,
        body: Record<string, unknown>,
        field: string,
      ): Promise<void> => {
        const answer = await set(world, 'bob', on, body);
        expect({ body, answer: code(answer) }).toEqual({
          body,
          answer: [400, 'VALIDATION_FAILED'],
        });
        expect({ body, fields: Object.keys(fieldsOf(answer) as object) }).toEqual({
          body,
          fields: [field],
        });
      };
      await refused(item, {}, 'remindAt');
      // Each of the two would do alone.
      const later = await anItem(world, 'Sonraya', { dueOn: '2026-09-20' });
      await aReminder(world, 'ada', later, { daysBefore: 1 });
      await refused(later, { remindAt: TOMORROW, daysBefore: 1 }, 'daysBefore');
      await db.deleteFrom('work_item_reminders').execute();
      await refused(item, { remindAt: at(0) }, 'remindAt');
      await refused(item, { remindAt: at(MINUTE - 1_000) }, 'remindAt');
      await refused(item, { remindAt: at(366 * DAY) }, 'remindAt');
      await refused(item, { remindAt: 'yarın' }, 'remindAt');
      await refused(item, { remindAt: null }, 'remindAt');
      for (const daysBefore of [-1, 31, 1.5, '2'])
        await refused(item, { daysBefore }, 'daysBefore');
      await refused(undated, { daysBefore: 0 }, 'daysBefore');
      // Nine is past on the day it is due, and three days before tomorrow is: it is not told at once as if by itself.
      await refused(item, { daysBefore: 0 }, 'daysBefore');
      await refused(soon, { daysBefore: 3 }, 'daysBefore');
      await refused(item, { id: 'none', remindAt: TOMORROW }, 'id');
      expect(await rowsOf(db, world)).toEqual([]);
      await aReminder(world, 'bob', item, { remindAt: at(2 * MINUTE) });
      await aReminder(world, 'bob', item, { remindAt: at(365 * DAY) });
      // The same are refused as a change, which leaves what there is.
      const before = await aReminder(world, 'bob', soon, { daysBefore: 0 });
      for (const [body, field] of [
        [{}, 'remindAt'],
        [{ remindAt: at(0) }, 'remindAt'],
        [{ daysBefore: 3 }, 'daysBefore'],
      ] as const) {
        const answer = await world.call(
          'bob',
          'PATCH',
          `/work-items/${soon.id}/reminders/${before.id}`,
          body,
        );
        expect(code(answer)).toEqual([400, 'VALIDATION_FAILED']);
        expect(Object.keys(fieldsOf(answer) as object)).toEqual([field]);
      }
      expect(await onItem(world, 'bob', soon)).toEqual([before]);
      const query = await world.call('bob', 'GET', '/item-reminders?items=hepsi');
      expect(code(query)).toEqual([400, 'VALIDATION_FAILED']);
    });
  });
});

describe('integration: a reminder is its person’s alone (D-522)', () => {
  test('the lead, the administrators, the owner and a guest read, change and remove none of it, and an id of it is as free as any', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = await anItem(world, 'Rapor', { dueOn: '2026-09-20' });
      const { id } = await aReminder(world, 'bob', item);
      const kept = await rowsOf(db, world);
      for (const who of ['oz', 'ada', 'lena', 'mel', 'gul']) {
        expect(await onItem(world, who, item)).toEqual([]);
        expect(await mine(world, who)).toEqual([]);
        expect(await mine(world, who, 'finished')).toEqual([]);
        for (const [method, body] of [
          ['PATCH', { remindAt: at(2 * DAY) }],
          ['DELETE', undefined],
        ] as const) {
          const theirs = await world.call(
            who,
            method,
            `/work-items/${item.id}/reminders/${id}`,
            body,
          );
          const nobodys = await world.call(
            who,
            method,
            `/work-items/${item.id}/reminders/${anId()}`,
            body,
          );
          // Word for word what an id nobody has is answered.
          expect(code(theirs)).toEqual([404, 'ITEM_REMINDER_NOT_FOUND']);
          expect(theirs.body).toEqual(nobodys.body);
        }
      }
      expect(await rowsOf(db, world)).toEqual(kept);
      // Set by somebody else under the same id and for the same moment, it is made, as one with a new id is.
      const same = await set(world, 'ada', item, { id, remindAt: TOMORROW });
      expect(same.status).toBe(201);
      expect(await rowsOf(db, world)).toHaveLength(2);
      expect((await onItem(world, 'bob', item)).map((row) => row.id)).toEqual([id]);
      expect(
        (await world.call('ada', 'DELETE', `/work-items/${item.id}/reminders/${id}`)).status,
      ).toBe(204);
      expect(await rowsOf(db, world)).toEqual(kept);
      const stranger = await world.call('stranger', 'GET', '/item-reminders');
      expect(code(stranger)).toEqual([404, 'WORKSPACE_NOT_FOUND']);
    });
  });

  test('setting, changing and removing one leaves no line, no notice, no fact, no frame and no trace on the item', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = await anItem(world, 'Rapor', { dueOn: '2026-09-20' });
      const published: unknown[] = [];
      const plane = inProcessBackplane();
      const app = createApp(
        testDependencies({
          database: db,
          clock: fixedClock(NOW),
          composition,
          backplane: {
            node: (...given): InspectableEventBus => {
              const bus = plane.node(...given);
              return {
                ...bus,
                publish: async (...told): Promise<void> => {
                  published.push(told);
                  await bus.publish(...told);
                },
              };
            },
          },
        }),
      );
      const asBob = async (method: string, path: string, body?: unknown): Promise<number> =>
        (
          await app.handle(
            new Request(`https://purlay.test${world.base}/work-items/${item.id}${path}`, {
              method,
              headers: {
                cookie: person(world, 'bob').cookie,
                'content-type': 'application/json',
              },
              ...(body === undefined ? {} : { body: JSON.stringify(body) }),
            }),
          )
        ).status;
      const others = async (): Promise<unknown> => {
        const counts = await sql`
          select (select count(*)::int from audit_log) as audit, (select count(*)::int from outbox) as facts,
                 (select count(*)::int from inbox_entries) as inbox, (select count(*)::int from project_events) as events,
                 (select count(*)::int from work_item_followers) as followers`.execute(db);
        const seen = [
          await world.call('ada', 'GET', `/work-items/${item.id}`),
          await world.call('ada', 'GET', `/projects/${world.project.id}/items`),
          await world.call('ada', 'GET', '/audit'),
        ];
        return [counts.rows, seen.map(({ body }) => body)];
      };
      const before = await others();
      const id = anId();
      expect(await asBob('POST', '/reminders', { id, remindAt: TOMORROW })).toBe(201);
      expect(await asBob('PATCH', `/reminders/${id}`, { daysBefore: 1 })).toBe(200);
      expect(await others()).toEqual(before);
      expect(await asBob('DELETE', `/reminders/${id}`)).toBe(204);
      expect(await others()).toEqual(before);
      expect(published).toEqual([]);
      // The recorder hears what is told: a title changed is.
      expect(
        await asBob('PATCH', '', { title: 'Yeni', assigneeId: person(world, 'ada').userId }),
      ).toBe(200);
      expect(published).not.toEqual([]);
    });
  });

  test('a guest who reaches projects has theirs as a member does; one who no longer does is refused as at every route', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = await anItem(world, 'Rapor');
      const { id } = await aReminder(world, 'gul', item);
      expect((await mine(world, 'gul')).map((row) => row.id)).toEqual([id]);
      const guest = db
        .updateTable('workspace_members')
        .where('user_id', '=', person(world, 'gul').userId)
        .where('workspace_id', '=', world.workspaceId);
      const routes = [
        ['GET', '/item-reminders', undefined],
        ['GET', `/work-items/${item.id}/reminders`, undefined],
        ['POST', `/work-items/${item.id}/reminders`, { id: anId(), remindAt: at(2 * DAY) }],
        ['PATCH', `/work-items/${item.id}/reminders/${id}`, { remindAt: at(2 * DAY) }],
        ['DELETE', `/work-items/${item.id}/reminders/${id}`, undefined],
      ] as const;
      const kept = await rowsOf(db, world);
      for (const change of [
        { guest_modules: ['chat'] },
        { guest_modules: ['projects'], guest_expires_at: at(-DAY) },
      ]) {
        await guest.set(change).execute();
        const work = await world.call('gul', 'GET', '/my-work');
        expect(work.status).toBeGreaterThanOrEqual(400);
        for (const [method, path, body] of routes)
          expect(code(await world.call('gul', method, path, body))).toEqual(code(work));
      }
      expect(await rowsOf(db, world)).toEqual(kept);
    });
  });

  test('an erased account takes all of theirs, and nobody else’s', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = await anItem(world, 'Rapor');
      await aReminder(world, 'ada', item);
      const bobs = await aReminder(world, 'bob', item);
      const ada = person(world, 'ada');
      const { username } = await db
        .selectFrom('users')
        .select('username')
        .where('id', '=', ada.userId)
        .executeTakeFirstOrThrow();
      await eraseAccount(
        db,
        nextClock(),
        { userId: ada.userId, sessionId: ada.sessionId },
        username,
        composition.userErased,
        PASSWORDS_ONLY,
      );
      expect((await rowsOf(db, world)).map((row) => row.id)).toEqual([bobs.id]);
    });
  });
});

describe('integration: a reminder and what becomes of its item (D-522)', () => {
  test('one on an item in the trash says nothing of the item, is neither set nor changed, and is removed; put back it is there, and gone for good it goes', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = await anItem(world, 'Silinecek');
      const kept = await aReminder(world, 'bob', item);
      const { id } = kept;
      const removed = await aReminder(world, 'bob', item, { remindAt: at(3 * DAY) });
      const deletionId = await deleted(world, item);
      expect(await mine(world, 'bob')).toEqual([]);
      expect(await mine(world, 'bob', 'finished')).toEqual([
        { ...kept, tellsAt: null, item: null },
        { ...removed, tellsAt: null, item: null },
      ]);
      expect(await mine(world, 'oz', 'finished')).toEqual([]);
      const gone = `/work-items/${item.id}/reminders/${removed.id}`;
      expect(code(await world.call('oz', 'DELETE', gone))).toEqual([404, 'WORK_ITEM_NOT_FOUND']);
      expect((await world.call('bob', 'DELETE', gone)).status).toBe(204);
      expect(code(await world.call('bob', 'DELETE', gone))).toEqual([
        404,
        'ITEM_REMINDER_NOT_FOUND',
      ]);
      for (const itemId of [item.id, anId(), 'none'])
        for (const [method, path, body] of [
          ['GET', '', undefined],
          ['POST', '', { id: anId(), remindAt: TOMORROW }],
          ['PATCH', `/${id}`, { remindAt: at(2 * DAY) }],
        ] as const)
          expect(
            code(await world.call('bob', method, `/work-items/${itemId}/reminders${path}`, body)),
          ).toEqual([404, 'WORK_ITEM_NOT_FOUND']);
      await restored(world, deletionId);
      expect((await onItem(world, 'bob', item)).map((row) => row.id)).toEqual([id]);
      const again = await deleted(world, item);
      expect((await world.call('oz', 'DELETE', `/trash/${again}`)).status).toBe(204);
      expect(await rowsOf(db, world)).toEqual([]);
    });
  });

  test('an item of another workspace is not there, though the caller is of both and has a reminder on it', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const other = await aWorld(db);
      await db
        .insertInto('workspace_members')
        .values({
          workspace_id: other.workspaceId,
          user_id: person(world, 'bob').userId,
          role: 'member',
        })
        .execute();
      const there = await anItem(other, 'Komşudaki');
      const path = `${other.base}/work-items/${there.id}/reminders`;
      const made = await world.call('bob', 'POST', path, { id: anId(), remindAt: TOMORROW });
      expect(made.status).toBe(201);
      expect(await mine(world, 'bob')).toEqual([]);
      expect(code(await world.call('bob', 'GET', `/work-items/${there.id}/reminders`))).toEqual([
        404,
        'WORK_ITEM_NOT_FOUND',
      ]);
      // The id is free in each workspace.
      const item = await anItem(world, 'Buradaki');
      const { id } = made.body as ItemReminder;
      expect((await set(world, 'bob', item, { id, remindAt: TOMORROW })).status).toBe(201);
    });
  });

  test('one on a finished item sleeps, is listed apart and removed there; opened again, the item has it back', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = await anItem(world, 'Bitecek', { dueOn: '2026-09-20' });
      const { id } = await aReminder(world, 'bob', item, { daysBefore: 1 });
      const second = await aReminder(world, 'bob', item, { remindAt: at(DAY) });
      await patch(world, item, { state: 'done' });
      expect(await mine(world, 'bob')).toEqual([]);
      expect((await mine(world, 'bob', 'finished')).map((row) => [row.id, row.tellsAt])).toEqual([
        [id, null],
        [second.id, null],
      ]);
      const late = await set(world, 'bob', item, { remindAt: at(2 * DAY) });
      expect(code(late)).toEqual([400, 'VALIDATION_FAILED']);
      expect(Object.keys(fieldsOf(late) as object)).toEqual(['itemId']);
      const path = `/work-items/${item.id}/reminders`;
      const change = await world.call('bob', 'PATCH', `${path}/${id}`, { daysBefore: 3 });
      expect(code(change)).toEqual([400, 'VALIDATION_FAILED']);
      expect((await world.call('bob', 'DELETE', `${path}/${second.id}`)).status).toBe(204);
      await patch(world, item, { state: 'open' });
      expect((await mine(world, 'bob')).map((row) => [row.id, row.tellsAt])).toEqual([
        [id, '2026-09-19T09:00:00.000Z'],
      ]);
    });
  });

  test('one in an archived project sleeps, and none is set or changed there; it is still removed by its person', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = await anItem(world, 'Arşivdeki');
      const kept = await aReminder(world, 'bob', item);
      const removed = await aReminder(world, 'bob', item, { remindAt: at(2 * DAY) });
      await archive(world, true);
      expect(await mine(world, 'bob')).toEqual([]);
      expect((await mine(world, 'bob', 'finished')).map((row) => [row.id, row.tellsAt])).toEqual([
        [kept.id, null],
        [removed.id, null],
      ]);
      const path = `/work-items/${item.id}/reminders`;
      expect(code(await set(world, 'bob', item, { remindAt: at(3 * DAY) }))).toEqual([
        409,
        'PROJECT_ARCHIVED',
      ]);
      expect(
        code(await world.call('bob', 'PATCH', `${path}/${kept.id}`, { remindAt: at(3 * DAY) })),
      ).toEqual([409, 'PROJECT_ARCHIVED']);
      expect((await world.call('bob', 'DELETE', `${path}/${removed.id}`)).status).toBe(204);
      await archive(world, false);
      expect(await mine(world, 'bob')).toMatchObject([{ id: kept.id, tellsAt: kept.remindAt }]);
    });
  });

  test('an item moved to another project takes its reminders along', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = await anItem(world, 'Taşınan');
      const { id } = await aReminder(world, 'bob', item);
      const other = (
        await world.call('oz', 'POST', '/projects', {
          templateId: 'staged-delivery',
          name: 'Komşu',
          leadId: person(world, 'oz').userId,
        })
      ).body as ProjectDetail;
      await patch(world, item, { projectId: other.id });
      expect(await mine(world, 'bob')).toMatchObject([{ id, item: { projectId: other.id } }]);
      await patch(world, item, { projectId: null });
      expect(await mine(world, 'bob')).toMatchObject([
        { id, item: { projectId: null, number: null } },
      ]);
    });
  });
});

describe('integration: how many reminders a person has (D-522)', () => {
  const limited = (answer: Answer): unknown => [
    ...(code(answer) as unknown[]),
    (answer.body as { error: { details?: unknown } }).error.details,
  ];

  test('as many as the item’s limit on one item, each person their own; a change and a repeated set are no more', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = await anItem(world, 'Rapor');
      const made: ItemReminder[] = [];
      for (let n = 1; n <= ITEM_REMINDERS_PER_ITEM_MAX; n += 1)
        made.push(await aReminder(world, 'bob', item, { remindAt: at(n * DAY) }));
      expect(limited(await set(world, 'bob', item, { remindAt: at(20 * DAY) }))).toEqual([
        409,
        'ITEM_REMINDERS_LIMIT',
        { scope: 'item', limit: ITEM_REMINDERS_PER_ITEM_MAX },
      ]);
      expect((await set(world, 'bob', item, { remindAt: at(DAY) })).status).toBe(200);
      const path = `/work-items/${item.id}/reminders/${made[0]?.id ?? ''}`;
      expect((await world.call('bob', 'PATCH', path, { remindAt: at(20 * DAY) })).status).toBe(200);
      // Another's five say nothing to the next person.
      await aReminder(world, 'ada', item);
      expect((await world.call('bob', 'DELETE', path)).status).toBe(204);
      await aReminder(world, 'bob', item, { remindAt: at(21 * DAY) });
    });
  });

  test('as many as the workspace’s limit on open items: finished ones make room, opened ones pass it and are listed to the limit', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = await anItem(world, 'Rapor');
      await fill(world, 'bob', ITEM_REMINDERS_PER_WORKSPACE_MAX - 1, 'open');
      const last = await aReminder(world, 'bob', item, { remindAt: at(2 * MINUTE) });
      expect(limited(await set(world, 'bob', item, { remindAt: at(2 * DAY) }))).toEqual([
        409,
        'ITEM_REMINDERS_LIMIT',
        { scope: 'open', limit: ITEM_REMINDERS_PER_WORKSPACE_MAX },
      ]);
      expect((await set(world, 'ada', item, { remindAt: at(2 * DAY) })).status).toBe(201);
      await patch(world, item, { state: 'done' });
      const other = await anItem(world, 'Öteki');
      await aReminder(world, 'bob', other);
      await patch(world, item, { state: 'open' });
      const listed = await mine(world, 'bob');
      expect(listed).toHaveLength(ITEM_REMINDERS_PER_WORKSPACE_MAX);
      expect(listed[0]?.id).toBe(last.id);
    });
  });

  test('a thousand on items in the trash are found and removed too, and make room', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      await fill(world, 'bob', ITEM_REMINDERS_KEPT_MAX, 'open');
      await db
        .updateTable('work_items')
        .set({ deleted_at: NOW, deletion_id: anId() })
        .where('workspace_id', '=', world.workspaceId)
        .execute();
      const item = await anItem(world, 'Rapor');
      expect(code(await set(world, 'bob', item, { remindAt: TOMORROW }))).toEqual([
        409,
        'ITEM_REMINDERS_LIMIT',
      ]);
      const [first] = await mine(world, 'bob', 'finished');
      if (first === undefined) throw new Error('nothing to remove');
      const path = `/work-items/${first.itemId}/reminders/${first.id}`;
      expect((await world.call('bob', 'DELETE', path)).status).toBe(204);
      await aReminder(world, 'bob', item);
    });
  });

  test('as many as they may keep in all, finished items’ too, refused by a name of its own; one removed there makes room', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = await anItem(world, 'Rapor');
      await fill(world, 'bob', ITEM_REMINDERS_KEPT_MAX, 'done');
      expect(limited(await set(world, 'bob', item, { remindAt: TOMORROW }))).toEqual([
        409,
        'ITEM_REMINDERS_LIMIT',
        { scope: 'kept', limit: ITEM_REMINDERS_KEPT_MAX },
      ]);
      const [first] = await mine(world, 'bob', 'finished');
      if (first === undefined) throw new Error('nothing to remove');
      const path = `/work-items/${first.itemId}/reminders/${first.id}`;
      expect((await world.call('bob', 'DELETE', path)).status).toBe(204);
      await aReminder(world, 'bob', item);
    });
  });
});
