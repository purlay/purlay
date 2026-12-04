/**
 * What is blocked, as the reads say it (plan G2, design §6.29): a project's snapshot carries its links and the items at their far
 * ends, hashed into its validator, so `blockedIds` derives in the browser what the server holds; the keyset lists carry each
 * blocked row's first open blocker and count, and filter by `blocked=true`. Every request is the real application's, on the
 * harness's rolled-back transaction.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, withRollback, type Executor } from '@purlay/db';
import {
  blockedIds,
  type ProjectDetail,
  type ProjectSnapshot,
  type WorkItem,
  type WorkItemPage,
} from '@purlay/types';
import { composition } from '../../../composition';
import { createApp } from '../../../ingress/http/app';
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

interface World {
  readonly call: ReturnType<typeof caller>;
  readonly oz: SignedInUser;
  readonly workspace: string;
  readonly izmir: ProjectDetail;
  readonly igdir: ProjectDetail;
}

const aWorld = async (db: Executor): Promise<World> => {
  const call = caller(db);
  const { id: workspace } = await db
    .insertInto('workspaces')
    .values({ name: 'Okuma', slug: aUniqueSlug('br') })
    .returning('id')
    .executeTakeFirstOrThrow();
  const oz = await aSignedInUser(db, nextClock(), 'oz');
  await db
    .insertInto('workspace_members')
    .values({ workspace_id: workspace, user_id: oz.userId, role: 'owner' })
    .execute();
  const project = async (name: string): Promise<ProjectDetail> =>
    (
      await call('POST', `/api/workspaces/${workspace}/projects`, oz, {
        templateId: 'simple-list',
        name,
      })
    ).body as ProjectDetail;
  return { call, oz, workspace, izmir: await project('İzmir'), igdir: await project('Iğdır') };
};

const anItem = async (world: World, title: string, project?: ProjectDetail): Promise<WorkItem> =>
  (
    await world.call('POST', `/api/workspaces/${world.workspace}/work-items`, world.oz, {
      title,
      ...(project === undefined ? {} : { projectId: project.id }),
    })
  ).body as WorkItem;

const blocks = async (world: World, blocker: WorkItem, blocked: WorkItem): Promise<void> => {
  const answer = await world.call(
    'POST',
    `/api/workspaces/${world.workspace}/work-items/${blocker.id}/links`,
    world.oz,
    { kind: 'blocks', otherId: blocked.id },
  );
  expect(answer.status).toBe(201);
};

const snapshotPath = (world: World, project: ProjectDetail): string =>
  `/api/workspaces/${world.workspace}/projects/${project.id}/items`;

describe('integration: what is blocked, as the reads say it (plan G2)', () => {
  test('the snapshot carries its links and their far items; blockedIds over it is what the server holds; a far blocker finished changes the validator', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const supplier = await anItem(world, 'Tedarikçi onayı', world.igdir);
      const install = await anItem(world, 'Kurulum', world.izmir);
      const training = await anItem(world, 'Eğitim', world.izmir);
      const loose = await anItem(world, 'Serbest');
      await blocks(world, supplier, install);
      await blocks(world, install, training);
      await blocks(world, training, loose);
      const first = await world.call('GET', snapshotPath(world, world.izmir), world.oz);
      const snapshot = first.body as ProjectSnapshot;
      expect(
        (snapshot.links ?? []).map((link) => [link.sourceId, link.targetId]).toSorted(),
      ).toEqual(
        [
          [supplier.id, install.id],
          [install.id, training.id],
          [training.id, loose.id],
        ].toSorted(),
      );
      expect(snapshot.linkedItems?.map((item) => item.title).toSorted()).toEqual([
        'Serbest',
        'Tedarikçi onayı',
      ]);
      expect(snapshot.linkedItems?.find((item) => item.id === supplier.id)).toEqual({
        id: supplier.id,
        key: `${world.igdir.key}-1`,
        title: 'Tedarikçi onayı',
        state: 'open',
        dueOn: null,
        projectId: world.igdir.id,
        projectName: 'Iğdır',
        archived: false,
      });
      // Install waits on the supplier; training on install, which is open though itself blocked.
      expect(
        [
          ...blockedIds(snapshot.items, snapshot.links ?? [], snapshot.linkedItems ?? []),
        ].toSorted(),
      ).toEqual([install.id, training.id].toSorted());
      const unchanged = await world.call(
        'GET',
        snapshotPath(world, world.izmir),
        world.oz,
        undefined,
        {
          'if-none-match': first.etag ?? '',
        },
      );
      expect(unchanged.status).toBe(304);

      // The blocker finished in the other project: the validator changes and install is no longer blocked.
      await world.call(
        'PATCH',
        `/api/workspaces/${world.workspace}/work-items/${supplier.id}`,
        world.oz,
        {
          state: 'done',
        },
      );
      const after = await world.call('GET', snapshotPath(world, world.izmir), world.oz, undefined, {
        'if-none-match': first.etag ?? '',
      });
      expect(after.status).toBe(200);
      const next = after.body as ProjectSnapshot;
      expect([...blockedIds(next.items, next.links ?? [], next.linkedItems ?? [])]).toEqual([
        training.id,
      ]);
      // Archived far away: named so, and the validator moves again.
      await world.call(
        'PATCH',
        `/api/workspaces/${world.workspace}/projects/${world.igdir.id}`,
        world.oz,
        {
          archived: true,
        },
      );
      const archived = await world.call(
        'GET',
        snapshotPath(world, world.izmir),
        world.oz,
        undefined,
        {
          'if-none-match': after.etag ?? '',
        },
      );
      expect(archived.status).toBe(200);
      expect(
        (archived.body as ProjectSnapshot).linkedItems?.find((item) => item.id === supplier.id)
          ?.archived,
      ).toBe(true);
      // A link removed moves it too.
      const linkId = (archived.body as ProjectSnapshot).links?.find(
        (link) => link.targetId === loose.id,
      )?.id;
      await world.call(
        'DELETE',
        `/api/workspaces/${world.workspace}/work-item-links/${linkId ?? ''}`,
        world.oz,
      );
      const unlinked = await world.call(
        'GET',
        snapshotPath(world, world.izmir),
        world.oz,
        undefined,
        {
          'if-none-match': archived.etag ?? '',
        },
      );
      expect(unlinked.status).toBe(200);
      expect((unlinked.body as ProjectSnapshot).linkedItems?.map((item) => item.title)).toEqual([
        'Tedarikçi onayı',
      ]);
    });
  });

  test('a project with no links carries none', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      await anItem(world, 'Yalnız', world.izmir);
      const snapshot = (await world.call('GET', snapshotPath(world, world.izmir), world.oz))
        .body as ProjectSnapshot;
      expect([snapshot.links, snapshot.linkedItems]).toEqual([[], []]);
    });
  });

  test('a keyset page names each blocked row’s first open blocker and count; blocked=true keeps only those', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const early = await anItem(world, 'Erken', world.igdir);
      const late = await anItem(world, 'Geç');
      const blocked = await anItem(world, 'Bekleyen');
      const free = await anItem(world, 'Serbest');
      const doneBlocked = await anItem(world, 'Bitmiş');
      await world.call(
        'PATCH',
        `/api/workspaces/${world.workspace}/work-items/${early.id}`,
        world.oz,
        {
          dueOn: '2026-12-10',
        },
      );
      await world.call(
        'PATCH',
        `/api/workspaces/${world.workspace}/work-items/${late.id}`,
        world.oz,
        {
          dueOn: '2026-12-20',
        },
      );
      await blocks(world, late, blocked);
      await blocks(world, early, blocked);
      await blocks(world, early, doneBlocked);
      // An open item whose only blocker is done is not blocked.
      const finished = await anItem(world, 'Bitti', world.igdir);
      await blocks(world, finished, free);
      await world.call(
        'PATCH',
        `/api/workspaces/${world.workspace}/work-items/${finished.id}`,
        world.oz,
        {
          state: 'done',
        },
      );
      await world.call(
        'PATCH',
        `/api/workspaces/${world.workspace}/work-items/${doneBlocked.id}`,
        world.oz,
        {
          state: 'done',
          override: { reason: 'Sahibi karar verdi' },
        },
      );
      const page = (
        await world.call(
          'GET',
          `/api/workspaces/${world.workspace}/work-items?project=none`,
          world.oz,
        )
      ).body as WorkItemPage;
      expect(page.blocked).toEqual({
        [blocked.id]: {
          count: 2,
          first: { id: early.id, key: `${world.igdir.key}-1`, title: 'Erken' },
        },
      });
      const only = (
        await world.call(
          'GET',
          `/api/workspaces/${world.workspace}/work-items?project=none&blocked=true`,
          world.oz,
        )
      ).body as WorkItemPage;
      expect(only.data.map((item) => item.title)).toEqual(['Bekleyen']);
      const every = (
        await world.call(
          'GET',
          `/api/workspaces/${world.workspace}/work-items?project=none&blocked=false`,
          world.oz,
        )
      ).body as WorkItemPage;
      expect(every.data.map((item) => item.id).toSorted()).toEqual(
        [late.id, blocked.id, free.id, doneBlocked.id].toSorted(),
      );
      expect(
        (
          await world.call(
            'GET',
            `/api/workspaces/${world.workspace}/work-items?blocked=yes`,
            world.oz,
          )
        ).status,
      ).toBe(400);
    });
  });
});
