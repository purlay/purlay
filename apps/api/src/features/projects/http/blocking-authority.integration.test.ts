/**
 * A block is a hard control (D-378, owner ruling 2026-12-05): what it holds is undone only by who has the say over it.
 *
 * - **Reopen.** An item that a done item waits on reopens only by the lead of each such done item's project, or whoever holds
 *   `projects.override-block` (owner, admin); a done item in no project, or in a project with no lead, leaves it to the latter.
 *   With no done item waiting on it, a reopen is any member's, as before.
 * - **Move.** An open item that holds an open item back leaves its project only by its project's lead, an owner or an admin.
 * - **Delete.** An item whose branch holds open work back is deleted only by who may also remove those links, on top of who may
 *   delete it; a project whose items hold open work back in another project the same.
 *
 * Every refusal is `403 BLOCKING_LEAD_REQUIRED` with `details.act` and `details.leadless`, changes nothing and records nothing.
 * A guest is `403 FORBIDDEN`, a stranger `404` and an archived project `409` before the new rules are asked. Every request is the
 * real application's, on the harness's rolled-back transaction.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, withRollback, type Executor } from '@purlay/db';
import { type ProjectDetail, type WorkItem } from '@purlay/types';
import { composition } from '../../../composition';
import { createApp } from '../../../ingress/http/app';
import { fixedClock } from '../../../platform/clock';
import { NOW, testDependencies } from '../../../testing/doubles';
import { aSignedInUser, type SignedInUser } from '../../../testing/signed-in';
import { liveItems } from '../live-items';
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

interface Outcome {
  readonly status: number;
  readonly code?: unknown;
  readonly details?: unknown;
}

/** The status, and for a refusal its code and, for the new one, its details. */
const outcome = (answer: Answer): Outcome => {
  const error = (answer.body as { error?: { code?: string; details?: unknown } } | null)?.error;
  if (error === undefined) return { status: answer.status };
  return error.code === 'BLOCKING_LEAD_REQUIRED'
    ? { status: answer.status, code: error.code, details: error.details }
    : { status: answer.status, code: error.code };
};

const gated = (act: 'reopen' | 'move' | 'delete', leadless = false): Outcome => ({
  status: 403,
  code: 'BLOCKING_LEAD_REQUIRED',
  details: { act, leadless },
});

const FORBIDDEN: Outcome = { status: 403, code: 'FORBIDDEN' };
const STRANGER: Outcome = { status: 404, code: 'WORKSPACE_NOT_FOUND' };
const ARCHIVED: Outcome = { status: 409, code: 'PROJECT_ARCHIVED' };

