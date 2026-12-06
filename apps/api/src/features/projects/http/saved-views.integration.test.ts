/**
 * A project's saved views through HTTP (D-377, plan G1.V, views spec v1 §4, §6): personal by default and shared by choice, who
 * may see and change each, the limits, the defaults, the validator the list is read again by, the trail, and what an erased
 * person leaves. Every request is the real application's, on the harness's rolled-back transaction.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, withRollback, type Executor } from '@purlay/db';
import {
  PERSONAL_VIEWS_PER_PERSON_MAX,
  SAVED_VIEW_DEFINITION_MAX_BYTES,
  SHARED_VIEWS_PER_PROJECT_MAX,
  messageId,
  savedViewDefinitionBytes,
  type ProjectDetail,
  type ProjectViews,
  type SavedView,
  type SavedViewDefinition,
} from '@purlay/types';
import { composition } from '../../../composition';
import { createApp } from '../../../ingress/http/app';
import { eraseAccount } from '../../../modules/users/erasure';
import { fixedClock } from '../../../platform/clock';
import { NOW, testDependencies } from '../../../testing/doubles';
import { aSignedInUser, type SignedInUser } from '../../../testing/signed-in';
import { aUniqueSlug } from '../../../testing/users';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const ORIGIN = 'https://purlay.test';
let tick = 0;
const nextClock = (): ReturnType<typeof fixedClock> =>
  fixedClock(new Date(NOW.getTime() + (tick += 5)));
const anId = (): string => messageId(new Date(NOW.getTime() + (tick += 1)));

interface Answer {
  readonly status: number;
  readonly body: unknown;
  readonly etag: string | null;
}

const caller =
  (db: Executor) =>
  async (
    method: string,
    path: string,
    who: SignedInUser,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<Answer> => {
    const app = createApp(testDependencies({ database: db, clock: nextClock(), composition }));
    const sent: Record<string, string> = { cookie: who.cookie, ...headers };
    if (body !== undefined) sent['content-type'] = 'application/json';
    const response = await app.handle(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: sent,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
    const text = await response.text();
    return {
      status: response.status,
      body: text === '' ? null : (JSON.parse(text) as unknown),
      etag: response.headers.get('etag'),
    };
  };

const code = (answer: Answer): unknown =>
  (answer.body as { error?: { code?: string } } | null)?.error?.code;

const outcome = (answer: Answer): { status: number; code: unknown } => ({
  status: answer.status,
  code: code(answer),
});

interface World {
  readonly db: Executor;
  readonly call: ReturnType<typeof caller>;
  /** The owner: an admin of the workspace, who holds `projects.delete-any`. */
  readonly oz: SignedInUser;
  /** A member who leads the project. */
  readonly lea: SignedInUser;
  /** A member who makes views. */
  readonly mel: SignedInUser;
  /** Another member. */
  readonly oli: SignedInUser;
  /** A guest let into projects. */
  readonly gul: SignedInUser;
  /** Somebody of another workspace, who owns it. */
  readonly stranger: SignedInUser;
  readonly workspace: string;
  readonly project: ProjectDetail;
  readonly elsewhere: { readonly workspace: string; readonly project: ProjectDetail };
  /** The project's views path. */
  readonly views: string;
}

