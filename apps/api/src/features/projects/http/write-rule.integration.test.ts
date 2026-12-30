/**
 * The one rule every write of projects passes first (D-371): a guest changes nothing (`403 FORBIDDEN`) and nothing of an
 * archived project changes (`409 PROJECT_ARCHIVED`) — its items, their comments, who follows them, the project's own shape —
 * whatever the body said, a body that breaks the contract included; the project's restore and its delete stay. `400` is
 * a body's, for a writer of a project in use.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, withRollback, type Executor } from '@purlay/db';
import type { ProjectDetail, WorkItem, WorkItemComment } from '@purlay/types';
import { composition } from '../../../composition';
import { fixedClock } from '../../../platform/clock';
import { NOW, testDependencies } from '../../../testing/doubles';
import { aSignedInUser, type SignedInUser } from '../../../testing/signed-in';
import { aUniqueSlug } from '../../../testing/users';
import { createApp } from '../../../ingress/http/app';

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
}

const caller =
  (db: Executor) =>
  async (method: string, path: string, who: SignedInUser, body?: unknown): Promise<Answer> => {
    const app = createApp(testDependencies({ database: db, clock: nextClock(), composition }));
    const headers: Record<string, string> = { cookie: who.cookie };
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

const code = (answer: Answer): unknown =>
  (answer.body as { error?: { code?: string } } | null)?.error?.code;

interface World {
  readonly call: ReturnType<typeof caller>;
  readonly ada: SignedInUser;
  readonly gul: SignedInUser;
  readonly workspace: string;
  readonly project: ProjectDetail;
  readonly other: ProjectDetail;
  readonly item: WorkItem;
  readonly loose: WorkItem;
  readonly comment: WorkItemComment;
}

/** Ada owns the workspace and leads two projects; gül is a guest let into projects. An item with a comment in the first. */
const aWorld = async (db: Executor): Promise<World> => {
  const call = caller(db);
  const { id: workspace } = await db
    .insertInto('workspaces')
    .values({ name: 'Kural', slug: aUniqueSlug('wr') })
    .returning('id')
    .executeTakeFirstOrThrow();
  const ada = await aSignedInUser(db, nextClock(), 'ada');
  const gul = await aSignedInUser(db, nextClock(), 'gul');
  await db
    .insertInto('workspace_members')
    .values([
      { workspace_id: workspace, user_id: ada.userId, role: 'owner' },
      {
        workspace_id: workspace,
        user_id: gul.userId,
        role: 'member',
        access_kind: 'guest',
        guest_since: new Date(0),
        guest_expires_at: null,
        guest_modules: ['projects'],
      },
    ])
    .execute();
  const made = async (name: string): Promise<ProjectDetail> =>
    (
      await call('POST', `/api/workspaces/${workspace}/projects`, ada, {
        templateId: 'simple-list',
        name,
        leadId: ada.userId,
      })
    ).body as ProjectDetail;
  const project = await made('Rafta');
  const other = await made('Sürüyor');
  const items = `/api/workspaces/${workspace}/work-items`;
  const item = (await call('POST', items, ada, { title: 'İş', projectId: project.id }))
    .body as WorkItem;
  const loose = (await call('POST', items, ada, { title: 'Projesiz' })).body as WorkItem;
  const comment = (await call('POST', `${items}/${item.id}/comments`, ada, { body: 'Merhaba' }))
    .body as WorkItemComment;
  return { call, ada, gul, workspace, project, other, item, loose, comment };
};

/** Every write of an item, a comment and a project, each with a body that breaks the contract where it takes one. */
const writes = (world: World): readonly [string, string, unknown][] => {
  const base = `/api/workspaces/${world.workspace}`;
  const project = `${base}/projects/${world.project.id}`;
  return [
    ['POST', `${base}/work-items`, { title: '', projectId: world.project.id }],
    ['PATCH', `${base}/work-items/${world.item.id}`, { title: '' }],
    ['DELETE', `${base}/work-items/${world.item.id}`, undefined],
    ['POST', `${base}/work-items/${world.item.id}/comments`, { body: '' }],
    ['PATCH', `${base}/work-item-comments/${world.comment.id}`, { body: '' }],
    ['DELETE', `${base}/work-item-comments/${world.comment.id}`, undefined],
    ['PATCH', project, { name: '' }],
    ['PUT', `${project}/types`, { types: 'none' }],
    ['PUT', `${project}/statuses`, { statuses: 'none' }],
  ];
};

