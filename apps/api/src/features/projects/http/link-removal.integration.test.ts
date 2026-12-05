/**
 * Who may remove a link that blocks (plan G2.3, D-378, owner 2026-12-05, amended P0.3c): any `blocks` link, whatever its ends'
 * states, is the say of the lead of each project it joins (one lead when both ends are in one project), or of whoever holds
 * `projects.override-block` (owner, admin); an end in no project, or in a project with no lead, leaves it to the latter. A
 * related link stays any member's. A guest is `403`, a
 * stranger `404` and an archived project at either end `409` before the new rule is asked. A refusal removes nothing and records
 * nothing. Every request is the real application's, on the harness's rolled-back transaction.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, withRollback, type Executor } from '@purlay/db';
import { type ProjectDetail, type WorkItem, type WorkItemLink } from '@purlay/types';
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

interface World {
  readonly db: Executor;
  readonly call: ReturnType<typeof caller>;
  readonly owner: SignedInUser;
  readonly admin: SignedInUser;
  /** The lead of İzmir and of Iznik: the one person who leads both ends of a link between them. */
  readonly leadX: SignedInUser;
  /** The lead of Yalova. */
  readonly leadY: SignedInUser;
  readonly member: SignedInUser;
  /** A guest whose access names projects: they read the links and write none. */
  readonly guest: SignedInUser;
  /** The owner of another workspace, a stranger to this one. */
  readonly outsider: SignedInUser;
  readonly workspace: string;
  /** The outsider's own workspace. */
  readonly elsewhere: string;
  readonly izmir: ProjectDetail;
  readonly iznik: ProjectDetail;
  readonly yalova: ProjectDetail;
  /** A project with no lead. */
  readonly nolead: ProjectDetail;
}

const aWorld = async (db: Executor): Promise<World> => {
  const call = caller(db);
  const { id: workspace } = await db
    .insertInto('workspaces')
    .values({ name: 'Bağ yetkisi', slug: aUniqueSlug('lr') })
    .returning('id')
    .executeTakeFirstOrThrow();
  const people = await Promise.all(
    ['owner', 'admin', 'leadx', 'leady', 'member', 'guest', 'outsider'].map(
      async (name) => await aSignedInUser(db, nextClock(), name),
    ),
  );
  const [owner, admin, leadX, leadY, member, guest, outsider] = people;
  if (
    owner === undefined ||
    admin === undefined ||
    leadX === undefined ||
    leadY === undefined ||
    member === undefined ||
    guest === undefined ||
    outsider === undefined
  )
    throw new Error('seven people');
  await db
    .insertInto('workspace_members')
    .values([
      { workspace_id: workspace, user_id: owner.userId, role: 'owner' },
      { workspace_id: workspace, user_id: admin.userId, role: 'admin' },
      { workspace_id: workspace, user_id: leadX.userId, role: 'member' },
      { workspace_id: workspace, user_id: leadY.userId, role: 'member' },
      { workspace_id: workspace, user_id: member.userId, role: 'member' },
      {
        workspace_id: workspace,
        user_id: guest.userId,
        role: 'member',
        access_kind: 'guest',
        guest_since: new Date(0),
        guest_expires_at: null,
        guest_modules: ['projects'],
      },
    ])
    .execute();
  const { id: elsewhere } = await db
    .insertInto('workspaces')
    .values({ name: 'Başka', slug: aUniqueSlug('lr2') })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('workspace_members')
    .values({ workspace_id: elsewhere, user_id: outsider.userId, role: 'owner' })
    .execute();
  const project = async (name: string, lead?: SignedInUser): Promise<ProjectDetail> => {
    const answer = await call('POST', `/api/workspaces/${workspace}/projects`, owner, {
      templateId: 'simple-list',
      name,
      ...(lead === undefined ? {} : { leadId: lead.userId }),
    });
    expect(answer.status).toBe(201);
    return answer.body as ProjectDetail;
  };
  return {
    db,
    call,
    owner,
    admin,
    leadX,
    leadY,
    member,
    guest,
    outsider,
    workspace,
    elsewhere,
    izmir: await project('İzmir', leadX),
    iznik: await project('İznik', leadX),
    yalova: await project('Yalova', leadY),
    nolead: await project('Lidersiz'),
  };
};