const aWorld = async (db: Executor): Promise<World> => {
  const call = caller(db);
  const { id: workspace } = await db
    .insertInto('workspaces')
    .values({ name: 'Görünüm', slug: aUniqueSlug('sv') })
    .returning('id')
    .executeTakeFirstOrThrow();
  const [oz, lea, mel, oli, gul, stranger] = await Promise.all(
    ['oz', 'lea', 'mel', 'oli', 'gul', 'stranger'].map(
      async (name) => await aSignedInUser(db, nextClock(), name),
    ),
  );
  if (
    oz === undefined ||
    lea === undefined ||
    mel === undefined ||
    oli === undefined ||
    gul === undefined ||
    stranger === undefined
  )
    throw new Error('six people');
  await db
    .insertInto('workspace_members')
    .values([
      { workspace_id: workspace, user_id: oz.userId, role: 'owner' },
      { workspace_id: workspace, user_id: lea.userId, role: 'member' },
      { workspace_id: workspace, user_id: mel.userId, role: 'member' },
      { workspace_id: workspace, user_id: oli.userId, role: 'member' },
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
  const project = (
    await call('POST', `/api/workspaces/${workspace}/projects`, oz, {
      templateId: 'simple-list',
      name: 'İzmir',
      leadId: lea.userId,
    })
  ).body as ProjectDetail;
  const { id: otherWorkspace } = await db
    .insertInto('workspaces')
    .values({ name: 'Başka', slug: aUniqueSlug('sv2') })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('workspace_members')
    .values({ workspace_id: otherWorkspace, user_id: stranger.userId, role: 'owner' })
    .execute();
  const otherProject = (
    await call('POST', `/api/workspaces/${otherWorkspace}/projects`, stranger, {
      templateId: 'simple-list',
      name: 'Iğdır',
    })
  ).body as ProjectDetail;
  return {
    db,
    call,
    oz,
    lea,
    mel,
    oli,
    gul,
    stranger,
    workspace,
    project,
    elsewhere: { workspace: otherWorkspace, project: otherProject },
    views: `/api/workspaces/${workspace}/projects/${project.id}/views`,
  };
};

const DEFINITION: SavedViewDefinition = {
  v: 1,
  only: 'mine',
  filter: { priorities: ['urgent', 'high'], due: { kind: 'before', day: '2026-12-31' } },
  group: 'status',
  sort: 'due',
  fields: { hidden: ['priority'] },
};

/** Makes a view and answers it; the make must succeed. */
const made = async (
  world: World,
  who: SignedInUser,
  name: string,
  visibility: 'personal' | 'shared' = 'personal',
  definition: SavedViewDefinition = { v: 1 },
): Promise<SavedView> => {
  const answer = await world.call('POST', world.views, who, {
    id: anId(),
    name,
    kind: 'list',
    visibility,
    definition,
  });
  expect(outcome(answer)).toEqual({ status: 201, code: undefined });
  return answer.body as SavedView;
};

const listOf = async (world: World, who: SignedInUser): Promise<ProjectViews> => {
  const answer = await world.call('GET', world.views, who);
  expect(answer.status).toBe(200);
  return answer.body as ProjectViews;
};

const namesOf = (views: ProjectViews): readonly string[] => views.views.map((view) => view.name);

describe('integration: saved views, made, read, changed and deleted (D-377)', () => {
  test('a view is made personal or shared; the same id again answers it; the list is the shared part, then the caller’s own', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const id = anId();
      const body = {
        id,
        name: '  Bu hafta  ',
        kind: 'board',
        visibility: 'personal',
        definition: DEFINITION,
      };
      const first = await world.call('POST', world.views, world.mel, body);
      expect(first.status).toBe(201);
      const view = first.body as SavedView;
      expect(view).toMatchObject({
        id,
        projectId: world.project.id,
        name: 'Bu hafta',
        kind: 'board',
        visibility: 'personal',
        definition: DEFINITION,
        createdBy: world.mel.userId,
        position: 0,
      });
      // A repeated request makes nothing more and answers the view as it was made.
      const again = await world.call('POST', world.views, world.mel, { ...body, name: 'Other' });
      expect(again.status).toBe(200);
      expect(again.body).toEqual(view);
      // The id of somebody else's view is never answered, nor is it a 500.
      expect(outcome(await world.call('POST', world.views, world.oli, body))).toEqual({
        status: 400,
        code: 'VALIDATION_FAILED',
      });
      await made(world, world.mel, 'Ekip', 'shared');
      await made(world, world.oli, 'Oli’nin');
      await made(world, world.mel, 'İkinci');
      expect(namesOf(await listOf(world, world.mel))).toEqual(['Ekip', 'Bu hafta', 'İkinci']);
      expect(namesOf(await listOf(world, world.oli))).toEqual(['Ekip', 'Oli’nin']);
      // An admin reads nobody's personal views either.
      expect(namesOf(await listOf(world, world.oz))).toEqual(['Ekip']);
    });
  });

  test('the list carries a validator of what the caller is sent: 304 while it holds, 200 after a delete or a default cleared by its key', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const shared = await made(world, world.mel, 'Ekip', 'shared');
      expect(
        (
          await world.call('PUT', `${world.views}/default`, world.lea, {
            scope: 'project',
            viewId: shared.id,
          })
        ).status,
      ).toBe(200);
      const read = await world.call('GET', world.views, world.mel);
      expect(read.etag).toMatch(/^W\/"[0-9a-f]{32}"$/);
      const held = { 'if-none-match': read.etag ?? '' };
      const unchanged = await world.call('GET', world.views, world.mel, undefined, held);
      expect({ status: unchanged.status, body: unchanged.body }).toEqual({
        status: 304,
        body: null,
      });
      // Another person's validator differs once their own part does.
      await made(world, world.oli, 'Oli’nin');
      expect((await world.call('GET', world.views, world.oli, undefined, held)).status).toBe(200);
      expect((await world.call('GET', world.views, world.mel, undefined, held)).status).toBe(304);
      // The delete clears the project's default by its key: the list, and its validator, change.
      expect((await world.call('DELETE', `${world.views}/${shared.id}`, world.mel)).status).toBe(
        204,
      );
      const after = await world.call('GET', world.views, world.mel, undefined, held);
      expect(after.status).toBe(200);
      expect((after.body as ProjectViews).defaults.project).toBeNull();
    });
  });

  test('a rename, a save, a duplicate, a share and a making personal; a save of what it holds keeps its time; a stale save is 409', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const view = await made(world, world.mel, 'Taslak');
      const path = `${world.views}/${view.id}`;
      const same = await world.call('PATCH', path, world.mel, {
        name: 'Taslak',
        definition: { v: 1 },
      });
      expect(same.status).toBe(200);
      expect((same.body as SavedView).updatedAt).toBe(view.updatedAt);
      // A definition of many clauses, saved again in the order it was sent, is the same: jsonb's own key order is not a change.
      const full = await made(world, world.mel, 'Tam', 'shared', DEFINITION);
      const again = await world.call('PATCH', `${world.views}/${full.id}`, world.mel, {
        definition: DEFINITION,
        expectedUpdatedAt: full.updatedAt,
      });
      expect(again.status).toBe(200);
      expect((again.body as SavedView).updatedAt).toBe(full.updatedAt);
      const recorded = await db
        .selectFrom('audit_log')
        .select('action')
        .where('workspace_id', '=', world.workspace)
        .where('action', '=', 'saved_view.updated')
        .execute();
      expect(recorded).toEqual([]);
      expect((await world.call('DELETE', `${world.views}/${full.id}`, world.mel)).status).toBe(204);
      const renamed = await world.call('PATCH', path, world.mel, {
        name: 'Gecikenler',
        definition: DEFINITION,
        kind: 'board',
        expectedUpdatedAt: view.updatedAt,
      });
      expect(renamed.status).toBe(200);
      expect(renamed.body).toMatchObject({
        name: 'Gecikenler',
        kind: 'board',
        definition: DEFINITION,
      });
      // Saved again against the reading it replaced: refused, nothing changed.
      expect(
        outcome(
          await world.call('PATCH', path, world.mel, {
            name: 'Eski',
            expectedUpdatedAt: view.updatedAt,
          }),
        ),
      ).toEqual({ status: 409, code: 'SAVED_VIEW_CHANGED' });
      expect(
        outcome(await world.call('PATCH', path, world.mel, { expectedUpdatedAt: view.updatedAt })),
      ).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
      // A duplicate is the caller's own, of the same type and definition, under the name they give it.
      const copy = await world.call('POST', `${path}/duplicate`, world.mel, {
        id: anId(),
        name: 'Gecikenler kopya',
      });
      expect(copy.status).toBe(201);
      expect(copy.body).toMatchObject({
        visibility: 'personal',
        kind: 'board',
        definition: DEFINITION,
        position: 1,
      });
      // Shared, it is everybody's, last of the shared part; made personal again, the maker's alone.
      const shared = await world.call('PUT', `${path}/shared`, world.mel);
      expect(shared.status).toBe(200);
      expect(namesOf(await listOf(world, world.oli))).toEqual(['Gecikenler']);
      expect((await world.call('PUT', `${path}/shared`, world.mel)).status).toBe(200);
      const back = await world.call('DELETE', `${path}/shared`, world.mel);
      expect(back.status).toBe(200);
      expect(namesOf(back.body as ProjectViews)).toEqual(['Gecikenler kopya', 'Gecikenler']);
      expect(namesOf(await listOf(world, world.oli))).toEqual([]);
    });
  });

  test('a duplicate repeated under its id answers the copy it made, its source deleted since or not; another’s id is refused', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const source = await made(world, world.mel, 'Kaynak', 'shared');
      const path = `${world.views}/${source.id}/duplicate`;
      const ask = { id: anId(), name: 'Kaynak kopya' };
      const first = await world.call('POST', path, world.mel, ask);
      expect(first.status).toBe(201);
      expect((await world.call('POST', path, world.mel, ask)).status).toBe(200);
      expect((await world.call('DELETE', `${world.views}/${source.id}`, world.mel)).status).toBe(
        204,
      );
      // The answer lost on the way and the request sent again after the source went: the copy is there, and is answered.
      const repeated = await world.call('POST', path, world.mel, ask);
      expect({ status: repeated.status, body: repeated.body }).toEqual({
        status: 200,
        body: first.body,
      });
      // Somebody else naming that id is answered as a make under another's id is, and is sent nothing of the copy.
      const other = await world.call('POST', path, world.oli, ask);
      expect(outcome(other)).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
      expect(JSON.stringify(other.body)).not.toContain('Kaynak kopya');
      // A new id of a deleted source is the source not found, as before.
      expect(
        outcome(await world.call('POST', path, world.mel, { id: anId(), name: 'Yeni' })),
      ).toEqual({ status: 404, code: 'SAVED_VIEW_NOT_FOUND' });
    });
  });

  test('shared views follow the lead’s order, a person’s own their own; an order that is not the part as it stands is 409', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const [a, b, c] = [
        await made(world, world.mel, 'A', 'shared'),
        await made(world, world.oli, 'B', 'shared'),
        await made(world, world.mel, 'C', 'shared'),
      ];
      const order = `${world.views}/order`;
      const reordered = await world.call('PUT', order, world.lea, {
        visibility: 'shared',
        ids: [c.id, a.id, b.id],
      });
      expect(reordered.status).toBe(200);
      expect(namesOf(reordered.body as ProjectViews)).toEqual(['C', 'A', 'B']);
      expect(namesOf(await listOf(world, world.oli))).toEqual(['C', 'A', 'B']);
      expect(
        outcome(
          await world.call('PUT', order, world.lea, { visibility: 'shared', ids: [c.id, a.id] }),
        ),
      ).toEqual({ status: 409, code: 'SAVED_VIEW_CHANGED' });
      const mine = [await made(world, world.oli, 'X'), await made(world, world.oli, 'Y')];
      const own = await world.call('PUT', order, world.oli, {
        visibility: 'personal',
        ids: [mine[1]?.id, mine[0]?.id],
      });
      expect(namesOf(own.body as ProjectViews)).toEqual(['C', 'A', 'B', 'Y', 'X']);
      // Somebody else's order is not theirs to give: their own part holds none of these.
      expect(
        outcome(
          await world.call('PUT', order, world.mel, {
            visibility: 'personal',
            ids: [mine[0]?.id, mine[1]?.id],
          }),
        ),
      ).toEqual({ status: 409, code: 'SAVED_VIEW_CHANGED' });
    });
  });

  test('defaults: a person’s own and the project’s, a standard view or a saved one; a project opens on shared views only', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const shared = await made(world, world.mel, 'Ekip', 'shared');
      const mine = await made(world, world.mel, 'Benim');
      const path = `${world.views}/default`;
      const own = await world.call('PUT', path, world.mel, { scope: 'me', viewId: mine.id });
      expect((own.body as ProjectViews).defaults).toEqual({
        project: null,
        mine: { viewId: mine.id },
      });
      const project = await world.call('PUT', path, world.lea, { scope: 'project', kind: 'board' });
      expect((project.body as ProjectViews).defaults).toEqual({
        project: { kind: 'board' },
        mine: null,
      });
      expect((await listOf(world, world.mel)).defaults).toEqual({
        project: { kind: 'board' },
        mine: { viewId: mine.id },
      });
      // A personal view is never a project's default, its maker's own included; another's is not there.
      expect(
        outcome(await world.call('PUT', path, world.oz, { scope: 'project', viewId: mine.id })),
      ).toEqual({ status: 404, code: 'SAVED_VIEW_NOT_FOUND' });
      await db
        .updateTable('projects')
        .set({ lead_id: world.mel.userId })
        .where('id', '=', world.project.id)
        .execute();
      expect(
        outcome(await world.call('PUT', path, world.mel, { scope: 'project', viewId: mine.id })),
      ).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
      expect(
        (await world.call('PUT', path, world.mel, { scope: 'project', viewId: shared.id })).status,
      ).toBe(200);
      // Made personal, a shared view stops being the project's default and anybody else's.
      expect(
        (await world.call('PUT', path, world.oli, { scope: 'me', viewId: shared.id })).status,
      ).toBe(200);
      expect(
        (await world.call('DELETE', `${world.views}/${shared.id}/shared`, world.mel)).status,
      ).toBe(200);
      expect((await listOf(world, world.oli)).defaults).toEqual({ project: null, mine: null });
      // Cleared, a person's default is none.
      const cleared = await world.call('PUT', path, world.mel, { scope: 'me' });
      expect((cleared.body as ProjectViews).defaults.mine).toBeNull();
      // A kind not built yet is refused by the contract.
      expect(
        outcome(await world.call('PUT', path, world.mel, { scope: 'me', kind: 'timeline' })),
      ).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
    });
  });
});

