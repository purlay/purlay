/**
 * A project's snapshot over HTTP (D-366, design §6.20, §6.25): every item of the project in its compact shape, in one answer,
 * with a validator, and `304` while nothing in it changed — and `200` after any change that reaches a row of it, including the
 * changes that leave `updated_at` behind (an erasure's sweep, a fact delivered late, a write that commits after a later one).
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { Value } from '@sinclair/typebox/value';
import { closeIntegrationDatabase, sql, withRollback, type Executor } from '@purlay/db';
import {
  messageId,
  ProjectSnapshot,
  type ProjectDetail,
  type UserRole,
  type WorkItem,
} from '@purlay/types';
import { composition } from '../../../composition';
import { fixedClock } from '../../../platform/clock';
import { NOW, testDependencies } from '../../../testing/doubles';
import { aSignedInUser, type SignedInUser } from '../../../testing/signed-in';
import {
  expectEachTradeSeen,
  setColumn,
  swapColumn,
  type Trade,
} from '../../../testing/swap-column';
import { aUniqueSlug } from '../../../testing/users';
import { createApp } from '../../../ingress/http/app';

// Eight rounds of each kind of trade, each a write and a read with the previous validator: about two seconds on a quiet
// machine and in CI, past the default five under a loaded one, so the round count, not the machine, sets the bound.
const SWAP_ROUNDS_TIMEOUT_MS = 30_000;

afterAll(async () => {
  await closeIntegrationDatabase();
});

const ORIGIN = 'https://purlay.test';
let tick = 0;
const nextClock = (): ReturnType<typeof fixedClock> =>
  fixedClock(new Date(NOW.getTime() + (tick += 5)));

interface Answer {
  readonly status: number;
  readonly body: unknown;
  readonly etag: string | null;
  readonly cacheControl: string | null;
  readonly text: string;
}

const caller = (db: Executor) => {
  // One application for the caller, so a timing is the request's and not the application's making.
  const app = createApp(testDependencies({ database: db, clock: nextClock(), composition }));
  return async (
    method: string,
    path: string,
    who: SignedInUser | null,
    options: { readonly body?: unknown; readonly ifNoneMatch?: string } = {},
  ): Promise<Answer> => {
    const headers: Record<string, string> = who === null ? {} : { cookie: who.cookie };
    if (options.body !== undefined) headers['content-type'] = 'application/json';
    if (options.ifNoneMatch !== undefined) headers['if-none-match'] = options.ifNoneMatch;
    const response = await app.handle(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers,
        ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      }),
    );
    const text = await response.text();
    return {
      status: response.status,
      body: text === '' ? null : (JSON.parse(text) as unknown),
      etag: response.headers.get('etag'),
      cacheControl: response.headers.get('cache-control'),
      text,
    };
  };
};

const code = (answer: Answer): unknown =>
  (answer.body as { error?: { code?: string } } | null)?.error?.code;

interface Workspace {
  readonly id: string;
  readonly people: Readonly<Record<string, SignedInUser>>;
}

const aWorkspace = async (
  db: Executor,
  roles: Readonly<Record<string, UserRole>>,
): Promise<Workspace> => {
  const workspace = await db
    .insertInto('workspaces')
    .values({ name: 'Snapshot', slug: aUniqueSlug('snap') })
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
  return { id: workspace.id, people };
};

const person = (workspace: Workspace, name: string): SignedInUser => {
  const found = workspace.people[name];
  if (found === undefined) throw new Error(`no ${name}`);
  return found;
};

/** A Staged delivery project, five stages in it, a task under the first and a sub-task under that. */
const aWorld = async (
  db: Executor,
): Promise<{
  readonly call: ReturnType<typeof caller>;
  readonly w: Workspace;
  readonly ada: SignedInUser;
  readonly project: ProjectDetail;
  readonly path: string;
  readonly items: string;
  readonly task: WorkItem;
  readonly sub: WorkItem;
}> => {
  const call = caller(db);
  const w = await aWorkspace(db, { ada: 'owner', bob: 'member' });
  const ada = person(w, 'ada');
  const project = (
    await call('POST', `/api/workspaces/${w.id}/projects`, ada, {
      body: { templateId: 'staged-delivery', name: 'Kurulum', startsOn: '2026-11-29' },
    })
  ).body as ProjectDetail;
  const items = `/api/workspaces/${w.id}/work-items`;
  const [stage] = (
    await db
      .selectFrom('work_items')
      .select('id')
      .where('project_id', '=', project.id)
      .orderBy('due_on')
      .execute()
  ).map((row) => row.id);
  const task = (
    await call('POST', items, ada, {
      body: { title: 'İş 1', projectId: project.id, parentId: stage },
    })
  ).body as WorkItem;
  const sub = (
    await call('POST', items, ada, {
      body: { title: 'ışık testi', projectId: project.id, parentId: task.id },
    })
  ).body as WorkItem;
  return {
    call,
    w,
    ada,
    project,
    path: `/api/workspaces/${w.id}/projects/${project.id}/items`,
    items,
    task,
    sub,
  };
};