interface World {
  readonly db: Executor;
  readonly call: ReturnType<typeof caller>;
  readonly owner: SignedInUser;
  readonly admin: SignedInUser;
  /** The lead of İzmir and of İznik. */
  readonly leadX: SignedInUser;
  /** The lead of Yalova. */
  readonly leadY: SignedInUser;
  readonly member: SignedInUser;
  readonly guest: SignedInUser;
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
    .values({ name: 'Engel yetkisi', slug: aUniqueSlug('ba') })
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
    .values({ name: 'Başka', slug: aUniqueSlug('ba2') })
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

/** An item made by `by` (the member unless named), in a project or in none, under a parent or not. */
const anItem = async (
  world: World,
  title: string,
  project?: ProjectDetail,
  by: SignedInUser = world.member,
  more: Record<string, unknown> = {},
): Promise<WorkItem> => {
  const answer = await world.call('POST', `/api/workspaces/${world.workspace}/work-items`, by, {
    title,
    ...(project === undefined ? {} : { projectId: project.id }),
    ...more,
  });
  expect(answer.status).toBe(201);
  return answer.body as WorkItem;
};

const itemPath = (world: World, id: string): string =>
  `/api/workspaces/${world.workspace}/work-items/${id}`;

const blocks = async (world: World, blocker: WorkItem, blocked: WorkItem): Promise<void> => {
  const answer = await world.call('POST', `${itemPath(world, blocker.id)}/links`, world.member, {
    kind: 'blocks',
    otherId: blocked.id,
  });
  expect(answer.status).toBe(201);
};

const change = async (
  world: World,
  item: WorkItem,
  who: SignedInUser,
  body: Record<string, unknown>,
): Promise<Outcome> => outcome(await world.call('PATCH', itemPath(world, item.id), who, body));

const finished = async (world: World, item: WorkItem): Promise<void> => {
  expect(await change(world, item, world.member, { state: 'done' })).toEqual({ status: 200 });
};

const remove = async (world: World, item: WorkItem, who: SignedInUser): Promise<Outcome> =>
  outcome(await world.call('DELETE', itemPath(world, item.id), who));

/** The item's state and project as stored, or nothing when it is gone. */
const stored = async (
  world: World,
  item: WorkItem,
): Promise<{ readonly state: string; readonly project_id: string | null } | undefined> =>
  await world.db
    .selectFrom(liveItems())
    .select(['state', 'project_id'])
    .where('id', '=', item.id)
    .executeTakeFirst();

/** How many entries the workspace's trail holds of one action. */
const trail = async (world: World, action: string): Promise<number> =>
  (
    await world.db
      .selectFrom('audit_log')
      .select('id')
      .where('workspace_id', '=', world.workspace)
      .where('action', '=', action)
      .execute()
  ).length;

/** `blocker` in `from` blocks `blocked` in `to`; both are finished, the blocker first, as any member may. */
const aDoneDependant = async (
  world: World,
  from: ProjectDetail | undefined,
  to: ProjectDetail | undefined,
): Promise<{ readonly blocker: WorkItem; readonly blocked: WorkItem }> => {
  const blocker = await anItem(world, 'Tedarik', from);
  const blocked = await anItem(world, 'Kurulum', to);
  await blocks(world, blocker, blocked);
  await finished(world, blocker);
  await finished(world, blocked);
  return { blocker, blocked };
};

/** A container (a stage) in İzmir, made by its lead once İzmir has a stage type. */
const aStageInIzmir = async (world: World): Promise<WorkItem> => {
  const task = world.izmir.types.find((type) => !type.contains);
  if (task === undefined) throw new Error('no task type');
  const shaped = await world.call(
    'PUT',
    `/api/workspaces/${world.workspace}/projects/${world.izmir.id}/types`,
    world.leadX,
    {
      types: [
        { id: task.id, name: task.name, glyph: task.glyph, contains: false },
        { name: 'Aşama', glyph: 'stage', contains: true },
      ],
    },
  );
  expect(shaped.status).toBe(200);
  const stage = (shaped.body as ProjectDetail).types.find((type) => type.contains);
  if (stage === undefined) throw new Error('no stage type');
  return await anItem(world, 'Aşama 1', world.izmir, world.leadX, { typeId: stage.id });
};

describe('integration: reopening what a done item waits on (D-378, rule b)', () => {
  test('across projects: the dependant’s lead, the owner and an admin may; its own lead, a member, a guest and a stranger not', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { blocker } = await aDoneDependant(world, world.izmir, world.yalova);
      const statusChanges = await trail(world, 'work_item.status_changed');
      for (const who of [world.member, world.leadX])
        expect(await change(world, blocker, who, { state: 'open' })).toEqual(gated('reopen'));
      expect(await change(world, blocker, world.guest, { state: 'open' })).toEqual(FORBIDDEN);
      expect(await change(world, blocker, world.outsider, { state: 'open' })).toEqual(STRANGER);
      // From the stranger's own workspace the item is not there at all.
      const fromElsewhere = `/api/workspaces/${world.elsewhere}/work-items/${blocker.id}`;
      expect(
        outcome(await world.call('PATCH', fromElsewhere, world.outsider, { state: 'open' })),
      ).toEqual({ status: 404, code: 'WORK_ITEM_NOT_FOUND' });
      expect(outcome(await world.call('DELETE', fromElsewhere, world.outsider))).toEqual({
        status: 404,
        code: 'WORK_ITEM_NOT_FOUND',
      });
      // Refused, it stays done and nothing is recorded.
      expect((await stored(world, blocker))?.state).toBe('done');
      expect(await trail(world, 'work_item.status_changed')).toBe(statusChanges);
      for (const who of [world.leadY, world.owner, world.admin]) {
        const fresh = await aDoneDependant(world, world.izmir, world.yalova);
        expect(await change(world, fresh.blocker, who, { state: 'open' })).toEqual({
          status: 200,
        });
      }
    });
  });

  test('the audit’s three steps no longer end with a done item over an open blocker', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const blocker = await anItem(world, 'Onay', world.yalova);
      const blocked = await anItem(world, 'Teslim', world.izmir);
      await blocks(world, blocker, blocked);
      expect((await change(world, blocked, world.member, { state: 'done' })).code).toBe(
        'BLOCKED_BY_OPEN_ITEM',
      );
      await finished(world, blocker);
      await finished(world, blocked);
      expect(await change(world, blocker, world.member, { state: 'open' })).toEqual(
        gated('reopen'),
      );
    });
  });

  test('by a status id, by a done-category status to an open one, and with a move in the same change', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { blocker } = await aDoneDependant(world, world.izmir, world.yalova);
      const open = world.izmir.statuses.find((status) => status.category === 'open');
      if (open === undefined) throw new Error('no open status');
      expect(await change(world, blocker, world.member, { status: open.id })).toEqual(
        gated('reopen'),
      );
      // Reopened and moved at once, into a project the caller leads: still the dependant's lead's say.
      expect(
        await change(world, blocker, world.leadX, { projectId: world.iznik.id, state: 'open' }),
      ).toEqual(gated('reopen'));
      // The dependant's lead passes the reopen, but the move out of İzmir is still İzmir's lead's.
      expect(
        await change(world, blocker, world.leadY, { projectId: world.yalova.id, state: 'open' }),
      ).toEqual(gated('move'));
      expect(await stored(world, blocker)).toEqual({ state: 'done', project_id: world.izmir.id });
    });
  });

  test('within one project its lead may and a member not; a done dependant in no project or with no lead is the owner’s or an admin’s', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const within = await aDoneDependant(world, world.izmir, world.izmir);
      expect(await change(world, within.blocker, world.member, { state: 'open' })).toEqual(
        gated('reopen'),
      );
      expect(await change(world, within.blocker, world.leadX, { state: 'open' })).toEqual({
        status: 200,
      });
      for (const to of [world.nolead, undefined]) {
        const { blocker } = await aDoneDependant(world, world.izmir, to);
        for (const who of [world.leadX, world.member])
          expect(await change(world, blocker, who, { state: 'open' })).toEqual(
            gated('reopen', true),
          );
        expect(await change(world, blocker, world.admin, { state: 'open' })).toEqual({
          status: 200,
        });
      }
    });
  });

  test('every done dependant’s lead: leading one of two projects is not enough', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const blocker = await anItem(world, 'Ortak', world.iznik);
      const inIzmir = await anItem(world, 'İzmir işi', world.izmir);
      const inYalova = await anItem(world, 'Yalova işi', world.yalova);
      await blocks(world, blocker, inIzmir);
      await blocks(world, blocker, inYalova);
      await finished(world, blocker);
      await finished(world, inIzmir);
      await finished(world, inYalova);
      for (const who of [world.leadX, world.leadY])
        expect(await change(world, blocker, who, { state: 'open' })).toEqual(gated('reopen'));
      expect(await change(world, blocker, world.owner, { state: 'open' })).toEqual({
        status: 200,
      });
    });
  });

  test('with no done item waiting on it a reopen stays any member’s: an open dependant, a related item, a done blocker of nothing', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const blocker = await anItem(world, 'Açık bekleyen', world.izmir);
      const waiting = await anItem(world, 'Bekleyen', world.yalova);
      await blocks(world, blocker, waiting);
      await finished(world, blocker);
      expect(await change(world, blocker, world.member, { state: 'open' })).toEqual({
        status: 200,
      });
      const one = await anItem(world, 'Bir', world.izmir);
      const two = await anItem(world, 'İki', world.yalova);
      const related = await world.call('POST', `${itemPath(world, one.id)}/links`, world.member, {
        kind: 'relates',
        otherId: two.id,
      });
      expect(related.status).toBe(201);
      await finished(world, one);
      await finished(world, two);
      expect(await change(world, one, world.member, { state: 'open' })).toEqual({ status: 200 });
    });
  });

  test('a container reopened by its own lead needs the done dependant’s lead too; the dependant’s lead does not pass the gate', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const container = await aStageInIzmir(world);
      const blocked = await anItem(world, 'Yalova teslimi', world.yalova);
      await blocks(world, container, blocked);
      expect(await change(world, container, world.leadX, { state: 'done' })).toEqual({
        status: 200,
      });
      await finished(world, blocked);
      expect(await change(world, container, world.leadX, { state: 'open' })).toEqual(
        gated('reopen'),
      );
      expect(await change(world, container, world.leadY, { state: 'open' })).toEqual(FORBIDDEN);
      expect(await change(world, container, world.owner, { state: 'open' })).toEqual({
        status: 200,
      });
    });
  });

  test('an archived project is 409 before the rule, for the owner as for a member', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { blocker } = await aDoneDependant(world, world.izmir, world.yalova);
      const archived = await world.call(
        'PATCH',
        `/api/workspaces/${world.workspace}/projects/${world.izmir.id}`,
        world.owner,
        { archived: true },
      );
      expect(archived.status).toBe(200);
      for (const who of [world.owner, world.leadY, world.member])
        expect(await change(world, blocker, who, { state: 'open' })).toEqual(ARCHIVED);
    });
  });
});