describe('integration: who may do what with a saved view (spec §4, D-371)', () => {
  test('a personal view is its maker’s alone: anybody else, an admin and the lead included, is answered as if it were not there', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const mine = await made(world, world.mel, 'Benim');
      const path = `${world.views}/${mine.id}`;
      for (const who of [world.oli, world.lea, world.oz]) {
        for (const [method, to, body] of [
          ['PATCH', path, { name: 'Ele geçti' }],
          ['DELETE', path, undefined],
          ['PUT', `${path}/shared`, undefined],
          ['DELETE', `${path}/shared`, undefined],
          ['POST', `${path}/duplicate`, { id: anId(), name: 'Kopya' }],
          ['PUT', `${world.views}/default`, { scope: 'me', viewId: mine.id }],
        ] as const) {
          expect({
            who: who.username,
            method,
            to,
            ...outcome(await world.call(method, to, who, body)),
          }).toEqual({
            who: who.username,
            method,
            to,
            status: 404,
            code: 'SAVED_VIEW_NOT_FOUND',
          });
        }
      }
    });
  });

  test('a shared view is changed and deleted by whoever shared it, the lead or an admin, and made personal by its maker alone; any other member is refused', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const shared = await made(world, world.mel, 'Ekip', 'shared');
      const path = `${world.views}/${shared.id}`;
      // Another member sees it, copies it and makes it their default, and changes nothing of it.
      expect(
        (
          await world.call('POST', `${path}/duplicate`, world.oli, {
            id: anId(),
            name: 'Benim kopyam',
          })
        ).status,
      ).toBe(201);
      expect(
        (
          await world.call('PUT', `${world.views}/default`, world.oli, {
            scope: 'me',
            viewId: shared.id,
          })
        ).status,
      ).toBe(200);
      for (const [method, to, body] of [
        ['PATCH', path, { name: 'Ele geçti' }],
        ['DELETE', path, undefined],
        ['DELETE', `${path}/shared`, undefined],
        ['PUT', `${world.views}/order`, { visibility: 'shared', ids: [shared.id] }],
        ['PUT', `${world.views}/default`, { scope: 'project', viewId: shared.id }],
      ] as const) {
        expect({ method, to, ...outcome(await world.call(method, to, world.oli, body)) }).toEqual({
          method,
          to,
          status: 403,
          code: 'FORBIDDEN',
        });
      }
      // The lead and an admin change it; its maker too.
      expect((await world.call('PATCH', path, world.lea, { name: 'Sorumlunun' })).status).toBe(200);
      expect((await world.call('PATCH', path, world.oz, { name: 'Yöneticinin' })).status).toBe(200);
      expect((await world.call('PATCH', path, world.mel, { name: 'Ekip' })).status).toBe(200);
      expect(
        (
          await world.call('PUT', `${world.views}/order`, world.oz, {
            visibility: 'shared',
            ids: [shared.id],
          })
        ).status,
      ).toBe(200);
      // Only its maker makes it personal: the lead and an admin delete it instead, and learn nothing of the maker's own part.
      for (const who of [world.lea, world.oz])
        expect(outcome(await world.call('DELETE', `${path}/shared`, who))).toEqual({
          status: 403,
          code: 'FORBIDDEN',
        });
      const unshared = await world.call('DELETE', `${path}/shared`, world.mel);
      expect(unshared.status).toBe(200);
      expect(namesOf(unshared.body as ProjectViews)).toEqual(['Ekip']);
      expect(namesOf(await listOf(world, world.lea))).toEqual([]);
      // Shared again by its maker, then deleted by an admin.
      expect((await world.call('PUT', `${path}/shared`, world.mel)).status).toBe(200);
      expect((await world.call('DELETE', path, world.oz)).status).toBe(204);
      expect(namesOf(await listOf(world, world.mel))).toEqual([]);
    });
  });

  test('a guest reads the shared views and is refused every write as a guest, before the body is read', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const shared = await made(world, world.mel, 'Ekip', 'shared');
      expect(namesOf(await listOf(world, world.gul))).toEqual(['Ekip']);
      const path = `${world.views}/${shared.id}`;
      for (const [method, to, body] of [
        [
          'POST',
          world.views,
          { id: anId(), name: 'Konuk', kind: 'list', visibility: 'personal', definition: { v: 1 } },
        ],
        ['POST', world.views, { name: '' }],
        ['PATCH', path, { name: '' }],
        ['DELETE', path, undefined],
        ['POST', `${path}/duplicate`, { id: anId(), name: 'Kopya' }],
        ['PUT', `${path}/shared`, undefined],
        ['DELETE', `${path}/shared`, undefined],
        ['PUT', `${world.views}/order`, { visibility: 'shared', ids: [] }],
        ['PUT', `${world.views}/default`, { scope: 'me', kind: 'board' }],
      ] as const) {
        expect({ method, to, ...outcome(await world.call(method, to, world.gul, body)) }).toEqual({
          method,
          to,
          status: 403,
          code: 'FORBIDDEN',
        });
      }
    });
  });

  test('a guest keeps no saved view and no default: a member made a guest reads the shared views and the project’s default only', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const shared = await made(world, world.mel, 'Ekip', 'shared');
      const own = await made(world, world.oli, 'Benim');
      const lead = await world.call('PUT', `${world.views}/default`, world.lea, {
        scope: 'project',
        viewId: shared.id,
      });
      expect(lead.status).toBe(200);
      const mine = await world.call('PUT', `${world.views}/default`, world.oli, {
        scope: 'me',
        viewId: own.id,
      });
      expect(mine.status).toBe(200);
      const before = await world.call('GET', world.views, world.oli);
      expect(namesOf(before.body as ProjectViews)).toEqual(['Ekip', 'Benim']);
      await db
        .updateTable('workspace_members')
        .set({
          access_kind: 'guest',
          guest_since: new Date(0),
          guest_expires_at: null,
          guest_modules: ['projects'],
        })
        .where('workspace_id', '=', world.workspace)
        .where('user_id', '=', world.oli.userId)
        .execute();
      const after = await world.call('GET', world.views, world.oli, undefined, {
        'if-none-match': before.etag ?? '',
      });
      expect(after.status).toBe(200);
      expect(after.body).toEqual({
        views: [shared],
        defaults: { project: { viewId: shared.id }, mine: null },
      });
      // A guest from the start reads the same: the project's shared part and its default, nothing of their own.
      expect(await listOf(world, world.gul)).toEqual({
        views: [shared],
        defaults: { project: { viewId: shared.id }, mine: null },
      });
    });
  });

  test('an archived project’s views are read and never changed, whatever the body; restored, they change again', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const shared = await made(world, world.mel, 'Ekip', 'shared');
      const project = `/api/workspaces/${world.workspace}/projects/${world.project.id}`;
      expect((await world.call('PATCH', project, world.oz, { archived: true })).status).toBe(200);
      expect(namesOf(await listOf(world, world.mel))).toEqual(['Ekip']);
      const path = `${world.views}/${shared.id}`;
      for (const [method, to, body] of [
        [
          'POST',
          world.views,
          { id: anId(), name: 'Yeni', kind: 'list', visibility: 'personal', definition: { v: 1 } },
        ],
        ['POST', world.views, { name: '' }],
        ['PATCH', path, { name: 'Değişti' }],
        ['DELETE', path, undefined],
        ['POST', `${path}/duplicate`, { id: anId(), name: 'Kopya' }],
        ['DELETE', `${path}/shared`, undefined],
        ['PUT', `${world.views}/order`, { visibility: 'shared', ids: [shared.id] }],
        ['PUT', `${world.views}/default`, { scope: 'me', kind: 'board' }],
      ] as const) {
        expect({ method, to, ...outcome(await world.call(method, to, world.mel, body)) }).toEqual({
          method,
          to,
          status: 409,
          code: 'PROJECT_ARCHIVED',
        });
      }
      expect((await world.call('PATCH', project, world.oz, { archived: false })).status).toBe(200);
      expect((await world.call('PATCH', path, world.mel, { name: 'Değişti' })).status).toBe(200);
    });
  });

  test('across a workspace the views are as absent as a project that never was', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const shared = await made(world, world.mel, 'Ekip', 'shared');
      // A stranger names this workspace: not theirs.
      expect(outcome(await world.call('GET', world.views, world.stranger))).toEqual({
        status: 404,
        code: 'WORKSPACE_NOT_FOUND',
      });
      // A member names another workspace's project under their own: not there.
      const foreign = `/api/workspaces/${world.workspace}/projects/${world.elsewhere.project.id}/views`;
      expect(outcome(await world.call('GET', foreign, world.mel))).toEqual({
        status: 404,
        code: 'PROJECT_NOT_FOUND',
      });
      expect(
        outcome(
          await world.call('POST', foreign, world.mel, {
            id: anId(),
            name: 'Sızma',
            kind: 'list',
            visibility: 'shared',
            definition: { v: 1 },
          }),
        ),
      ).toEqual({ status: 404, code: 'PROJECT_NOT_FOUND' });
      // A view of this project named under the other: not there.
      const stranger = `/api/workspaces/${world.elsewhere.workspace}/projects/${world.elsewhere.project.id}/views`;
      expect(
        outcome(
          await world.call('PATCH', `${stranger}/${shared.id}`, world.stranger, { name: 'Sızma' }),
        ),
      ).toEqual({ status: 404, code: 'SAVED_VIEW_NOT_FOUND' });
      expect(
        outcome(
          await world.call('PUT', `${stranger}/default`, world.stranger, {
            scope: 'project',
            viewId: shared.id,
          }),
        ),
      ).toEqual({ status: 404, code: 'SAVED_VIEW_NOT_FOUND' });
      // Ids that are no ids are a 404 of what they name, never a 500.
      expect(
        outcome(
          await world.call(
            'GET',
            `/api/workspaces/${world.workspace}/projects/not-a-uuid/views`,
            world.mel,
          ),
        ),
      ).toEqual({ status: 404, code: 'PROJECT_NOT_FOUND' });
      expect(outcome(await world.call('DELETE', `${world.views}/not-a-uuid`, world.mel))).toEqual({
        status: 404,
        code: 'SAVED_VIEW_NOT_FOUND',
      });
    });
  });
});

