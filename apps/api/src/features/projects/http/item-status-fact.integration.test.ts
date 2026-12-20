/**
 * A change of an item's status tells the build `projects.item-status-changed` (design §6.8, §6.9), written in the change's own
 * transaction for each consumer the workspace is granted, and delivered by the consumer's `outbox:consume` worker. Chat will
 * consume it (design §6.9) and does not yet, so a stand-in consumes it here under chat's id, composed beside projects as a process
 * composes them: a process runs only the modules the contract names (`runningModuleIds`). Committed for real, on a database of its
 * own, since the delivery claims and marks rows in transactions of its own.
 *
 * @needs-modules projects
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  cloneIntegrationDatabase,
  type ClonedDatabase,
} from '@purlay/db';
import {
  FACTS,
  PROJECTS_ITEM_STATUS_CHANGED,
  PROJECT_SHAPE_NAME_MAX,
  type ProjectDetail,
  type WorkItem,
} from '@purlay/types';
import { compose, type BundledModule } from '../../../composition';
import { createApp } from '../../../ingress/http/app';
import { consumerOf, type DeliveredFact } from '../../../platform/fact-consumers';
import type { ModuleManifest } from '../../../platform/module-kit/manifest';
import { NOW, aMovableClock, testDependencies } from '../../../testing/doubles';
import { deliverPending } from '../../../testing/fact-delivery';
import { aGrant } from '../../../testing/facts';
import { aSignedInUser, type SignedInUser } from '../../../testing/signed-in';
import { aUniqueSlug } from '../../../testing/users';
import { projectsModule } from '../module';

let cloned: ClonedDatabase;
beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);
afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

const clock = aMovableClock(NOW);

/** What will post the line in chat: it names projects as optional and consumes its fact, and keeps what it was told. */
const aStandIn = (): { readonly module: BundledModule; readonly told: DeliveredFact[] } => {
  const told: DeliveredFact[] = [];
  const manifest: ModuleManifest = {
    id: 'chat',
    requires: [],
    optional: ['projects'],
    degrades: { projects: 'it shows no status line' },
    provides: [],
    budget: { none: 'a test module' },
    consumes: [PROJECTS_ITEM_STATUS_CHANGED.type],
  };
  return {
    told,
    module: {
      manifest,
      factConsumers: consumerOf(PROJECTS_ITEM_STATUS_CHANGED, async (fact) => {
        told.push(fact);
        return await Promise.resolve('done' as const);
      }),
    },
  };
};

const chat = aStandIn();
const build = compose([projectsModule, chat.module], [projectsModule, chat.module], 'open', FACTS);

