/**
 * A blocked item cannot finish (plan G2, design §6.12, §6.21): a finishing change of an open item with an open blocker is
 * `409 BLOCKED_BY_OPEN_ITEM` naming its blockers, whatever done status it names; its project's lead, or an owner or an admin,
 * finishes it anyway with a reason, kept as a comment nobody edits or deletes alone and on the trail; a member is told who may.
 * A blocker that finishes, or is deleted on its own, tells the people of the items it alone blocked; a project's delete tells
 * nobody. Every request is the real application's, on the harness's rolled-back transaction.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, sql, withRollback, type Executor } from '@purlay/db';
import { type ProjectDetail, type WorkItem, type WorkItemComment } from '@purlay/types';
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

const outcome = (answer: Answer): { status: number; code: unknown } => ({
  status: answer.status,
  code: (answer.body as { error?: { code?: string } } | null)?.error?.code,
});

const detailsOf = (answer: Answer): unknown =>
  (answer.body as { error: { details: unknown } }).error.details;

interface World {
  readonly db: Executor;
  readonly call: ReturnType<typeof caller>;
  /** The owner: an admin, who holds `projects.override-block`. */
  readonly oz: SignedInUser;
  /** The lead of İzmir. */
  readonly lea: SignedInUser;
  /** A member who does the work. */
  readonly mel: SignedInUser;
  /** A member assigned the blocked work, who follows it. */
  readonly ali: SignedInUser;
  /** A guest let into chat only, who follows nothing they can no longer reach. */
  readonly gul: SignedInUser;
  readonly workspace: string;
  readonly izmir: ProjectDetail;
  /** A project with no lead. */
  readonly igdir: ProjectDetail;
}

const aWorld = async (db: Executor): Promise<World> => {
  const call = caller(db);
  const { id: workspace } = await db
    .insertInto('workspaces')
    .values({ name: 'Engel', slug: aUniqueSlug('bk') })
    .returning('id')
    .executeTakeFirstOrThrow();
  const [oz, lea, mel, ali, gul] = await Promise.all(
    ['oz', 'lea', 'mel', 'ali', 'gul'].map(
      async (name) => await aSignedInUser(db, nextClock(), name),
    ),
  );
  if (
    oz === undefined ||
    lea === undefined ||
    mel === undefined ||
    ali === undefined ||
    gul === undefined
  )
    throw new Error('five people');
  await db
    .insertInto('workspace_members')
    .values([
      { workspace_id: workspace, user_id: oz.userId, role: 'owner' },
      { workspace_id: workspace, user_id: lea.userId, role: 'member' },
      { workspace_id: workspace, user_id: mel.userId, role: 'member' },
      { workspace_id: workspace, user_id: ali.userId, role: 'member' },
      {
        workspace_id: workspace,
        user_id: gul.userId,
        role: 'member',
        access_kind: 'guest',
        guest_since: new Date(0),
        guest_expires_at: null,
        guest_modules: ['chat'],
      },
    ])
    .execute();
  const project = async (name: string, leadId?: string): Promise<ProjectDetail> =>
    (
      await call('POST', `/api/workspaces/${workspace}/projects`, oz, {
        templateId: 'simple-list',
        name,
        ...(leadId === undefined ? {} : { leadId }),
      })
    ).body as ProjectDetail;
  return {
    db,
    call,
    oz,
    lea,
    mel,
    ali,
    gul,
    workspace,
    izmir: await project('İzmir', lea.userId),
    igdir: await project('Iğdır'),
  };
};

const itemPath = (world: World, id: string): string =>
  `/api/workspaces/${world.workspace}/work-items/${id}`;

const anItem = async (
  world: World,
  title: string,
  where: {
    readonly project?: ProjectDetail;
    readonly parent?: WorkItem;
    readonly assignee?: SignedInUser;
  } = {},
): Promise<WorkItem> => {
  const answer = await world.call(
    'POST',
    `/api/workspaces/${world.workspace}/work-items`,
    world.mel,
    {
      title,
      ...(where.project === undefined ? {} : { projectId: where.project.id }),
      ...(where.parent === undefined ? {} : { parentId: where.parent.id }),
      ...(where.assignee === undefined ? {} : { assigneeId: where.assignee.userId }),
    },
  );
  expect(outcome(answer)).toEqual({ status: 201, code: undefined });
  return answer.body as WorkItem;
};