describe('integration: the limits of a saved view (spec §4)', () => {
  test('names: at most 60 characters, counted as characters; never a standard view’s; one in a part, compared by one folding', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const make = async (
        name: string,
        visibility: 'personal' | 'shared' = 'personal',
      ): Promise<Answer> =>
        await world.call('POST', world.views, world.mel, {
          id: anId(),
          name,
          kind: 'list',
          visibility,
          definition: { v: 1 },
        });
      expect((await make(`${'ş'.repeat(58)}🚀`)).status).toBe(201);
      expect(outcome(await make('ğ'.repeat(61)))).toEqual({
        status: 400,
        code: 'VALIDATION_FAILED',
      });
      expect(outcome(await make('Bad‮name'))).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
      for (const standard of ['List', 'board', 'LİSTE', 'pano', 'Zaman  çizelgesi', 'iş yükü'])
        expect({ standard, ...outcome(await make(standard)) }).toEqual({
          standard,
          status: 409,
          code: 'SAVED_VIEW_NAME_TAKEN',
        });
      expect((await make('İstanbul')).status).toBe(201);
      for (const same of ['istanbul', 'ISTANBUL', 'ıstanbul', ' İstanbul ', 'I\u0307stanbul'])
        expect({ same, ...outcome(await make(same)) }).toEqual({
          same,
          status: 409,
          code: 'SAVED_VIEW_NAME_TAKEN',
        });
      // A name NFKC spells out past what the table keys is refused by name, never a 500 (one ligature is eighteen letters).
      expect(outcome(await make('\uFDFA'.repeat(60)))).toEqual({
        status: 400,
        code: 'VALIDATION_FAILED',
      });
      // Another part may hold the same name: the shared views, and another person's own.
      expect((await make('İstanbul', 'shared')).status).toBe(201);
      expect(
        (
          await world.call('POST', world.views, world.oli, {
            id: anId(),
            name: 'istanbul',
            kind: 'list',
            visibility: 'personal',
            definition: { v: 1 },
          })
        ).status,
      ).toBe(201);
      // A rename and a share are held to the same.
      const other = (await make('Ankara')).body as SavedView;
      expect(
        outcome(
          await world.call('PATCH', `${world.views}/${other.id}`, world.mel, { name: 'ISTANBUL' }),
        ),
      ).toEqual({ status: 409, code: 'SAVED_VIEW_NAME_TAKEN' });
      const twin = (await make('Ekip')).body as SavedView;
      await made(world, world.oli, 'ekip', 'shared');
      expect(
        outcome(await world.call('PUT', `${world.views}/${twin.id}/shared`, world.mel)),
      ).toEqual({
        status: 409,
        code: 'SAVED_VIEW_NAME_TAKEN',
      });
    });
  });

  test('names: an invisible character (a zero-width space, a soft hyphen, a joiner) neither makes a name new nor stays at its edges', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const make = async (name: string): Promise<Answer> =>
        await world.call('POST', world.views, world.mel, {
          id: anId(),
          name,
          kind: 'list',
          visibility: 'personal',
          definition: { v: 1 },
        });
      for (const standard of ['List​', 'Li­st', '⁠Pano', 'Tak‍vim', '﻿Board'])
        expect({ standard, ...outcome(await make(standard)) }).toEqual({
          standard,
          status: 409,
          code: 'SAVED_VIEW_NAME_TAKEN',
        });
      expect((await make('Ekip')).status).toBe(201);
      for (const same of ['Ek​ip', 'E­kip', 'Ekip‌', '​EKİP'])
        expect({ same, ...outcome(await make(same)) }).toEqual({
          same,
          status: 409,
          code: 'SAVED_VIEW_NAME_TAKEN',
        });
      const trimmed = await make('​ Çalışma­ ');
      expect(trimmed.status).toBe(201);
      expect((trimmed.body as SavedView).name).toBe('Çalışma');
      const ankara = (await make('Ankara')).body as SavedView;
      expect(
        outcome(
          await world.call('PATCH', `${world.views}/${ankara.id}`, world.mel, {
            name: 'Ç​alışma',
          }),
        ),
      ).toEqual({ status: 409, code: 'SAVED_VIEW_NAME_TAKEN' });
      // Turkish letters and an emoji's joiner inside a name stay as written.
      const family = await make('Aile 👨‍👩‍👧 ğüşöç');
      expect((family.body as SavedView).name).toBe('Aile 👨‍👩‍👧 ğüşöç');
    });
  });

  test('a definition: version 1, nothing but its clauses, at most the bytes it is held to, stored at exactly that', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const make = async (definition: unknown): Promise<Answer> =>
        await world.call('POST', world.views, world.mel, {
          id: anId(),
          name: `Görünüm ${String(tick)}`,
          kind: 'list',
          visibility: 'personal',
          definition,
        });
      expect(outcome(await make({ v: 2 }))).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
      expect(outcome(await make({ v: 1, colour: 'red' }))).toEqual({
        status: 400,
        code: 'VALIDATION_FAILED',
      });
      expect(outcome(await make({ v: 1, sort: 'remaining' }))).toEqual({
        status: 400,
        code: 'VALIDATION_FAILED',
      });
      expect(outcome(await make({ v: 1, filter: { statuses: ['not-an-id'] } }))).toEqual({
        status: 400,
        code: 'VALIDATION_FAILED',
      });
      // A definition of exactly the bound is stored; one byte more is refused on `definition` by name, never by the table.
      const people = (count: number): string[] =>
        Array.from(
          { length: count },
          (_, at) => `00000000-0000-7000-8000-${String(at).padStart(12, '0')}`,
        );
      // Two hidden fields of one to thirty-two letters each give sixty-two bytes of room, more than one person's forty.
      const shaped = (count: number, first: number, second: number): SavedViewDefinition => ({
        v: 1,
        filter: { statuses: people(12), types: people(12), assignees: people(count) },
        fields: { hidden: [`p${'a'.repeat(first - 1)}`, `q${'a'.repeat(second - 1)}`] },
      });
      const atBytes = (bytes: number): SavedViewDefinition => {
        for (let count = 100; count >= 0; count -= 1) {
          const room = bytes - savedViewDefinitionBytes(shaped(count, 1, 1));
          if (room < 0 || room > 62) continue;
          const first = 1 + Math.min(31, room);
          return shaped(count, first, 1 + room - (first - 1));
        }
        throw new Error(`no definition of ${String(bytes)} bytes`);
      };
      const exact = atBytes(SAVED_VIEW_DEFINITION_MAX_BYTES);
      expect(savedViewDefinitionBytes(exact)).toBe(SAVED_VIEW_DEFINITION_MAX_BYTES);
      expect((await make(exact)).status).toBe(201);
      const over = atBytes(SAVED_VIEW_DEFINITION_MAX_BYTES + 1);
      expect(savedViewDefinitionBytes(over)).toBe(SAVED_VIEW_DEFINITION_MAX_BYTES + 1);
      const refused = await make(over);
      expect(outcome(refused)).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
      expect(refused.body).toMatchObject({
        error: { details: { fields: { definition: expect.any(String) as string } } },
      });
    });
  });

  test('fifty personal views a person and fifty shared a project: the next is SAVED_VIEWS_LIMIT, a share into a full part too', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const fill = async (owner: string | null, count: number, prefix: string): Promise<void> => {
        await db
          .insertInto('project_saved_views')
          .values(
            Array.from({ length: count }, (_, at) => ({
              id: anId(),
              workspace_id: world.workspace,
              project_id: world.project.id,
              visibility: owner === null ? 'shared' : 'personal',
              owner_id: owner,
              created_by: world.mel.userId,
              name: `${prefix} ${String(at)}`,
              name_key: `${prefix} ${String(at)}`,
              kind: 'list',
              definition: JSON.stringify({ v: 1 }),
              position: at,
            })),
          )
          .execute();
      };
      await fill(world.mel.userId, PERSONAL_VIEWS_PER_PERSON_MAX - 1, 'kişisel');
      await made(world, world.mel, 'Son');
      const past = await world.call('POST', world.views, world.mel, {
        id: anId(),
        name: 'Fazla',
        kind: 'list',
        visibility: 'personal',
        definition: { v: 1 },
      });
      expect(outcome(past)).toEqual({ status: 409, code: 'SAVED_VIEWS_LIMIT' });
      expect(
        outcome(
          await world.call(
            'POST',
            `${world.views}/${(await listOf(world, world.mel)).views[0]?.id ?? ''}/duplicate`,
            world.mel,
            {
              id: anId(),
              name: 'Kopya',
            },
          ),
        ),
      ).toEqual({ status: 409, code: 'SAVED_VIEWS_LIMIT' });
      // Another person's own part is theirs to fill.
      expect((await made(world, world.oli, 'Fazla')).name).toBe('Fazla');
      await fill(null, SHARED_VIEWS_PER_PROJECT_MAX, 'ortak');
      expect(
        outcome(
          await world.call('POST', world.views, world.oli, {
            id: anId(),
            name: 'Bir fazla',
            kind: 'list',
            visibility: 'shared',
            definition: { v: 1 },
          }),
        ),
      ).toEqual({ status: 409, code: 'SAVED_VIEWS_LIMIT' });
      const olis = (await listOf(world, world.oli)).views.find((view) => view.name === 'Fazla');
      expect(
        outcome(await world.call('PUT', `${world.views}/${olis?.id ?? ''}/shared`, world.oli)),
      ).toEqual({
        status: 409,
        code: 'SAVED_VIEWS_LIMIT',
      });
    });
  });
});

