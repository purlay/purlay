/**
 * Work items over HTTP, on a real database (D-254, D-364): who may make, change and delete, the list's pages, what a stranger
 * and another workspace see (nothing), and what an erased account leaves.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { Value } from '@sinclair/typebox/value';
import { closeIntegrationDatabase, sql, withRollback, type Executor } from '@purlay/db';
import {
  WORK_ITEMS_PER_PROJECT_MAX,
  WORK_ITEMS_PER_WORKSPACE_MAX,
  WORK_ITEM_BODY_MAX,
  WORK_ITEM_TITLE_MAX,
  type ChangedWorkItem,
  type InboxPage,
  LabelledWorkItem,
  type ProjectDetail,
  type ProjectSnapshot,
  type ServerFrame,
  type Topic,
  WorkItem,
  WorkItemPage,
  type UserRole,
} from '@purlay/types';
import { composition, compositionFor } from '../../../composition';
import { fixedClock } from '../../../platform/clock';
import { liveItems } from '../live-items';
import { aDayFromNow, NOW, testDependencies } from '../../../testing/doubles';
import { analyzed } from '../../../testing/planner-statistics';
import { aSignedInUser, type SignedInUser } from '../../../testing/signed-in';
import { aUniqueSlug } from '../../../testing/users';
import { createApp } from '../../../ingress/http/app';
import { inProcessBackplane, type Backplane } from '../../../realtime/bus';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const ORIGIN = 'https://purlay.test';
let tick = 0;
/** Each call a little later than the last, so ids made on one clock still sort in the order they were made. */
const nextClock = (): ReturnType<typeof fixedClock> =>
  fixedClock(new Date(NOW.getTime() + (tick += 5)));

interface Answer {
  readonly status: number;
  readonly body: unknown;
}

const caller = (db: Executor) => {
  return async (
    method: string,
    path: string,
    who: SignedInUser | null,
    body?: unknown,
  ): Promise<Answer> => {
    const app = createApp(testDependencies({ database: db, clock: nextClock(), composition }));
    const headers: Record<string, string> = who === null ? {} : { cookie: who.cookie };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const response = await app.handle(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
    const text = await response.text();
    return { status: response.status, body: text === '' ? null : (JSON.parse(text) as unknown) };
  };
};

const code = (answer: Answer): unknown =>
  (answer.body as { error?: { code?: string } }).error?.code;

interface Workspace {
  readonly id: string;
  readonly path: string;
  readonly people: Readonly<Record<string, SignedInUser>>;
}

/** A workspace whose members have the roles given, the first of them in it as the owner would be. */
const aWorkspace = async (
  db: Executor,
  roles: Readonly<Record<string, UserRole>>,
): Promise<Workspace> => {
  const workspace = await db
    .insertInto('workspaces')
    .values({ name: 'Projects', slug: aUniqueSlug('wi') })
    .returning('id')
    .executeTakeFirstOrThrow();
  const people: Record<string, SignedInUser> = {};
  for (const [name, role] of Object.entries(roles)) {
    const person = await aSignedInUser(db, nextClock(), name);
    people[name] = person;
    await db
      .insertInto('workspace_members')
      .values({ workspace_id: workspace.id, user_id: person.userId, role })
      .execute();
  }
  return { id: workspace.id, path: `/api/workspaces/${workspace.id}/work-items`, people };
};

const person = (workspace: Workspace, name: string): SignedInUser => {
  const found = workspace.people[name];
  if (found === undefined) throw new Error(`no ${name}`);
  return found;
};

describe('integration: work items over HTTP', () => {
  test('a member makes a work item: open, theirs, with an empty body and nobody assigned unless asked', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner', bob: 'member' });
      const bob = person(w, 'bob');
      const made = await call('POST', w.path, bob, { title: '  Fix the build  ' });
      expect(made.status).toBe(201);
      expect(Value.Check(WorkItem, made.body)).toBe(true);
      expect(made.body).toMatchObject({
        title: 'Fix the build',
        body: '',
        state: 'open',
        assigneeId: null,
        createdBy: bob.userId,
      });
      const assigned = await call('POST', w.path, bob, {
        title: 'Ship it',
        body: '# Plan\n\n- one',
        assigneeId: person(w, 'ada').userId,
      });
      expect(assigned.body).toMatchObject({
        body: '# Plan\n\n- one',
        assigneeId: person(w, 'ada').userId,
      });
      const row = await db
        .selectFrom('work_items')
        .select(['workspace_id', 'created_by', 'title'])
        .where('id', '=', (made.body as WorkItem).id)
        .executeTakeFirstOrThrow();
      expect(row).toEqual({ workspace_id: w.id, created_by: bob.userId, title: 'Fix the build' });
    });
  });

  test('refuses what the contract refuses, naming the field and writing nothing', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner', bob: 'member' });
      const ada = person(w, 'ada');
      const outsider = await aSignedInUser(db, nextClock(), 'outsider');
      const bad: readonly [string, unknown][] = [
        ['title', { title: '' }],
        ['title', { title: '   ' }],
        ['title', { title: 'x'.repeat(WORK_ITEM_TITLE_MAX + 1) }],
        ['body', { title: 'x', body: 'y'.repeat(WORK_ITEM_BODY_MAX + 1) }],
        ['state', { title: 'x', state: 'done' }],
        ['title', {}],
        ['assigneeId', { title: 'x', assigneeId: 'not-a-uuid' }],
        // Somebody who is not in this workspace: any account, or one that does not exist.
        ['assigneeId', { title: 'x', assigneeId: outsider.userId }],
        ['assigneeId', { title: 'x', assigneeId: '00000000-0000-7000-8000-000000000000' }],
      ];
      for (const [field, body] of bad) {
        const answer = await call('POST', w.path, ada, body);
        expect({ body, status: answer.status, code: code(answer) }).toEqual({
          body,
          status: 400,
          code: 'VALIDATION_FAILED',
        });
        expect(JSON.stringify(answer.body)).toContain(field);
      }
      // The longest title and body the contract allows are kept whole, in characters.
      const longest = await call('POST', w.path, ada, {
        title: 'ğ'.repeat(WORK_ITEM_TITLE_MAX),
        body: 'ü'.repeat(WORK_ITEM_BODY_MAX),
      });
      expect(longest.status).toBe(201);
      expect((longest.body as WorkItem).title).toHaveLength(WORK_ITEM_TITLE_MAX);
      const count = await db
        .selectFrom('work_items')
        .select('id')
        .where('workspace_id', '=', w.id)
        .execute();
      expect(count).toHaveLength(1);
    });
  });

  test('asks for a session, and a stranger to the workspace finds nothing, on every route', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const made = await call('POST', w.path, person(w, 'ada'), { title: 'Private' });
      const item = made.body as WorkItem;
      const stranger = await aSignedInUser(db, nextClock(), 'stranger');
      const routes: readonly (readonly [string, string, unknown?])[] = [
        ['GET', w.path],
        ['POST', w.path, { title: 'x' }],
        ['GET', `${w.path}/${item.id}`],
        ['PATCH', `${w.path}/${item.id}`, { state: 'done' }],
        ['DELETE', `${w.path}/${item.id}`],
      ];
      for (const [method, path, body] of routes) {
        expect((await call(method, path, null, body)).status).toBe(401);
        const answer = await call(method, path, stranger, body);
        expect({ method, status: answer.status, code: code(answer) }).toEqual({
          method,
          status: 404,
          code: 'WORKSPACE_NOT_FOUND',
        });
      }
      const row = await db
        .selectFrom('work_items')
        .select(['title', 'state'])
        .where('id', '=', item.id)
        .executeTakeFirstOrThrow();
      expect(row).toEqual({ title: 'Private', state: 'open' });
    });
  });

  test('an item of another workspace is not found through this one, for a member of both', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const a = await aWorkspace(db, { ada: 'owner' });
      const b = await aWorkspace(db, { ada2: 'owner' });
      const theirs = (await call('POST', b.path, person(b, 'ada2'), { title: 'Theirs' }))
        .body as WorkItem;
      // ada belongs to both.
      await db
        .insertInto('workspace_members')
        .values({ workspace_id: b.id, user_id: person(a, 'ada').userId, role: 'owner' })
        .execute();
      const ada = person(a, 'ada');
      expect(((await call('GET', a.path, ada)).body as WorkItemPage).data).toEqual([]);
      for (const [method, body] of [
        ['GET', undefined],
        ['PATCH', { title: 'Hijacked' }],
        ['DELETE', undefined],
      ] as const) {
        const answer = await call(method, `${a.path}/${theirs.id}`, ada, body);
        expect({ method, status: answer.status, code: code(answer) }).toEqual({
          method,
          status: 404,
          code: 'WORK_ITEM_NOT_FOUND',
        });
      }
      for (const id of ['not-a-uuid', '00000000-0000-7000-8000-000000000000']) {
        expect(code(await call('PATCH', `${a.path}/${id}`, ada, { title: 'x' }))).toBe(
          'WORK_ITEM_NOT_FOUND',
        );
        expect(code(await call('DELETE', `${a.path}/${id}`, ada))).toBe('WORK_ITEM_NOT_FOUND');
        expect(code(await call('GET', `${a.path}/${id}`, ada))).toBe('WORK_ITEM_NOT_FOUND');
      }
      const kept = await db
        .selectFrom('work_items')
        .select('title')
        .where('id', '=', theirs.id)
        .executeTakeFirstOrThrow();
      expect(kept.title).toBe('Theirs');
    });
  });

  test('the list is newest first, in pages that continue where the last stopped, and can be narrowed to a state', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      const made: WorkItem[] = [];
      for (const title of ['one', 'two', 'three', 'four', 'five']) {
        made.push((await call('POST', w.path, ada, { title })).body as WorkItem);
      }
      for (const done of [made[1], made[3]]) {
        await call('PATCH', `${w.path}/${done?.id ?? ''}`, ada, { state: 'done' });
      }
      const cursorOf = (answer: Answer): string => (answer.body as WorkItemPage).nextCursor ?? '';

      const titles = (answer: Answer): string[] =>
        (answer.body as WorkItemPage).data.map((item) => item.title);
      const first = await call('GET', `${w.path}?project=none&limit=2`, ada);
      expect(Value.Check(WorkItemPage, first.body)).toBe(true);
      expect(titles(first)).toEqual(['five', 'four']);
      const second = await call(
        'GET',
        `${w.path}?project=none&limit=2&before=${cursorOf(first)}`,
        ada,
      );
      expect(titles(second)).toEqual(['three', 'two']);
      const last = await call(
        'GET',
        `${w.path}?project=none&limit=2&before=${cursorOf(second)}`,
        ada,
      );
      expect(titles(last)).toEqual(['one']);
      expect((last.body as WorkItemPage).nextCursor).toBeNull();
      // A page that ends exactly at the end has no next page.
      expect((await call('GET', `${w.path}?limit=5`, ada)).body).toMatchObject({
        nextCursor: null,
      });

      expect(titles(await call('GET', `${w.path}?project=none&state=done`, ada))).toEqual([
        'four',
        'two',
      ]);
      expect(titles(await call('GET', `${w.path}?state=open`, ada))).toEqual([
        'five',
        'three',
        'one',
      ]);
      for (const query of [
        'state=closed',
        'project=all',
        'limit=0',
        'limit=101',
        'before=x',
        'sort=title',
      ]) {
        expect({ query, status: (await call('GET', `${w.path}?${query}`, ada)).status }).toEqual({
          query,
          status: 400,
        });
      }
    });
  });

  test('one item is read by its id, for any member, as the list and the change answer it; gone, it is not found', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner', bob: 'member' });
      const [ada, bob] = [person(w, 'ada'), person(w, 'bob')];
      const made = (
        await call('POST', w.path, ada, {
          title: 'Okunacak iş',
          body: '# Notlar',
          assigneeId: bob.userId,
          dueOn: '2026-12-31',
        })
      ).body as WorkItem;
      const read = await call('GET', `${w.path}/${made.id}`, bob);
      expect(read.status).toBe(200);
      // A read and a change carry the labels it wears (D-439) and the values it holds (D-457); the list, every item, does not.
      expect(Value.Check(LabelledWorkItem, read.body)).toBe(true);
      expect(read.body).toEqual({ ...made, labelIds: [], fieldValues: {} });
      // A change answers the item and who changed it before (`ChangedWorkItem`); a read answers the item alone.
      const { previousUpdatedBy, ...changed } = (
        await call('PATCH', `${w.path}/${made.id}`, bob, { state: 'done' })
      ).body as ChangedWorkItem;
      expect(previousUpdatedBy).toBe(ada.userId);
      expect((await call('GET', `${w.path}/${made.id}`, ada)).body).toEqual(changed);
      const { labelIds, fieldValues, ...listed } = changed;
      expect([labelIds, fieldValues]).toEqual([[], {}]);
      expect(((await call('GET', w.path, ada)).body as WorkItemPage).data).toEqual([listed]);
      expect((await call('DELETE', `${w.path}/${made.id}`, ada)).status).toBe(200);
      const gone = await call('GET', `${w.path}/${made.id}`, ada);
      expect([gone.status, code(gone)]).toEqual([404, 'WORK_ITEM_NOT_FOUND']);
    });
  });

  test('any member changes any item: title, body, state, assignee, and clears the assignee with null', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner', bob: 'member', cy: 'member' });
      const [ada, bob, cy] = ['ada', 'bob', 'cy'].map((name) => person(w, name));
      if (ada === undefined || bob === undefined || cy === undefined) throw new Error('missing');
      const made = (await call('POST', w.path, ada, { title: 'Old', body: 'old' }))
        .body as WorkItem;
      const path = `${w.path}/${made.id}`;

      const edited = await call('PATCH', path, bob, {
        title: ' New ',
        body: 'new **body**',
        state: 'done',
        assigneeId: cy.userId,
      });
      expect(edited.status).toBe(200);
      expect(Value.Check(WorkItem, edited.body)).toBe(true);
      expect(edited.body).toMatchObject({
        id: made.id,
        title: 'New',
        body: 'new **body**',
        state: 'done',
        assigneeId: cy.userId,
        // Who made it does not change with who edits it.
        createdBy: ada.userId,
        createdAt: made.createdAt,
      });
      expect(new Date((edited.body as WorkItem).updatedAt).getTime()).toBeGreaterThan(
        new Date(made.updatedAt).getTime(),
      );
      // One field alone leaves the rest.
      const reopened = await call('PATCH', path, cy, { state: 'open' });
      expect(reopened.body).toMatchObject({ state: 'open', title: 'New', assigneeId: cy.userId });
      const cleared = await call('PATCH', path, cy, { assigneeId: null });
      expect(cleared.body).toMatchObject({ assigneeId: null, state: 'open' });
    });
  });

  test('refuses an empty change, a field it does not know, a blank title and an assignee from outside', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      const outsider = await aSignedInUser(db, nextClock(), 'outsider');
      const made = (await call('POST', w.path, ada, { title: 'Keep' })).body as WorkItem;
      for (const body of [
        {},
        { createdBy: ada.userId },
        { title: '' },
        { title: '  ' },
        { state: 'closed' },
        { assigneeId: outsider.userId },
        { body: 'x'.repeat(WORK_ITEM_BODY_MAX + 1) },
      ]) {
        const answer = await call('PATCH', `${w.path}/${made.id}`, ada, body);
        expect({ body, status: answer.status, code: code(answer) }).toEqual({
          body,
          status: 400,
          code: 'VALIDATION_FAILED',
        });
      }
      const kept = await db
        .selectFrom('work_items')
        .select(['title', 'assignee_id'])
        .where('id', '=', made.id)
        .executeTakeFirstOrThrow();
      expect(kept).toEqual({ title: 'Keep', assignee_id: null });
    });
  });

  test('only its creator, an admin or an owner deletes: another member is refused, and it stays', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, {
        owner: 'owner',
        admin: 'admin',
        maker: 'member',
        other: 'member',
      });
      const [owner, admin, maker, other] = ['owner', 'admin', 'maker', 'other'].map((name) =>
        person(w, name),
      );
      if (!owner || !admin || !maker || !other) throw new Error('missing');
      const make = async (): Promise<string> =>
        ((await call('POST', w.path, maker, { title: 'Doomed' })).body as WorkItem).id;
      const exists = async (id: string): Promise<boolean> =>
        (await db.selectFrom(liveItems()).select('id').where('id', '=', id).executeTakeFirst()) !==
        undefined;

      const id = await make();
      const refused = await call('DELETE', `${w.path}/${id}`, other);
      expect({ status: refused.status, code: code(refused) }).toEqual({
        status: 403,
        code: 'FORBIDDEN',
      });
      expect(await exists(id)).toBe(true);

      for (const who of [maker, admin, owner]) {
        const target = who === maker ? id : await make();
        const gone = await call('DELETE', `${w.path}/${target}`, who);
        expect({ who: who.username, status: gone.status }).toEqual({
          who: who.username,
          status: 200,
        });
        expect(await exists(target)).toBe(false);
        // Deleted is deleted: the same request is the same one 404.
        expect(code(await call('DELETE', `${w.path}/${target}`, who))).toBe('WORK_ITEM_NOT_FOUND');
      }
    });
  });

  test('somebody else’s item made by an erased account can still be deleted by an admin, and not by a member', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { admin: 'admin', maker: 'member', other: 'member' });
      const maker = person(w, 'maker');
      const id = ((await call('POST', w.path, maker, { title: 'Orphan' })).body as WorkItem).id;
      // The key clears when the person's row goes; here, as the column says it may be.
      await db.updateTable('work_items').set({ created_by: null }).where('id', '=', id).execute();
      expect(code(await call('DELETE', `${w.path}/${id}`, person(w, 'other')))).toBe('FORBIDDEN');
      expect((await call('DELETE', `${w.path}/${id}`, person(w, 'admin'))).status).toBe(200);
    });
  });
});