/** An item made by the member, in a project or in none. */
const anItem = async (world: World, title: string, project?: ProjectDetail): Promise<WorkItem> => {
  const answer = await world.call(
    'POST',
    `/api/workspaces/${world.workspace}/work-items`,
    world.member,
    { title, ...(project === undefined ? {} : { projectId: project.id }) },
  );
  expect(answer.status).toBe(201);
  return answer.body as WorkItem;
};

const itemPath = (world: World, id: string): string =>
  `/api/workspaces/${world.workspace}/work-items/${id}`;

/** `blocker` blocks `blocked`, linked by the member (making a link is any member's, as before). */
const blocks = async (
  world: World,
  blocker: WorkItem,
  blocked: WorkItem,
): Promise<WorkItemLink> => {
  const answer = await world.call('POST', `${itemPath(world, blocker.id)}/links`, world.member, {
    kind: 'blocks',
    otherId: blocked.id,
  });
  expect(answer.status).toBe(201);
  return answer.body as WorkItemLink;
};

const linkPath = (world: World, link: WorkItemLink, workspace = world.workspace): string =>
  `/api/workspaces/${workspace}/work-item-links/${link.id}`;

const remove = async (world: World, link: WorkItemLink, who: SignedInUser): Promise<Answer> =>
  await world.call('DELETE', linkPath(world, link), who);

const finish = async (world: World, item: WorkItem, who: SignedInUser): Promise<Answer> =>
  await world.call('PATCH', itemPath(world, item.id), who, { state: 'done' });

/** Whether the link is still there, and how many removals the trail holds for it. */
const left = async (
  world: World,
  link: WorkItemLink,
): Promise<{ readonly there: boolean; readonly removals: number }> => {
  const row = await world.db
    .selectFrom('work_item_links')
    .select('id')
    .where('id', '=', link.id)
    .executeTakeFirst();
  const trail = await world.db
    .selectFrom('audit_log')
    .select('id')
    .where('workspace_id', '=', world.workspace)
    .where('action', '=', 'work_item.link_removed')
    .execute();
  return { there: row !== undefined, removals: trail.length };
};

/** The refusal a person without the say gets, and nothing removed or recorded. */
const refusedFor = async (
  world: World,
  link: WorkItemLink,
  who: SignedInUser,
  expected: { readonly status: number; readonly code: string },
): Promise<void> => {
  expect(outcome(await remove(world, link, who))).toEqual(expected);
  expect(await left(world, link)).toEqual({ there: true, removals: 0 });
};

const FORBIDDEN = { status: 403, code: 'FORBIDDEN' } as const;
/** The refusal a person without a block's say gets (D-378): which act, and whether only an owner or an admin can. */
const GATED = { status: 403, code: 'BLOCKING_LEAD_REQUIRED' } as const;

const detailsOf = (answer: Answer): unknown =>
  (answer.body as { error?: { details?: unknown } } | null)?.error?.details;