describe('integration: moving an item that holds open work back (D-378, rule 1)', () => {
  test('out of its project: its lead, the owner and an admin may; the other lead, a member, a guest and a stranger not', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const scene = async (): Promise<WorkItem> => {
        const blocker = await anItem(world, 'Tedarik', world.yalova);
        await blocks(world, blocker, await anItem(world, 'Kurulum', world.izmir));
        return blocker;
      };
      const blocker = await scene();
      const moves = await trail(world, 'work_item.moved');
      for (const who of [world.leadX, world.member]) {
        expect(await change(world, blocker, who, { projectId: world.izmir.id })).toEqual(
          gated('move'),
        );
        expect(await change(world, blocker, who, { projectId: null })).toEqual(gated('move'));
      }
      expect(await change(world, blocker, world.guest, { projectId: world.izmir.id })).toEqual(
        FORBIDDEN,
      );
      expect(await change(world, blocker, world.outsider, { projectId: world.izmir.id })).toEqual(
        STRANGER,
      );
      expect((await stored(world, blocker))?.project_id).toBe(world.yalova.id);
      expect(await trail(world, 'work_item.moved')).toBe(moves);
      for (const who of [world.leadY, world.owner, world.admin])
        expect(await change(world, await scene(), who, { projectId: world.izmir.id })).toEqual({
          status: 200,
        });
    });
  });

  test('within one project too, and with no lead or in no project only the owner or an admin', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const within = await anItem(world, 'Plan', world.izmir);
      await blocks(world, within, await anItem(world, 'Uygulama', world.izmir));
      expect(await change(world, within, world.member, { projectId: world.yalova.id })).toEqual(
        gated('move'),
      );
      expect(await change(world, within, world.leadX, { projectId: world.yalova.id })).toEqual({
        status: 200,
      });
      for (const from of [world.nolead, undefined]) {
        const blocker = await anItem(world, 'Sahipsiz', from);
        await blocks(world, blocker, await anItem(world, 'Bekleyen', world.izmir));
        for (const who of [world.leadX, world.member])
          expect(await change(world, blocker, who, { projectId: world.iznik.id })).toEqual(
            gated('move', true),
          );
        expect(await change(world, blocker, world.admin, { projectId: world.iznik.id })).toEqual({
          status: 200,
        });
      }
    });
  });

  test('a done item at either end of a blocking link moves only by its lead too: else a lead it chooses decides the reopen, or removes the link', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      // A member who leads a project of their own moves a done dependant there and would then reopen its blocker.
      const made = await world.call(
        'POST',
        `/api/workspaces/${world.workspace}/projects`,
        world.member,
        {
          templateId: 'simple-list',
          name: 'Benim',
          leadId: world.member.userId,
        },
      );
      expect(made.status).toBe(201);
      const mine = made.body as ProjectDetail;
      const { blocker, blocked } = await aDoneDependant(world, world.yalova, world.izmir);
      expect(await change(world, blocked, world.member, { projectId: mine.id })).toEqual(
        gated('move'),
      );
      expect(await change(world, blocker, world.member, { state: 'open' })).toEqual(
        gated('reopen'),
      );
      // The lead of the dependant's project moves the done blocker in, to reopen it and remove the link as lead of both.
      const doneBlocker = await anItem(world, 'Bitti', world.yalova);
      await blocks(world, doneBlocker, await anItem(world, 'Bekleyen', world.izmir));
      await finished(world, doneBlocker);
      expect(await change(world, doneBlocker, world.leadX, { projectId: world.izmir.id })).toEqual(
        gated('move'),
      );
      expect(await change(world, doneBlocker, world.leadY, { projectId: world.izmir.id })).toEqual({
        status: 200,
      });
    });
  });

  test('an item with no blocking link moves as any member’s: one only related', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const one = await anItem(world, 'Bir', world.yalova);
      const related = await world.call('POST', `${itemPath(world, one.id)}/links`, world.member, {
        kind: 'relates',
        otherId: (await anItem(world, 'İki', world.izmir)).id,
      });
      expect(related.status).toBe(201);
      expect(await change(world, one, world.member, { projectId: world.izmir.id })).toEqual({
        status: 200,
      });
    });
  });

  test('an archived project is 409 before the rule, leaving it or entering it', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const blocker = await anItem(world, 'Rafta', world.yalova);
      await blocks(world, blocker, await anItem(world, 'Canlı', world.izmir));
      const archived = await world.call(
        'PATCH',
        `/api/workspaces/${world.workspace}/projects/${world.iznik.id}`,
        world.owner,
        { archived: true },
      );
      expect(archived.status).toBe(200);
      for (const who of [world.owner, world.leadY, world.member])
        expect(await change(world, blocker, who, { projectId: world.iznik.id })).toEqual(ARCHIVED);
    });
  });
});