describe('integration: the one write rule of projects (D-371)', () => {
  test('a guest is refused every write as a guest, before the body is read: never a 400 that shows the contract', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const base = `/api/workspaces/${world.workspace}`;
      for (const [method, path, body] of [
        ...writes(world),
        ['POST', `${base}/projects`, { name: '' }] as [string, string, unknown],
        ['DELETE', `${base}/projects/${world.project.id}`, undefined] as [string, string, unknown],
      ]) {
        const answer = await world.call(method, path, world.gul, body);
        expect({ method, path, status: answer.status, code: code(answer) }).toEqual({
          method,
          path,
          status: 403,
          code: 'FORBIDDEN',
        });
      }
      // A guest follows what they read (design §6.7): following is not a change of the project.
      const follow = `${base}/work-items/${world.item.id}/follow`;
      expect((await world.call('PUT', follow, world.gul)).status).toBe(200);
      expect((await world.call('DELETE', follow, world.gul)).status).toBe(200);
    });
  });

  test('every write of an archived project is 409 PROJECT_ARCHIVED, a broken body and a member’s included; its restore and its delete are not', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const base = `/api/workspaces/${world.workspace}`;
      const project = `${base}/projects/${world.project.id}`;
      expect((await world.call('PATCH', project, world.ada, { archived: true })).status).toBe(200);
      const refused: [string, string, unknown][] = [
        ...writes(world),
        // A valid body too: a title, a comment, a follow, an assignee, a finish, a move out and a move in.
        ['PATCH', `${base}/work-items/${world.item.id}`, { title: 'Yeni başlık' }],
        ['PATCH', `${base}/work-items/${world.item.id}`, { state: 'done' }],
        ['PATCH', `${base}/work-items/${world.item.id}`, { assigneeId: world.ada.userId }],
        ['PATCH', `${base}/work-items/${world.item.id}`, { projectId: world.other.id }],
        ['PATCH', `${base}/work-items/${world.loose.id}`, { projectId: world.project.id }],
        ['POST', `${base}/work-items`, { title: 'Yeni', projectId: world.project.id }],
        ['POST', `${base}/work-items/${world.item.id}/comments`, { body: 'Merhaba' }],
        ['PUT', `${base}/work-items/${world.item.id}/follow`, undefined],
        ['DELETE', `${base}/work-items/${world.item.id}/follow`, undefined],
        ['POST', `${base}/work-items/${world.item.id}/reminders`, { id: 'none' }],
        [
          'PATCH',
          `${base}/work-items/${world.item.id}/reminders/${crypto.randomUUID()}`,
          { daysBefore: 99 },
        ],
        ['PATCH', project, { name: 'Yeni ad' }],
      ];
      for (const [method, path, body] of refused) {
        const answer = await world.call(method, path, world.ada, body);
        expect({ method, path, body, status: answer.status, answer: answer.body }).toEqual({
          method,
          path,
          body,
          status: 409,
          answer: {
            error: {
              code: 'PROJECT_ARCHIVED',
              message: 'This project is archived: restore it first.',
            },
          },
        });
      }
      const kept = await db
        .selectFrom('work_items')
        .select(['title', 'state', 'project_id', 'assignee_id'])
        .where('id', '=', world.item.id)
        .executeTakeFirstOrThrow();
      expect(kept).toEqual({
        title: 'İş',
        state: 'open',
        project_id: world.project.id,
        assignee_id: null,
      });
      // Its restore is the way back; then the same writes pass, and a broken body is the contract's 400.
      expect((await world.call('PATCH', project, world.ada, { archived: false })).status).toBe(200);
      const titled = await world.call('PATCH', `${base}/work-items/${world.item.id}`, world.ada, {
        title: 'Yeni başlık',
      });
      expect(titled.status).toBe(200);
      const broken = await world.call('PATCH', `${base}/work-items/${world.item.id}`, world.ada, {
        title: '',
      });
      expect([broken.status, code(broken)]).toEqual([400, 'VALIDATION_FAILED']);
      // Archived again, it can still be deleted whole.
      expect((await world.call('PATCH', project, world.ada, { archived: true })).status).toBe(200);
      expect((await world.call('DELETE', project, world.ada)).status).toBe(204);
    });
  });

  test('an item in no project, and a project in use, are not held by the rule', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const base = `/api/workspaces/${world.workspace}`;
      const archive = `${base}/projects/${world.other.id}`;
      expect((await world.call('PATCH', archive, world.ada, { archived: true })).status).toBe(200);
      const answers = [
        await world.call('PATCH', `${base}/work-items/${world.loose.id}`, world.ada, {
          title: 'Hâlâ projesiz',
        }),
        await world.call('PATCH', `${base}/work-items/${world.item.id}`, world.ada, {
          title: 'Kullanımda',
        }),
        await world.call('POST', `${base}/work-items/${world.item.id}/comments`, world.ada, {
          body: 'Devam',
        }),
      ];
      expect(answers.map((answer) => answer.status)).toEqual([200, 200, 201]);
    });
  });
});