const call = async (
  method: string,
  path: string,
  who: SignedInUser,
  body?: unknown,
): Promise<{ readonly status: number; readonly body: unknown }> => {
  clock.advance(5);
  const app = createApp(testDependencies({ database: cloned.db, clock, composition: build }));
  const response = await app.handle(
    new Request(`https://purlay.test${path}`, {
      method,
      headers: {
        cookie: who.cookie,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
  return { status: response.status, body: await response.json() };
};

const aWorkspaceOf = async (who: SignedInUser): Promise<string> => {
  const workspace = await cloned.db
    .insertInto('workspaces')
    .values({ name: 'Facts', slug: aUniqueSlug('fact') })
    .returning('id')
    .executeTakeFirstOrThrow();
  await cloned.db
    .insertInto('workspace_members')
    .values({ workspace_id: workspace.id, user_id: who.userId, role: 'owner' })
    .execute();
  return workspace.id;
};

const aProjectIn = async (workspaceId: string, who: SignedInUser): Promise<ProjectDetail> =>
  (
    await call('POST', `/api/workspaces/${workspaceId}/projects`, who, {
      templateId: 'simple-list',
      name: 'Facts',
    })
  ).body as ProjectDetail;

const outboxOf = async (
  workspaceId: string,
): Promise<readonly { consumer: string; state: string }[]> =>
  await cloned.db
    .selectFrom('outbox')
    .select(['consumer', 'state'])
    .where('workspace_id', '=', workspaceId)
    .where('type', '=', PROJECTS_ITEM_STATUS_CHANGED.type)
    // A fact's rows for its consumers share a millisecond, so their ids do not order them: by consumer, then by fact.
    .orderBy('consumer')
    .orderBy('id')
    .execute();

describe('integration: a status change tells the build, once for each granted consumer', () => {
  test('a change of status publishes one fact for the granted consumer, with the names it had; a retitle, a due day and the same status again publish none', async () => {
    const ada = await aSignedInUser(cloned.db, clock, 'ada');
    const workspaceId = await aWorkspaceOf(ada);
    const items = `/api/workspaces/${workspaceId}/work-items`;
    const project = await aProjectIn(workspaceId, ada);
    const [toDo, done] = project.statuses;
    if (toDo === undefined || done === undefined) throw new Error('no statuses');
    const item = (await call('POST', items, ada, { title: 'Ship', projectId: project.id }))
      .body as WorkItem;
    const path = `${items}/${item.id}`;
    expect((await call('PATCH', path, ada, { title: 'Ship it' })).status).toBe(200);
    expect((await call('PATCH', path, ada, { dueOn: '2026-12-01' })).status).toBe(200);
    expect((await call('PATCH', path, ada, { status: toDo.id })).status).toBe(200);
    expect(await outboxOf(workspaceId)).toEqual([]);

    expect((await call('PATCH', path, ada, { status: done.id })).status).toBe(200);
    // Projects hears its own fact too: a finish may ship an idea (D-450 §8). This item was made from none, so it skips it.
    expect(await outboxOf(workspaceId)).toEqual([
      { consumer: 'chat', state: 'pending' },
      { consumer: 'projects', state: 'pending' },
    ]);
    clock.advance(1_000);
    await deliverPending(cloned.db, build, { clock });
    expect(await outboxOf(workspaceId)).toEqual([
      { consumer: 'chat', state: 'delivered' },
      { consumer: 'projects', state: 'skipped' },
    ]);
    expect(chat.told.map((fact) => fact.payload)).toEqual([
      {
        itemId: item.id,
        projectId: project.id,
        actorId: ada.userId,
        fromStatus: 'To do',
        toStatus: 'Done',
        fromState: 'open',
        toState: 'done',
      },
    ]);

    // An item in no project changes state with no status names; a refused change publishes nothing.
    const loose = (await call('POST', items, ada, { title: 'Loose' })).body as WorkItem;
    expect((await call('PATCH', `${items}/${loose.id}`, ada, { state: 'done' })).status).toBe(200);
    expect(
      (await call('PATCH', `${items}/${loose.id}`, ada, { state: 'open', status: toDo.id })).status,
    ).toBe(400);
    clock.advance(1_000);
    await deliverPending(cloned.db, build, { clock });
    expect(chat.told.map((fact) => fact.payload).at(-1)).toEqual({
      itemId: loose.id,
      projectId: null,
      actorId: ada.userId,
      fromStatus: null,
      toStatus: null,
      fromState: 'open',
      toState: 'done',
    });
    expect(await outboxOf(workspaceId)).toHaveLength(4);
  });

  test('a status named with 40 emoji, a name the project takes, is carried by the fact and delivered whole', async () => {
    const cem = await aSignedInUser(cloned.db, clock, 'cem');
    const workspaceId = await aWorkspaceOf(cem);
    const items = `/api/workspaces/${workspaceId}/work-items`;
    const project = await aProjectIn(workspaceId, cem);
    const [toDo, done] = project.statuses;
    if (toDo === undefined || done === undefined) throw new Error('no statuses');
    const longName = '\u{1F680}'.repeat(PROJECT_SHAPE_NAME_MAX);
    const renamed = await call(
      'PUT',
      `/api/workspaces/${workspaceId}/projects/${project.id}/statuses`,
      cem,
      {
        statuses: [
          { id: toDo.id, name: 'To do', category: 'open' },
          { id: done.id, name: longName, category: 'done' },
        ],
      },
    );
    expect(renamed.status).toBe(200);
    const item = (await call('POST', items, cem, { title: 'Ship', projectId: project.id }))
      .body as WorkItem;
    expect((await call('PATCH', `${items}/${item.id}`, cem, { status: done.id })).status).toBe(200);
    clock.advance(1_000);
    await deliverPending(cloned.db, build, { clock });
    expect(await outboxOf(workspaceId)).toEqual([
      { consumer: 'chat', state: 'delivered' },
      { consumer: 'projects', state: 'skipped' },
    ]);
    expect(chat.told.map((fact) => fact.payload).at(-1)).toMatchObject({
      itemId: item.id,
      toStatus: longName,
    });
  });

  test('a workspace not granted the consumer is written nothing, and its item still changes', async () => {
    const bob = await aSignedInUser(cloned.db, clock, 'bob');
    const workspaceId = await aWorkspaceOf(bob);
    await aGrant(cloned.db, workspaceId, 'chat', 'off');
    const items = `/api/workspaces/${workspaceId}/work-items`;
    const project = await aProjectIn(workspaceId, bob);
    const item = (await call('POST', items, bob, { title: 'Ship', projectId: project.id }))
      .body as WorkItem;
    const changed = await call('PATCH', `${items}/${item.id}`, bob, { state: 'done' });
    expect(changed.status).toBe(200);
    expect(changed.body).toMatchObject({ state: 'done' });
    // Chat is written nothing; projects, which the workspace has, hears its own fact.
    expect(await outboxOf(workspaceId)).toEqual([{ consumer: 'projects', state: 'pending' }]);
  });
});