/** A project the member makes and leads, as any member may. */
const aProjectOfTheMember = async (world: World): Promise<ProjectDetail> => {
  const made = await world.call(
    'POST',
    `/api/workspaces/${world.workspace}/projects`,
    world.member,
    { templateId: 'simple-list', name: 'Benim', leadId: world.member.userId },
  );
  expect(made.status).toBe(201);
  return made.body as ProjectDetail;
};

const openStatusOf = (project: ProjectDetail): string => {
  const open = project.statuses.find((status) => status.category === 'open');
  if (open === undefined) throw new Error('no open status');
  return open.id;
};

describe('integration: one change that reopens and moves at once asks both says (P0.3b audit F1)', () => {
  test('B1a: a done blocker of open work, reopened and moved, is its own project’s lead’s to move', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const blocker = await anItem(world, 'Tedarik', world.yalova);
      await blocks(world, blocker, await anItem(world, 'Kurulum', world.izmir));
      await finished(world, blocker);
      const moves = await trail(world, 'work_item.moved');
      expect(
        await change(world, blocker, world.member, { state: 'open', projectId: null }),
      ).toEqual(gated('move'));
      expect(
        await change(world, blocker, world.leadX, { state: 'open', projectId: world.izmir.id }),
      ).toEqual(gated('move'));
      expect(await stored(world, blocker)).toEqual({ state: 'done', project_id: world.yalova.id });
      expect(await trail(world, 'work_item.moved')).toBe(moves);
      expect(
        await change(world, blocker, world.leadY, { state: 'open', projectId: world.izmir.id }),
      ).toEqual({ status: 200 });
    });
  });

  test('B1f: by a status id of the project it lands in, into a project the member leads', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const mine = await aProjectOfTheMember(world);
      const blocker = await anItem(world, 'Tedarik', world.yalova);
      await blocks(world, blocker, await anItem(world, 'Kurulum', world.izmir));
      await finished(world, blocker);
      expect(
        await change(world, blocker, world.member, {
          projectId: mine.id,
          status: openStatusOf(mine),
        }),
      ).toEqual(gated('move'));
      expect(await stored(world, blocker)).toEqual({ state: 'done', project_id: world.yalova.id });
    });
  });

  test('B1c: the dependant’s lead passes the reopen, but moving the blocker in is still its own lead’s, so the link stays', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { blocker } = await aDoneDependant(world, world.yalova, world.izmir);
      expect(
        await change(world, blocker, world.leadX, { projectId: world.izmir.id, state: 'open' }),
      ).toEqual(gated('move'));
      expect(await stored(world, blocker)).toEqual({ state: 'done', project_id: world.yalova.id });
      expect(
        await change(world, blocker, world.owner, { projectId: world.izmir.id, state: 'open' }),
      ).toEqual({ status: 200 });
    });
  });

  test('B1d: the five-step bypass by a member who leads a project of their own ends at the first step', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const mine = await aProjectOfTheMember(world);
      const { blocker, blocked } = await aDoneDependant(world, world.yalova, world.izmir);
      expect(
        await change(world, blocked, world.member, { projectId: mine.id, state: 'open' }),
      ).toEqual(gated('move'));
      expect(await change(world, blocked, world.member, { state: 'done' })).toEqual({
        status: 200,
      });
      expect(await change(world, blocker, world.member, { state: 'open' })).toEqual(
        gated('reopen'),
      );
      expect(await stored(world, blocker)).toEqual({ state: 'done', project_id: world.yalova.id });
      expect(await stored(world, blocked)).toEqual({ state: 'done', project_id: world.izmir.id });
    });
  });

  test('B1e: a dependant finished over an open blocker, reopened and moved, is its own lead’s to move', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const mine = await aProjectOfTheMember(world);
      const blocker = await anItem(world, 'Onay', world.yalova);
      const blocked = await anItem(world, 'Teslim', world.izmir);
      await blocks(world, blocker, blocked);
      expect(
        await change(world, blocked, world.leadX, {
          state: 'done',
          override: { reason: 'Müşteri onayladı' },
        }),
      ).toEqual({ status: 200 });
      expect(
        await change(world, blocked, world.member, { projectId: mine.id, state: 'open' }),
      ).toEqual(gated('move'));
      expect(await stored(world, blocked)).toEqual({ state: 'done', project_id: world.izmir.id });
      expect(
        await change(world, blocked, world.leadX, { projectId: world.iznik.id, state: 'open' }),
      ).toEqual({ status: 200 });
    });
  });

  test('reopened, moved and put under a parent in one change', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const mine = await aProjectOfTheMember(world);
      const parent = await anItem(world, 'Üst', mine);
      const blocker = await anItem(world, 'Tedarik', world.yalova);
      await blocks(world, blocker, await anItem(world, 'Kurulum', world.izmir));
      await finished(world, blocker);
      expect(
        await change(world, blocker, world.member, {
          state: 'open',
          projectId: mine.id,
          parentId: parent.id,
        }),
      ).toEqual(gated('move'));
      expect(await stored(world, blocker)).toEqual({ state: 'done', project_id: world.yalova.id });
    });
  });

  test('finished and moved in one change: a blocked item over its lead, or a blocker out of its project', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const mine = await aProjectOfTheMember(world);
      const blocker = await anItem(world, 'Onay', world.yalova);
      const blocked = await anItem(world, 'Teslim', world.izmir);
      await blocks(world, blocker, blocked);
      expect(
        await change(world, blocked, world.member, {
          state: 'done',
          projectId: mine.id,
          override: { reason: 'Benim projem' },
        }),
      ).toEqual(FORBIDDEN);
      expect(
        await change(world, blocker, world.member, { state: 'done', projectId: mine.id }),
      ).toEqual(gated('move'));
      expect(
        await change(world, blocker, world.member, {
          projectId: mine.id,
          status: mine.statuses.find((status) => status.category === 'done')?.id,
        }),
      ).toEqual(gated('move'));
      expect(await stored(world, blocker)).toEqual({ state: 'open', project_id: world.yalova.id });
      expect(await stored(world, blocked)).toEqual({ state: 'open', project_id: world.izmir.id });
    });
  });

  test('a container closed or reopened and moved in one change: its gate and its block each ask where it is', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const container = await aStageInIzmir(world);
      const dependant = await anItem(world, 'Yalova teslimi', world.yalova);
      await blocks(world, container, dependant);
      for (const who of [world.member, world.leadY])
        expect(await change(world, container, who, { state: 'done', projectId: null })).toEqual(
          FORBIDDEN,
        );
      expect(await change(world, container, world.leadX, { state: 'done' })).toEqual({
        status: 200,
      });
      for (const who of [world.member, world.leadY])
        expect(await change(world, container, who, { state: 'open', projectId: null })).toEqual(
          FORBIDDEN,
        );
      expect(await stored(world, container)).toEqual({ state: 'done', project_id: world.izmir.id });
      // Its gate passes for its own lead; with the dependant done, the block still asks the dependant's lead.
      await finished(world, dependant);
      expect(
        await change(world, container, world.leadX, { state: 'open', projectId: null }),
      ).toEqual(gated('reopen'));
      expect(
        await change(world, container, world.owner, { state: 'open', projectId: null }),
      ).toEqual({ status: 200 });
    });
  });
});