describe('integration: what a saved view leaves on the trail, and of an erased person', () => {
  test('a shared view’s make, save, share, making personal and delete are on the trail, by its name; a personal view is never', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const mine = await made(world, world.mel, 'Gizli');
      await world.call('PATCH', `${world.views}/${mine.id}`, world.mel, { name: 'Hâlâ gizli' });
      const shared = await made(world, world.mel, 'Ekip', 'shared');
      const path = `${world.views}/${shared.id}`;
      await world.call('PATCH', path, world.lea, { name: 'Ekibin' });
      await world.call('PATCH', path, world.lea, { definition: DEFINITION });
      await world.call('DELETE', `${path}/shared`, world.mel);
      await world.call('PUT', `${path}/shared`, world.mel);
      await world.call('DELETE', path, world.oz);
      const trail = await db
        .selectFrom('audit_log')
        .select(['action', 'actor_user_id', 'target_type', 'target_id', 'metadata'])
        .where('workspace_id', '=', world.workspace)
        .where('action', 'like', 'saved_view.%')
        .orderBy('created_at')
        .orderBy('id')
        .execute();
      const view = shared.id;
      const target = { target_type: 'project', target_id: world.project.id };
      expect(trail).toEqual([
        {
          action: 'saved_view.created',
          actor_user_id: world.mel.userId,
          ...target,
          metadata: { view, name: 'Ekip' },
        },
        {
          action: 'saved_view.updated',
          actor_user_id: world.lea.userId,
          ...target,
          metadata: { view, name: 'Ekibin', from: 'Ekip' },
        },
        {
          action: 'saved_view.updated',
          actor_user_id: world.lea.userId,
          ...target,
          metadata: { view, name: 'Ekibin' },
        },
        {
          action: 'saved_view.shared',
          actor_user_id: world.mel.userId,
          ...target,
          metadata: { view, name: 'Ekibin', to: 'false' },
        },
        {
          action: 'saved_view.shared',
          actor_user_id: world.mel.userId,
          ...target,
          metadata: { view, name: 'Ekibin', to: 'true' },
        },
        {
          action: 'saved_view.deleted',
          actor_user_id: world.oz.userId,
          ...target,
          metadata: { view, name: 'Ekibin' },
        },
      ]);
      expect(JSON.stringify(trail)).not.toContain('gizli');
    });
  });

  test('erasing a person deletes their own views and default views; a view they shared stays the project’s, under the anonymised account', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const mine = await made(world, world.mel, 'Benim');
      const shared = await made(world, world.mel, 'Ekip', 'shared');
      await world.call('PUT', `${world.views}/default`, world.mel, {
        scope: 'me',
        viewId: mine.id,
      });
      await world.call('PUT', `${world.views}/default`, world.oli, {
        scope: 'me',
        viewId: shared.id,
      });
      const before = await db
        .selectFrom('users')
        .select('username')
        .where('id', '=', world.mel.userId)
        .executeTakeFirstOrThrow();
      await eraseAccount(
        db,
        nextClock(),
        { userId: world.mel.userId, sessionId: world.mel.sessionId },
        before.username,
        composition.userErased,
      );
      const rows = await db
        .selectFrom('project_saved_views')
        .select(['id', 'created_by'])
        .where('project_id', '=', world.project.id)
        .execute();
      expect(rows).toEqual([{ id: shared.id, created_by: world.mel.userId }]);
      const prefs = await db
        .selectFrom('project_view_prefs')
        .select(['user_id', 'default_view_id'])
        .where('project_id', '=', world.project.id)
        .execute();
      expect(prefs).toEqual([{ user_id: world.oli.userId, default_view_id: shared.id }]);
      // Nobody hands it to the anonymised account: it stays shared until the lead or an admin deletes it.
      expect(
        outcome(await world.call('DELETE', `${world.views}/${shared.id}/shared`, world.lea)),
      ).toEqual({ status: 403, code: 'FORBIDDEN' });
      expect(namesOf(await listOf(world, world.oli))).toEqual(['Ekip']);
    });
  });
});