describe('integration: a project’s snapshot', () => {
  test('every item of the project in the compact shape, by id, with no body; a weak validator the browser revalidates', async () => {
    await withRollback(async (db) => {
      const { call, ada, project, path, task, sub } = await aWorld(db);
      const read = await call('GET', path, ada);
      expect(read.status).toBe(200);
      expect(Value.Check(ProjectSnapshot, read.body)).toBe(true);
      const snapshot = read.body as ProjectSnapshot;
      expect(snapshot.projectId).toBe(project.id);
      expect(snapshot.items).toHaveLength(7);
      expect(snapshot.items.map((item) => item.id)).toEqual(
        snapshot.items.map((item) => item.id).toSorted(),
      );
      expect(snapshot.items.find((item) => item.id === sub.id)).toEqual({
        id: sub.id,
        number: sub.number ?? 0,
        priority: 'none',
        commentCount: 0,
        parentId: task.id,
        depth: 3,
        rank: sub.rank ?? '',
        typeId: sub.typeId ?? '',
        title: 'ışık testi',
        state: 'open',
        statusId: sub.statusId ?? '',
        assigneeId: null,
        startsOn: null,
        dueOn: null,
        estimateMinutes: null,
        remainingMinutes: null,
        completedAt: null,
        updatedAt: sub.updatedAt,
        updatedBy: ada.userId,
        createdBy: ada.userId,
      });
      expect(read.text).not.toContain('"body"');
      expect(read.etag).toMatch(/^W\/"[0-9a-f]{32}"$/);
      // The browser may keep it, but asks every time before it uses it; no shared cache keeps it.
      expect(read.cacheControl).toBe('private, no-cache');
    });
  });

  test(
    'two rows that trade a value are a change the validator sees, each time: ranks, titles, estimates, the ends of two links, a far item’s title',
    async () => {
      await withRollback(async (db) => {
        const { call, w, ada, project, path, items } = await aWorld(db);
        // Items of its own, which the template's links leave alone.
        const pool: string[] = [];
        for (let at = 0; at < 6; at += 1) {
          const made = await call('POST', items, ada, {
            body: { title: `Kalem ${String(at)}`, projectId: project.id },
          });
          pool.push((made.body as WorkItem).id);
        }
        const [one, two, ...targets] = pool;
        if (one === undefined || two === undefined || targets.length < 4) throw new Error('items');
        const other = (
          await call('POST', `/api/workspaces/${w.id}/projects`, ada, {
            body: { templateId: 'staged-delivery', name: 'Tedarik', startsOn: '2026-11-29' },
          })
        ).body as ProjectDetail;
        const [far, farther] = (
          await db
            .selectFrom('work_items')
            .select('id')
            .where('project_id', '=', other.id)
            .orderBy('id')
            .limit(2)
            .execute()
        ).map((row) => row.id);
        if (far === undefined || farther === undefined) throw new Error('two far items');
        const link = async (source: string, target: string): Promise<string> =>
          (
            await db
              .insertInto('work_item_links')
              .values({
                id: messageId(nextClock().now()),
                workspace_id: w.id,
                kind: 'blocks',
                source_id: source,
                target_id: target,
              })
              .returning('id')
              .executeTakeFirstOrThrow()
          ).id;
        let linkA = '';
        let linkB = '';
        const trades: readonly Trade[] = [
          {
            what: 'ranks',
            prepare: async (round): Promise<void> => {
              await setColumn(db, 'work_items', 'rank', one, `m${String(round)}`);
              await setColumn(db, 'work_items', 'rank', two, `n${String(round * 3)}`);
            },
            swap: () => swapColumn(db, 'work_items', 'rank', one, two),
          },
          {
            what: 'titles',
            prepare: async (round): Promise<void> => {
              await setColumn(db, 'work_items', 'title', one, `Işık ${String(round)}`);
              await setColumn(db, 'work_items', 'title', two, `Çağrı ${String(round * 7)}`);
            },
            swap: () => swapColumn(db, 'work_items', 'title', one, two),
          },
          {
            what: 'estimates',
            prepare: async (round): Promise<void> => {
              await setColumn(db, 'work_items', 'estimate_minutes', one, 60 + round);
              await setColumn(db, 'work_items', 'estimate_minutes', two, 600 + round * 13);
            },
            swap: () => swapColumn(db, 'work_items', 'estimate_minutes', one, two),
          },
          {
            what: 'the ends of two links',
            prepare: async (round): Promise<void> => {
              await db.deleteFrom('work_item_links').where('id', 'in', [linkA, linkB]).execute();
              linkA = await link(one, targets[round % targets.length] ?? one);
              linkB = await link(two, targets[(round + 2) % targets.length] ?? two);
            },
            swap: () => swapColumn(db, 'work_item_links', 'target_id', linkA, linkB),
          },
          {
            what: 'a far item’s title',
            prepare: async (round): Promise<void> => {
              await setColumn(db, 'work_items', 'title', far, `Uzak ${String(round)}`);
              await setColumn(db, 'work_items', 'title', farther, `Öte ${String(round * 5)}`);
            },
            swap: () => swapColumn(db, 'work_items', 'title', far, farther),
          },
        ];
        linkA = await link(one, targets[0] ?? one);
        linkB = await link(two, targets[1] ?? two);
        // The far items, linked from the project's own for the whole test.
        await link(targets[2] ?? one, far);
        await link(targets[3] ?? two, farther);
        await expectEachTradeSeen(
          trades,
          async () => (await call('GET', path, ada)).etag ?? '',
          async (held) => (await call('GET', path, ada, { ifNoneMatch: held })).status,
        );
      });
    },
    SWAP_ROUNDS_TIMEOUT_MS,
  );

  test('304 with no body while nothing changed; 200 with a new validator after any write, a move out included', async () => {
    await withRollback(async (db) => {
      const { call, w, ada, path, items, task, sub } = await aWorld(db);
      let etag = (await call('GET', path, ada)).etag ?? '';
      const again = await call('GET', path, ada, { ifNoneMatch: etag });
      expect([again.status, again.text, again.etag]).toEqual([304, '', etag]);
      // A save of what the item already holds changes nothing, and is answered 304 still.
      await call('PATCH', `${items}/${sub.id}`, ada, { body: { title: 'ışık testi' } });
      expect((await call('GET', path, ada, { ifNoneMatch: etag })).status).toBe(304);
      const changes: readonly (readonly [string, () => Promise<unknown>])[] = [
        [
          'a title',
          (): Promise<unknown> =>
            call('PATCH', `${items}/${sub.id}`, ada, { body: { title: 'Işık' } }),
        ],
        [
          'a state',
          (): Promise<unknown> =>
            call('PATCH', `${items}/${sub.id}`, ada, { body: { state: 'done' } }),
        ],
        [
          'a new item',
          (): Promise<unknown> =>
            call('POST', items, ada, { body: { title: 'Yeni', projectId: sub.projectId } }),
        ],
        ['a delete', (): Promise<unknown> => call('DELETE', `${items}/${sub.id}`, ada)],
        [
          'a move out of the project',
          (): Promise<unknown> =>
            call('PATCH', `${items}/${task.id}`, ada, { body: { projectId: null } }),
        ],
      ];
      for (const [what, change] of changes) {
        await change();
        const after = await call('GET', path, ada, { ifNoneMatch: etag });
        expect({ what, status: after.status }).toEqual({ what, status: 200 });
        expect(after.etag).not.toBe(etag);
        etag = after.etag ?? '';
      }
      expect(w.id).toBeDefined();
    });
  });

  test('a change that leaves `updated_at` behind still changes the validator: a sweep, a late fact, a write that commits after a later one, only who changed it, a reorder, one out and one in', async () => {
    await withRollback(async (db) => {
      const { call, ada, project, path, task, sub } = await aWorld(db);
      await db
        .updateTable('work_items')
        .set({ assignee_id: ada.userId })
        .where('id', '=', sub.id)
        .execute();
      let etag = (await call('GET', path, ada)).etag ?? '';
      const before = await db
        .selectFrom('work_items')
        .select('updated_at')
        .where('id', '=', sub.id)
        .executeTakeFirstOrThrow();
      const changes: readonly (readonly [string, () => Promise<unknown>])[] = [
        // The erasure hook takes an assignee off and leaves the time of change as it was.
        [
          'an assignee cleared by a sweep',
          (): Promise<unknown> =>
            db
              .updateTable('work_items')
              .set({ assignee_id: null })
              .where('id', '=', sub.id)
              .execute(),
        ],
        // A departure's fact stamps the time it was delivered, which may be earlier than the latest write.
        [
          'a change stamped earlier than the latest',
          (): Promise<unknown> =>
            db
              .updateTable('work_items')
              .set({
                title: 'Geç gelen',
                updated_at: new Date(before.updated_at.getTime() - 60_000),
              })
              .where('id', '=', task.id)
              .execute(),
        ],
        // Who last changed it, and nothing else: an older image's write, or a change of hands no time records.
        [
          'only who last changed it',
          (): Promise<unknown> =>
            db
              .updateTable('work_items')
              .set({ updated_by: null })
              .where('id', '=', task.id)
              .execute(),
        ],
        // A reorder is the item's place, not its content: its time of change stays (design §6.28).
        [
          'a reorder alone',
          (): Promise<unknown> =>
            db.updateTable('work_items').set({ rank: 'zz' }).where('id', '=', task.id).execute(),
        ],
        // One out and one in, the count the same and no time later than the latest.
        [
          'one deleted and one made with an old time',
          async (): Promise<void> => {
            await db.deleteFrom('work_items').where('id', '=', sub.id).execute();
            await sql`insert into work_items (id, workspace_id, title, project_id, type_id, status_id, parent_id,
                        depth, parent_depth, created_at, updated_at, number, rank)
                      select ${crypto.randomUUID()}, workspace_id, 'Yerine', project_id, type_id, status_id, id,
                        depth + 1, depth, ${before.updated_at}, ${before.updated_at}, 9999, 'V'
                      from work_items where id = ${task.id}`.execute(db);
          },
        ],
      ];
      for (const [what, change] of changes) {
        await change();
        const after = await call('GET', path, ada, { ifNoneMatch: etag });
        expect({ what, status: after.status }).toEqual({ what, status: 200 });
        etag = after.etag ?? '';
      }
      expect(project.id).toBeDefined();
    });
  });

  test('an archived project’s snapshot is read; another workspace’s project, or none, is not found, whatever validator is sent', async () => {
    await withRollback(async (db) => {
      const { call, w, ada, project, path } = await aWorld(db);
      const etag = (await call('GET', path, ada)).etag ?? '';
      await call('PATCH', `/api/workspaces/${w.id}/projects/${project.id}`, ada, {
        body: { archived: true },
      });
      const archived = await call('GET', path, ada);
      expect([archived.status, (archived.body as ProjectSnapshot).items.length]).toEqual([200, 7]);
      const other = await aWorld(db);
      const crossed = await call(
        'GET',
        `/api/workspaces/${w.id}/projects/${other.project.id}/items`,
        ada,
        {
          ifNoneMatch:
            other.path === '' ? '' : ((await other.call('GET', other.path, other.ada)).etag ?? ''),
        },
      );
      expect([crossed.status, code(crossed)]).toEqual([404, 'PROJECT_NOT_FOUND']);
      for (const missing of [crypto.randomUUID(), 'not-a-uuid']) {
        const none = await call('GET', `/api/workspaces/${w.id}/projects/${missing}/items`, ada, {
          ifNoneMatch: etag,
        });
        expect([none.status, code(none)]).toEqual([404, 'PROJECT_NOT_FOUND']);
      }
      // A stranger to the workspace is told nothing of it.
      const stranger = await aSignedInUser(db, nextClock(), 'stranger');
      const refused = await call('GET', path, stranger, { ifNoneMatch: etag });
      expect([refused.status, code(refused)]).toEqual([404, 'WORKSPACE_NOT_FOUND']);
    });
  });
});