const blocks = async (world: World, blocker: WorkItem, blocked: WorkItem): Promise<void> => {
  const answer = await world.call('POST', `${itemPath(world, blocker.id)}/links`, world.mel, {
    kind: 'blocks',
    otherId: blocked.id,
  });
  expect(answer.status).toBe(201);
};

const finish = async (
  world: World,
  item: WorkItem,
  who: SignedInUser,
  extra: Record<string, unknown> = {},
): Promise<Answer> =>
  await world.call('PATCH', itemPath(world, item.id), who, { state: 'done', ...extra });

const unblockedNotices = async (
  db: Executor,
  itemId: string,
): Promise<readonly { recipient: string }[]> =>
  (
    await sql<{ recipient: string }>`
      select user_id::text as recipient from inbox_entries
       where subject_id = ${itemId} and kind = 'work_item_unblocked' order by user_id`.execute(db)
  ).rows;

describe('integration: a blocked item cannot finish (plan G2)', () => {
  test('finishing an item while its blocker is open is BLOCKED_BY_OPEN_ITEM naming the blockers, by any done status; nothing changes', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const supplier = await anItem(world, 'Tedarikçi onayı', { project: world.igdir });
      const install = await anItem(world, 'Kurulum', { project: world.izmir });
      const training = await anItem(world, 'Eğitim');
      await blocks(world, supplier, install);
      await blocks(world, training, install);
      await world.call('PATCH', itemPath(world, training.id), world.mel, { dueOn: '2026-12-20' });
      const refused = await finish(world, install, world.mel);
      expect(outcome(refused)).toEqual({ status: 409, code: 'BLOCKED_BY_OPEN_ITEM' });
      // The first by due day, the undated last.
      expect(detailsOf(refused)).toEqual({
        blockers: [
          { id: training.id, key: null, title: 'Eğitim', projectId: null, archived: false },
          {
            id: supplier.id,
            key: `${world.igdir.key}-1`,
            title: 'Tedarikçi onayı',
            projectId: world.igdir.id,
            archived: false,
          },
        ],
        count: 2,
        mayOverride: false,
      });
      // A "Won't do" is a judgement too: the same rule.
      const wontDo = await world.call(
        'PUT',
        `/api/workspaces/${world.workspace}/projects/${world.izmir.id}/statuses`,
        world.oz,
        {
          statuses: [
            ...world.izmir.statuses.map((status) => ({
              id: status.id,
              name: status.name,
              category: status.category,
            })),
            { name: 'Yapılmayacak', category: 'done' },
          ],
        },
      );
      expect(wontDo.status).toBe(200);
      const dropped = (wontDo.body as ProjectDetail).statuses.find(
        (status) => status.name === 'Yapılmayacak',
      );
      expect(
        outcome(
          await world.call('PATCH', itemPath(world, install.id), world.mel, {
            status: dropped?.id,
          }),
        ),
      ).toEqual({ status: 409, code: 'BLOCKED_BY_OPEN_ITEM' });
      const still = await world.call('GET', itemPath(world, install.id), world.mel);
      expect((still.body as WorkItem).state).toBe('open');
      // Once both are done, it finishes; a blocker in another project counts as any other.
      await finish(world, training, world.mel);
      await finish(world, supplier, world.mel);
      expect((await finish(world, install, world.mel)).status).toBe(200);
    });
  });

  test('a member’s override is 403 naming who may; the lead’s finishes it, with a reason nobody edits or deletes alone, on the trail', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const blocker = await anItem(world, 'Engel', { project: world.izmir });
      const blocked = await anItem(world, 'Bekleyen', { project: world.izmir });
      await blocks(world, blocker, blocked);
      const reason = { override: { reason: '  Müşteri onayı sözlü geldi; kayıt sonra.  ' } };
      const member = await finish(world, blocked, world.mel, reason);
      expect(outcome(member)).toEqual({ status: 403, code: 'FORBIDDEN' });
      expect((member.body as { error: { message: string } }).error.message).toContain('lead');
      const lead = await finish(world, blocked, world.lea, reason);
      expect(lead.status).toBe(200);
      expect((lead.body as WorkItem).state).toBe('done');
      // Not counted among its comments.
      expect((lead.body as WorkItem).commentCount).toBe(0);
      const comments = await world.call(
        'GET',
        `${itemPath(world, blocked.id)}/comments`,
        world.mel,
      );
      const [written] = (comments.body as { data: readonly WorkItemComment[] }).data;
      expect(written).toMatchObject({
        kind: 'override_reason',
        authorId: world.lea.userId,
        body: 'Müşteri onayı sözlü geldi; kayıt sonra.',
      });
      const commentPath = `/api/workspaces/${world.workspace}/work-item-comments/${written?.id ?? ''}`;
      expect(outcome(await world.call('PATCH', commentPath, world.lea, { body: 'Başka' }))).toEqual(
        {
          status: 403,
          code: 'FORBIDDEN',
        },
      );
      expect(outcome(await world.call('DELETE', commentPath, world.oz))).toEqual({
        status: 403,
        code: 'FORBIDDEN',
      });
      const trail = await db
        .selectFrom('audit_log')
        .select(['actor_user_id', 'target_id', 'metadata'])
        .where('workspace_id', '=', world.workspace)
        .where('action', '=', 'work_item.block_overridden')
        .execute();
      expect(trail).toEqual([
        {
          actor_user_id: world.lea.userId,
          target_id: blocked.id,
          metadata: { blockers: blocker.id, comment: written?.id },
        },
      ]);
      // The link stays: the item is done, its blocker still open, and both say so.
      const links = await world.call('GET', `${itemPath(world, blocked.id)}/links`, world.mel);
      expect((links.body as { blockedBy: readonly unknown[] }).blockedBy).toHaveLength(1);
    });
  });

  test('with no lead an owner overrides and a member may not; the refusal says whether the caller may', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const blocker = await anItem(world, 'Engel', { project: world.igdir });
      const blocked = await anItem(world, 'Bekleyen', { project: world.igdir });
      await blocks(world, blocker, blocked);
      expect(detailsOf(await finish(world, blocked, world.oz))).toMatchObject({
        mayOverride: true,
      });
      expect(
        outcome(await finish(world, blocked, world.lea, { override: { reason: 'x' } })),
      ).toEqual({
        status: 403,
        code: 'FORBIDDEN',
      });
      expect(
        (await finish(world, blocked, world.oz, { override: { reason: 'Karar verildi' } })).status,
      ).toBe(200);
    });
  });

  test('an override with nothing open blocking lands the change and posts nothing; an empty reason is 400', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const free = await anItem(world, 'Serbest', { project: world.izmir });
      for (const reason of ['', '   \n '])
        expect(outcome(await finish(world, free, world.lea, { override: { reason } }))).toEqual({
          status: 400,
          code: 'VALIDATION_FAILED',
        });
      expect(
        (await finish(world, free, world.lea, { override: { reason: 'gerek yok' } })).status,
      ).toBe(200);
      const comments = await world.call('GET', `${itemPath(world, free.id)}/comments`, world.mel);
      expect((comments.body as { data: readonly unknown[] }).data).toEqual([]);
    });
  });

  test('the gate’s refusal comes before the blocker’s; a blocker in an archived project still blocks, named as archived', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const parent = await anItem(world, 'Üst', { project: world.izmir });
      await anItem(world, 'Alt', { project: world.izmir, parent });
      const blocker = await anItem(world, 'Rafta', { project: world.igdir });
      await blocks(world, blocker, parent);
      expect(outcome(await finish(world, parent, world.mel))).toEqual({
        status: 409,
        code: 'STAGE_HAS_OPEN_ITEMS',
      });
      const lone = await anItem(world, 'Tek', { project: world.izmir });
      await blocks(world, blocker, lone);
      await world.call(
        'PATCH',
        `/api/workspaces/${world.workspace}/projects/${world.igdir.id}`,
        world.oz,
        {
          archived: true,
        },
      );
      const refused = await finish(world, lone, world.mel);
      expect(outcome(refused)).toEqual({ status: 409, code: 'BLOCKED_BY_OPEN_ITEM' });
      expect(detailsOf(refused)).toMatchObject({ blockers: [{ id: blocker.id, archived: true }] });
    });
  });
});