describe('integration: deleting what holds open work back (D-378, rule 2)', () => {
  test('its maker alone may not; whoever made it and leads both ends may, and the owner and an admin', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const blocker = await anItem(world, 'Tedarik', world.yalova);
      await blocks(world, blocker, await anItem(world, 'Kurulum', world.izmir));
      expect(await remove(world, blocker, world.member)).toEqual(gated('delete'));
      expect(await remove(world, blocker, world.leadY)).toEqual(FORBIDDEN);
      expect(await remove(world, blocker, world.guest)).toEqual(FORBIDDEN);
      expect(await remove(world, blocker, world.outsider)).toEqual(STRANGER);
      expect(await stored(world, blocker)).toBeDefined();
      expect(await trail(world, 'work_item.deleted')).toBe(0);
      const leads = await anItem(world, 'Ölçü', world.iznik, world.leadX);
      await blocks(world, leads, await anItem(world, 'Montaj', world.izmir));
      expect(await remove(world, leads, world.leadX)).toEqual({ status: 200 });
      for (const who of [world.owner, world.admin]) {
        const other = await anItem(world, 'Sipariş', world.yalova);
        await blocks(world, other, await anItem(world, 'Teslim', world.izmir));
        expect(await remove(world, other, who)).toEqual({ status: 200 });
      }
    });
  });

  test('a branch whose sub-item holds open work back, within one project, and with no lead or in no project', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const parent = await anItem(world, 'Üst', world.yalova);
      const child = await anItem(world, 'Alt', world.yalova, world.member, {
        parentId: parent.id,
      });
      await blocks(world, child, await anItem(world, 'Bekleyen', world.izmir));
      expect(await remove(world, parent, world.member)).toEqual(gated('delete'));
      expect(await stored(world, child)).toBeDefined();
      const within = await anItem(world, 'Plan', world.izmir);
      await blocks(world, within, await anItem(world, 'Uygulama', world.izmir));
      expect(await remove(world, within, world.member)).toEqual(gated('delete'));
      for (const from of [world.nolead, undefined]) {
        const loose = await anItem(world, 'Sahipsiz', from);
        await blocks(world, loose, await anItem(world, 'Bekleyen', world.izmir));
        expect(await remove(world, loose, world.member)).toEqual(gated('delete', true));
      }
    });
  });

  test('a delete that holds nothing open back stays its maker’s: a done dependant, a done blocker, a related item, a dependant in its own branch', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const toDone = await anItem(world, 'Açık', world.yalova);
      const doneDependant = await anItem(world, 'Bitmiş', world.izmir);
      await finished(world, doneDependant);
      await blocks(world, toDone, doneDependant);
      expect(await remove(world, toDone, world.member)).toEqual({ status: 200 });
      const doneBlocker = await anItem(world, 'Bitti', world.yalova);
      await blocks(world, doneBlocker, await anItem(world, 'Bekleyen', world.izmir));
      await finished(world, doneBlocker);
      expect(await remove(world, doneBlocker, world.member)).toEqual({ status: 200 });
      const one = await anItem(world, 'Bir', world.yalova);
      const related = await world.call('POST', `${itemPath(world, one.id)}/links`, world.member, {
        kind: 'relates',
        otherId: (await anItem(world, 'İki', world.izmir)).id,
      });
      expect(related.status).toBe(201);
      expect(await remove(world, one, world.member)).toEqual({ status: 200 });
      // What the branch holds back within itself goes with it.
      const parent = await anItem(world, 'Kök', world.yalova);
      const first = await anItem(world, 'Önce', world.yalova, world.member, {
        parentId: parent.id,
      });
      const second = await anItem(world, 'Sonra', world.yalova, world.member, {
        parentId: parent.id,
      });
      await blocks(world, first, second);
      expect(await remove(world, parent, world.member)).toEqual({ status: 200 });
    });
  });

  test('an archived project is 409 before the rule', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const blocker = await anItem(world, 'Rafta', world.yalova);
      await blocks(world, blocker, await anItem(world, 'Canlı', world.izmir));
      const archived = await world.call(
        'PATCH',
        `/api/workspaces/${world.workspace}/projects/${world.yalova.id}`,
        world.owner,
        { archived: true },
      );
      expect(archived.status).toBe(200);
      for (const who of [world.owner, world.member])
        expect(await remove(world, blocker, who)).toEqual(ARCHIVED);
    });
  });
});

