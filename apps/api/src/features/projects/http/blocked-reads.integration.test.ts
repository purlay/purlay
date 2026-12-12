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
  type DashboardItemPage,
  type ProjectDashboard,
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
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { dashboardOf } from '../dashboard';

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
        startsOn: null,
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

  test('a far item carries its start, so an arrow reaches it; moving that start alone changes the validator (D-397)', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const supplier = await anItem(world, 'Tedarikçi onayı', world.igdir);
      const install = await anItem(world, 'Kurulum', world.izmir);
      await blocks(world, supplier, install);
      const itemPath = `/api/workspaces/${world.workspace}/work-items/${supplier.id}`;
      await world.call('PATCH', itemPath, world.oz, {
        startsOn: '2026-12-07',
        dueOn: '2026-12-09',
      });
      const first = await world.call('GET', snapshotPath(world, world.izmir), world.oz);
      expect(
        (first.body as ProjectSnapshot).linkedItems?.map((far) => [far.startsOn, far.dueOn]),
      ).toEqual([['2026-12-07', '2026-12-09']]);

      await world.call('PATCH', itemPath, world.oz, { startsOn: '2026-12-08' });
      const moved = await world.call('GET', snapshotPath(world, world.izmir), world.oz, undefined, {
        'if-none-match': first.etag ?? '',
      });
      expect(moved.status).toBe(200);
      expect(
        (moved.body as ProjectSnapshot).linkedItems?.map((far) => [far.startsOn, far.dueOn]),
      ).toEqual([['2026-12-08', '2026-12-09']]);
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

  test('the dashboard counts each project’s blocked tasks and names the one due first with what blocks it; a link moves its validator', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const dashboard = `/api/workspaces/${world.workspace}/project-dashboard?today=2026-09-09&zone=Europe%2FIstanbul`;
      const supplier = await anItem(world, 'Tedarikçi onayı', world.igdir);
      const soon = await anItem(world, 'Yakında', world.izmir);
      const later = await anItem(world, 'Sonra', world.izmir);
      await world.call(
        'PATCH',
        `/api/workspaces/${world.workspace}/work-items/${soon.id}`,
        world.oz,
        {
          dueOn: '2026-09-14',
        },
      );
      const before = await world.call('GET', dashboard, world.oz);
      expect(
        (before.body as ProjectDashboard).projects.find((one) => one.projectId === world.izmir.id)
          ?.blocked,
      ).toEqual({ count: 0, first: null });
      await blocks(world, supplier, later);
      await blocks(world, supplier, soon);
      const after = await world.call('GET', dashboard, world.oz, undefined, {
        'if-none-match': before.etag ?? '',
      });
      expect(after.status).toBe(200);
      const izmir = (after.body as ProjectDashboard).projects.find(
        (one) => one.projectId === world.izmir.id,
      );
      expect(izmir?.blocked).toEqual({
        count: 2,
        first: {
          id: soon.id,
          key: `${world.izmir.key}-1`,
          title: 'Yakında',
          dueOn: '2026-09-14',
          blocker: { id: supplier.id, key: `${world.igdir.key}-1`, title: 'Tedarikçi onayı' },
        },
      });
      // The blocker finished: nothing is blocked any more.
      await world.call(
        'PATCH',
        `/api/workspaces/${world.workspace}/work-items/${supplier.id}`,
        world.oz,
        {
          state: 'done',
        },
      );
      const done = (await world.call('GET', dashboard, world.oz)).body as ProjectDashboard;
      expect(done.projects.find((one) => one.projectId === world.izmir.id)?.blocked).toEqual({
        count: 0,
        first: null,
      });
    });
  });

  test('the Blocked work drill lists exactly the tasks its card counts: a blocked stage is in neither, though the plain list keeps it (G9.6 D1)', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const staged = (
        await world.call('POST', `/api/workspaces/${world.workspace}/projects`, world.oz, {
          templateId: 'staged-delivery',
          name: 'Ankara',
        })
      ).body as ProjectDetail;
      const stageType = staged.types.find((type) => type.contains);
      if (stageType === undefined) throw new Error('no stage type');
      const stage = (
        await world.call('POST', `/api/workspaces/${world.workspace}/work-items`, world.oz, {
          title: 'Kurulum aşaması',
          projectId: staged.id,
          typeId: stageType.id,
        })
      ).body as WorkItem;
      const blocker = await anItem(world, 'Tedarikçi', staged);
      const waiting = await anItem(world, 'Bekleyen', staged);
      await blocks(world, blocker, stage);
      await blocks(world, blocker, waiting);

      const card = (
        (
          await world.call(
            'GET',
            `/api/workspaces/${world.workspace}/project-dashboard?today=2026-09-09&zone=UTC`,
            world.oz,
          )
        ).body as ProjectDashboard
      ).projects.find((one) => one.projectId === staged.id)?.blocked?.count;
      expect(card).toBe(1);
      const drill = await world.call(
        'GET',
        `/api/workspaces/${world.workspace}/project-dashboard/items?today=2026-09-09&kind=blocked`,
        world.oz,
      );
      expect(drill.status).toBe(200);
      const page = drill.body as DashboardItemPage;
      expect(page.data.map((row) => row.id)).toEqual([waiting.id]);
      expect(page.data.length).toBe(card ?? -1);
      expect(page.blocked?.[waiting.id]).toEqual({
        count: 1,
        first: {
          id: blocker.id,
          key: `${staged.key}-${String(blocker.number)}`,
          title: 'Tedarikçi',
        },
      });
      // The plain list's `blocked=true` is any item that waits, a stage too (D-378), the template's own stages that follow one
      // another among them: not what the card counts, so not the drill's source.
      const plain = (
        await world.call(
          'GET',
          `/api/workspaces/${world.workspace}/work-items?project=${staged.id}&blocked=true`,
          world.oz,
        )
      ).body as WorkItemPage;
      const plainIds = plain.data.map((row) => row.id);
      expect(plainIds).toContain(stage.id);
      expect(plainIds).toContain(waiting.id);
      expect(plainIds.length).toBeGreaterThan(card ?? 0);

      // A page at a time, as the drill asks: one row, then the next from its cursor, each with its blockers, none twice.
      const second = await anItem(world, 'İkinci bekleyen', world.izmir);
      await blocks(world, blocker, second);
      const drillPage = async (after?: string): Promise<DashboardItemPage> => {
        const answer = await world.call(
          'GET',
          `/api/workspaces/${world.workspace}/project-dashboard/items?today=2026-09-09&kind=blocked&limit=1${after === undefined ? '' : `&after=${after}`}`,
          world.oz,
        );
        expect(answer.status).toBe(200);
        return answer.body as DashboardItemPage;
      };
      const first = await drillPage();
      expect(first.data).toHaveLength(1);
      if (first.nextCursor === null) throw new Error('no next page');
      const next = await drillPage(first.nextCursor);
      expect(next.nextCursor).toBeNull();
      const paged = [...first.data, ...next.data].map((row) => row.id);
      expect(new Set(paged)).toEqual(new Set([waiting.id, second.id]));
      for (const each of [first, next])
        for (const row of each.data) expect(each.blocked?.[row.id]?.first.id).toBe(blocker.id);
    });
  });

  test('the dashboard counts the blocked in the database: the rows it reads do not grow with the blocked tasks (audit F7)', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const blocker = await anItem(world, 'Tedarikçi onayı', world.igdir);
      const tasks: WorkItem[] = [];
      for (let made = 0; made < 30; made += 1)
        tasks.push(await anItem(world, `Görev ${String(made)}`, world.izmir));
      const context = await requireWorkspaceMembership(db, world.oz.userId, world.workspace);
      /** The dashboard's answer and how many rows its statements brought back from the database. */
      const read = async (): Promise<{ rows: number; blocked: unknown }> => {
        let rows = 0;
        const counted = db.withPlugin({
          transformQuery: (args) => args.node,
          transformResult: (args) => {
            rows += args.result.rows.length;
            return Promise.resolve(args.result);
          },
        });
        const answer = await dashboardOf(counted, context, '2026-09-09', 'Europe/Istanbul');
        return {
          rows,
          blocked: answer.projects.find((one) => one.projectId === world.izmir.id)?.blocked?.count,
        };
      };
      for (const task of tasks.slice(0, 1)) await blocks(world, blocker, task);
      const one = await read();
      for (const task of tasks.slice(1)) await blocks(world, blocker, task);
      const all = await read();
      expect([one.blocked, all.blocked]).toEqual([1, 30]);
      expect(all.rows).toBe(one.rows);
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