describe('integration: the override is the say of the project a blocked item is in, not of one it is moved to (D-378)', () => {
  const OVERRIDE = { override: { reason: 'Karar verildi' } };

  /** Kars, led by Ali: the project a blocked item of İzmir (led by Lea) would be moved to. */
  const kars = async (world: World): Promise<ProjectDetail> =>
    (
      await world.call('POST', `/api/workspaces/${world.workspace}/projects`, world.oz, {
        templateId: 'simple-list',
        name: 'Kars',
        leadId: world.ali.userId,
      })
    ).body as ProjectDetail;

  const aBlockedItem = async (
    world: World,
    project?: ProjectDetail,
  ): Promise<{ blocker: WorkItem; blocked: WorkItem }> => {
    const blocker = await anItem(world, 'Engel', { project: world.igdir });
    const blocked = await anItem(world, 'Bekleyen', project === undefined ? {} : { project });
    await blocks(world, blocker, blocked);
    return { blocker, blocked };
  };

  const placeOf = async (
    world: World,
    item: WorkItem,
  ): Promise<{ projectId: string | null; state: string }> => {
    const read = (await world.call('GET', itemPath(world, item.id), world.mel)).body as WorkItem;
    return { projectId: read.projectId, state: read.state };
  };

  test('the lead of the project it would land in neither moves and finishes it in one change nor in two', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const landing = await kars(world);
      const { blocked } = await aBlockedItem(world, world.izmir);
      const moveAndFinish = { projectId: landing.id, state: 'done' };
      // Asked without a reason, the refusal says Ali may not: the say is İzmir's, where the item is.
      const asked = await world.call(
        'PATCH',
        itemPath(world, blocked.id),
        world.ali,
        moveAndFinish,
      );
      expect(outcome(asked)).toEqual({ status: 409, code: 'BLOCKED_BY_OPEN_ITEM' });
      expect(detailsOf(asked)).toMatchObject({ mayOverride: false });
      expect(
        outcome(
          await world.call('PATCH', itemPath(world, blocked.id), world.ali, {
            ...moveAndFinish,
            ...OVERRIDE,
          }),
        ),
      ).toEqual({ status: 403, code: 'FORBIDDEN' });
      // Nor in two steps: the move out of İzmir is İzmir's lead's to make while something blocks it.
      const moved = await world.call('PATCH', itemPath(world, blocked.id), world.ali, {
        projectId: landing.id,
      });
      expect(outcome(moved)).toEqual({ status: 403, code: 'FORBIDDEN' });
      expect((moved.body as { error: { message: string } }).error.message).toContain('lead');
      expect(
        outcome(
          await world.call('PATCH', itemPath(world, blocked.id), world.mel, {
            projectId: landing.id,
          }),
        ),
      ).toEqual({ status: 403, code: 'FORBIDDEN' });
      expect(await placeOf(world, blocked)).toEqual({ projectId: world.izmir.id, state: 'open' });
      const trail = await db
        .selectFrom('audit_log')
        .select('action')
        .where('workspace_id', '=', world.workspace)
        .where('target_id', '=', blocked.id)
        .where('action', 'in', ['work_item.moved', 'work_item.block_overridden'])
        .execute();
      expect(trail).toEqual([]);
    });
  });

  test('the lead of the project it is in, an owner or an admin moves it and finishes it in one change', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const landing = await kars(world);
      const admin = await aSignedInUser(db, nextClock(), 'ada');
      await db
        .insertInto('workspace_members')
        .values({ workspace_id: world.workspace, user_id: admin.userId, role: 'admin' })
        .execute();
      for (const who of [world.lea, world.oz, admin]) {
        const { blocked } = await aBlockedItem(world, world.izmir);
        const asked = await world.call('PATCH', itemPath(world, blocked.id), who, {
          projectId: landing.id,
          state: 'done',
        });
        expect(detailsOf(asked)).toMatchObject({ mayOverride: true });
        const done = await world.call('PATCH', itemPath(world, blocked.id), who, {
          projectId: landing.id,
          state: 'done',
          ...OVERRIDE,
        });
        expect(done.status).toBe(200);
        expect(await placeOf(world, blocked)).toEqual({ projectId: landing.id, state: 'done' });
      }
    });
  });

  test('once its own lead moved it, the say is the new project’s: its lead finishes it, the old one no longer may', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const landing = await kars(world);
      const { blocked } = await aBlockedItem(world, world.izmir);
      const moved = await world.call('PATCH', itemPath(world, blocked.id), world.lea, {
        projectId: landing.id,
      });
      expect(moved.status).toBe(200);
      expect(outcome(await finish(world, blocked, world.lea, OVERRIDE))).toEqual({
        status: 403,
        code: 'FORBIDDEN',
      });
      expect((await finish(world, blocked, world.ali, OVERRIDE)).status).toBe(200);
    });
  });

  test('an item with no blocking link moves for any member; one at either end of a link, done or not, by its lead (D-378, 2026-12-05)', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const landing = await kars(world);
      const free = await anItem(world, 'Serbest', { project: world.izmir });
      expect(
        (await world.call('PATCH', itemPath(world, free.id), world.mel, { projectId: landing.id }))
          .status,
      ).toBe(200);
      const { blocker, blocked } = await aBlockedItem(world, world.izmir);
      expect((await finish(world, blocked, world.lea, OVERRIDE)).status).toBe(200);
      // Done, it still carries the say over its blocker's reopen: it leaves İzmir by İzmir's lead.
      for (const [who, status] of [
        [world.mel, 403],
        [world.lea, 200],
      ] as const)
        expect(
          (
            await world.call('PATCH', itemPath(world, blocked.id), who, {
              projectId: landing.id,
            })
          ).status,
        ).toBe(status);
      // Behind a done blocker the same: the blocker may reopen.
      const waiting = await anItem(world, 'Sonra', { project: world.izmir });
      await blocks(world, blocker, waiting);
      await finish(world, blocker, world.mel);
      for (const [who, status] of [
        [world.mel, 403],
        [world.lea, 200],
      ] as const)
        expect(
          (
            await world.call('PATCH', itemPath(world, waiting.id), who, {
              projectId: landing.id,
            })
          ).status,
        ).toBe(status);
    });
  });

  test('a blocked item in no project is moved into one, or out of its own to none, only by who may finish it where it is', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const landing = await kars(world);
      const { blocked: loose } = await aBlockedItem(world);
      for (const who of [world.mel, world.ali])
        expect(
          outcome(
            await world.call('PATCH', itemPath(world, loose.id), who, { projectId: landing.id }),
          ),
        ).toEqual({ status: 403, code: 'FORBIDDEN' });
      expect(
        (await world.call('PATCH', itemPath(world, loose.id), world.oz, { projectId: landing.id }))
          .status,
      ).toBe(200);
      const { blocked } = await aBlockedItem(world, world.izmir);
      expect(
        outcome(
          await world.call('PATCH', itemPath(world, blocked.id), world.mel, { projectId: null }),
        ),
      ).toEqual({ status: 403, code: 'FORBIDDEN' });
      expect(
        (await world.call('PATCH', itemPath(world, blocked.id), world.lea, { projectId: null }))
          .status,
      ).toBe(200);
    });
  });

  test('a guest is 403, a stranger 404, and an item of an archived project 409 before any of it', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const landing = await kars(world);
      const { blocked } = await aBlockedItem(world, world.izmir);
      const moveAndFinish = { projectId: landing.id, state: 'done', ...OVERRIDE };
      // A guest let into projects reads the item and changes none of it.
      const guest = await aSignedInUser(db, nextClock(), 'gus');
      await db
        .insertInto('workspace_members')
        .values({
          workspace_id: world.workspace,
          user_id: guest.userId,
          role: 'member',
          access_kind: 'guest',
          guest_since: new Date(0),
          guest_expires_at: null,
          guest_modules: ['projects'],
        })
        .execute();
      expect(
        outcome(await world.call('PATCH', itemPath(world, blocked.id), guest, moveAndFinish)),
      ).toEqual({ status: 403, code: 'FORBIDDEN' });
      // The lead of a project in another workspace reaches neither this workspace nor its item.
      const stranger = await aSignedInUser(db, nextClock(), 'zed');
      const { id: elsewhere } = await db
        .insertInto('workspaces')
        .values({ name: 'Başka', slug: aUniqueSlug('bk') })
        .returning('id')
        .executeTakeFirstOrThrow();
      await db
        .insertInto('workspace_members')
        .values({ workspace_id: elsewhere, user_id: stranger.userId, role: 'owner' })
        .execute();
      const theirs = (
        await world.call('POST', `/api/workspaces/${elsewhere}/projects`, stranger, {
          templateId: 'simple-list',
          name: 'Van',
          leadId: stranger.userId,
        })
      ).body as ProjectDetail;
      expect(
        outcome(
          await world.call('PATCH', itemPath(world, blocked.id), stranger, {
            ...moveAndFinish,
            projectId: theirs.id,
          }),
        ),
      ).toEqual({ status: 404, code: 'WORKSPACE_NOT_FOUND' });
      expect(
        outcome(
          await world.call(
            'PATCH',
            `/api/workspaces/${elsewhere}/work-items/${blocked.id}`,
            stranger,
            {
              ...moveAndFinish,
              projectId: theirs.id,
            },
          ),
        ),
      ).toEqual({ status: 404, code: 'WORK_ITEM_NOT_FOUND' });
      // Nor is a project of another workspace a place to move it to: refused as no project here, before whose say it is.
      expect(
        outcome(
          await world.call('PATCH', itemPath(world, blocked.id), world.ali, {
            projectId: theirs.id,
          }),
        ),
      ).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
      await world.call(
        'PATCH',
        `/api/workspaces/${world.workspace}/projects/${world.izmir.id}`,
        world.oz,
        { archived: true },
      );
      expect(
        outcome(await world.call('PATCH', itemPath(world, blocked.id), world.lea, moveAndFinish)),
      ).toEqual({ status: 409, code: 'PROJECT_ARCHIVED' });
      expect(await placeOf(world, blocked)).toEqual({ projectId: world.izmir.id, state: 'open' });
    });
  });
});