describe('integration: a session that has ended writes nothing', () => {
  test('make, change and delete are refused with 401 when the session is no longer live where the write is made, and leave the item as it was (D-85)', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { bob: 'member' });
      const bob = person(w, 'bob');
      const made = (await call('POST', w.path, bob, { title: 'Alive' })).body as WorkItem;
      // The request is read as signed in, and by the time the transaction looks the session is past its end: the
      // transaction's clock is a day beyond it (a revocation in that gap is the same row, gone).
      const { expires_at: sessionEnd } = await db
        .selectFrom('sessions')
        .select('expires_at')
        .where('id', '=', bob.sessionId)
        .executeTakeFirstOrThrow();
      const later = createApp(
        testDependencies({
          database: db,
          clock: fixedClock(aDayFromNow(new Date(sessionEnd))),
          composition,
        }),
      );
      for (const [method, path, body] of [
        ['POST', w.path, { title: 'Late' }],
        ['PATCH', `${w.path}/${made.id}`, { state: 'done' }],
        ['DELETE', `${w.path}/${made.id}`, undefined],
        ['POST', `${w.path}/changes`, { changes: [{ itemId: made.id, set: { state: 'done' } }] }],
        ['POST', `${w.path}/deletions`, { itemIds: [made.id] }],
        [
          'POST',
          `/api/workspaces/${w.id}/trash/restorations`,
          { deletions: [{ itemId: made.id, deletionId: made.id }] },
        ],
      ] as const) {
        const response = await later.handle(
          new Request(`${ORIGIN}${path}`, {
            method,
            headers: {
              cookie: bob.cookie,
              ...(body === undefined ? {} : { 'content-type': 'application/json' }),
            },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          }),
        );
        expect({ method, path, status: response.status }).toEqual({ method, path, status: 401 });
      }
      const rows = await db
        .selectFrom('work_items')
        .select(['title', 'state'])
        .where('workspace_id', '=', w.id)
        .execute();
      expect(rows).toEqual([{ title: 'Alive', state: 'open' }]);
    });
  });
});

describe('integration: who an item may be given to', () => {
  test('an erased account is refused as an assignee like a stranger, on make and on change', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner', gone: 'member' });
      const [ada, gone] = [person(w, 'ada'), person(w, 'gone')];
      const made = (await call('POST', w.path, ada, { title: 'Open' })).body as WorkItem;
      await db
        .updateTable('users')
        .set({ deleted_at: NOW })
        .where('id', '=', gone.userId)
        .execute();
      const refused = [
        await call('POST', w.path, ada, { title: 'x', assigneeId: gone.userId }),
        await call('PATCH', `${w.path}/${made.id}`, ada, { assigneeId: gone.userId }),
      ];
      for (const answer of refused) {
        expect({ status: answer.status, code: code(answer) }).toEqual({
          status: 400,
          code: 'VALIDATION_FAILED',
        });
        expect(JSON.stringify(answer.body)).toContain('assigneeId');
      }
    });
  });

  test('a guest is assignable only while their access is live and lets them into projects, as the guard lets them open it', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, {
        ada: 'owner',
        chatOnly: 'member',
        expired: 'member',
        invited: 'member',
      });
      const ada = person(w, 'ada');
      const asGuest = async (
        name: string,
        modules: readonly string[],
        expiresAt: Date | null,
      ): Promise<void> => {
        await db
          .updateTable('workspace_members')
          .set({
            access_kind: 'guest',
            guest_since: new Date(0),
            guest_expires_at: expiresAt,
            guest_modules: [...modules],
          })
          .where('workspace_id', '=', w.id)
          .where('user_id', '=', person(w, name).userId)
          .execute();
      };
      await asGuest('chatOnly', ['chat'], null);
      await asGuest('expired', ['chat', 'projects'], new Date(1_000));
      await asGuest('invited', ['projects'], null);
      const made = (await call('POST', w.path, ada, { title: 'Open' })).body as WorkItem;
      for (const name of ['chatOnly', 'expired']) {
        const assigneeId = person(w, name).userId;
        const refused = [
          await call('POST', w.path, ada, { title: 'x', assigneeId }),
          await call('PATCH', `${w.path}/${made.id}`, ada, { assigneeId }),
        ];
        for (const answer of refused) {
          expect({ name, status: answer.status, code: code(answer) }).toEqual({
            name,
            status: 400,
            code: 'VALIDATION_FAILED',
          });
        }
        const told = await db
          .selectFrom('inbox_entries')
          .select('id')
          .where('user_id', '=', assigneeId)
          .execute();
        expect({ name, told: told.length }).toEqual({ name, told: 0 });
      }
      const given = await call('PATCH', `${w.path}/${made.id}`, ada, {
        assigneeId: person(w, 'invited').userId,
      });
      expect(given.status).toBe(200);
      expect((given.body as WorkItem).assigneeId).toBe(person(w, 'invited').userId);
    });
  });
});

describe('integration: what a title and a body may hold', () => {
  test('a NUL, which the database cannot store, is a 400 naming the field, on make and on change, and writes nothing', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      const made = (await call('POST', w.path, ada, { title: 'Keep' })).body as WorkItem;
      for (const [field, body] of [
        ['title', { title: 'a\u0000b' }],
        ['body', { title: 't', body: 'a\u0000b' }],
      ] as const) {
        const answer = await call('POST', w.path, ada, body);
        expect({ field, status: answer.status, code: code(answer) }).toEqual({
          field,
          status: 400,
          code: 'VALIDATION_FAILED',
        });
        expect(JSON.stringify(answer.body)).toContain(field);
        const changed = await call('PATCH', `${w.path}/${made.id}`, ada, { [field]: 'a\u0000b' });
        expect({ field, status: changed.status, code: code(changed) }).toEqual({
          field,
          status: 400,
          code: 'VALIDATION_FAILED',
        });
      }
      const rows = await db
        .selectFrom('work_items')
        .select('title')
        .where('workspace_id', '=', w.id)
        .execute();
      expect(rows).toEqual([{ title: 'Keep' }]);
    });
  });

  test('a title is one line without anything that reorders or hides: no newline, no bidi override, no control; a body may span lines', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      for (const title of [
        'a\nb',
        'a\r\nb',
        'a\tb',
        'gpj\u202Eexe',
        'a\u2066b',
        'a\u0085b',
        'a\u2028b',
      ]) {
        const answer = await call('POST', w.path, ada, { title });
        expect({ title, status: answer.status, code: code(answer) }).toEqual({
          title,
          status: 400,
          code: 'VALIDATION_FAILED',
        });
      }
      const fine = await call('POST', w.path, ada, {
        title: 'Başlık — ünïcode',
        body: 'one\n\ntwo\tthree',
      });
      expect(fine.status).toBe(201);
      expect((fine.body as WorkItem).body).toBe('one\n\ntwo\tthree');
    });
  });
});

describe('integration: how a title and a body are measured and refused', () => {
  /** A character outside the basic plane: one code point, two UTF-16 units, four bytes. */
  const ROCKET = '\u{1F680}';

  const fieldsOf = (answer: Answer): unknown =>
    (answer.body as { error?: { details?: { fields?: unknown } } }).error?.details?.fields;

  test('the limits count characters as code points, as the table does, on make and on change, and say the limit when passed', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      const made = await call('POST', w.path, ada, {
        title: ROCKET.repeat(WORK_ITEM_TITLE_MAX),
        body: ROCKET.repeat(WORK_ITEM_BODY_MAX),
      });
      expect(made.status).toBe(201);
      const stored = await db
        .selectFrom('work_items')
        .select([
          sql<number>`char_length(title)`.as('title'),
          sql<number>`char_length(body)`.as('body'),
        ])
        .where('id', '=', (made.body as WorkItem).id)
        .executeTakeFirstOrThrow();
      expect(stored).toEqual({ title: WORK_ITEM_TITLE_MAX, body: WORK_ITEM_BODY_MAX });
      const path = `${w.path}/${(made.body as WorkItem).id}`;
      expect((await call('PATCH', path, ada, { title: `${ROCKET.repeat(199)}é` })).status).toBe(
        200,
      );
      for (const [method, target] of [
        ['POST', w.path],
        ['PATCH', path],
      ] as const) {
        const title = await call(method, target, ada, {
          title: ROCKET.repeat(WORK_ITEM_TITLE_MAX + 1),
        });
        expect({ method, status: title.status, fields: fieldsOf(title) }).toEqual({
          method,
          status: 400,
          fields: { title: `At most ${String(WORK_ITEM_TITLE_MAX)} characters.` },
        });
        const body = await call(method, target, ada, {
          title: 'Kısa',
          body: ROCKET.repeat(WORK_ITEM_BODY_MAX + 1),
        });
        expect({ method, status: body.status, fields: fieldsOf(body) }).toEqual({
          method,
          status: 400,
          fields: { body: `At most ${String(WORK_ITEM_BODY_MAX)} characters.` },
        });
      }
    });
  });

  test('a title is counted once its edges are trimmed, as it is stored: padding never pushes it over the limit', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      const longest = ROCKET.repeat(WORK_ITEM_TITLE_MAX);
      const made = await call('POST', w.path, ada, { title: ` ${longest}  ` });
      expect(made.status).toBe(201);
      expect((made.body as WorkItem).title).toBe(longest);
      const plain = 'a'.repeat(WORK_ITEM_TITLE_MAX);
      const NO_BREAK_SPACE = ' ';
      const path = `${w.path}/${(made.body as WorkItem).id}`;
      const changed = await call('PATCH', path, ada, { title: `${NO_BREAK_SPACE}${plain}  ` });
      expect(changed.status).toBe(200);
      expect((changed.body as WorkItem).title).toBe(plain);
      const over = await call('PATCH', path, ada, { title: ` ${ROCKET.repeat(201)} ` });
      expect({ status: over.status, fields: fieldsOf(over) }).toEqual({
        status: 400,
        fields: { title: `At most ${String(WORK_ITEM_TITLE_MAX)} characters.` },
      });
    });
  });

  test('a title of up to 200 emoji is assigned like any other, on make and on change, and the assignee is told it whole', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner', bob: 'member' });
      const [ada, bob] = [person(w, 'ada'), person(w, 'bob')];
      for (const count of [100, 101, WORK_ITEM_TITLE_MAX]) {
        const title = ROCKET.repeat(count);
        const made = await call('POST', w.path, ada, { title, assigneeId: bob.userId });
        expect({ count, status: made.status }).toEqual({ count, status: 201 });
        const later = await call('POST', w.path, ada, { title });
        const changed = await call('PATCH', `${w.path}/${(later.body as WorkItem).id}`, ada, {
          assigneeId: bob.userId,
        });
        expect({ count, status: changed.status }).toEqual({ count, status: 200 });
        const page = (await call('GET', `/api/workspaces/${w.id}/inbox`, bob)).body as InboxPage;
        expect(
          page.data
            .filter((entry) =>
              [(made.body as WorkItem).id, (later.body as WorkItem).id].includes(entry.subject.id),
            )
            .map((entry) => entry.params),
        ).toEqual([{ title }, { title }]);
      }
    });
  });

  test('a refused title says which rule it broke, on the field it names', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      for (const title of ['gpj\u202Eexe', 'a\nb', '\u200B\u00A0']) {
        const answer = await call('POST', w.path, person(w, 'ada'), { title });
        expect({ title, status: answer.status, fields: fieldsOf(answer) }).toEqual({
          title,
          status: 400,
          fields: {
            title:
              'One line of visible text, without line breaks, control characters or text-direction overrides.',
          },
        });
      }
    });
  });

  test('a body that is not UTF-8 is refused, not stored with its bytes replaced', async () => {
    await withRollback(async (db) => {
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      const app = createApp(testDependencies({ database: db, clock: nextClock(), composition }));
      const bytes = new Uint8Array([
        ...new TextEncoder().encode('{"title":"a'),
        0xff,
        0xfe,
        ...new TextEncoder().encode('b"}'),
      ]);
      const response = await app.handle(
        new Request(`${ORIGIN}${w.path}`, {
          method: 'POST',
          headers: { cookie: ada.cookie, 'content-type': 'application/json' },
          body: bytes,
        }),
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: {
          code: 'VALIDATION_FAILED',
          message: 'The request body is not valid UTF-8.',
          details: { fields: { body: 'is not valid UTF-8' } },
        },
      });
      const rows = await db
        .selectFrom('work_items')
        .select('id')
        .where('workspace_id', '=', w.id)
        .execute();
      expect(rows).toEqual([]);
      // A replacement character sent as itself is a character like any other.
      const call = caller(db);
      expect((await call('POST', w.path, ada, { title: 'a\uFFFDb' })).status).toBe(201);
      // Cut short, it is the JSON refusal it always was.
      const cut = await app.handle(
        new Request(`${ORIGIN}${w.path}`, {
          method: 'POST',
          headers: { cookie: ada.cookie, 'content-type': 'application/json' },
          body: '{"title":',
        }),
      );
      expect([cut.status, await cut.json()]).toEqual([
        400,
        {
          error: {
            code: 'VALIDATION_FAILED',
            message: 'The request body is not valid JSON.',
            details: { fields: { body: 'is not valid JSON' } },
          },
        },
      ]);
    });
  });

  test('a save that changes nothing writes nothing: the time it was changed stays, and the trail has no entry', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner', bob: 'member' });
      const [ada, bob] = [person(w, 'ada'), person(w, 'bob')];
      const made = (
        await call('POST', w.path, ada, {
          title: 'Aynı',
          body: 'Gövde',
          assigneeId: bob.userId,
          dueOn: '2026-12-31',
        })
      ).body as WorkItem;
      const path = `${w.path}/${made.id}`;
      const trail = async (): Promise<number> =>
        (
          await db
            .selectFrom('audit_log')
            .select('id')
            .where('workspace_id', '=', w.id)
            .where('target_id', '=', made.id)
            .execute()
        ).length;
      const before = await trail();
      for (const change of [
        { title: '  Aynı  ' },
        { body: 'Gövde' },
        { assigneeId: bob.userId },
        { dueOn: '2026-12-31' },
        { state: 'open' },
        { title: 'Aynı', body: 'Gövde', assigneeId: bob.userId, dueOn: '2026-12-31' },
      ]) {
        // Saved by somebody else, it is still nobody's change: the item goes on naming its maker as its last changer.
        const answer = await call('PATCH', path, bob, change);
        expect({ change, status: answer.status, body: answer.body }).toEqual({
          change,
          status: 200,
          body: { ...made, labelIds: [], fieldValues: {}, previousUpdatedBy: ada.userId },
        });
      }
      expect(await trail()).toBe(before);
      expect(made.updatedBy).toBe(ada.userId);
      const changed = (await call('PATCH', path, bob, { title: 'Başka' })).body as WorkItem;
      expect(changed.updatedAt > made.updatedAt).toBe(true);
      expect(changed.updatedBy).toBe(bob.userId);
    });
  });
});

describe('integration: what projects leaves on the audit trail', () => {
  test('making, finishing, giving and deleting are recorded by id, never by words; a rewrite of the words is not', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner', bob: 'member' });
      const [ada, bob] = [person(w, 'ada'), person(w, 'bob')];
      const made = (
        await call('POST', w.path, bob, { title: 'Secret plan', body: 'Secret details' })
      ).body as WorkItem;
      const path = `${w.path}/${made.id}`;
      await call('PATCH', path, ada, { title: 'Rewritten secret', body: 'More secrets' });
      await call('PATCH', path, ada, { state: 'done' });
      await call('PATCH', path, ada, { state: 'done' });
      await call('PATCH', path, ada, { assigneeId: bob.userId });
      await call('PATCH', path, ada, { assigneeId: null });
      await call('DELETE', path, bob);
      // A refused change leaves nothing.
      await call('PATCH', path, ada, { state: 'open' });
      const trail = await db
        .selectFrom('audit_log')
        .select(['actor_user_id', 'action', 'target_type', 'target_id', 'metadata'])
        .where('workspace_id', '=', w.id)
        .orderBy('id')
        .execute();
      expect(trail.map((row) => [row.action, row.actor_user_id])).toEqual([
        ['work_item.created', bob.userId],
        ['work_item.status_changed', ada.userId],
        ['work_item.assigned', ada.userId],
        ['work_item.assigned', ada.userId],
        ['work_item.deleted', bob.userId],
      ]);
      expect(
        trail.every((row) => row.target_type === 'work_item' && row.target_id === made.id),
      ).toBe(true);
      expect(trail.map((row) => row.metadata)).toEqual([
        {},
        { from: 'open', to: 'done' },
        { from: '', to: bob.userId },
        { from: bob.userId, to: '' },
        {},
      ]);
      expect(JSON.stringify(trail)).not.toMatch(/secret/i);
    });
  });
});

/**
 * So many items for the workspace, which whatever reads `work_items` finds there, made in a twelfth of the time.
 *
 * They stand in a table that inherits from `work_items`: its columns, defaults and checks, and every read of it, a count too,
 * takes them in. What it does not have is what made fifty thousand rows slow: twenty-one indexes, and nine keys checked a row.
 * It goes with the test's transaction. An item the test itself changes or deletes is made through the route instead.
 */
const heldAlready = async (db: Executor, workspaceId: string, count: number): Promise<void> => {
  await sql`create table work_items_held () inherits (work_items)`.execute(db);
  await sql`
    insert into work_items_held (id, workspace_id, title)
    select gen_random_uuid(), ${workspaceId}, 'filler' from generate_series(1, ${count}::int)`.execute(
    db,
  );
};

describe('integration: how many work items a workspace may hold', () => {
  test('one below the cap the last item is made, at it a new one is refused with WORK_ITEMS_LIMIT, one deleted makes room, and another workspace is its own count', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const other = await aWorkspace(db, { bob: 'owner' });
      const ada = person(w, 'ada');
      await heldAlready(db, w.id, WORK_ITEMS_PER_WORKSPACE_MAX - 1);
      const last = await call('POST', w.path, ada, { title: 'the last one' });
      expect(last.status).toBe(201);
      const refused = await call('POST', w.path, ada, { title: 'one too many' });
      expect({ status: refused.status, code: code(refused) }).toEqual({
        status: 409,
        code: 'WORK_ITEMS_LIMIT',
      });
      // Changing and listing are not made worse by it.
      expect(
        ((await call('GET', `${w.path}?limit=1`, ada)).body as WorkItemPage).data,
      ).toHaveLength(1);
      expect((await call('POST', other.path, person(other, 'bob'), { title: 'mine' })).status).toBe(
        201,
      );
      const { id } = last.body as WorkItem;
      expect((await call('DELETE', `${w.path}/${id}`, ada)).status).toBe(200);
      expect((await call('POST', w.path, ada, { title: 'room again' })).status).toBe(201);
    });
  });
});