describe('integration: deleting a project whose items hold open work back elsewhere (D-378, rule 2)', () => {
  const removeProject = async (
    world: World,
    project: ProjectDetail,
    who: SignedInUser,
  ): Promise<Outcome> =>
    outcome(
      await world.call('DELETE', `/api/workspaces/${world.workspace}/projects/${project.id}`, who),
    );

  test('its lead alone may not; whoever leads both ends may, and the owner; links within it go with it', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const blocker = await anItem(world, 'Tedarik', world.yalova);
      await blocks(world, blocker, await anItem(world, 'Kurulum', world.izmir));
      expect(await removeProject(world, world.yalova, world.leadY)).toEqual(gated('delete'));
      expect(await removeProject(world, world.yalova, world.member)).toEqual(FORBIDDEN);
      expect(await stored(world, blocker)).toBeDefined();
      expect(await trail(world, 'project.deleted')).toBe(0);
      await blocks(
        world,
        await anItem(world, 'Ölçü', world.iznik),
        await anItem(world, 'Montaj', world.izmir),
      );
      expect(await removeProject(world, world.iznik, world.leadX)).toEqual({ status: 204 });
      expect(await removeProject(world, world.yalova, world.owner)).toEqual({ status: 204 });
      // Only what is left of İzmir holds it back now: its lead deletes it with the link inside it.
      await blocks(
        world,
        await anItem(world, 'İç', world.izmir),
        await anItem(world, 'İç bekleyen', world.izmir),
      );
      expect(await removeProject(world, world.izmir, world.leadX)).toEqual({ status: 204 });
    });
  });
});
