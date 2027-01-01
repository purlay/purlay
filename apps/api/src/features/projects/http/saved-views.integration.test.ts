/**
 * A project's saved views through HTTP (D-377, plan G1.V, views spec v1 §4, §6): personal by default and shared by choice, who
 * may see and change each, the limits, the defaults, the validator the list is read again by, the trail, and what an erased
 * person leaves. Every request is the real application's, on the harness's rolled-back transaction.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, sql, withRollback, type Executor } from '@purlay/db';
import {
  PERSONAL_VIEWS_PER_PERSON_MAX,
  SAVED_VIEW_DEFINITION_MAX_BYTES,
  SAVED_VIEW_HIDDEN_LANES_MAX,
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
import { PASSWORDS_ONLY } from '../../../testing/passwords-only';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const ORIGIN = 'https://purlay.test';
/** The query of the runbook of a rollback under D-542, word for word (`scripts/saved-view-rollback.test.ts` holds the two alike). */
const VIEWS_OLDER_RELEASES_HIDE = `
SELECT visibility, count(*)
FROM project_saved_views
WHERE definition ? 'subgroup'
   OR definition -> 'filter' ?| ARRAY['any', 'start', 'makers', 'estimate']
   OR definition #>> '{filter,due,kind}' = 'range'
   OR definition #> '{filter,labels}' @> '[null]'
   OR jsonb_path_exists(definition, '$.filter.fields[*].dates[*] ? (@ == "today" || @ == "next_week")')
   OR EXISTS (SELECT FROM jsonb_object_keys(definition -> 'calcs') AS key WHERE key NOT LIKE 'f:%')
GROUP BY visibility;
`;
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
  // A Board view's cards' density (D-394), additive: kept and answered as any clause is.
  density: 'spacious',
  // A Board view's hidden columns by key and its empty ones hidden (D-464), additive: kept and answered as any clause is.
  lanes: { hidden: ['01900000-0000-7000-8000-000000000001', 'nobody'], empty: 'hidden' },
  // A List view's calculations under its fields (D-457, F8), additive: kept and answered as any clause is; a field's kind is
  // not the server's to check, so a calculation stays whatever the field became.
  calcs: {
    'f:01900000-0000-7000-8000-0000000000f1': 'average',
    'f:01900000-0000-7000-8000-0000000000f2': 'none',
    'f:01900000-0000-7000-8000-0000000000f3': 'empty',
  },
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
        outcome(await world.call('PUT', path, world.mel, { scope: 'me', kind: 'workload' })),
      ).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
    });
  });

  test('Timeline and Calendar views are saved, listed and made a default; Workload is refused (D-397)', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      for (const kind of ['timeline', 'calendar'] as const) {
        const answer = await world.call('POST', world.views, world.mel, {
          id: anId(),
          name: `Plan ${kind}`,
          kind,
          visibility: 'personal',
          definition: { v: 1 },
        });
        expect({ kind, ...outcome(answer) }).toEqual({ kind, status: 201, code: undefined });
        expect((answer.body as SavedView).kind).toBe(kind);
        const standard = await world.call('PUT', `${world.views}/default`, world.mel, {
          scope: 'me',
          kind,
        });
        expect({ kind, status: standard.status }).toEqual({ kind, status: 200 });
      }
      expect((await listOf(world, world.mel)).views.map((view) => view.kind).toSorted()).toEqual([
        'calendar',
        'timeline',
      ]);
      const workload = await world.call('POST', world.views, world.mel, {
        id: anId(),
        name: 'Yük',
        kind: 'workload',
        visibility: 'personal',
        definition: { v: 1 },
      });
      expect(outcome(workload)).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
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
      // An id this workspace made, named as a copy's id in the other: that row is not the other workspace's to read, so the
      // copy is judged as under a free id, and a source that is not there is the answer, not this workspace's taken id.
      expect(
        outcome(
          await world.call('POST', `${stranger}/${anId()}/duplicate`, world.stranger, {
            id: shared.id,
            name: 'Sızma',
          }),
        ),
      ).toEqual({ status: 404, code: 'SAVED_VIEW_NOT_FOUND' });
      // A make under that id goes as far as the write, which meets the id on its key: refused on `id`, as any taken id
      // is, never a 500, and nothing of this workspace's view is sent.
      const taken = await world.call('POST', stranger, world.stranger, {
        id: shared.id,
        name: 'Sızma',
        kind: 'list',
        visibility: 'shared',
        definition: { v: 1 },
      });
      expect(outcome(taken)).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
      expect(JSON.stringify(taken.body)).not.toContain('Ekip');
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
      // The design's word for the middle density is not one the contract takes: comfortable is.
      expect(outcome(await make({ v: 1, density: 'default' }))).toEqual({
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

  test('the List table’s sorts, columns and widths are kept as sent, version 1 still; what cannot be one order is refused on definition (D-431)', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const make = async (definition: unknown): Promise<Answer> =>
        await world.call('POST', world.views, world.mel, {
          id: anId(),
          name: `Tablo ${String(tick)}`,
          kind: 'list',
          visibility: 'personal',
          definition,
        });
      const table: SavedViewDefinition = {
        v: 1,
        group: 'due',
        sorts: [
          { key: 'priority', dir: 'desc' },
          { key: 'estimate', dir: 'asc' },
          { key: 'createdBy', dir: 'asc' },
        ],
        columns: { order: ['title', 'status', 'due'], widths: { title: 440, due: 32 } },
      };
      const first = await make(table);
      expect(outcome(first)).toEqual({ status: 201, code: undefined });
      const view = first.body as SavedView;
      expect(view.definition).toEqual(table);
      const stored = await db
        .selectFrom('project_saved_views')
        .select('definition')
        .where('id', '=', view.id)
        .executeTakeFirstOrThrow();
      expect(stored.definition).toEqual<unknown>(table);
      expect((await listOf(world, world.mel)).views.map((each) => each.definition)).toEqual([
        table,
      ]);
      // Saved again with one sort in its natural direction: the chain is gone, nothing of it left beside the sort.
      const saved = await world.call('PATCH', `${world.views}/${view.id}`, world.mel, {
        definition: { v: 1, sort: 'title', columns: { widths: { title: 720 } } },
      });
      expect(saved.status).toBe(200);
      expect((saved.body as SavedView).definition).toEqual({
        v: 1,
        sort: 'title',
        columns: { widths: { title: 720 } },
      });
      const refusedOnDefinition = (answer: Answer): void => {
        expect(outcome(answer)).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
        expect(answer.body).toMatchObject({
          error: { details: { fields: { definition: expect.any(String) as string } } },
        });
      };
      const sort = (key: string, dir = 'asc'): { key: string; dir: string } => ({ key, dir });
      // Grouped by label and filtered by labels (D-439): kept as sent.
      const byLabel: SavedViewDefinition = { v: 1, group: 'label', filter: { labels: [view.id] } };
      const labelled = await make(byLabel);
      expect(outcome(labelled)).toEqual({ status: 201, code: undefined });
      expect((labelled.body as SavedView).definition).toEqual(byLabel);
      // A project's own field (D-457): `f:<its id>` as a column, a width, hidden, a sort and a grouping; its bare id in a filter's
      // clause. Kept as sent; one clause a field.
      const [stage, owner, budget, review] = [anId(), anId(), anId(), anId()];
      const byField: SavedViewDefinition = {
        v: 1,
        group: `f:${stage}`,
        sorts: [
          { key: `f:${owner}`, dir: 'desc' },
          { key: 'due', dir: 'asc' },
        ],
        columns: { order: ['title', `f:${stage}`], widths: { [`f:${stage}`]: 160 } },
        fields: { hidden: [`f:${owner}`] },
        filter: {
          fields: [
            // None beside the options, a number between bounds, a day by quick ranges (F6).
            { field: stage, options: [anId(), null] },
            { field: owner, empty: true },
            { field: budget, atLeast: 1000, atMost: 2500.5 },
            { field: review, dates: ['past', null] },
          ],
        },
      };
      const fielded = await make(byField);
      expect(outcome(fielded)).toEqual({ status: 201, code: undefined });
      expect((fielded.body as SavedView).definition).toEqual(byField);
      refusedOnDefinition(
        await make({
          v: 1,
          filter: {
            fields: [
              { field: stage, ticked: true },
              { field: stage, empty: true },
            ],
          },
        }),
      );
      // No number is at least ten and at most nine: the shape passes it, the fault refuses it.
      refusedOnDefinition(
        await make({ v: 1, filter: { fields: [{ field: budget, atLeast: 10, atMost: 9 }] } }),
      );
      for (const wrong of [
        { v: 1, group: 'f:not-an-id' },
        { v: 1, filter: { fields: [{ field: budget }] } },
        { v: 1, filter: { fields: [{ field: review, dates: ['tomorrow'] }] } },
        { v: 1, sort: `F:${stage}` },
        { v: 1, filter: { fields: [{ field: `f:${stage}`, empty: true }] } },
        { v: 1, filter: { fields: [{ field: stage, options: [] }] } },
        { v: 1, filter: { fields: [{ field: stage, ticked: true, empty: true }] } },
      ])
        refusedOnDefinition(await make(wrong));
      for (const wrong of [
        { v: 1, sort: 'due', sorts: [sort('due')] },
        { v: 1, sorts: [sort('due'), sort('title'), sort('start'), sort('created')] },
        { v: 1, sorts: [sort('remaining')] },
        { v: 1, sorts: [sort('labels')] },
        { v: 1, sorts: [sort('due', 'sideways')] },
        // A grouping by label is one since D-439; a plural is not.
        { v: 1, group: 'labels' },
        { v: 1, columns: { order: ['title', 'title'] } },
        { v: 1, columns: { order: ['Title'] } },
        { v: 1, columns: { widths: { title: 30 } } },
        { v: 1, columns: { widths: { title: 722 } } },
        { v: 1, columns: { widths: { title: 101 } } },
        { v: 1, columns: { widths: { 'due-day': 120 } } },
        // A Board's columns (D-464): a clause that says nothing, a key twice, past the cap, not a key, or an unknown word.
        { v: 1, lanes: {} },
        { v: 1, lanes: { hidden: [] } },
        { v: 1, lanes: { hidden: ['nobody', 'nobody'] } },
        {
          v: 1,
          lanes: {
            hidden: Array.from(
              { length: SAVED_VIEW_HIDDEN_LANES_MAX + 1 },
              (_, at) => `k${String(at)}`,
            ),
          },
        },
        { v: 1, lanes: { hidden: ['f:status'] } },
        { v: 1, lanes: { hidden: ['a'.repeat(65)] } },
        { v: 1, lanes: { empty: 'shown' } },
        { v: 1, lanes: { hidden: ['nobody'], collapsed: ['nobody'] } },
        // The calculations under the fields (F8): a clause that says nothing, a key not a field's, or a word not one.
        { v: 1, calcs: {} },
        { v: 1, calcs: { title: 'filled' } },
        { v: 1, calcs: { 'f:01900000-0000-7000-8000-0000000000F1': 'sum' } },
        { v: 1, calcs: { 'f:01900000-0000-7000-8000-0000000000f1': 'median' } },
        { v: 1, calcs: { 'f:01900000-0000-7000-8000-0000000000f1': 'Sum' } },
      ])
        refusedOnDefinition(await make(wrong));
      // Accepted on a List view too, kept for the Board it may become, and stored as sent (D-464).
      const lanes: SavedViewDefinition = {
        v: 1,
        lanes: {
          hidden: Array.from({ length: SAVED_VIEW_HIDDEN_LANES_MAX }, (_, at) => `k${String(at)}`),
        },
      };
      const withLanes = await make(lanes);
      expect(outcome(withLanes)).toEqual({ status: 201, code: undefined });
      expect(
        (
          await db
            .selectFrom('project_saved_views')
            .select('definition')
            .where('id', '=', (withLanes.body as SavedView).id)
            .executeTakeFirstOrThrow()
        ).definition,
      ).toEqual<unknown>(lanes);
      // The same key twice in a chain, in two directions: refused by name, on a make and on a save.
      const twice = { v: 1, sorts: [sort('due'), sort('due', 'desc')] };
      refusedOnDefinition(await make(twice));
      refusedOnDefinition(
        await world.call('PATCH', `${world.views}/${view.id}`, world.mel, { definition: twice }),
      );
      // The bound holds with the new clauses as with the old: a filter of many people leaves no room for the columns.
      const people = Array.from(
        { length: 100 },
        (_, at) => `00000000-0000-7000-8000-${String(at).padStart(12, '0')}`,
      );
      const crowded: SavedViewDefinition = { ...table, filter: { assignees: people } };
      expect(savedViewDefinitionBytes(crowded)).toBeGreaterThan(SAVED_VIEW_DEFINITION_MAX_BYTES);
      const tooBig = await make(crowded);
      // Read before the matcher below, which bun's `toMatchObject` leaves in the body it matched.
      const says = (tooBig.body as { error: { details: { fields: { definition: string } } } }).error
        .details.fields.definition;
      expect(says).toContain(String(SAVED_VIEW_DEFINITION_MAX_BYTES));
      expect(says).toContain('columns');
      refusedOnDefinition(tooBig);
    });
  });

  test('“or” sets, relative days, a second level and a built-in column’s calculation are kept as sent; each new refusal says why (D-542)', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const make = async (definition: unknown): Promise<Answer> =>
        await world.call('POST', world.views, world.mel, {
          id: anId(),
          name: `Süzme ${String(tick)}`,
          kind: 'list',
          visibility: 'personal',
          definition,
        });
      const who = world.mel.userId;
      const wide: SavedViewDefinition = {
        v: 1,
        group: 'status',
        subgroup: 'assignee',
        sorts: [{ key: 'due', dir: 'asc' }],
        calcs: { estimate: 'average', status: 'none' },
        filter: {
          hideFinished: true,
          start: { kind: 'none' },
          any: [
            { due: { kind: 'range', range: 'this_week' }, labels: [null] },
            { makers: [who, null], estimate: { atLeast: 60, atMost: 480 } },
          ],
        },
      };
      const first = await make(wide);
      expect(outcome(first)).toEqual({ status: 201, code: undefined });
      const view = first.body as SavedView;
      expect(view.definition).toEqual(wide);
      expect((await listOf(world, world.mel)).views.map((each) => each.definition)).toEqual([wide]);
      const said = (answer: Answer): string => {
        expect(outcome(answer)).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
        return (answer.body as { error: { details: { fields: { definition: string } } } }).error
          .details.fields.definition;
      };
      const between = { kind: 'between', from: '2027-01-02', to: '2027-01-01' };
      for (const [wrong, why] of [
        [{ v: 1, group: 'status', subgroup: 'status' }, 'two different columns'],
        [{ v: 1, filter: { due: between } }, 'first day is on or before its last'],
        [{ v: 1, filter: { any: [{ makers: [who] }, { start: between }] } }, 'first day'],
        [{ v: 1, filter: { estimate: { atLeast: 2, atMost: 1 } } }, 'least time'],
        [{ v: 1, filter: { any: [{ makers: [who] }, { statuses: [] }] } }, 'at least one value'],
        [{ v: 1, calcs: { due: 'sum' } }, 'Only a column of numbers'],
      ] as const) {
        expect(said(await make(wrong))).toContain(why);
        // A save is held to the same rules as a make, and leaves what was stored.
        const saved = await world.call('PATCH', `${world.views}/${view.id}`, world.mel, {
          definition: wrong,
        });
        expect(said(saved)).toContain(why);
      }
      const set = { makers: [who] };
      for (const wrong of [
        { v: 1, subgroup: 'status' },
        { v: 1, filter: { any: [set] } },
        { v: 1, filter: { any: [set, set, set, set, set, set] } },
        { v: 1, filter: { any: [set, {}] } },
        { v: 1, calcs: { title: 'filled' } },
      ])
        said(await make(wrong));
      expect((await listOf(world, world.mel)).views.map((each) => each.definition)).toEqual([wide]);
    });
  });

  test('the runbook’s query before a rollback under D-542 counts every view that holds what an older release cannot read, and no other', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const who = world.mel.userId;
      const counted = async (): Promise<number> => {
        const { rows } = await sql<{
          count: string;
        }>`${sql.raw(VIEWS_OLDER_RELEASES_HIDE)}`.execute(db);
        return rows.reduce((sum, row) => sum + Number(row.count), 0);
      };
      const keep = async (definition: SavedViewDefinition): Promise<void> => {
        const answer = await world.call('POST', world.views, world.mel, {
          id: anId(),
          name: `Sayım ${String(tick)}`,
          kind: 'list',
          visibility: 'personal',
          definition,
        });
        expect(outcome(answer)).toEqual({ status: 201, code: undefined });
      };
      const field = anId();
      for (const older of [
        { v: 1 },
        { v: 1, group: 'status', calcs: { [`f:${field}` as const]: 'sum' } },
        {
          v: 1,
          filter: {
            labels: [who],
            assignees: [null],
            due: { kind: 'none' },
            fields: [{ field, dates: ['past', 'this_week', null] }],
          },
        },
      ] satisfies SavedViewDefinition[])
        await keep(older);
      expect(await counted()).toBe(0);
      const newer: SavedViewDefinition[] = [
        { v: 1, group: 'status', subgroup: 'due' },
        { v: 1, calcs: { status: 'none' } },
        { v: 1, filter: { any: [{ assignees: [who] }, { priorities: ['urgent'] }] } },
        { v: 1, filter: { start: { kind: 'none' } } },
        { v: 1, filter: { makers: [null] } },
        { v: 1, filter: { estimate: { none: true } } },
        { v: 1, filter: { due: { kind: 'range', range: 'past' } } },
        { v: 1, filter: { labels: [who, null] } },
        { v: 1, filter: { fields: [{ field, dates: ['today'] }] } },
        { v: 1, filter: { fields: [{ field, dates: ['past', 'next_week'] }] } },
      ];
      for (const [at, definition] of newer.entries()) {
        await keep(definition);
        expect({ definition, counted: await counted() }).toEqual({ definition, counted: at + 1 });
      }
    });
  });

  test('a row a later build wrote, with a clause this one does not know, is left out of the list, not the list refused; reordering then meets it (D-431)', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const kept = await made(world, world.mel, 'Kept');
      // What a rollback leaves: a view saved by a later build, its definition one this build cannot read.
      await db
        .insertInto('project_saved_views')
        .values({
          id: anId(),
          workspace_id: world.workspace,
          project_id: world.project.id,
          visibility: 'personal',
          owner_id: world.mel.userId,
          created_by: world.mel.userId,
          name: 'Later',
          name_key: 'later',
          kind: 'list',
          definition: JSON.stringify({ v: 1, group: 'label', pinned: ['title'] }),
          position: 1,
        })
        .execute();
      const list = await world.call('GET', world.views, world.mel);
      expect(list.status).toBe(200);
      expect(namesOf(list.body as ProjectViews)).toEqual(['Kept']);
      // The order a person can give names only the views they see, and the part holds one more: refused every time
      // (docs/runbooks/saved-view-rollback.md).
      expect(
        outcome(
          await world.call('PUT', `${world.views}/order`, world.mel, {
            visibility: 'personal',
            ids: [kept.id],
          }),
        ),
      ).toEqual({ status: 409, code: 'SAVED_VIEW_CHANGED' });
      // The unseen view's name is still taken in the part.
      expect(
        outcome(
          await world.call('POST', world.views, world.mel, {
            id: anId(),
            name: 'Later',
            kind: 'list',
            visibility: 'personal',
            definition: { v: 1 },
          }),
        ),
      ).toEqual({ status: 409, code: 'SAVED_VIEW_NAME_TAKEN' });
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
        PASSWORDS_ONLY,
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