/**
 * G9.6 V2, open: the Undo of a delete makes the view again with `POST` under its id (D-377), which cannot bring back what the
 * delete took and the server never kept. `test.failing` holds each case red-by-design until the owner chooses how Undo restores a
 * view: a failing case that starts to pass fails the run, so a fix flips these to `test`.
 */
describe('integration: an undone delete brings the view back as it was (G9.6 V2, open)', () => {
  /** The client's Undo, as `use-view-bar.tsx` sends it: the same id, name, kind, visibility and definition. */
  const undo = async (world: World, who: SignedInUser, view: SavedView): Promise<Answer> =>
    await world.call('POST', world.views, who, {
      id: view.id,
      name: view.name,
      kind: view.kind,
      visibility: view.visibility,
      definition: view.definition,
    });

  test.failing(
    'the lead deletes Mel’s shared view and undoes it: Mel still made it, in its place, and Oli’s own default still names it',
    async () => {
      await withRollback(async (db) => {
        const world = await aWorld(db);
        const melsView = await made(world, world.mel, 'Mel’in görünümü', 'shared');
        await made(world, world.mel, 'Sonraki', 'shared');
        expect(
          (
            await world.call('PUT', `${world.views}/default`, world.oli, {
              scope: 'me',
              viewId: melsView.id,
            })
          ).status,
        ).toBe(200);
        expect(
          (await world.call('DELETE', `${world.views}/${melsView.id}`, world.lea)).status,
        ).toBe(204);
        expect((await undo(world, world.lea, melsView)).status).toBe(201);
        const back = (await listOf(world, world.lea)).views.find((view) => view.id === melsView.id);
        expect({ createdBy: back?.createdBy, position: back?.position }).toEqual({
          createdBy: world.mel.userId,
          position: melsView.position,
        });
        expect((await listOf(world, world.oli)).defaults.mine).toEqual({ viewId: melsView.id });
      });
    },
  );

  test.failing(
    'Mel, who is not the lead, deletes her shared view that the project opens on and undoes it: the project opens on it again',
    async () => {
      await withRollback(async (db) => {
        const world = await aWorld(db);
        const melsView = await made(world, world.mel, 'Ekip görünümü', 'shared');
        expect(
          (
            await world.call('PUT', `${world.views}/default`, world.lea, {
              scope: 'project',
              viewId: melsView.id,
            })
          ).status,
        ).toBe(200);
        expect(
          (await world.call('DELETE', `${world.views}/${melsView.id}`, world.mel)).status,
        ).toBe(204);
        expect((await undo(world, world.mel, melsView)).status).toBe(201);
        // The client sets the project's default again, as Mel: refused, as she does not steer the project.
        expect(
          (
            await world.call('PUT', `${world.views}/default`, world.mel, {
              scope: 'project',
              viewId: melsView.id,
            })
          ).status,
        ).toBe(200);
        expect((await listOf(world, world.oli)).defaults.project).toEqual({ viewId: melsView.id });
      });
    },
  );
});