describe('integration: who may remove a link that blocks (plan G2.3, D-378)', () => {
  test('across two projects: neither lead alone, nor a member, a guest or a stranger; the owner and an admin may', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const blocker = await anItem(world, 'Tedarik', world.yalova);
      const blocked = await anItem(world, 'Kurulum', world.izmir);
      const link = await blocks(world, blocker, blocked);
      for (const who of [world.leadX, world.leadY, world.member])
        await refusedFor(world, link, who, GATED);
      expect(detailsOf(await remove(world, link, world.member))).toEqual({
        act: 'unlink',
        leadless: false,
      });
      await refusedFor(world, link, world.guest, FORBIDDEN);
      await refusedFor(world, link, world.outsider, { status: 404, code: 'WORKSPACE_NOT_FOUND' });
      // From the stranger's own workspace the link is not there at all.
      expect(
        outcome(await world.call('DELETE', linkPath(world, link, world.elsewhere), world.outsider)),
      ).toEqual({ status: 404, code: 'LINK_NOT_FOUND' });
      expect((await remove(world, link, world.owner)).status).toBe(204);
      expect(await left(world, link)).toEqual({ there: false, removals: 1 });
      const again = await blocks(world, blocker, blocked);
      expect((await remove(world, again, world.admin)).status).toBe(204);
      expect(await left(world, again)).toEqual({ there: false, removals: 2 });
    });
  });

  test('whoever leads both projects it joins may; within one project its lead may, the other lead and a member not', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const across = await blocks(
        world,
        await anItem(world, 'Ölçü', world.iznik),
        await anItem(world, 'Montaj', world.izmir),
      );
      expect((await remove(world, across, world.leadX)).status).toBe(204);
      const within = await blocks(
        world,
        await anItem(world, 'Plan', world.izmir),
        await anItem(world, 'Uygulama', world.izmir),
      );
      for (const who of [world.leadY, world.member]) {
        expect(outcome(await remove(world, within, who))).toEqual(GATED);
        expect((await left(world, within)).there).toBe(true);
      }
      expect((await remove(world, within, world.leadX)).status).toBe(204);
      expect(await left(world, within)).toEqual({ there: false, removals: 2 });
    });
  });

  test('an end in no project, or in a project with no lead, leaves it to the owner and an admin', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const loose = await blocks(
        world,
        await anItem(world, 'Projesiz'),
        await anItem(world, 'İzmir işi', world.izmir),
      );
      const looseBlocked = await blocks(
        world,
        await anItem(world, 'İzmir engeli', world.izmir),
        await anItem(world, 'Projesiz bekleyen'),
      );
      const leaderless = await blocks(
        world,
        await anItem(world, 'Lidersiz engel', world.nolead),
        await anItem(world, 'Lidersiz bekleyen', world.nolead),
      );
      for (const link of [loose, looseBlocked, leaderless])
        for (const who of [world.leadX, world.member])
          expect(outcome(await remove(world, link, who))).toEqual(GATED);
      expect(await left(world, loose)).toEqual({ there: true, removals: 0 });
      expect((await remove(world, loose, world.admin)).status).toBe(204);
      expect((await remove(world, looseBlocked, world.owner)).status).toBe(204);
      expect((await remove(world, leaderless, world.admin)).status).toBe(204);
    });
  });

  test('an archived project at either end is 409 before the new rule, for the owner and a lead as for a member', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const link = await blocks(
        world,
        await anItem(world, 'Rafta', world.yalova),
        await anItem(world, 'Canlı', world.izmir),
      );
      const archived = await world.call(
        'PATCH',
        `/api/workspaces/${world.workspace}/projects/${world.yalova.id}`,
        world.owner,
        { archived: true },
      );
      expect(archived.status).toBe(200);
      for (const who of [world.owner, world.admin, world.leadX, world.leadY, world.member])
        await refusedFor(world, link, who, { status: 409, code: 'PROJECT_ARCHIVED' });
      // A guest is refused first of all, as before.
      await refusedFor(world, link, world.guest, FORBIDDEN);
    });
  });

  test('a related link stays any member’s', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const one = await anItem(world, 'Bir', world.yalova);
      const two = await anItem(world, 'İki', world.izmir);
      const related = await world.call('POST', `${itemPath(world, one.id)}/links`, world.member, {
        kind: 'relates',
        otherId: two.id,
      });
      expect(related.status).toBe(201);
      expect((await remove(world, related.body as WorkItemLink, world.member)).status).toBe(204);
    });
  });

  test('inside one project a blocks link with a done end is its lead’s too: a member and the other lead not (D-378, 2026-12-05)', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const doneBlocker = await anItem(world, 'Bitti', world.izmir);
      const fromDone = await blocks(
        world,
        doneBlocker,
        await anItem(world, 'Bekleyen', world.izmir),
      );
      expect((await finish(world, doneBlocker, world.member)).status).toBe(200);
      const doneDependant = await anItem(world, 'Bitmiş bekleyen', world.izmir);
      expect((await finish(world, doneDependant, world.member)).status).toBe(200);
      const toDone = await blocks(world, await anItem(world, 'Açık', world.izmir), doneDependant);
      const bothDone = await blocks(
        world,
        await anItem(world, 'Önce', world.izmir),
        await anItem(world, 'Sonra', world.izmir),
      );
      for (const end of [bothDone.sourceId, bothDone.targetId])
        expect(
          (await world.call('PATCH', itemPath(world, end), world.member, { state: 'done' })).status,
        ).toBe(200);
      for (const link of [fromDone, toDone, bothDone])
        for (const who of [world.member, world.leadY]) await refusedFor(world, link, who, GATED);
      expect(detailsOf(await remove(world, fromDone, world.member))).toEqual({
        act: 'unlink',
        leadless: false,
      });
      expect((await remove(world, fromDone, world.leadX)).status).toBe(204);
      expect((await remove(world, toDone, world.owner)).status).toBe(204);
      expect((await remove(world, bothDone, world.admin)).status).toBe(204);
      expect(await left(world, bothDone)).toEqual({ there: false, removals: 3 });
      // With no lead, only the owner or an admin.
      const leaderless = await blocks(
        world,
        await anItem(world, 'Lidersiz bitti', world.nolead),
        await anItem(world, 'Lidersiz bekleyen', world.nolead),
      );
      expect(
        (
          await world.call('PATCH', itemPath(world, leaderless.sourceId), world.member, {
            state: 'done',
          })
        ).status,
      ).toBe(200);
      expect(detailsOf(await remove(world, leaderless, world.member))).toEqual({
        act: 'unlink',
        leadless: true,
      });
    });
  });

  test('two items in no project: a blocks link with a done end is the owner’s or an admin’s, even for the member who made both', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const blocker = await anItem(world, 'Projesiz engel');
      const link = await blocks(world, blocker, await anItem(world, 'Projesiz bekleyen'));
      expect((await finish(world, blocker, world.member)).status).toBe(200);
      expect(outcome(await remove(world, link, world.member))).toEqual(GATED);
      expect(detailsOf(await remove(world, link, world.member))).toEqual({
        act: 'unlink',
        leadless: true,
      });
      expect((await remove(world, link, world.admin)).status).toBe(204);
    });
  });

  test('the four-request undo inside one project is closed: finish, finish, remove the link, reopen', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const blocker = await anItem(world, 'Tedarik', world.izmir);
      const blocked = await anItem(world, 'Kurulum', world.izmir);
      const link = await blocks(world, blocker, blocked);
      expect((await finish(world, blocker, world.member)).status).toBe(200);
      expect((await finish(world, blocked, world.member)).status).toBe(200);
      await refusedFor(world, link, world.member, GATED);
      expect(
        outcome(
          await world.call('PATCH', itemPath(world, blocker.id), world.member, { state: 'open' }),
        ),
      ).toEqual(GATED);
    });
  });

  test('across projects a blocks link is the say of its leads whatever its ends: the four-request undo is closed (D-378, 2026-12-05)', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      // Finish the blocker, then the dependant: removing the link as a member is refused, so the blocker cannot be reopened free.
      const blocker = await anItem(world, 'Tedarik', world.yalova);
      const blocked = await anItem(world, 'Kurulum', world.izmir);
      const link = await blocks(world, blocker, blocked);
      expect((await finish(world, blocker, world.member)).status).toBe(200);
      await refusedFor(world, link, world.member, GATED);
      expect((await finish(world, blocked, world.member)).status).toBe(200);
      for (const who of [world.member, world.leadX, world.leadY])
        await refusedFor(world, link, who, GATED);
      await refusedFor(world, link, world.guest, FORBIDDEN);
      await refusedFor(world, link, world.outsider, { status: 404, code: 'WORKSPACE_NOT_FOUND' });
      expect((await remove(world, link, world.admin)).status).toBe(204);
      // A done dependant behind an open blocker the same; the one who leads both projects may.
      const toDone = await anItem(world, 'Bitmiş', world.izmir);
      expect((await finish(world, toDone, world.member)).status).toBe(200);
      const across = await blocks(world, await anItem(world, 'Ölçü', world.iznik), toDone);
      expect(outcome(await remove(world, across, world.member))).toEqual(GATED);
      expect((await remove(world, across, world.leadX)).status).toBe(204);
      // An end in no project leaves it to the owner and an admin.
      const loose = await anItem(world, 'Projesiz');
      expect((await finish(world, loose, world.member)).status).toBe(200);
      const fromLoose = await blocks(world, loose, await anItem(world, 'Bekleyen', world.izmir));
      expect(detailsOf(await remove(world, fromLoose, world.leadX))).toEqual({
        act: 'unlink',
        leadless: true,
      });
      expect((await remove(world, fromLoose, world.owner)).status).toBe(204);
    });
  });

  test('a member can no longer take the link away to finish over the lead: the delete is 403, the finish still 409', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const blocker = await anItem(world, 'Onay', world.izmir);
      const blocked = await anItem(world, 'Teslim', world.izmir);
      const link = await blocks(world, blocker, blocked);
      await refusedFor(world, link, world.member, GATED);
      expect(outcome(await finish(world, blocked, world.member))).toEqual({
        status: 409,
        code: 'BLOCKED_BY_OPEN_ITEM',
      });
      const row = await world.db
        .selectFrom('work_items')
        .select('state')
        .where('id', '=', blocked.id)
        .executeTakeFirstOrThrow();
      expect(row.state).toBe('open');
    });
  });
});