describe('integration: who is told an item is no longer blocked (plan G2, design §6.21)', () => {
  test('finishing the last open blocker tells the dependant’s assignee and followers once, never the actor or one who no longer reaches projects', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const first = await anItem(world, 'Birinci', { project: world.izmir });
      const second = await anItem(world, 'İkinci', { project: world.izmir });
      const blocked = await anItem(world, 'Bekleyen', {
        project: world.izmir,
        assignee: world.ali,
      });
      await blocks(world, first, blocked);
      await blocks(world, second, blocked);
      // A follower who lost projects (a guest let into chat alone) is told nothing.
      await db
        .insertInto('work_item_followers')
        .values({ workspace_id: world.workspace, item_id: blocked.id, user_id: world.gul.userId })
        .execute();
      // Mel made it and so follows it; Mel finishes the blockers, so is never told.
      await finish(world, first, world.mel);
      expect(await unblockedNotices(db, blocked.id)).toEqual([]);
      await finish(world, second, world.lea);
      expect(await unblockedNotices(db, blocked.id)).toEqual(
        [{ recipient: world.ali.userId }, { recipient: world.mel.userId }].toSorted((a, b) =>
          a.recipient < b.recipient ? -1 : 1,
        ),
      );
    });
  });

  test('deleting an item on its own tells its dependants’ people and the trail counts its links; deleting the project tells nobody', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const blocker = await anItem(world, 'Silinecek', { project: world.igdir });
      const blocked = await anItem(world, 'Bekleyen', {
        project: world.izmir,
        assignee: world.ali,
      });
      await blocks(world, blocker, blocked);
      // It holds open work back in another project, so its delete is the owner's, not its maker's alone (D-378, rule 2).
      expect((await world.call('DELETE', itemPath(world, blocker.id), world.mel)).status).toBe(403);
      expect((await world.call('DELETE', itemPath(world, blocker.id), world.oz)).status).toBe(204);
      expect(await unblockedNotices(db, blocked.id)).toEqual(
        [{ recipient: world.ali.userId }, { recipient: world.mel.userId }].toSorted((a, b) =>
          a.recipient < b.recipient ? -1 : 1,
        ),
      );
      const deleted = await db
        .selectFrom('audit_log')
        .select('metadata')
        .where('workspace_id', '=', world.workspace)
        .where('action', '=', 'work_item.deleted')
        .where('target_id', '=', blocker.id)
        .executeTakeFirstOrThrow();
      expect(deleted.metadata).toEqual({ links: '1' });

      const other = await anItem(world, 'Başka engel', { project: world.igdir });
      const waiting = await anItem(world, 'Yine bekleyen', {
        project: world.izmir,
        assignee: world.ali,
      });
      await blocks(world, other, waiting);
      expect(
        (
          await world.call(
            'DELETE',
            `/api/workspaces/${world.workspace}/projects/${world.igdir.id}`,
            world.oz,
          )
        ).status,
      ).toBe(204);
      expect(await unblockedNotices(db, waiting.id)).toEqual([]);
      expect((await finish(world, waiting, world.ali)).status).toBe(200);
    });
  });

  test('a blocker that holds others, deleted with its branch, tells nobody', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const branch = await anItem(world, 'Dal', { project: world.igdir });
      await anItem(world, 'Yaprak', { project: world.igdir, parent: branch });
      const blocked = await anItem(world, 'Bekleyen', {
        project: world.izmir,
        assignee: world.ali,
      });
      await blocks(world, branch, blocked);
      expect((await world.call('DELETE', itemPath(world, branch.id), world.oz)).status).toBe(204);
      expect(await unblockedNotices(db, blocked.id)).toEqual([]);
    });
  });
});