describe('integration: the operator’s limit of work items for one workspace (#1306)', () => {
  const setLimit = async (db: Executor, workspaceId: string, limit: number): Promise<void> => {
    await db
      .insertInto('workspace_quotas')
      .values({
        workspace_id: workspaceId,
        kind: 'projects:items',
        limit_value: String(limit),
        reason: 'a test',
        changed_at: new Date(),
      })
      .execute();
  };

  test('a lowered limit refuses the one that would pass it with its own number, keeps what is there, and is not another workspace’s', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const other = await aWorkspace(db, { bob: 'owner' });
      const ada = person(w, 'ada');
      await setLimit(db, w.id, 2);
      expect((await call('POST', w.path, ada, { title: 'one' })).status).toBe(201);
      expect((await call('POST', w.path, ada, { title: 'two' })).status).toBe(201);
      const refused = await call('POST', w.path, ada, { title: 'three' });
      expect({ status: refused.status, code: code(refused) }).toEqual({
        status: 409,
        code: 'WORK_ITEMS_LIMIT',
      });
      expect(JSON.stringify(refused.body)).toContain('at most 2 work items');
      // What is there stays, and can be listed and changed; the neighbour has the default.
      expect(((await call('GET', w.path, ada)).body as WorkItemPage).data).toHaveLength(2);
      // The neighbour has the default: three items, one more than the limit that was set here, are all made.
      for (const title of ['one', 'two', 'three']) {
        expect((await call('POST', other.path, person(other, 'bob'), { title })).status).toBe(201);
      }
    });
  });

  test('a limit of 0 refuses every new item, and a limit above the default is the workspace’s own', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const frozen = await aWorkspace(db, { ada: 'owner' });
      await setLimit(db, frozen.id, 0);
      expect((await call('POST', frozen.path, person(frozen, 'ada'), { title: 'x' })).status).toBe(
        409,
      );
      const roomy = await aWorkspace(db, { bob: 'owner' });
      await setLimit(db, roomy.id, WORK_ITEMS_PER_WORKSPACE_MAX * 2);
      const bob = person(roomy, 'bob');
      await heldAlready(db, roomy.id, WORK_ITEMS_PER_WORKSPACE_MAX);
      expect((await call('POST', roomy.path, bob, { title: 'past the default' })).status).toBe(201);
    });
  });
});

describe('integration: what projects does for the core’s open places', () => {
  test('an erased account is unassigned, and what it made stays under its anonymised row', async () => {
    await withRollback(async (db) => {
      const w = await aWorkspace(db, { ada: 'owner', bob: 'member' });
      const [ada, bob] = [person(w, 'ada'), person(w, 'bob')];
      const call = caller(db);
      const mine = (await call('POST', w.path, bob, { title: 'Bob made', assigneeId: ada.userId }))
        .body as WorkItem;
      const given = (await call('POST', w.path, ada, { title: 'Ada made', assigneeId: bob.userId }))
        .body as WorkItem;
      await call('PATCH', `${w.path}/${given.id}`, bob, { title: 'Bob changed' });
      await composition.userErased.run(db, bob.userId, () => undefined);
      const rows = await db
        .selectFrom('work_items')
        .select(['id', 'assignee_id', 'created_by', 'updated_by'])
        .where('workspace_id', '=', w.id)
        .orderBy('id')
        .execute();
      // Who changed an item last is kept as who made it is: the anonymised account, which the members' list names so.
      expect(rows).toEqual([
        { id: mine.id, assignee_id: ada.userId, created_by: bob.userId, updated_by: bob.userId },
        { id: given.id, assignee_id: null, created_by: ada.userId, updated_by: bob.userId },
      ]);
    });
  });
});

describe('integration: an assignment tells the assignee, in the core’s inbox (D-286)', () => {
  const inboxOf = async (
    call: ReturnType<typeof caller>,
    w: Workspace,
    who: SignedInUser,
  ): Promise<InboxPage> =>
    (await call('GET', `/api/workspaces/${w.id}/inbox`, who)).body as InboxPage;

  test('making an item for somebody, and assigning one later, each write the assignee one notice about it', async () => {
    await withRollback(async (db) => {
      const w = await aWorkspace(db, { ada: 'owner', bob: 'member' });
      const [ada, bob] = [person(w, 'ada'), person(w, 'bob')];
      const call = caller(db);
      const made = (await call('POST', w.path, bob, { title: 'Ship it', assigneeId: ada.userId }))
        .body as WorkItem;
      const later = (await call('POST', w.path, bob, { title: 'Later' })).body as WorkItem;
      await call('PATCH', `${w.path}/${later.id}`, bob, { assigneeId: ada.userId });
      const page = await inboxOf(call, w, ada);
      expect(page.unreadCount).toBe(2);
      expect(page.data).toMatchObject([
        {
          module: 'projects',
          kind: 'work_item_assigned',
          actorId: bob.userId,
          subject: { type: 'work_item', id: later.id },
          params: { title: 'Later' },
          readAt: null,
        },
        {
          module: 'projects',
          kind: 'work_item_assigned',
          actorId: bob.userId,
          subject: { type: 'work_item', id: made.id },
          params: { title: 'Ship it' },
        },
      ]);
      expect((await inboxOf(call, w, bob)).data).toEqual([]);
    });
  });

  test('tells nobody of what is not an assignment to somebody else: a retitle, a status, an unassignment, oneself, nobody', async () => {
    await withRollback(async (db) => {
      const w = await aWorkspace(db, { ada: 'owner', bob: 'member' });
      const [ada, bob] = [person(w, 'ada'), person(w, 'bob')];
      const call = caller(db);
      const mine = (await call('POST', w.path, ada, { title: 'Mine', assigneeId: ada.userId }))
        .body as WorkItem;
      const unowned = (await call('POST', w.path, ada, { title: 'Nobody' })).body as WorkItem;
      const given = (await call('POST', w.path, ada, { title: 'Bob’s', assigneeId: bob.userId }))
        .body as WorkItem;
      const told = await inboxOf(call, w, bob);
      expect(told.unreadCount).toBe(1);
      await call('PATCH', `${w.path}/${given.id}`, ada, { title: 'Bob’s, renamed' });
      await call('PATCH', `${w.path}/${given.id}`, ada, { state: 'done' });
      await call('PATCH', `${w.path}/${given.id}`, ada, { assigneeId: bob.userId });
      // The same assignment entry, as it was: not raised, not rewritten, by what was no assignment. Finishing the item told
      // bob, who follows it as its assignee, as a follower (D-366): a line of its own kind, not the assignment.
      const assignments = async (): Promise<unknown> =>
        (await inboxOf(call, w, bob)).data.filter((entry) => entry.kind === 'work_item_assigned');
      expect(await assignments()).toEqual(told.data);
      expect((await inboxOf(call, w, bob)).data.map((entry) => entry.kind).sort()).toEqual([
        'work_item_assigned',
        'work_item_status_changed',
      ]);
      await call('PATCH', `${w.path}/${given.id}`, ada, { assigneeId: null });
      await call('PATCH', `${w.path}/${unowned.id}`, ada, { assigneeId: null });
      expect(await assignments()).toEqual(told.data);
      expect((await inboxOf(call, w, ada)).data).toEqual([]);
      expect(mine.assigneeId).toBe(ada.userId);
    });
  });

  test('assigning one item to the same person again raises their unread notice and adds none; after it is read, a new one', async () => {
    await withRollback(async (db) => {
      const w = await aWorkspace(db, { ada: 'owner', bob: 'member', cy: 'member' });
      const [ada, bob, cy] = [person(w, 'ada'), person(w, 'bob'), person(w, 'cy')];
      const call = caller(db);
      const item = (
        await call('POST', w.path, ada, { title: 'Passed around', assigneeId: bob.userId })
      ).body as WorkItem;
      await call('PATCH', `${w.path}/${item.id}`, ada, { assigneeId: cy.userId });
      await call('PATCH', `${w.path}/${item.id}`, ada, { assigneeId: bob.userId });
      const page = await inboxOf(call, w, bob);
      expect(page.data).toHaveLength(1);
      expect(page.unreadCount).toBe(1);
      await call('POST', `/api/workspaces/${w.id}/inbox/read`, bob, { all: true });
      await call('PATCH', `${w.path}/${item.id}`, ada, { assigneeId: cy.userId });
      await call('PATCH', `${w.path}/${item.id}`, ada, { assigneeId: bob.userId });
      const after = await inboxOf(call, w, bob);
      expect(after.data).toHaveLength(2);
      expect(after.unreadCount).toBe(1);
    });
  });

  test('tells the assignee’s own tabs after the commit, once, and nobody when nothing was written or the request is refused', async () => {
    await withRollback(async (db) => {
      const w = await aWorkspace(db, { ada: 'owner', bob: 'member' });
      const [ada, bob] = [person(w, 'ada'), person(w, 'bob')];
      const published: [Topic, ServerFrame][] = [];
      const inner = inProcessBackplane();
      const backplane: Backplane = {
        node: (deliver, log) => {
          const real = inner.node(deliver, log);
          return {
            ...real,
            publish: async (topic, frame): Promise<void> => {
              published.push([topic, frame]);
              await real.publish(topic, frame);
            },
          };
        },
      };
      const app = createApp(
        testDependencies({ database: db, clock: nextClock(), composition, backplane }),
      );
      const send = async (who: SignedInUser, body: unknown): Promise<number> =>
        (
          await app.handle(
            new Request(`${ORIGIN}${w.path}`, {
              method: 'POST',
              headers: { cookie: who.cookie, 'content-type': 'application/json' },
              body: JSON.stringify(body),
            }),
          )
        ).status;
      published.splice(0);
      expect(await send(bob, { title: 'For ada', assigneeId: ada.userId })).toBe(201);
      expect(published.map(([topic, frame]) => [topic, frame.event])).toEqual([
        [`user:${ada.userId}`, 'INBOX_UPDATED'],
      ]);
      const [{ id: itemId }] = (await db
        .selectFrom('work_items')
        .select('id')
        .where('workspace_id', '=', w.id)
        .execute()) as [{ id: string }];
      published.splice(0);
      const patch = async (who: SignedInUser, body: unknown): Promise<number> =>
        (
          await app.handle(
            new Request(`${ORIGIN}${w.path}/${itemId}`, {
              method: 'PATCH',
              headers: { cookie: who.cookie, 'content-type': 'application/json' },
              body: JSON.stringify(body),
            }),
          )
        ).status;
      expect(await patch(bob, { assigneeId: bob.userId })).toBe(200);
      expect(published).toEqual([]);
      expect(await patch(bob, { assigneeId: ada.userId })).toBe(200);
      expect(published.map(([topic, frame]) => [topic, frame.event])).toEqual([
        [`user:${ada.userId}`, 'INBOX_UPDATED'],
      ]);
      published.splice(0);
      expect(await send(bob, { title: 'For me', assigneeId: bob.userId })).toBe(201);
      expect(await send(bob, { title: 'For nobody' })).toBe(201);
      expect(await send(bob, { title: 'For a stranger', assigneeId: crypto.randomUUID() })).toBe(
        400,
      );
      expect(published).toEqual([]);
    });
  });

  test('a person of another workspace cannot be assigned, and is told nothing, in any workspace', async () => {
    await withRollback(async (db) => {
      const here = await aWorkspace(db, { ada: 'owner' });
      const there = await aWorkspace(db, { eve: 'owner' });
      const [ada, eve] = [person(here, 'ada'), person(there, 'eve')];
      const call = caller(db);
      const made = await call('POST', here.path, ada, {
        title: 'Not yours',
        assigneeId: eve.userId,
      });
      expect([made.status, code(made)]).toEqual([400, 'VALIDATION_FAILED']);
      const own = (await call('POST', here.path, ada, { title: 'Mine' })).body as WorkItem;
      const patched = await call('PATCH', `${here.path}/${own.id}`, ada, {
        assigneeId: eve.userId,
      });
      expect([patched.status, code(patched)]).toEqual([400, 'VALIDATION_FAILED']);
      const held = await db
        .selectFrom('inbox_entries')
        .select('id')
        .where('user_id', '=', eve.userId)
        .execute();
      expect(held).toEqual([]);
      expect((await inboxOf(call, there, eve)).unreadCount).toBe(0);
      expect(
        (
          await db
            .selectFrom('work_items')
            .select('assignee_id')
            .where('id', '=', own.id)
            .executeTakeFirst()
        )?.assignee_id,
      ).toBeNull();
    });
  });

  test('a module that is off writes nothing: with projects not run there is no route, and no notice from an earlier run is shown', async () => {
    await withRollback(async (db) => {
      const w = await aWorkspace(db, { ada: 'owner', bob: 'member' });
      const [ada, bob] = [person(w, 'ada'), person(w, 'bob')];
      const call = caller(db);
      await call('POST', w.path, bob, { title: 'Ship it', assigneeId: ada.userId });
      const withoutProjects = createApp(
        testDependencies({ database: db, clock: nextClock(), composition: compositionFor('chat') }),
      );
      const closed = await withoutProjects.handle(
        new Request(`${ORIGIN}${w.path}`, {
          method: 'POST',
          headers: { cookie: bob.cookie, 'content-type': 'application/json' },
          body: JSON.stringify({ title: 'Nope', assigneeId: ada.userId }),
        }),
      );
      expect(closed.status).toBe(404);
      const listed = await withoutProjects.handle(
        new Request(`${ORIGIN}/api/workspaces/${w.id}/inbox`, { headers: { cookie: ada.cookie } }),
      );
      expect(((await listed.json()) as InboxPage).unreadCount).toBe(0);
      const rows = await db
        .selectFrom('inbox_entries')
        .select('id')
        .where('user_id', '=', ada.userId)
        .execute();
      expect(rows).toHaveLength(1);
    });
  });
});

describe('integration: work items in projects (design §6.1, §6.6)', () => {
  type Call = ReturnType<typeof caller>;

  /** A project of the workspace, from Simple list, and given a container type and one more status of each category. */
  const aShapedProject = async (
    call: Call,
    w: Workspace,
    who: SignedInUser,
    name = 'Proje İşleri',
    leadId: string | null = null,
  ): Promise<ProjectDetail> => {
    const projects = `/api/workspaces/${w.id}/projects`;
    const made = (await call('POST', projects, who, { templateId: 'simple-list', name, leadId }))
      .body as ProjectDetail;
    const [task] = made.types;
    const [toDo, done] = made.statuses;
    if (task === undefined || toDo === undefined || done === undefined) throw new Error('no shape');
    await call('PUT', `${projects}/${made.id}/types`, who, {
      types: [
        { id: task.id, name: task.name, glyph: task.glyph, contains: false },
        { name: 'Stage', glyph: 'stage', contains: true },
      ],
    });
    return (
      await call('PUT', `${projects}/${made.id}/statuses`, who, {
        statuses: [
          { id: toDo.id, name: toDo.name, category: 'open' },
          { name: 'In progress', category: 'open' },
          { id: done.id, name: done.name, category: 'done' },
          { name: 'Not needed', category: 'done' },
        ],
      })
    ).body as ProjectDetail;
  };

  const typeNamed = (project: ProjectDetail, name: string): string => {
    const found = project.types.find((type) => type.name === name);
    if (found === undefined) throw new Error(`no type ${name}`);
    return found.id;
  };

  const statusNamed = (project: ProjectDetail, name: string): string => {
    const found = project.statuses.find((status) => status.name === name);
    if (found === undefined) throw new Error(`no status ${name}`);
    return found.id;
  };

  const make = async (
    call: Call,
    w: Workspace,
    who: SignedInUser,
    body: Readonly<Record<string, unknown>>,
  ): Promise<WorkItem> => {
    const made = await call('POST', w.path, who, body);
    expect({ status: made.status, body }).toEqual({ status: 201, body });
    return made.body as WorkItem;
  };

  /** Every page of a list, `limit` at a time, following each page's cursor in the parameter `follow` takes it as. */
  const allPages = async (
    call: Call,
    who: SignedInUser,
    path: string,
    limit: number,
    follow: 'before' | 'after' = 'before',
  ): Promise<string[]> => {
    const titles: string[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 100; page += 1) {
      const joiner = path.includes('?') ? '&' : '?';
      const next: string = cursor === null ? '' : `&${follow}=${cursor}`;
      const answer = await call('GET', `${path}${joiner}limit=${String(limit)}${next}`, who);
      expect({ path, status: answer.status }).toEqual({ path, status: 200 });
      expect(Value.Check(WorkItemPage, answer.body)).toBe(true);
      const body = answer.body as WorkItemPage;
      expect(body.data.length).toBeLessThanOrEqual(limit);
      titles.push(...body.data.map((item) => item.title));
      cursor = body.nextCursor;
      if (cursor === null) return titles;
    }
    throw new Error('the pages never ended');
  };

  test('an item names who last changed it: its maker, then whoever changed its words, status, assignee or place, wherever it is read', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner', bob: 'member', cem: 'member' });
      const [ada, bob, cem] = [person(w, 'ada'), person(w, 'bob'), person(w, 'cem')];
      const project = await aShapedProject(call, w, ada);
      const stage = await make(call, w, ada, {
        title: 'Aşama',
        projectId: project.id,
        typeId: typeNamed(project, 'Stage'),
      });
      const item = await make(call, w, ada, { title: 'İş', projectId: project.id });
      expect([stage.updatedBy, item.updatedBy]).toEqual([ada.userId, ada.userId]);
      const path = `${w.path}/${item.id}`;
      let last = item;
      for (const [who, change] of [
        [bob, { title: 'İş · yeniden' }],
        [cem, { body: 'Gövde' }],
        [bob, { status: statusNamed(project, 'In progress') }],
        [cem, { state: 'done' }],
        [bob, { assigneeId: cem.userId }],
        [cem, { dueOn: '2026-12-31' }],
        [bob, { parentId: stage.id }],
        [cem, { projectId: null }],
      ] as const) {
        const answer = await call('PATCH', path, who, change);
        expect({ change, status: answer.status }).toEqual({ change, status: 200 });
        const changed = answer.body as WorkItem;
        expect({ change, by: changed.updatedBy }).toEqual({ change, by: who.userId });
        expect(changed.updatedAt > last.updatedAt).toBe(true);
        last = changed;
      }
      // Read back as one item and in the list, as the change answered it.
      expect(((await call('GET', path, ada)).body as WorkItem).updatedBy).toBe(cem.userId);
      const listed = (await call('GET', `${w.path}?project=none`, ada)).body as WorkItemPage;
      expect(listed.data.find((each) => each.id === item.id)?.updatedBy).toBe(cem.userId);
      // A move that only follows its parent is nobody's change of the item under it: a sub-item keeps its own last changer.
      const sub = await make(call, w, bob, {
        title: 'Alt',
        projectId: project.id,
        parentId: stage.id,
      });
      const subMove = await make(call, w, bob, {
        title: 'Alt alt',
        projectId: project.id,
        parentId: sub.id,
      });
      await call('PATCH', `${w.path}/${sub.id}`, cem, { parentId: null });
      const below = await db
        .selectFrom('work_items')
        .select(['depth', 'updated_by'])
        .where('id', '=', subMove.id)
        .executeTakeFirstOrThrow();
      expect(below).toEqual({ depth: 2, updated_by: bob.userId });
    });
  });

  test('a change’s answer names who changed the item before it, so a person learns whose write landed between theirs', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner', bob: 'member' });
      const [ada, bob] = [person(w, 'ada'), person(w, 'bob')];
      const item = await make(call, w, ada, { title: 'İş' });
      const path = `${w.path}/${item.id}`;
      const first = (await call('PATCH', path, bob, { title: 'Bob’s' })).body as ChangedWorkItem;
      expect([first.updatedBy, first.previousUpdatedBy]).toEqual([bob.userId, ada.userId]);
      const second = (await call('PATCH', path, ada, { dueOn: '2026-12-31' }))
        .body as ChangedWorkItem;
      expect([second.updatedBy, second.previousUpdatedBy]).toEqual([ada.userId, bob.userId]);
      // A save of what is there changes nothing: the one before is the one who still last changed it.
      const same = (await call('PATCH', path, bob, { dueOn: '2026-12-31' }))
        .body as ChangedWorkItem;
      expect([same.updatedBy, same.previousUpdatedBy]).toEqual([ada.userId, ada.userId]);
      // Only the change answers it: a read of the item carries no such field.
      expect('previousUpdatedBy' in ((await call('GET', path, ada)).body as object)).toBe(false);
    });
  });

  test('the ready-made items of a template name the project’s maker as their last changer, as their maker', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      const made = await call('POST', `/api/workspaces/${w.id}/projects`, ada, {
        templateId: 'staged-delivery',
        name: 'Kurulum',
        startsOn: '2026-11-29',
      });
      expect(made.status).toBe(201);
      const rows = await db
        .selectFrom('work_items')
        .select(['created_by', 'updated_by'])
        .where('project_id', '=', (made.body as ProjectDetail).id)
        .execute();
      expect(rows.length).toBeGreaterThan(0);
      expect(
        new Set(rows.map((row) => `${String(row.created_by)}:${String(row.updated_by)}`)),
      ).toEqual(new Set([`${ada.userId}:${ada.userId}`]));
    });
  });

  test('an item made in a project takes its first plain type and first open status unless told, and its state is its status’s category', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      const project = await aShapedProject(call, w, ada);
      const plain = await make(call, w, ada, { title: 'Plain', projectId: project.id });
      expect(Value.Check(WorkItem, plain)).toBe(true);
      expect(plain).toMatchObject({
        projectId: project.id,
        typeId: typeNamed(project, 'Task'),
        statusId: statusNamed(project, 'To do'),
        parentId: null,
        state: 'open',
        dueOn: null,
      });
      const finished = await make(call, w, ada, {
        title: 'Not needed after all',
        projectId: project.id,
        statusId: statusNamed(project, 'Not needed'),
        typeId: typeNamed(project, 'Stage'),
        dueOn: '2026-12-31',
      });
      expect(finished).toMatchObject({
        statusId: statusNamed(project, 'Not needed'),
        typeId: typeNamed(project, 'Stage'),
        state: 'done',
        dueOn: '2026-12-31',
      });
      // An item in no project has no place in one, and a due day of its own.
      const loose = await make(call, w, ada, { title: 'Loose', dueOn: '2028-02-29' });
      expect(loose).toMatchObject({
        projectId: null,
        typeId: null,
        statusId: null,
        parentId: null,
        state: 'open',
        dueOn: '2028-02-29',
      });
      const row = await db
        .selectFrom('work_items')
        .select([
          'project_id',
          'status_id',
          'state',
          sql<string>`to_char(due_on, 'YYYY-MM-DD')`.as('due'),
        ])
        .where('id', '=', finished.id)
        .executeTakeFirstOrThrow();
      expect(row).toEqual({
        project_id: project.id,
        status_id: statusNamed(project, 'Not needed'),
        state: 'done',
        due: '2026-12-31',
      });
    });
  });

  test('refuses a place that is not this project’s, or that has no project, naming the field and writing nothing', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      const other = await aWorkspace(db, { ada2: 'owner' });
      // ada belongs to both, and their projects are each workspace's own.
      await db
        .insertInto('workspace_members')
        .values({ workspace_id: other.id, user_id: ada.userId, role: 'member' })
        .execute();
      const project = await aShapedProject(call, w, ada, 'Here');
      const second = await aShapedProject(call, w, ada, 'Also here');
      const elsewhere = await aShapedProject(call, other, ada, 'There');
      const stage = await make(call, w, ada, {
        title: 'Stage',
        projectId: project.id,
        typeId: typeNamed(project, 'Stage'),
      });
      const task = await make(call, w, ada, { title: 'Task', projectId: project.id });
      const stageThere = await make(call, w, ada, {
        title: 'Stage there',
        projectId: second.id,
        typeId: typeNamed(second, 'Stage'),
      });
      const before = await db
        .selectFrom('work_items')
        .select('id')
        .where('workspace_id', '=', w.id)
        .execute();
      const bad: readonly [string, Readonly<Record<string, unknown>>][] = [
        ['projectId', { projectId: elsewhere.id }],
        ['projectId', { projectId: crypto.randomUUID() }],
        ['typeId', { typeId: typeNamed(project, 'Task') }],
        ['statusId', { statusId: statusNamed(project, 'Done') }],
        ['parentId', { parentId: stage.id }],
        ['typeId', { projectId: project.id, typeId: typeNamed(second, 'Task') }],
        ['statusId', { projectId: project.id, statusId: statusNamed(second, 'Done') }],
        // A parent in another project, and a container under a container or under a task. (A task holds sub-items: D-366.)
        ['parentId', { projectId: project.id, parentId: stageThere.id }],
        [
          'parentId',
          { projectId: project.id, typeId: typeNamed(project, 'Stage'), parentId: task.id },
        ],
        [
          'parentId',
          { projectId: project.id, typeId: typeNamed(project, 'Stage'), parentId: stage.id },
        ],
      ];
      for (const [field, change] of bad) {
        const body = { title: 'Misplaced', ...change };
        const answer = await call('POST', w.path, ada, body);
        expect({ body, status: answer.status, code: code(answer) }).toEqual({
          body,
          status: 400,
          code: 'VALIDATION_FAILED',
        });
        expect(
          Object.keys(
            (answer.body as { error: { details: { fields: object } } }).error.details.fields,
          ),
        ).toEqual([field]);
      }
      const after = await db
        .selectFrom('work_items')
        .select('id')
        .where('workspace_id', '=', w.id)
        .execute();
      expect(after).toHaveLength(before.length);
      // A plain item under a container of the same project is what a parent is for.
      const child = await make(call, w, ada, {
        title: 'Child',
        projectId: project.id,
        parentId: stage.id,
      });
      expect(child.parentId).toBe(stage.id);
    });
  });

  test('a state in a project is its first status of that category; a status sets the state; both together are refused', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      const project = await aShapedProject(call, w, ada);
      const item = await make(call, w, ada, { title: 'Ship', projectId: project.id });
      const path = `${w.path}/${item.id}`;
      const doing = await call('PATCH', path, ada, {
        status: statusNamed(project, 'In progress'),
      });
      expect(doing.body).toMatchObject({
        statusId: statusNamed(project, 'In progress'),
        state: 'open',
      });
      // The same state again keeps the status it has.
      expect((await call('PATCH', path, ada, { state: 'open' })).body).toMatchObject({
        statusId: statusNamed(project, 'In progress'),
      });
      expect((await call('PATCH', path, ada, { state: 'done' })).body).toMatchObject({
        statusId: statusNamed(project, 'Done'),
        state: 'done',
      });
      expect((await call('PATCH', path, ada, { state: 'open' })).body).toMatchObject({
        statusId: statusNamed(project, 'To do'),
        state: 'open',
      });
      expect(
        (await call('PATCH', path, ada, { status: statusNamed(project, 'Not needed') })).body,
      ).toMatchObject({ state: 'done' });
      const both = await call('PATCH', path, ada, {
        status: statusNamed(project, 'To do'),
        state: 'open',
      });
      expect([both.status, code(both)]).toEqual([400, 'VALIDATION_FAILED']);
      expect(JSON.stringify(both.body)).toContain('status');
      const elsewhere = await aShapedProject(call, w, ada, 'Elsewhere');
      const foreign = await call('PATCH', path, ada, { status: statusNamed(elsewhere, 'To do') });
      expect([foreign.status, code(foreign)]).toEqual([400, 'VALIDATION_FAILED']);
      const loose = await make(call, w, ada, { title: 'Loose' });
      const noProject = await call('PATCH', `${w.path}/${loose.id}`, ada, {
        status: statusNamed(project, 'To do'),
      });
      expect([noProject.status, code(noProject)]).toEqual([400, 'VALIDATION_FAILED']);
      const row = await db
        .selectFrom('work_items')
        .select(['status_id', 'state'])
        .where('id', '=', item.id)
        .executeTakeFirstOrThrow();
      expect(row).toEqual({ status_id: statusNamed(project, 'Not needed'), state: 'done' });
    });
  });

  test('a parent is set and cleared by a change, under the rules of a make', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      const project = await aShapedProject(call, w, ada);
      const stage = await make(call, w, ada, {
        title: 'Stage',
        projectId: project.id,
        typeId: typeNamed(project, 'Stage'),
      });
      const otherStage = await make(call, w, ada, {
        title: 'Other stage',
        projectId: project.id,
        typeId: typeNamed(project, 'Stage'),
      });
      const task = await make(call, w, ada, { title: 'Task', projectId: project.id });
      const sibling = await make(call, w, ada, { title: 'Sibling', projectId: project.id });
      const loose = await make(call, w, ada, { title: 'Loose' });
      const put = await call('PATCH', `${w.path}/${task.id}`, ada, { parentId: stage.id });
      expect(put.body).toMatchObject({ parentId: stage.id });
      // A task holds sub-items now (D-366): under a sibling task it is a sub-item, one level down.
      expect(
        (await call('PATCH', `${w.path}/${sibling.id}`, ada, { parentId: task.id })).body,
      ).toMatchObject({ parentId: task.id, depth: 3 });
      expect(
        (await call('PATCH', `${w.path}/${sibling.id}`, ada, { parentId: null })).body,
      ).toMatchObject({ parentId: null, depth: 1 });
      for (const [id, parentId] of [
        [otherStage.id, stage.id],
        [stage.id, stage.id],
        [loose.id, stage.id],
        [task.id, crypto.randomUUID()],
      ] as const) {
        const answer = await call('PATCH', `${w.path}/${id}`, ada, { parentId });
        expect({ id, parentId, status: answer.status, code: code(answer) }).toEqual({
          id,
          parentId,
          status: 400,
          code: 'VALIDATION_FAILED',
        });
        expect(JSON.stringify(answer.body)).toContain('parentId');
      }
      expect(
        (await call('PATCH', `${w.path}/${task.id}`, ada, { parentId: null })).body,
      ).toMatchObject({
        parentId: null,
      });
    });
  });

  test('an item moves into, between and out of projects by category and position, keeping its id; a container with children stays', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner', bob: 'member' });
      const [ada, bob] = [person(w, 'ada'), person(w, 'bob')];
      const first = await aShapedProject(call, w, ada, 'First');
      const second = await aShapedProject(call, w, ada, 'Second');
      // The issue it was: an item in no project, given to bob, who was told of it.
      const issue = await make(call, w, ada, { title: 'Was an issue', assigneeId: bob.userId });
      await call('PATCH', `${w.path}/${issue.id}`, ada, { state: 'done' });
      const path = `${w.path}/${issue.id}`;
      const moved = await call('PATCH', path, ada, { projectId: first.id });
      expect(moved.status).toBe(200);
      expect(moved.body).toMatchObject({
        id: issue.id,
        projectId: first.id,
        typeId: typeNamed(first, 'Task'),
        statusId: statusNamed(first, 'Done'),
        parentId: null,
        state: 'done',
        assigneeId: bob.userId,
        createdAt: issue.createdAt,
      });
      // Between projects, with a parent in the destination named in the same change.
      const stage = await make(call, w, ada, {
        title: 'Stage',
        projectId: second.id,
        typeId: typeNamed(second, 'Stage'),
      });
      const across = await call('PATCH', path, ada, {
        projectId: second.id,
        parentId: stage.id,
        state: 'open',
      });
      expect(across.body).toMatchObject({
        projectId: second.id,
        typeId: typeNamed(second, 'Task'),
        statusId: statusNamed(second, 'To do'),
        parentId: stage.id,
        state: 'open',
      });
      // The same project again is no move: nothing changes, nothing is recorded.
      const again = await call('PATCH', path, ada, { projectId: second.id });
      expect(again.body).toMatchObject({ projectId: second.id, parentId: stage.id });
      // The container holds it, so the container stays where it is.
      const holding = await call('PATCH', `${w.path}/${stage.id}`, ada, { projectId: first.id });
      expect([holding.status, code(holding)]).toEqual([400, 'VALIDATION_FAILED']);
      expect(JSON.stringify(holding.body)).toContain('projectId');
      const out = await call('PATCH', path, ada, { projectId: null });
      expect(out.body).toMatchObject({
        id: issue.id,
        projectId: null,
        typeId: null,
        statusId: null,
        parentId: null,
        state: 'open',
      });
      // Its notice still names it, and it is found where it now is.
      const inbox = (await call('GET', `/api/workspaces/${w.id}/inbox`, bob)).body as InboxPage;
      // Its assignment, and the change of its status bob follows it for (D-366): each still names it.
      expect(inbox.data.every((entry) => entry.subject.id === issue.id)).toBe(true);
      expect(inbox.data.map((entry) => entry.kind)).toContain('work_item_assigned');
      const none = (await call('GET', `${w.path}?project=none`, bob)).body as WorkItemPage;
      expect(none.data.map((item) => item.id)).toContain(issue.id);
      const trail = await db
        .selectFrom('audit_log')
        .select(['action', 'metadata'])
        .where('workspace_id', '=', w.id)
        .where('target_id', '=', issue.id)
        .where('action', '=', 'work_item.moved')
        .orderBy('id')
        .execute();
      expect(trail.map((row) => row.metadata)).toEqual([
        { fromProject: '', toProject: first.id, fromParent: '', toParent: '' },
        { fromProject: first.id, toProject: second.id, fromParent: '', toParent: stage.id },
        { fromProject: second.id, toProject: '', fromParent: stage.id, toParent: '' },
      ]);
      // A container with no children moves as one, into a project that has a container type.
      const emptied = await call('PATCH', `${w.path}/${stage.id}`, ada, { projectId: first.id });
      expect(emptied.body).toMatchObject({
        projectId: first.id,
        typeId: typeNamed(first, 'Stage'),
      });
    });
  });

  test('the trail records a change of status by its ids and states, and a move, never a word', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      const project = await aShapedProject(call, w, ada);
      const item = await make(call, w, ada, { title: 'Secret', projectId: project.id });
      const path = `${w.path}/${item.id}`;
      await call('PATCH', path, ada, { status: statusNamed(project, 'In progress') });
      await call('PATCH', path, ada, { status: statusNamed(project, 'In progress') });
      await call('PATCH', path, ada, { state: 'done' });
      await call('PATCH', path, ada, { dueOn: '2026-12-01', title: 'Secret again' });
      const trail = await db
        .selectFrom('audit_log')
        .select(['action', 'metadata'])
        .where('target_id', '=', item.id)
        .orderBy('id')
        .execute();
      expect(trail).toEqual([
        { action: 'work_item.created', metadata: {} },
        {
          action: 'work_item.status_changed',
          metadata: {
            from: 'open',
            to: 'open',
            fromStatus: statusNamed(project, 'To do'),
            toStatus: statusNamed(project, 'In progress'),
          },
        },
        {
          action: 'work_item.status_changed',
          metadata: {
            from: 'open',
            to: 'done',
            fromStatus: statusNamed(project, 'In progress'),
            toStatus: statusNamed(project, 'Done'),
          },
        },
      ]);
      expect(JSON.stringify(trail)).not.toMatch(/secret/i);
    });
  });

  test('the list narrows by project, status, assignee, parent and due days, each in pages that go on where the last stopped', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner', bob: 'member' });
      const [ada, bob] = [person(w, 'ada'), person(w, 'bob')];
      const project = await aShapedProject(call, w, ada, 'Listed');
      const other = await aShapedProject(call, w, ada, 'Other');
      const stage = await make(call, w, ada, {
        title: 'stage',
        projectId: project.id,
        typeId: typeNamed(project, 'Stage'),
        dueOn: '2026-12-31',
      });
      const inProject = async (
        title: string,
        extra: Record<string, unknown> = {},
      ): Promise<WorkItem> => await make(call, w, ada, { title, projectId: project.id, ...extra });
      await inProject('p1', { parentId: stage.id, dueOn: '2026-12-01', assigneeId: bob.userId });
      await inProject('p2', { statusId: statusNamed(project, 'In progress'), dueOn: '2026-12-02' });
      await inProject('p3', { parentId: stage.id, assigneeId: bob.userId, dueOn: '2026-11-30' });
      await inProject('p4', {
        statusId: statusNamed(project, 'In progress'),
        assigneeId: bob.userId,
      });
      await make(call, w, ada, {
        title: 'o1',
        projectId: other.id,
        assigneeId: bob.userId,
        dueOn: '2026-12-01',
      });
      await make(call, w, ada, { title: 'n1', assigneeId: bob.userId, dueOn: '2026-12-02' });
      await make(call, w, ada, { title: 'n2', assigneeId: ada.userId });
      const expected: readonly [string, string[]][] = [
        ['project=none', ['n2', 'n1']],
        [`project=${project.id}`, ['p4', 'p3', 'p2', 'p1', 'stage']],
        [`status=${statusNamed(project, 'In progress')}`, ['p4', 'p2']],
        [`project=${project.id}&status=${statusNamed(project, 'To do')}`, ['p3', 'p1', 'stage']],
        ['assignee=me', ['n1', 'o1', 'p4', 'p3', 'p1']],
        [`assignee=${ada.userId}`, ['n2']],
        [`parent=${stage.id}`, ['p3', 'p1']],
        // Both days are included.
        ['due_from=2026-12-01&due_to=2026-12-02', ['n1', 'o1', 'p2', 'p1']],
        ['due_from=2026-12-02', ['n1', 'p2', 'stage']],
        ['due_to=2026-11-30', ['p3']],
        ['due_from=2026-12-03&due_to=2026-12-02', []],
        [`assignee=me&project=${project.id}&due_from=2026-12-01`, ['p1']],
      ];
      for (const [query, titles] of expected) {
        for (const limit of [1, 2, 100]) {
          expect({
            query,
            limit,
            titles: await allPages(call, bob, `${w.path}?${query}`, limit),
          }).toEqual({
            query,
            limit,
            titles,
          });
        }
      }
      // A project of another workspace, or one that is not there, holds nothing here.
      expect(await allPages(call, bob, `${w.path}?project=${crypto.randomUUID()}`, 10)).toEqual([]);
      for (const query of [
        'project=x',
        'status=open',
        'assignee=you',
        'parent=none',
        'due_from=2026-02-30',
        'due_to=2026-12',
      ]) {
        const answer = await call('GET', `${w.path}?${query}`, bob);
        expect({ query, status: answer.status, code: code(answer) }).toEqual({
          query,
          status: 400,
          code: 'VALIDATION_FAILED',
        });
      }
    });
  });

  test('in due order: by due day then by when it was made, the undated last, in pages that cross from dated to undated', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      const project = await aShapedProject(call, w, ada);
      // Made in this order; the due days are not.
      for (const [title, dueOn] of [
        ['undated-1', null],
        ['dec-02-a', '2026-12-02'],
        ['nov-30', '2026-11-30'],
        ['undated-2', null],
        ['dec-02-b', '2026-12-02'],
        ['dec-02-c', '2026-12-02'],
        ['jan-01', '2027-01-01'],
        ['undated-3', null],
      ] as const) {
        await make(call, w, ada, { title, projectId: project.id, assigneeId: ada.userId, dueOn });
      }
      const order = [
        'nov-30',
        'dec-02-a',
        'dec-02-b',
        'dec-02-c',
        'jan-01',
        'undated-1',
        'undated-2',
        'undated-3',
      ];
      // Pages that end inside a run of one day, on the last dated item, on the first undated one, and with all at once.
      for (const limit of [1, 2, 3, 4, 5, 6, 8, 100]) {
        expect({
          limit,
          titles: await allPages(call, ada, `${w.path}?assignee=me&order=due`, limit, 'after'),
        }).toEqual({ limit, titles: order });
      }
      const firstPage = (await call('GET', `${w.path}?order=due&limit=5`, ada))
        .body as WorkItemPage;
      expect(firstPage.nextCursor).toMatch(/^2027-01-01\./);
      const sixth = (await call('GET', `${w.path}?order=due&limit=6`, ada)).body as WorkItemPage;
      expect(sixth.nextCursor).toMatch(/^none\./);
      // Filters keep the order.
      expect(
        await allPages(
          call,
          ada,
          `${w.path}?order=due&due_from=2026-12-02&due_to=2026-12-02`,
          2,
          'after',
        ),
      ).toEqual(['dec-02-a', 'dec-02-b', 'dec-02-c']);
      const id = firstPage.data[0]!.id;
      for (const query of [
        `after=2026-12-02.${id}`,
        `order=due&before=${id}`,
        `order=due&after=2026-02-30.${id}`,
        `order=due&after=${id}`,
      ]) {
        const answer = await call('GET', `${w.path}?${query}`, ada);
        expect({ query, status: answer.status, code: code(answer) }).toEqual({
          query,
          status: 400,
          code: 'VALIDATION_FAILED',
        });
      }
    });
  });

  test('`completed_from` keeps the work done at or after an instant, in either order, in pages that go on where the last stopped', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      const project = await aShapedProject(call, w, ada);
      const doneAt = async (title: string, dueOn: string | null, at: string): Promise<void> => {
        const item = await make(call, w, ada, {
          title,
          projectId: project.id,
          assigneeId: ada.userId,
          dueOn,
        });
        expect((await call('PATCH', `${w.path}/${item.id}`, ada, { state: 'done' })).status).toBe(
          200,
        );
        await db
          .updateTable('work_items')
          .set({ completed_at: new Date(at) })
          .where('id', '=', item.id)
          .execute();
      };
      await doneAt('long-ago', '2026-12-01', '2026-11-20T10:00:00Z');
      await doneAt('at-the-instant', '2026-12-02', '2026-12-05T00:00:00Z');
      await doneAt('a-moment-before', '2026-12-02', '2026-12-04T23:59:59.999Z');
      await doneAt('undated', null, '2026-12-07T09:30:00Z');
      await doneAt('later', '2026-12-03', '2026-12-06T08:00:00Z');
      await make(call, w, ada, { title: 'open', projectId: project.id, assigneeId: ada.userId });
      const reopened = await make(call, w, ada, {
        title: 'reopened',
        projectId: project.id,
        statusId: statusNamed(project, 'Done'),
      });
      expect((await call('PATCH', `${w.path}/${reopened.id}`, ada, { state: 'open' })).status).toBe(
        200,
      );
      const from = '2026-12-05T00:00:00Z';
      const expected: readonly [string, 'before' | 'after', string[]][] = [
        // Newest first: the order the items were made in, reversed.
        [`completed_from=${from}`, 'before', ['later', 'undated', 'at-the-instant']],
        // The same instant written with another offset (`+` encoded, as a query string must).
        [
          `completed_from=${encodeURIComponent('2026-12-05T03:00:00+03:00')}`,
          'before',
          ['later', 'undated', 'at-the-instant'],
        ],
        ['completed_from=2026-12-05T00:00:00.001Z', 'before', ['later', 'undated']],
        // Done lately as My work asks it: only done work, by due day, the undated last.
        [
          `state=done&assignee=me&order=due&completed_from=${from}`,
          'after',
          ['at-the-instant', 'later', 'undated'],
        ],
        [`order=due&due_to=2026-12-02&completed_from=${from}`, 'after', ['at-the-instant']],
        // Only done work has a moment it was done: open work, and blocked work (open), never match.
        [`state=open&completed_from=${from}`, 'before', []],
        [`blocked=true&completed_from=${from}`, 'before', []],
        ['completed_from=2027-01-01T00:00:00Z', 'before', []],
      ];
      for (const [query, follow, titles] of expected) {
        for (const limit of [1, 2, 100]) {
          expect({
            query,
            limit,
            titles: await allPages(call, ada, `${w.path}?${query}`, limit, follow),
          }).toEqual({ query, limit, titles });
        }
      }
      // A cursor goes on where its page stopped while work is finished and reopened between pages: the order is by due day
      // and id, never by when an item was done, so nothing is listed twice or passed over that was there all along.
      const lately = `${w.path}?state=done&order=due&completed_from=${from}&limit=1`;
      const first = (await call('GET', lately, ada)).body as WorkItemPage;
      expect(first.data.map((item) => item.title)).toEqual(['at-the-instant']);
      const undatedItem = (
        (await call('GET', `${w.path}?completed_from=2026-12-07T00:00:00Z`, ada))
          .body as WorkItemPage
      ).data[0];
      expect(undatedItem?.title).toBe('undated');
      expect(
        (await call('PATCH', `${w.path}/${undatedItem?.id ?? ''}`, ada, { state: 'open' })).status,
      ).toBe(200);
      await doneAt('just-done', '2026-12-04', '2026-12-08T00:00:00Z');
      const rest: string[] = [];
      let cursor = first.nextCursor;
      while (cursor !== null) {
        const page = (await call('GET', `${lately}&after=${cursor}`, ada)).body as WorkItemPage;
        rest.push(...page.data.map((item) => item.title));
        cursor = page.nextCursor;
      }
      expect(rest).toEqual(['later', 'just-done']);
      for (const value of [
        '2026-02-30T00:00:00Z',
        '2026-12-05T24:00:00Z',
        '2026-12-05T00:61:00Z',
        '2026-12-05T00:00:61Z',
        '2026-12-05T03:00:00%2B03:60',
        '2026-12-05T03:00:00%2B15:00',
        '2026-12-05T03:00:00%2B14:59',
        '2026-12-05T03:00:00-14:01',
        '2026-12-05T00:00:00+25:00',
        '0000-01-01T00:00:00Z',
        '2026-12-05',
        // A `+` left raw in a query string is a space.
        '2026-12-05T03:00:00+03:00',
      ]) {
        const answer = await call('GET', `${w.path}?completed_from=${value}`, ada);
        expect({ value, status: answer.status, code: code(answer) }).toEqual({
          value,
          status: 400,
          code: 'VALIDATION_FAILED',
        });
      }
    });
  });

  // This transaction inserts the full 5,000-row fixture before exercising the HTTP boundary.
  test('a project holds at most its limit of items: the next one made or moved in is refused, and another project has room', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      const full = await aShapedProject(call, w, ada, 'Full');
      const roomy = await aShapedProject(call, w, ada, 'Roomy');
      await sql`
        insert into work_items (id, workspace_id, title, created_by, project_id, type_id, status_id, number, rank)
        select ('0199155d-' || lpad(to_hex(n / 65536), 4, '0') || '-7b7f-8c11-' || lpad(to_hex(n % 65536), 12, '0'))::uuid,
               ${w.id}, 'filler', ${ada.userId}, ${full.id}, ${typeNamed(full, 'Task')}, ${statusNamed(full, 'To do')}, n,
               lpad(to_hex(n), 4, '0') || 'V'
        from generate_series(1, ${WORK_ITEMS_PER_PROJECT_MAX}) as n`.execute(db);
      // The project has numbered them, as it does what it makes: the next it makes takes the next number, never a filler's.
      await db
        .updateTable('projects')
        .set({ last_item_number: WORK_ITEMS_PER_PROJECT_MAX })
        .where('id', '=', full.id)
        .execute();
      // Planned on statistics that never saw the filler, every read of the project scans it once a row (#1710).
      await analyzed(db, ['work_items']);
      const refused = await call('POST', w.path, ada, {
        title: 'one too many',
        projectId: full.id,
      });
      expect({ status: refused.status, code: code(refused) }).toEqual({
        status: 409,
        code: 'PROJECT_ITEMS_LIMIT',
      });
      const loose = await make(call, w, ada, { title: 'Loose' });
      const moved = await call('PATCH', `${w.path}/${loose.id}`, ada, { projectId: full.id });
      expect({ status: moved.status, code: code(moved) }).toEqual({
        status: 409,
        code: 'PROJECT_ITEMS_LIMIT',
      });
      expect(
        (await call('PATCH', `${w.path}/${loose.id}`, ada, { projectId: roomy.id })).status,
      ).toBe(200);
      // One out makes room for one in: the last numbered, named, not whichever row the plan reads first.
      const filler = await db
        .selectFrom('work_items')
        .select('id')
        .where('project_id', '=', full.id)
        .orderBy('number', 'desc')
        .limit(1)
        .executeTakeFirstOrThrow();
      expect((await call('PATCH', `${w.path}/${filler.id}`, ada, { projectId: null })).status).toBe(
        200,
      );
      expect(
        (await call('POST', w.path, ada, { title: 'room again', projectId: full.id })).status,
      ).toBe(201);
    });
  }, 60_000);

  test('an archived project’s items leave every list that does not name it, as they leave My work’s count; it takes no new item and none moved in, and what it holds stays as it is (D-371)', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      const archived = await aShapedProject(call, w, ada, 'Rafta');
      const kept = await aShapedProject(call, w, ada, 'Sürüyor');
      const mine = { assigneeId: ada.userId };
      const shelved = [
        await make(call, w, ada, { title: 'Shelved 1', projectId: archived.id, ...mine }),
        await make(call, w, ada, { title: 'Shelved 2', projectId: archived.id, ...mine }),
      ];
      await make(call, w, ada, { title: 'Kept', projectId: kept.id, ...mine });
      const loose = await make(call, w, ada, { title: 'Loose 1', ...mine });
      await make(call, w, ada, { title: 'Loose 2', ...mine });
      const projectPath = `/api/workspaces/${w.id}/projects/${archived.id}`;
      const today = NOW.toISOString().slice(0, 10);
      const myOpenCount = async (): Promise<unknown> =>
        (
          (await call('GET', `/api/workspaces/${w.id}/project-overview?today=${today}`, ada))
            .body as { myOpenCount: number }
        ).myOpenCount;
      const myWork = `${w.path}?assignee=me&state=open&order=due`;
      expect((await allPages(call, ada, myWork, 2, 'after')).length).toBe(5);
      expect(await myOpenCount()).toBe(5);
      expect((await call('PATCH', projectPath, ada, { archived: true })).status).toBe(200);
      // Pages stay full: the archived items are left out by the query, not after it.
      const first = await call('GET', `${myWork}&limit=2`, ada);
      expect((first.body as WorkItemPage).data.length).toBe(2);
      expect((first.body as WorkItemPage).nextCursor).not.toBeNull();
      const listed = await allPages(call, ada, myWork, 2, 'after');
      expect(listed.toSorted()).toEqual(['Kept', 'Loose 1', 'Loose 2']);
      expect(await myOpenCount()).toBe(listed.length);
      expect((await allPages(call, ada, w.path, 2)).toSorted()).toEqual([
        'Kept',
        'Loose 1',
        'Loose 2',
      ]);
      // Asked for by name, the archived project still shows what it holds.
      expect((await allPages(call, ada, `${w.path}?project=${archived.id}`, 1)).toSorted()).toEqual(
        ['Shelved 1', 'Shelved 2'],
      );
      const refusals: [string, string, Readonly<Record<string, unknown>>][] = [
        ['POST', w.path, { title: 'New', projectId: archived.id }],
        // Refused as archived before the body is read: a body that would fail its own checks is not answered 400.
        ['POST', w.path, { title: '', projectId: archived.id }],
        ['PATCH', `${w.path}/${loose.id}`, { projectId: archived.id }],
      ];
      for (const [method, path, body] of refusals) {
        const answer = await call(method, path, ada, body);
        expect({ method, status: answer.status, body: answer.body }).toEqual({
          method,
          status: 409,
          body: {
            error: {
              code: 'PROJECT_ARCHIVED',
              message: expect.stringContaining('archived') as string,
            },
          },
        });
      }
      const held = await db
        .selectFrom('work_items')
        .select('id')
        .where('project_id', '=', archived.id)
        .execute();
      expect(held.map((row) => row.id).toSorted()).toEqual(
        shelved.map((item) => item.id).toSorted(),
      );
      // What it holds is not worded, finished or moved out until the project is restored.
      const [one] = shelved;
      if (one === undefined) throw new Error('no item');
      for (const change of [{ title: 'Reworded' }, { state: 'done' }, { projectId: null }]) {
        const answer = await call('PATCH', `${w.path}/${one.id}`, ada, change);
        expect([answer.status, code(answer)]).toEqual([409, 'PROJECT_ARCHIVED']);
      }
      expect((await call('PATCH', projectPath, ada, { archived: false })).status).toBe(200);
      expect((await allPages(call, ada, myWork, 2, 'after')).length).toBe(5);
      expect(await myOpenCount()).toBe(5);
      expect(
        (await call('PATCH', `${w.path}/${loose.id}`, ada, { projectId: archived.id })).status,
      ).toBe(200);
    });
  });

  test('an item of an archived project is given to nobody, taken from nobody and moved out by nobody, so nobody is told of an item out of sight (D-371)', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner', bob: 'member' });
      const [ada, bob] = [person(w, 'ada'), person(w, 'bob')];
      const shelf = await aShapedProject(call, w, ada, 'Rafta');
      const item = await make(call, w, ada, { title: 'Shelved', projectId: shelf.id });
      const held = await make(call, w, ada, {
        title: 'Held',
        projectId: shelf.id,
        assigneeId: ada.userId,
      });
      const projectPath = `/api/workspaces/${w.id}/projects/${shelf.id}`;
      expect((await call('PATCH', projectPath, ada, { archived: true })).status).toBe(200);
      const changes: [WorkItem, Readonly<Record<string, unknown>>][] = [
        [item, { assigneeId: bob.userId }],
        [held, { assigneeId: bob.userId }],
        [held, { assigneeId: null }],
        [item, { projectId: null, assigneeId: bob.userId }],
      ];
      for (const [target, change] of changes) {
        const answer = await call('PATCH', `${w.path}/${target.id}`, ada, change);
        expect({ change, status: answer.status, code: code(answer) }).toEqual({
          change,
          status: 409,
          code: 'PROJECT_ARCHIVED',
        });
      }
      expect(
        (await call('GET', `/api/workspaces/${w.id}/inbox`, bob)).body as InboxPage,
      ).toMatchObject({ data: [] });
      // Restored, it is given, and moved out, as any item.
      expect((await call('PATCH', projectPath, ada, { archived: false })).status).toBe(200);
      const moved = await call('PATCH', `${w.path}/${item.id}`, ada, {
        projectId: null,
        assigneeId: bob.userId,
      });
      expect({ status: moved.status, assigneeId: (moved.body as WorkItem).assigneeId }).toEqual({
        status: 200,
        assigneeId: bob.userId,
      });
    });
  });

  test('a due day is the day it was given, written and read back whatever the process’s zone, and set and cleared by a change', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      const item = await make(call, w, ada, { title: 'Dated', dueOn: '2026-12-31' });
      expect(item.dueOn).toBe('2026-12-31');
      const path = `${w.path}/${item.id}`;
      expect((await call('PATCH', path, ada, { dueOn: '2027-01-01' })).body).toMatchObject({
        dueOn: '2027-01-01',
      });
      const listed = (await call('GET', `${w.path}?due_from=2027-01-01&due_to=2027-01-01`, ada))
        .body as WorkItemPage;
      expect(listed.data.map((one) => one.dueOn)).toEqual(['2027-01-01']);
      expect(
        ((await call('GET', `${w.path}?due_to=2026-12-31`, ada)).body as WorkItemPage).data,
      ).toEqual([]);
      const row = await db
        .selectFrom('work_items')
        .select(sql<string>`to_char(due_on, 'YYYY-MM-DD')`.as('due'))
        .where('id', '=', item.id)
        .executeTakeFirstOrThrow();
      expect(row.due).toBe('2027-01-01');
      expect((await call('PATCH', path, ada, { dueOn: null })).body).toMatchObject({ dueOn: null });
    });
  });

  test('a priority is none unless given, set and changed by any member, on the trail from what to what; the same again changes nothing; the list narrows by it (design §6.26)', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner', bob: 'member' });
      const [ada, bob] = [person(w, 'ada'), person(w, 'bob')];
      const project = await aShapedProject(call, w, ada);
      const plain = await make(call, w, ada, { title: 'Sıradan', projectId: project.id });
      expect(plain.priority).toBe('none');
      const urgent = await make(call, w, ada, {
        title: 'Acil',
        projectId: project.id,
        priority: 'urgent',
      });
      expect(urgent.priority).toBe('urgent');
      const loose = await make(call, w, ada, { title: 'Serbest', priority: 'low' });
      expect(loose.priority).toBe('low');
      const path = `${w.path}/${plain.id}`;
      const raised = await call('PATCH', path, bob, { priority: 'high' });
      expect(raised.body).toMatchObject({ priority: 'high', updatedBy: bob.userId });
      const changed = raised.body as WorkItem;
      // The same priority again is no change: its time and author of change stay, and the trail has nothing more.
      const again = await call('PATCH', path, ada, { priority: 'high' });
      expect(again.body).toMatchObject({ updatedAt: changed.updatedAt, updatedBy: bob.userId });
      expect((await call('PATCH', path, ada, { priority: 'critical' })).status).toBe(400);
      const trail = await db
        .selectFrom('audit_log')
        .select(['action', 'actor_user_id', 'target_id', 'metadata'])
        .where('workspace_id', '=', w.id)
        .where('action', '=', 'work_item.priority_changed')
        .execute();
      expect(trail).toEqual([
        {
          action: 'work_item.priority_changed',
          actor_user_id: bob.userId,
          target_id: plain.id,
          metadata: { from: 'none', to: 'high' },
        },
      ]);
      const narrowed = await call('GET', `${w.path}?priority=urgent`, ada);
      expect((narrowed.body as WorkItemPage).data.map((item) => item.id)).toEqual([urgent.id]);
      const snapshot = await call(
        'GET',
        `/api/workspaces/${w.id}/projects/${project.id}/items`,
        ada,
      );
      expect(
        (snapshot.body as ProjectSnapshot).items.map((item) => [item.id, item.priority]).toSorted(),
      ).toEqual(
        [
          [plain.id, 'high'],
          [urgent.id, 'urgent'],
        ].toSorted(),
      );
    });
  });

  test('an item is numbered in its project, counting up and never giving a number twice; moved in it takes the next, moved out none (design §6.26)', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      const first = await aShapedProject(call, w, ada, 'İzmir şube');
      const second = await aShapedProject(call, w, ada, 'Ankara şube');
      const one = await make(call, w, ada, { title: 'Bir', projectId: first.id });
      const two = await make(call, w, ada, { title: 'İki', projectId: first.id });
      expect([one.number, two.number]).toEqual([1, 2]);
      const loose = await make(call, w, ada, { title: 'Serbest' });
      expect(loose.number).toBeNull();
      // A deleted item's number is not given again.
      expect((await call('DELETE', `${w.path}/${two.id}`, ada)).status).toBe(200);
      const three = await make(call, w, ada, { title: 'Üç', projectId: first.id });
      expect(three.number).toBe(3);
      // Moved in, the destination's next; moved within it, its own; moved out, none; back in, the next again.
      const moved = await call('PATCH', `${w.path}/${loose.id}`, ada, { projectId: first.id });
      expect(moved.body).toMatchObject({ projectId: first.id, number: 4 });
      const across = await call('PATCH', `${w.path}/${one.id}`, ada, { projectId: second.id });
      expect(across.body).toMatchObject({ projectId: second.id, number: 1 });
      const stays = await call('PATCH', `${w.path}/${one.id}`, ada, {
        projectId: second.id,
        title: 'Bir, yeniden',
      });
      expect(stays.body).toMatchObject({ number: 1 });
      const out = await call('PATCH', `${w.path}/${three.id}`, ada, { projectId: null });
      expect(out.body).toMatchObject({ projectId: null, number: null });
      const back = await call('PATCH', `${w.path}/${three.id}`, ada, { projectId: first.id });
      expect(back.body).toMatchObject({ number: 5 });
      // A refused make gives no number back to the count: the next made is the one after the last given.
      const refused = await call('POST', w.path, ada, {
        title: 'Yanlış',
        projectId: first.id,
        statusId: crypto.randomUUID(),
      });
      expect(refused.status).toBe(400);
      expect((await make(call, w, ada, { title: 'Altı', projectId: first.id })).number).toBe(6);
      const counters = await db
        .selectFrom('projects')
        .select(['id', 'last_item_number'])
        .where('id', 'in', [first.id, second.id])
        .execute();
      expect(new Map(counters.map((row) => [row.id, row.last_item_number]))).toEqual(
        new Map([
          [first.id, 6],
          [second.id, 1],
        ]),
      );
    });
  });

  test('an item is found by its key, its project’s key and its number, archived or not; a key that names none finds nothing (design §6.26)', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const other = await aWorkspace(db, { bob: 'owner' });
      const [ada, bob] = [person(w, 'ada'), person(other, 'bob')];
      const projects = `/api/workspaces/${w.id}/projects`;
      const project = (
        await call('POST', projects, ada, { templateId: 'simple-list', name: 'Şube', key: 'IZM' })
      ).body as ProjectDetail;
      await make(call, w, ada, { title: 'Bir', projectId: project.id });
      const second = await make(call, w, ada, { title: 'İki', projectId: project.id });
      const found = await call('GET', `${w.path}?key=IZM-2`, ada);
      expect(found.status).toBe(200);
      expect((found.body as WorkItemPage).data.map((item) => item.id)).toEqual([second.id]);
      // Typed in lower case it is refused by the contract, as the key it names is in capitals.
      expect((await call('GET', `${w.path}?key=izm-2`, ada)).status).toBe(400);
      expect((await call('GET', `${w.path}?key=IZM-02`, ada)).status).toBe(400);
      expect(((await call('GET', `${w.path}?key=IZM-9`, ada)).body as WorkItemPage).data).toEqual(
        [],
      );
      // Archived, the project's items are still named by their keys.
      await call('PATCH', `${projects}/${project.id}`, ada, { archived: true });
      expect(
        ((await call('GET', `${w.path}?key=IZM-2`, ada)).body as WorkItemPage).data.map(
          (item) => item.id,
        ),
      ).toEqual([second.id]);
      // Another workspace's IZM is its own. It holds an IZM-2 too: with no row of that number to test, the planner may never
      // ask which project the key names, and a lookup across workspaces would go unseen.
      const elsewhere = (
        await call('POST', `/api/workspaces/${other.id}/projects`, bob, {
          templateId: 'simple-list',
          name: 'Başka',
          key: 'IZM',
        })
      ).body as ProjectDetail;
      await make(call, other, bob, { title: 'Bir', projectId: elsewhere.id });
      const theirs = await make(call, other, bob, { title: 'İki', projectId: elsewhere.id });
      const foundThere = await call('GET', `${other.path}?key=IZM-2`, bob);
      expect(foundThere.status).toBe(200);
      expect((foundThere.body as WorkItemPage).data.map((item) => item.id)).toEqual([theirs.id]);
    });
  });

  describe('gates (design §6.6, §6.7)', () => {
    const stateOf = async (db: Executor, itemId: string): Promise<string | undefined> =>
      (
        await db
          .selectFrom('work_items')
          .select('state')
          .where('id', '=', itemId)
          .executeTakeFirst()
      )?.state;

    test('a stage with an open item does not close, says how many are open, and closes once the item is not needed', async () => {
      await withRollback(async (db) => {
        const call = caller(db);
        const w = await aWorkspace(db, { ada: 'owner' });
        const ada = person(w, 'ada');
        const project = await aShapedProject(call, w, ada);
        const stage = await make(call, w, ada, {
          title: 'Aşama 1',
          projectId: project.id,
          typeId: typeNamed(project, 'Stage'),
        });
        const open = await make(call, w, ada, {
          title: 'Açık iş',
          projectId: project.id,
          parentId: stage.id,
        });
        await make(call, w, ada, {
          title: 'Bitmiş iş',
          projectId: project.id,
          parentId: stage.id,
          statusId: statusNamed(project, 'Done'),
        });
        const stagePath = `${w.path}/${stage.id}`;
        for (const change of [{ state: 'done' }, { status: statusNamed(project, 'Not needed') }]) {
          const refused = await call('PATCH', stagePath, ada, change);
          expect({ change, status: refused.status, body: refused.body }).toEqual({
            change,
            status: 409,
            body: {
              error: {
                code: 'STAGE_HAS_OPEN_ITEMS',
                message: expect.any(String) as string,
                details: { open: 1, container: true, notNeeded: true },
              },
            },
          });
        }
        expect(await stateOf(db, stage.id)).toBe('open');
        // Within the open statuses a stage only moves along; nothing is passed.
        const along = await call('PATCH', stagePath, ada, {
          status: statusNamed(project, 'In progress'),
        });
        expect(along.status).toBe(200);
        const dropped = await call('PATCH', `${w.path}/${open.id}`, ada, {
          status: statusNamed(project, 'Not needed'),
        });
        expect(dropped.body).toMatchObject({ state: 'done' });
        const closed = await call('PATCH', stagePath, ada, { state: 'done' });
        expect([closed.status, closed.body]).toEqual([
          200,
          expect.objectContaining({ state: 'done' }),
        ]);
      });
    });

    test('a refused close says whether the project can mark items not needed, so its words never advise a status it lacks', async () => {
      await withRollback(async (db) => {
        const call = caller(db);
        const w = await aWorkspace(db, { ada: 'owner' });
        const ada = person(w, 'ada');
        const project = await aShapedProject(call, w, ada);
        const projects = `/api/workspaces/${w.id}/projects`;
        // Its one done status left: nothing in it is "not needed".
        const kept = project.statuses.filter((status) => status.name !== 'Not needed');
        expect(
          (
            await call('PUT', `${projects}/${project.id}/statuses`, ada, {
              statuses: kept.map(({ id, name, category }) => ({ id, name, category })),
            })
          ).status,
        ).toBe(200);
        const stage = await make(call, w, ada, {
          title: 'Aşama',
          projectId: project.id,
          typeId: typeNamed(project, 'Stage'),
        });
        await make(call, w, ada, { title: 'Açık', projectId: project.id, parentId: stage.id });
        const refused = await call('PATCH', `${w.path}/${stage.id}`, ada, { state: 'done' });
        expect([refused.status, refused.body]).toEqual([
          409,
          {
            error: {
              code: 'STAGE_HAS_OPEN_ITEMS',
              message: 'Some of its items are still open: finish them first.',
              details: { open: 1, container: true, notNeeded: false },
            },
          },
        ]);
      });
    });

    test('a done stage takes no new item and reopens none of its own, until it is reopened; what passes no gate still changes', async () => {
      await withRollback(async (db) => {
        const call = caller(db);
        const w = await aWorkspace(db, { ada: 'owner' });
        const ada = person(w, 'ada');
        const project = await aShapedProject(call, w, ada);
        const stage = await make(call, w, ada, {
          title: 'Stage',
          projectId: project.id,
          typeId: typeNamed(project, 'Stage'),
        });
        const child = await make(call, w, ada, {
          title: 'Child',
          projectId: project.id,
          parentId: stage.id,
          statusId: statusNamed(project, 'Done'),
        });
        const loose = await make(call, w, ada, { title: 'Loose', projectId: project.id });
        const stagePath = `${w.path}/${stage.id}`;
        const childPath = `${w.path}/${child.id}`;
        expect((await call('PATCH', stagePath, ada, { state: 'done' })).status).toBe(200);
        const refusals: [string, string, string, Readonly<Record<string, unknown>>][] = [
          [
            'POST',
            w.path,
            'a new open item',
            { title: 'New', projectId: project.id, parentId: stage.id },
          ],
          [
            'POST',
            w.path,
            'a new done item',
            {
              title: 'New',
              projectId: project.id,
              parentId: stage.id,
              statusId: statusNamed(project, 'Done'),
            },
          ],
          ['PATCH', childPath, 'its child reopened by state', { state: 'open' }],
          [
            'PATCH',
            childPath,
            'its child reopened by status',
            { status: statusNamed(project, 'In progress') },
          ],
          ['PATCH', `${w.path}/${loose.id}`, 'an item put in it', { parentId: stage.id }],
        ];
        for (const [method, path, what, body] of refusals) {
          const answer = await call(method, path, ada, body);
          expect({ what, status: answer.status, code: code(answer) }).toEqual({
            what,
            status: 409,
            code: 'CONTAINER_DONE',
          });
        }
        expect(await stateOf(db, child.id)).toBe('done');
        const under = await db
          .selectFrom('work_items')
          .select('id')
          .where('parent_id', '=', stage.id)
          .execute();
        expect(under.map((row) => row.id)).toEqual([child.id]);
        // A done child may be reworded and moved between done statuses; that opens nothing.
        expect(
          (await call('PATCH', childPath, ada, { title: 'Yeniden adlandırıldı' })).status,
        ).toBe(200);
        expect(
          (await call('PATCH', childPath, ada, { status: statusNamed(project, 'Not needed') }))
            .status,
        ).toBe(200);
        expect((await call('PATCH', stagePath, ada, { state: 'open' })).status).toBe(200);
        expect((await call('PATCH', childPath, ada, { state: 'open' })).body).toMatchObject({
          state: 'open',
          parentId: stage.id,
        });
        expect(
          (await call('PATCH', `${w.path}/${loose.id}`, ada, { parentId: stage.id })).status,
        ).toBe(200);
      });
    });

    test('the lead closes and reopens a stage, an admin or the owner too; another member is refused both ways, and with no lead only an admin or the owner may', async () => {
      await withRollback(async (db) => {
        const call = caller(db);
        const w = await aWorkspace(db, {
          ada: 'owner',
          lea: 'member',
          bob: 'member',
          dee: 'admin',
        });
        const [ada, lea, bob, dee] = [
          person(w, 'ada'),
          person(w, 'lea'),
          person(w, 'bob'),
          person(w, 'dee'),
        ];
        const project = await aShapedProject(call, w, ada);
        const projectPath = `/api/workspaces/${w.id}/projects/${project.id}`;
        expect((await call('PATCH', projectPath, ada, { leadId: lea.userId })).status).toBe(200);
        // Made by the lead: a stage is the lead's, an admin's or the owner's to make (decision 4).
        const stage = await make(call, w, lea, {
          title: 'Stage',
          projectId: project.id,
          typeId: typeNamed(project, 'Stage'),
        });
        const path = `${w.path}/${stage.id}`;
        const asks = async (
          who: SignedInUser,
          state: 'open' | 'done',
        ): Promise<readonly [number, unknown]> => {
          const answer = await call('PATCH', path, who, { state });
          return [answer.status, code(answer)];
        };
        expect(await asks(bob, 'done')).toEqual([403, 'FORBIDDEN']);
        expect(await stateOf(db, stage.id)).toBe('open');
        expect(await asks(lea, 'done')).toEqual([200, undefined]);
        expect(await asks(bob, 'open')).toEqual([403, 'FORBIDDEN']);
        expect(await stateOf(db, stage.id)).toBe('done');
        expect(await asks(lea, 'open')).toEqual([200, undefined]);
        expect(await asks(dee, 'done')).toEqual([200, undefined]);
        expect(await asks(ada, 'open')).toEqual([200, undefined]);
        // Each close and reopen is on the trail, by whom; a refused one is not.
        const trail = await db
          .selectFrom('audit_log')
          .select(['action', 'actor_user_id', 'metadata'])
          .where('target_id', '=', stage.id)
          .where('action', '=', 'work_item.status_changed')
          .orderBy('id')
          .execute();
        expect(
          trail.map((row) => [
            row.actor_user_id,
            (row.metadata as { from: string }).from,
            (row.metadata as { to: string }).to,
          ]),
        ).toEqual([
          [lea.userId, 'open', 'done'],
          [lea.userId, 'done', 'open'],
          [dee.userId, 'open', 'done'],
          [ada.userId, 'done', 'open'],
        ]);
        // What passes no gate is any member's: the stage's words, and its place among the open statuses.
        expect(
          (
            await call('PATCH', path, bob, {
              title: 'Renamed',
              status: statusNamed(project, 'In progress'),
            })
          ).status,
        ).toBe(200);
        expect((await call('PATCH', projectPath, ada, { leadId: null })).status).toBe(200);
        expect(await asks(lea, 'done')).toEqual([403, 'FORBIDDEN']);
        expect(await asks(bob, 'done')).toEqual([403, 'FORBIDDEN']);
        expect(await asks(dee, 'done')).toEqual([200, undefined]);
        expect(await asks(lea, 'open')).toEqual([403, 'FORBIDDEN']);
        expect(await asks(ada, 'open')).toEqual([200, undefined]);
        // An item that is no container is anybody's to finish.
        const task = await make(call, w, ada, { title: 'Task', projectId: project.id });
        expect((await call('PATCH', `${w.path}/${task.id}`, bob, { state: 'done' })).status).toBe(
          200,
        );
      });
    });

    test('a stage moves between projects only for whoever passes gates in both: a member who leads another project cannot carry a stage there, close it and bring it back', async () => {
      await withRollback(async (db) => {
        const call = caller(db);
        const w = await aWorkspace(db, { ada: 'owner', bob: 'member', dee: 'admin' });
        const [ada, bob, dee] = [person(w, 'ada'), person(w, 'bob'), person(w, 'dee')];
        const a = await aShapedProject(call, w, ada, 'A', ada.userId);
        // Any member may make a project and lead it: that is the door the exploit came in by.
        const b = await aShapedProject(call, w, bob, 'B', bob.userId);
        const stage = await make(call, w, ada, {
          title: 'A’s stage',
          projectId: a.id,
          typeId: typeNamed(a, 'Stage'),
        });
        const child = await make(call, w, ada, {
          title: 'Open work',
          projectId: a.id,
          parentId: stage.id,
        });
        const stagePath = `${w.path}/${stage.id}`;
        const placeOf = async (): Promise<unknown> =>
          await db
            .selectFrom('work_items')
            .select(['project_id', 'state'])
            .where('id', '=', stage.id)
            .executeTakeFirstOrThrow();
        expect(await call('PATCH', stagePath, bob, { state: 'done' })).toMatchObject({
          status: 403,
        });
        // Taking the open item out is anybody's; it leaves the stage free to move.
        expect((await call('PATCH', `${w.path}/${child.id}`, bob, { parentId: null })).status).toBe(
          200,
        );
        for (const change of [
          { projectId: b.id, state: 'done' },
          { projectId: b.id },
          { projectId: null },
        ]) {
          const refused = await call('PATCH', stagePath, bob, change);
          expect({ change, status: refused.status, code: code(refused) }).toEqual({
            change,
            status: 403,
            code: 'FORBIDDEN',
          });
        }
        expect(await placeOf()).toEqual({ project_id: a.id, state: 'open' });
        // The way back is shut too: a stage bob closed as B's lead does not enter A for him.
        const own = await make(call, w, bob, {
          title: 'B’s stage',
          projectId: b.id,
          typeId: typeNamed(b, 'Stage'),
        });
        expect((await call('PATCH', `${w.path}/${own.id}`, bob, { state: 'done' })).status).toBe(
          200,
        );
        const back = await call('PATCH', `${w.path}/${own.id}`, bob, { projectId: a.id });
        expect([back.status, code(back)]).toEqual([403, 'FORBIDDEN']);
        // Reopening is symmetrical: a stage A's lead closed does not reopen through B.
        expect((await call('PATCH', stagePath, ada, { state: 'done' })).status).toBe(200);
        for (const change of [{ projectId: b.id, state: 'open' }, { projectId: b.id }]) {
          const refused = await call('PATCH', stagePath, bob, change);
          expect({ change, status: refused.status }).toEqual({ change, status: 403 });
        }
        expect(await placeOf()).toEqual({ project_id: a.id, state: 'done' });
        const moves = await db
          .selectFrom('audit_log')
          .select('target_id')
          .where('workspace_id', '=', w.id)
          .where('action', '=', 'work_item.moved')
          .where('actor_user_id', '=', bob.userId)
          .execute();
        expect(moves.map((row) => row.target_id)).toEqual([child.id]);
        // Whoever passes gates in both projects moves it: an admin, the owner, and a member who leads both.
        expect((await call('PATCH', stagePath, dee, { projectId: b.id })).status).toBe(200);
        expect((await call('PATCH', stagePath, ada, { projectId: a.id })).status).toBe(200);
        expect(
          (
            await call('PATCH', `/api/workspaces/${w.id}/projects/${a.id}`, ada, {
              leadId: bob.userId,
            })
          ).status,
        ).toBe(200);
        const carried = await call('PATCH', stagePath, bob, { projectId: b.id, state: 'open' });
        expect([carried.status, carried.body]).toEqual([
          200,
          expect.objectContaining({ projectId: b.id, state: 'open' }),
        ]);
        // An item that is no container is anybody's to move.
        expect(
          (await call('PATCH', `${w.path}/${child.id}`, bob, { projectId: b.id })).status,
        ).toBe(200);
      });
    });

    test('a stage made done is a gate passed: only the project’s lead, an admin or the owner makes one, an open one too; a done task is anybody’s', async () => {
      await withRollback(async (db) => {
        const call = caller(db);
        const w = await aWorkspace(db, {
          ada: 'owner',
          lea: 'member',
          bob: 'member',
          dee: 'admin',
        });
        const [ada, lea, bob, dee] = [
          person(w, 'ada'),
          person(w, 'lea'),
          person(w, 'bob'),
          person(w, 'dee'),
        ];
        const project = await aShapedProject(call, w, ada, 'P', lea.userId);
        const doneStage = (statusName: string): Readonly<Record<string, unknown>> => ({
          title: 'Born closed',
          projectId: project.id,
          typeId: typeNamed(project, 'Stage'),
          statusId: statusNamed(project, statusName),
        });
        for (const statusName of ['Done', 'Not needed']) {
          const refused = await call('POST', w.path, bob, doneStage(statusName));
          expect({ statusName, status: refused.status, code: code(refused) }).toEqual({
            statusName,
            status: 403,
            code: 'FORBIDDEN',
          });
        }
        const written = await db
          .selectFrom('work_items')
          .select('id')
          .where('project_id', '=', project.id)
          .execute();
        expect(written).toEqual([]);
        for (const who of [lea, dee, ada]) {
          expect((await call('POST', w.path, who, doneStage('Done'))).status).toBe(201);
        }
        // An open stage is the lead's too (decision 4): another member is refused it.
        const openStage = {
          title: 'Open stage',
          projectId: project.id,
          typeId: typeNamed(project, 'Stage'),
        };
        expect((await call('POST', w.path, bob, openStage)).status).toBe(403);
        expect((await call('POST', w.path, lea, openStage)).status).toBe(201);
        expect(
          (
            await call('POST', w.path, bob, {
              title: 'Done task',
              projectId: project.id,
              statusId: statusNamed(project, 'Done'),
            })
          ).status,
        ).toBe(201);
      });
    });

    test('three levels: a stage, its task, the task’s sub-task; a fourth is refused with the height, and a container sits only at the top', async () => {
      await withRollback(async (db) => {
        const call = caller(db);
        const w = await aWorkspace(db, { ada: 'owner' });
        const ada = person(w, 'ada');
        const project = await aShapedProject(call, w, ada);
        const stage = await make(call, w, ada, {
          title: 'Onay Aşaması',
          projectId: project.id,
          typeId: typeNamed(project, 'Stage'),
        });
        const task = await make(call, w, ada, {
          title: 'İş 1',
          projectId: project.id,
          parentId: stage.id,
        });
        const sub = await make(call, w, ada, {
          title: 'ışık testi',
          projectId: project.id,
          parentId: task.id,
        });
        expect([stage.depth, task.depth, sub.depth]).toEqual([1, 2, 3]);
        const fourth = await call('POST', w.path, ada, {
          title: 'Dördüncü',
          projectId: project.id,
          parentId: sub.id,
        });
        expect([fourth.status, fourth.body]).toEqual([
          409,
          {
            error: {
              code: 'DEPTH_LIMIT',
              message: expect.any(String) as string,
              details: { depth: 4, height: 1 },
            },
          },
        ]);
        // The same by a change of parent.
        const loose = await make(call, w, ada, { title: 'Loose', projectId: project.id });
        const moved = await call('PATCH', `${w.path}/${loose.id}`, ada, { parentId: sub.id });
        expect([moved.status, code(moved)]).toEqual([409, 'DEPTH_LIMIT']);
        // A task with no stage holds sub-tasks, and they sub-tasks.
        const top = await make(call, w, ada, { title: 'Top', projectId: project.id });
        const mid = await make(call, w, ada, {
          title: 'Mid',
          projectId: project.id,
          parentId: top.id,
        });
        const low = await make(call, w, ada, {
          title: 'Low',
          projectId: project.id,
          parentId: mid.id,
        });
        expect([top.depth, mid.depth, low.depth]).toEqual([1, 2, 3]);
        // A container under any item, made or moved, is refused on the parent.
        for (const parentId of [stage.id, task.id]) {
          const container = await call('POST', w.path, ada, {
            title: 'Inner stage',
            projectId: project.id,
            typeId: typeNamed(project, 'Stage'),
            parentId,
          });
          expect([container.status, code(container)]).toEqual([400, 'VALIDATION_FAILED']);
          expect(JSON.stringify(container.body)).toContain('parentId');
        }
        const rows = await db
          .selectFrom('work_items')
          .select(['id', 'depth', 'parent_depth'])
          .where('id', 'in', [stage.id, task.id, sub.id])
          .orderBy('depth')
          .execute();
        expect(rows).toEqual([
          { id: stage.id, depth: 1, parent_depth: null },
          { id: task.id, depth: 2, parent_depth: 1 },
          { id: sub.id, depth: 3, parent_depth: 2 },
        ]);
      });
    });

    test('a task with an open sub-item does not finish, for anybody; once its sub-items are done any member finishes it', async () => {
      await withRollback(async (db) => {
        const call = caller(db);
        const w = await aWorkspace(db, { ada: 'owner', bob: 'member' });
        const ada = person(w, 'ada');
        const bob = person(w, 'bob');
        const project = await aShapedProject(call, w, ada, 'Proje', ada.userId);
        const stage = await make(call, w, ada, {
          title: 'Stage',
          projectId: project.id,
          typeId: typeNamed(project, 'Stage'),
        });
        const task = await make(call, w, bob, {
          title: 'Task',
          projectId: project.id,
          parentId: stage.id,
        });
        const sub = await make(call, w, bob, {
          title: 'Sub',
          projectId: project.id,
          parentId: task.id,
        });
        for (const who of [ada, bob]) {
          for (const change of [
            { state: 'done' },
            { status: statusNamed(project, 'Not needed') },
          ]) {
            const refused = await call('PATCH', `${w.path}/${task.id}`, who, change);
            expect([refused.status, refused.body]).toEqual([
              409,
              {
                error: {
                  code: 'STAGE_HAS_OPEN_ITEMS',
                  message: expect.any(String) as string,
                  details: { open: 1, container: false, notNeeded: true },
                },
              },
            ]);
          }
        }
        // The stage counts both levels below it.
        const stageRefused = await call('PATCH', `${w.path}/${stage.id}`, ada, { state: 'done' });
        expect(stageRefused.body).toMatchObject({
          error: { code: 'STAGE_HAS_OPEN_ITEMS', details: { open: 2, container: true } },
        });
        expect(
          (await call('PATCH', `${w.path}/${sub.id}`, bob, { state: 'done' })).body,
        ).toMatchObject({ state: 'done' });
        // A member, not the lead, finishes the task: only a container's close is a sign-off.
        expect(
          (await call('PATCH', `${w.path}/${task.id}`, bob, { state: 'done' })).body,
        ).toMatchObject({ state: 'done' });
        // The stage still needs its lead.
        expect((await call('PATCH', `${w.path}/${stage.id}`, bob, { state: 'done' })).status).toBe(
          403,
        );
        expect(
          (await call('PATCH', `${w.path}/${stage.id}`, ada, { state: 'done' })).body,
        ).toMatchObject({ state: 'done' });
      });
    });

    test('a done task takes no new sub-item and reopens none, with the words for a task, not a stage', async () => {
      await withRollback(async (db) => {
        const call = caller(db);
        const w = await aWorkspace(db, { ada: 'owner' });
        const ada = person(w, 'ada');
        const project = await aShapedProject(call, w, ada);
        const task = await make(call, w, ada, { title: 'Task', projectId: project.id });
        const sub = await make(call, w, ada, {
          title: 'Sub',
          projectId: project.id,
          parentId: task.id,
          statusId: statusNamed(project, 'Done'),
        });
        expect(
          (await call('PATCH', `${w.path}/${task.id}`, ada, { state: 'done' })).body,
        ).toMatchObject({ state: 'done' });
        const added = await call('POST', w.path, ada, {
          title: 'Late',
          projectId: project.id,
          parentId: task.id,
        });
        expect([added.status, added.body]).toEqual([
          409,
          {
            error: {
              code: 'CONTAINER_DONE',
              message: expect.any(String) as string,
              details: { container: false },
            },
          },
        ]);
        const reopened = await call('PATCH', `${w.path}/${sub.id}`, ada, { state: 'open' });
        expect([reopened.status, code(reopened)]).toEqual([409, 'CONTAINER_DONE']);
        expect(JSON.stringify(reopened.body)).not.toContain('stage');
      });
    });

    test('an item carries the moment it was finished, cleared when it reopens; a save of what is there moves nothing', async () => {
      await withRollback(async (db) => {
        const call = caller(db);
        const w = await aWorkspace(db, { ada: 'owner' });
        const ada = person(w, 'ada');
        const project = await aShapedProject(call, w, ada);
        const item = await make(call, w, ada, { title: 'Item', projectId: project.id });
        expect(item.completedAt).toBeNull();
        const done = (await call('PATCH', `${w.path}/${item.id}`, ada, { state: 'done' }))
          .body as WorkItem;
        expect(done.completedAt).not.toBeNull();
        expect(done.completedAt).toBe(done.updatedAt);
        // Another done status: still done, and finished when it first was.
        const notNeeded = (
          await call('PATCH', `${w.path}/${item.id}`, ada, {
            status: statusNamed(project, 'Not needed'),
          })
        ).body as WorkItem;
        expect(notNeeded.completedAt).toBe(done.completedAt);
        const same = (await call('PATCH', `${w.path}/${item.id}`, ada, { state: 'done' }))
          .body as WorkItem;
        expect([same.updatedAt, same.completedAt]).toEqual([notNeeded.updatedAt, done.completedAt]);
        const reopened = (await call('PATCH', `${w.path}/${item.id}`, ada, { state: 'open' }))
          .body as WorkItem;
        expect(reopened.completedAt).toBeNull();
        const madeDone = await make(call, w, ada, {
          title: 'Made done',
          projectId: project.id,
          statusId: statusNamed(project, 'Done'),
        });
        expect(madeDone.completedAt).toBe(madeDone.createdAt);
        const loose = await make(call, w, ada, { title: 'Loose' });
        expect(
          ((await call('PATCH', `${w.path}/${loose.id}`, ada, { state: 'done' })).body as WorkItem)
            .completedAt,
        ).not.toBeNull();
      });
    });

    test('a branch moves whole within its project: its depths follow, and the refusals of design §6.11 each say why', async () => {
      await withRollback(async (db) => {
        const call = caller(db);
        const w = await aWorkspace(db, { ada: 'owner' });
        const ada = person(w, 'ada');
        const project = await aShapedProject(call, w, ada);
        const second = await aShapedProject(call, w, ada, 'Başka proje');
        const stage = await make(call, w, ada, {
          title: 'Plan',
          projectId: project.id,
          typeId: typeNamed(project, 'Stage'),
        });
        const other = await make(call, w, ada, {
          title: 'Teslim',
          projectId: project.id,
          typeId: typeNamed(project, 'Stage'),
        });
        const task = await make(call, w, ada, { title: 'İş', projectId: project.id });
        const sub = await make(call, w, ada, {
          title: 'Alt iş',
          projectId: project.id,
          parentId: task.id,
        });
        const depths = async (): Promise<Readonly<Record<string, number>>> =>
          Object.fromEntries(
            (
              await db
                .selectFrom('work_items')
                .select(['id', 'depth'])
                .where('id', 'in', [task.id, sub.id])
                .execute()
            ).map((row) => [row.id, row.depth]),
          );
        // Under a stage: the task goes to level 2 and its sub-item to level 3, in one change.
        const moved = await call('PATCH', `${w.path}/${task.id}`, ada, { parentId: stage.id });
        expect(moved.body).toMatchObject({ parentId: stage.id, depth: 2 });
        expect(await depths()).toEqual({ [task.id]: 2, [sub.id]: 3 });
        // From one stage to another, and back to the top.
        expect(
          (await call('PATCH', `${w.path}/${task.id}`, ada, { parentId: other.id })).body,
        ).toMatchObject({ parentId: other.id, depth: 2 });
        expect(
          (await call('PATCH', `${w.path}/${task.id}`, ada, { parentId: null })).body,
        ).toMatchObject({ parentId: null, depth: 1 });
        expect(await depths()).toEqual({ [task.id]: 1, [sub.id]: 2 });
        // Under an item at level 2, a branch two levels tall would reach level 4.
        const deep = await make(call, w, ada, {
          title: 'Derin',
          projectId: project.id,
          parentId: stage.id,
        });
        const tooDeep = await call('PATCH', `${w.path}/${task.id}`, ada, { parentId: deep.id });
        expect([tooDeep.status, tooDeep.body]).toEqual([
          409,
          {
            error: {
              code: 'DEPTH_LIMIT',
              message: expect.any(String) as string,
              details: { depth: 3, height: 2 },
            },
          },
        ]);
        // Under its own sub-item, or itself.
        for (const parentId of [sub.id, task.id]) {
          const own = await call('PATCH', `${w.path}/${task.id}`, ada, { parentId });
          expect([own.status, code(own)]).toEqual([400, 'VALIDATION_FAILED']);
          expect(JSON.stringify(own.body)).toContain('parentId');
        }
        // Under a done parent.
        const closed = await make(call, w, ada, {
          title: 'Kapalı',
          projectId: project.id,
          typeId: typeNamed(project, 'Stage'),
        });
        await call('PATCH', `${w.path}/${closed.id}`, ada, { state: 'done' });
        const intoDone = await call('PATCH', `${w.path}/${task.id}`, ada, { parentId: closed.id });
        expect([intoDone.status, code(intoDone)]).toEqual([409, 'CONTAINER_DONE']);
        // To another project, an item with sub-items does not go: they move out first.
        const across = await call('PATCH', `${w.path}/${task.id}`, ada, { projectId: second.id });
        expect([across.status, code(across)]).toEqual([400, 'VALIDATION_FAILED']);
        expect(JSON.stringify(across.body)).toContain('projectId');
        expect(await depths()).toEqual({ [task.id]: 1, [sub.id]: 2 });
        // The trail says where it went.
        const trail = await db
          .selectFrom('audit_log')
          .select('metadata')
          .where('target_id', '=', task.id)
          .where('action', '=', 'work_item.moved')
          .orderBy('id')
          .execute();
        expect(trail.map((row) => (row.metadata as { toParent: string }).toParent)).toEqual([
          stage.id,
          other.id,
          '',
        ]);
      });
    });

    test('deleting a task deletes its sub-items, and deleting a stage its whole branch; the trail counts every level', async () => {
      await withRollback(async (db) => {
        const call = caller(db);
        const w = await aWorkspace(db, { ada: 'owner' });
        const ada = person(w, 'ada');
        const project = await aShapedProject(call, w, ada);
        const stage = await make(call, w, ada, {
          title: 'Stage',
          projectId: project.id,
          typeId: typeNamed(project, 'Stage'),
        });
        const task = await make(call, w, ada, {
          title: 'Task',
          projectId: project.id,
          parentId: stage.id,
        });
        const subs = [
          await make(call, w, ada, { title: 'Sub 1', projectId: project.id, parentId: task.id }),
          await make(call, w, ada, { title: 'Sub 2', projectId: project.id, parentId: task.id }),
        ];
        const lone = await make(call, w, ada, {
          title: 'Lone',
          projectId: project.id,
          parentId: stage.id,
        });
        const loneSub = await make(call, w, ada, {
          title: 'Lone sub',
          projectId: project.id,
          parentId: lone.id,
        });
        expect((await call('DELETE', `${w.path}/${lone.id}`, ada)).status).toBe(200);
        expect((await call('DELETE', `${w.path}/${stage.id}`, ada)).status).toBe(200);
        const left = await db
          .selectFrom(liveItems())
          .select('id')
          .where('id', 'in', [stage.id, task.id, lone.id, loneSub.id, ...subs.map((sub) => sub.id)])
          .execute();
        expect(left).toEqual([]);
        const trail = await db
          .selectFrom('audit_log')
          .select(['target_id', 'metadata'])
          .where('workspace_id', '=', w.id)
          .where('action', '=', 'work_item.deleted')
          .orderBy('id')
          .execute();
        expect(trail).toEqual([
          { target_id: lone.id, metadata: { children: '1' } },
          { target_id: stage.id, metadata: { children: '3' } },
        ]);
      });
    });

    test('deleting a stage deletes its items, and the trail records the stage with how many went with it', async () => {
      await withRollback(async (db) => {
        const call = caller(db);
        const w = await aWorkspace(db, { ada: 'owner' });
        const ada = person(w, 'ada');
        const project = await aShapedProject(call, w, ada);
        const stage = await make(call, w, ada, {
          title: 'Stage',
          projectId: project.id,
          typeId: typeNamed(project, 'Stage'),
        });
        const empty = await make(call, w, ada, {
          title: 'Empty stage',
          projectId: project.id,
          typeId: typeNamed(project, 'Stage'),
        });
        const children = [
          await make(call, w, ada, { title: 'One', projectId: project.id, parentId: stage.id }),
          await make(call, w, ada, {
            title: 'Two',
            projectId: project.id,
            parentId: stage.id,
            statusId: statusNamed(project, 'Done'),
          }),
        ];
        const kept = await make(call, w, ada, { title: 'Kept', projectId: project.id });
        expect((await call('DELETE', `${w.path}/${stage.id}`, ada)).status).toBe(200);
        expect((await call('DELETE', `${w.path}/${empty.id}`, ada)).status).toBe(200);
        expect((await call('DELETE', `${w.path}/${kept.id}`, ada)).status).toBe(200);
        const left = await db
          .selectFrom(liveItems())
          .select('id')
          .where('id', 'in', [stage.id, ...children.map((child) => child.id)])
          .execute();
        expect(left).toEqual([]);
        const trail = await db
          .selectFrom('audit_log')
          .select(['target_id', 'metadata'])
          .where('workspace_id', '=', w.id)
          .where('action', '=', 'work_item.deleted')
          .orderBy('id')
          .execute();
        expect(trail).toEqual([
          { target_id: stage.id, metadata: { children: '2' } },
          { target_id: empty.id, metadata: { children: '0' } },
          { target_id: kept.id, metadata: {} },
        ]);
      });
    });
  });
  describe('manual order: a rank among siblings (design §6.28)', () => {
    /** The project's items under one parent (`null`: its top), in manual order: by rank, ties by id, as the snapshot gives them. */
    const order = async (
      call: Call,
      w: Workspace,
      who: SignedInUser,
      project: ProjectDetail,
      parentId: string | null,
    ): Promise<string[]> => {
      const read = await call('GET', `/api/workspaces/${w.id}/projects/${project.id}/items`, who);
      expect(read.status).toBe(200);
      return (read.body as ProjectSnapshot).items
        .filter((item) => item.parentId === parentId)
        .toSorted((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : a.id < b.id ? -1 : 1))
        .map((item) => item.id);
    };

    interface StagedWorld {
      readonly call: Call;
      readonly w: Workspace;
      readonly ada: SignedInUser;
      readonly bob: SignedInUser;
      readonly project: ProjectDetail;
      readonly stage: WorkItem;
      readonly otherStage: WorkItem;
      readonly one: WorkItem;
      readonly two: WorkItem;
      readonly three: WorkItem;
    }

    /** A stage with three tasks under it, made in that order, and a second stage. */
    const aStagedWorld = async (db: Executor): Promise<StagedWorld> => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner', bob: 'member' });
      const ada = person(w, 'ada');
      const bob = person(w, 'bob');
      const project = await aShapedProject(call, w, ada);
      const stage = await make(call, w, ada, {
        title: 'Aşama 1',
        projectId: project.id,
        typeId: typeNamed(project, 'Stage'),
      });
      const otherStage = await make(call, w, ada, {
        title: 'Aşama 2',
        projectId: project.id,
        typeId: typeNamed(project, 'Stage'),
      });
      const tasks: WorkItem[] = [];
      for (const title of ['İş bir', 'ışık iki', 'Iğdır üç'])
        tasks.push(await make(call, w, ada, { title, projectId: project.id, parentId: stage.id }));
      const [one, two, three] = tasks;
      if (one === undefined || two === undefined || three === undefined)
        throw new Error('no tasks');
      return { call, w, ada, bob, project, stage, otherStage, one, two, three };
    };

    test('a make goes last among its siblings, an item in no project has no rank', async () => {
      await withRollback(async (db) => {
        const { call, w, ada, project, stage, otherStage, one, two, three } =
          await aStagedWorld(db);
        expect(await order(call, w, ada, project, stage.id)).toEqual([one.id, two.id, three.id]);
        expect(await order(call, w, ada, project, null)).toEqual([stage.id, otherStage.id]);
        for (const item of [one, two, three, stage])
          expect(item.rank).toMatch(/^[0-9A-Za-z]{1,4}$/);
        const loose = await make(call, w, ada, { title: 'Serbest' });
        expect(loose.rank).toBeNull();
      });
    });

    test('a reorder puts the item right after the sibling named, or first; alone it leaves the change time, the author and the trail', async () => {
      await withRollback(async (db) => {
        const { call, w, ada, bob, project, stage, one, two, three } = await aStagedWorld(db);
        const before = await call(
          'GET',
          `/api/workspaces/${w.id}/projects/${project.id}/items`,
          ada,
        );
        const etag = (before.body as ProjectSnapshot).items;
        // In id order: without one the two reads may take different plans (the index walks ids descending, a scan
        // reads the heap), and the same rows compare unequal.
        const trailBefore = await db
          .selectFrom('audit_log')
          .select('id')
          .where('workspace_id', '=', w.id)
          .orderBy('id')
          .execute();
        const moved = await call('PATCH', `${w.path}/${three.id}`, bob, { after: one.id });
        expect(moved.status).toBe(200);
        const changed = moved.body as ChangedWorkItem;
        expect(changed.updatedAt).toBe(three.updatedAt);
        expect(changed.updatedBy).toBe(ada.userId);
        expect(await order(call, w, ada, project, stage.id)).toEqual([one.id, three.id, two.id]);
        const first = await call('PATCH', `${w.path}/${two.id}`, bob, { after: null });
        expect(first.status).toBe(200);
        expect(await order(call, w, ada, project, stage.id)).toEqual([two.id, one.id, three.id]);
        const last = await call('PATCH', `${w.path}/${two.id}`, bob, { after: three.id });
        expect(last.status).toBe(200);
        expect(await order(call, w, ada, project, stage.id)).toEqual([one.id, three.id, two.id]);
        const trailAfter = await db
          .selectFrom('audit_log')
          .select('id')
          .where('workspace_id', '=', w.id)
          .orderBy('id')
          .execute();
        expect(trailAfter).toEqual(trailBefore);
        // The snapshot hashes the rank: a reorder is read on the next read, not answered 304.
        const after = await call(
          'GET',
          `/api/workspaces/${w.id}/projects/${project.id}/items`,
          ada,
        );
        expect((after.body as ProjectSnapshot).items).not.toEqual(etag);
      });
    });

    test('the same reorder again changes nothing; with another field it changes both, and the change time with them', async () => {
      await withRollback(async (db) => {
        const { call, w, ada, project, stage, one, two, three } = await aStagedWorld(db);
        const once = (await call('PATCH', `${w.path}/${three.id}`, ada, { after: one.id }))
          .body as ChangedWorkItem;
        const twice = (await call('PATCH', `${w.path}/${three.id}`, ada, { after: one.id }))
          .body as ChangedWorkItem;
        expect(twice.rank).toBe(once.rank);
        // Already right after the first: its own key kept.
        const kept = (await call('PATCH', `${w.path}/${two.id}`, ada, { after: three.id }))
          .body as ChangedWorkItem;
        expect(kept.rank).toBe(two.rank);
        const both = (
          await call('PATCH', `${w.path}/${one.id}`, ada, { after: two.id, title: 'İş bir, son' })
        ).body as ChangedWorkItem;
        expect(both.title).toBe('İş bir, son');
        expect(both.updatedAt).not.toBe(one.updatedAt);
        expect(await order(call, w, ada, project, stage.id)).toEqual([three.id, two.id, one.id]);
      });
    });

    test('a sibling that is not one is refused on `after`, and nothing moves', async () => {
      await withRollback(async (db) => {
        const { call, w, ada, project, stage, otherStage, one, two, three } =
          await aStagedWorld(db);
        const elsewhere = await aShapedProject(call, w, ada, 'Başka');
        const stranger = await make(call, w, ada, { title: 'Yabancı', projectId: elsewhere.id });
        const loose = await make(call, w, ada, { title: 'Serbest' });
        const field = (answer: Answer): unknown =>
          (answer.body as { error?: { details?: { fields?: Record<string, string> } } }).error
            ?.details?.fields?.['after'];
        for (const after of [otherStage.id, stranger.id, one.id, crypto.randomUUID()]) {
          const target = after === one.id ? one : two;
          const refused = await call('PATCH', `${w.path}/${target.id}`, ada, { after });
          expect({ after, status: refused.status, code: code(refused) }).toEqual({
            after,
            status: 400,
            code: 'VALIDATION_FAILED',
          });
          expect(typeof field(refused)).toBe('string');
        }
        const noProject = await call('PATCH', `${w.path}/${loose.id}`, ada, { after: null });
        expect(noProject.status).toBe(400);
        expect(typeof field(noProject)).toBe('string');
        expect(await order(call, w, ada, project, stage.id)).toEqual([one.id, two.id, three.id]);
      });
    });

    test('a move goes last under its new parent, or right after `after` there; to another project last at its top; out of every project unranked', async () => {
      await withRollback(async (db) => {
        const { call, w, ada, project, stage, otherStage, one, two, three } =
          await aStagedWorld(db);
        const sub = await make(call, w, ada, {
          title: 'Alt',
          projectId: project.id,
          parentId: otherStage.id,
        });
        const moved = await call('PATCH', `${w.path}/${one.id}`, ada, { parentId: otherStage.id });
        expect(moved.status).toBe(200);
        expect(await order(call, w, ada, project, otherStage.id)).toEqual([sub.id, one.id]);
        const placed = await call('PATCH', `${w.path}/${two.id}`, ada, {
          parentId: otherStage.id,
          after: null,
        });
        expect(placed.status).toBe(200);
        expect(await order(call, w, ada, project, otherStage.id)).toEqual([two.id, sub.id, one.id]);
        const top = await call('PATCH', `${w.path}/${three.id}`, ada, {
          parentId: null,
          after: stage.id,
        });
        expect(top.status).toBe(200);
        expect(await order(call, w, ada, project, null)).toEqual([
          stage.id,
          three.id,
          otherStage.id,
        ]);
        const elsewhere = await aShapedProject(call, w, ada, 'Başka');
        const already = await make(call, w, ada, { title: 'Orada', projectId: elsewhere.id });
        const away = await call('PATCH', `${w.path}/${three.id}`, ada, { projectId: elsewhere.id });
        expect(away.status).toBe(200);
        expect(await order(call, w, ada, elsewhere, null)).toEqual([already.id, three.id]);
        const out = await call('PATCH', `${w.path}/${three.id}`, ada, { projectId: null });
        expect((out.body as ChangedWorkItem).rank).toBeNull();
      });
    });

    test('at the length bound, and between two siblings of one key, the set is renumbered and the reorder lands', async () => {
      await withRollback(async (db) => {
        const { call, w, ada, project, stage, one, two, three } = await aStagedWorld(db);
        const longest = (digit: string): string => `V${'0'.repeat(46)}${digit}`;
        await db
          .updateTable('work_items')
          .set({ rank: longest('1') })
          .where('id', '=', one.id)
          .execute();
        await db
          .updateTable('work_items')
          .set({ rank: longest('2') })
          .where('id', '=', two.id)
          .execute();
        const moved = await call('PATCH', `${w.path}/${three.id}`, ada, { after: one.id });
        expect(moved.status).toBe(200);
        expect(await order(call, w, ada, project, stage.id)).toEqual([one.id, three.id, two.id]);
        const ranks = await db
          .selectFrom('work_items')
          .select(['rank', 'updated_at'])
          .where('parent_id', '=', stage.id)
          .execute();
        for (const row of ranks) expect((row.rank ?? '').length).toBeLessThanOrEqual(4);
        // Two siblings that tie on one key (two makes at once): a place between them is made by renumbering too.
        await db
          .updateTable('work_items')
          .set({ rank: 'k' })
          .where('parent_id', '=', stage.id)
          .execute();
        const between = await call('PATCH', `${w.path}/${two.id}`, ada, { after: one.id });
        expect(between.status).toBe(200);
        expect(await order(call, w, ada, project, stage.id)).toEqual([one.id, two.id, three.id]);
      });
    });

    test('a make, and a move in, after a key at the length bound renumber the set and land last', async () => {
      await withRollback(async (db) => {
        const { call, w, ada, project, stage, otherStage, one, two, three } =
          await aStagedWorld(db);
        await db
          .updateTable('work_items')
          .set({ rank: 'z'.repeat(48) })
          .where('id', '=', three.id)
          .execute();
        const made = await make(call, w, ada, {
          title: 'Sonuncu',
          projectId: project.id,
          parentId: stage.id,
        });
        expect(await order(call, w, ada, project, stage.id)).toEqual([
          one.id,
          two.id,
          three.id,
          made.id,
        ]);
        const keys = await db
          .selectFrom('work_items')
          .select('rank')
          .where('parent_id', '=', stage.id)
          .execute();
        for (const row of keys) expect((row.rank ?? '').length).toBeLessThanOrEqual(4);
        await db
          .updateTable('work_items')
          .set({ rank: 'z'.repeat(48) })
          .where('id', '=', made.id)
          .execute();
        const sub = await make(call, w, ada, {
          title: 'Alt',
          projectId: project.id,
          parentId: otherStage.id,
        });
        const moved = await call('PATCH', `${w.path}/${sub.id}`, ada, { parentId: stage.id });
        expect(moved.status).toBe(200);
        expect((await order(call, w, ada, project, stage.id)).at(-1)).toBe(sub.id);
      });
    });

    test('a project made from a template ranks its stages in the template’s order', async () => {
      await withRollback(async (db) => {
        const call = caller(db);
        const w = await aWorkspace(db, { ada: 'owner' });
        const ada = person(w, 'ada');
        const made = await call('POST', `/api/workspaces/${w.id}/projects`, ada, {
          templateId: 'staged-delivery',
          name: 'Teslim',
          startsOn: '2026-12-01',
        });
        expect(made.status).toBe(201);
        const project = made.body as ProjectDetail;
        const read = await call('GET', `/api/workspaces/${w.id}/projects/${project.id}/items`, ada);
        const top = (read.body as ProjectSnapshot).items.filter((item) => item.parentId === null);
        expect(top.length).toBeGreaterThan(1);
        expect(
          top.toSorted((a, b) => (a.rank < b.rank ? -1 : 1)).map((item) => item.number),
        ).toEqual(top.map((item) => item.number).toSorted((a, b) => a - b));
      });
    });
  });
});
