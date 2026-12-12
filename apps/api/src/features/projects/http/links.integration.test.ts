/**
 * Links between items through HTTP (plan G2, design §6.12, §6.29): made and removed across projects within a workspace, one per
 * pair, never to itself or between an item and its ancestor, never closing a cycle of the wait graph (a parent's change
 * included), within the limits; read as an item's Dependencies; refused to a guest, for an archived project at either end, and
 * across workspaces; on the trail. Every request is the real application's, on the harness's rolled-back transaction.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, sql, withRollback, type Executor } from '@purlay/db';
import {
  LINK_CYCLE_PATH_MAX,
  WAIT_GRAPH_VISIT_MAX,
  WORK_ITEM_LINKS_PER_ITEM_MAX,
  messageId,
  type ProjectDetail,
  type WorkItem,
  type WorkItemLink,
  type WorkItemLinks,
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
const anId = (): string => messageId(new Date(NOW.getTime() + (tick += 1)));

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

const detailsOf = (answer: Answer): Record<string, unknown> =>
  (answer.body as { error: { details: Record<string, unknown> } }).error.details;

interface World {
  readonly db: Executor;
  readonly call: ReturnType<typeof caller>;
  readonly oz: SignedInUser;
  readonly mel: SignedInUser;
  readonly gul: SignedInUser;
  readonly stranger: SignedInUser;
  readonly workspace: string;
  readonly izmir: ProjectDetail;
  readonly igdir: ProjectDetail;
  readonly elsewhere: { readonly workspace: string; readonly item: WorkItem };
}

const aWorld = async (db: Executor): Promise<World> => {
  const call = caller(db);
  const { id: workspace } = await db
    .insertInto('workspaces')
    .values({ name: 'Bağ', slug: aUniqueSlug('lk') })
    .returning('id')
    .executeTakeFirstOrThrow();
  const [oz, mel, gul, stranger] = await Promise.all(
    ['oz', 'mel', 'gul', 'stranger'].map(
      async (name) => await aSignedInUser(db, nextClock(), name),
    ),
  );
  if (oz === undefined || mel === undefined || gul === undefined || stranger === undefined)
    throw new Error('four people');
  await db
    .insertInto('workspace_members')
    .values([
      { workspace_id: workspace, user_id: oz.userId, role: 'owner' },
      { workspace_id: workspace, user_id: mel.userId, role: 'member' },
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
  const project = async (name: string): Promise<ProjectDetail> =>
    (
      await call('POST', `/api/workspaces/${workspace}/projects`, oz, {
        templateId: 'simple-list',
        name,
      })
    ).body as ProjectDetail;
  const izmir = await project('İzmir');
  const igdir = await project('Iğdır');
  const { id: otherWorkspace } = await db
    .insertInto('workspaces')
    .values({ name: 'Başka', slug: aUniqueSlug('lk2') })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('workspace_members')
    .values({ workspace_id: otherWorkspace, user_id: stranger.userId, role: 'owner' })
    .execute();
  const foreign = (
    await call('POST', `/api/workspaces/${otherWorkspace}/work-items`, stranger, {
      title: 'Yabancı',
    })
  ).body as WorkItem;
  return {
    db,
    call,
    oz,
    mel,
    gul,
    stranger,
    workspace,
    izmir,
    igdir,
    elsewhere: { workspace: otherWorkspace, item: foreign },
  };
};

/** An item made by Mel, in a project or none, maybe under a parent; the make must succeed. */
const anItem = async (
  world: World,
  title: string,
  where: { readonly project?: ProjectDetail; readonly parent?: WorkItem } = {},
): Promise<WorkItem> => {
  const answer = await world.call(
    'POST',
    `/api/workspaces/${world.workspace}/work-items`,
    world.mel,
    {
      title,
      ...(where.project === undefined ? {} : { projectId: where.project.id }),
      ...(where.parent === undefined ? {} : { parentId: where.parent.id }),
    },
  );
  expect(outcome(answer)).toEqual({ status: 201, code: undefined });
  return answer.body as WorkItem;
};

const linkPath = (world: World, item: WorkItem): string =>
  `/api/workspaces/${world.workspace}/work-items/${item.id}/links`;

const link = async (
  world: World,
  from: WorkItem,
  kind: 'blocks' | 'blocked_by' | 'relates',
  to: WorkItem,
  who: SignedInUser = world.mel,
): Promise<Answer> =>
  await world.call('POST', linkPath(world, from), who, { kind, otherId: to.id });

const linked = async (
  world: World,
  from: WorkItem,
  kind: 'blocks' | 'blocked_by' | 'relates',
  to: WorkItem,
): Promise<WorkItemLink> => {
  const answer = await link(world, from, kind, to);
  expect(outcome(answer)).toEqual({ status: 201, code: undefined });
  return answer.body as WorkItemLink;
};

const dependenciesOf = async (
  world: World,
  item: WorkItem,
  who: SignedInUser = world.mel,
): Promise<WorkItemLinks> => {
  const answer = await world.call('GET', linkPath(world, item), who);
  expect(answer.status).toBe(200);
  return answer.body as WorkItemLinks;
};

const titles = (entries: WorkItemLinks['blocks']): readonly string[] =>
  entries.map((entry) => entry.item.title);

describe('integration: links between items, made, read and removed (plan G2)', () => {
  test('a blocking link across projects reads as Blocks on one and Blocked by on the other, named with its project; the trail has it', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const supplier = await anItem(world, 'Tedarikçi onayı', { project: world.igdir });
      const install = await anItem(world, 'Kurulum', { project: world.izmir });
      const made = await linked(world, supplier, 'blocks', install);
      expect(made).toEqual({
        id: made.id,
        kind: 'blocks',
        sourceId: supplier.id,
        targetId: install.id,
      });
      const ofInstall = await dependenciesOf(world, install);
      expect(ofInstall.blockedBy).toEqual([
        {
          linkId: made.id,
          item: {
            id: supplier.id,
            key: `${world.igdir.key}-1`,
            title: 'Tedarikçi onayı',
            state: 'open',
            startsOn: null,
            dueOn: null,
            projectId: world.igdir.id,
            projectName: 'Iğdır',
            archived: false,
          },
        },
      ]);
      expect([ofInstall.blocks, ofInstall.related]).toEqual([[], []]);
      expect(titles((await dependenciesOf(world, supplier)).blocks)).toEqual(['Kurulum']);
      // Said the other way round from the dependant, it is the same link.
      const training = await anItem(world, 'Eğitim');
      const before = await linked(world, training, 'blocked_by', install);
      expect([before.sourceId, before.targetId]).toEqual([install.id, training.id]);
      const trail = await db
        .selectFrom('audit_log')
        .select(['action', 'target_id', 'metadata'])
        .where('workspace_id', '=', world.workspace)
        .where('action', '=', 'work_item.link_added')
        .orderBy('id')
        .execute();
      expect(trail.map((row) => [row.target_id, row.metadata])).toEqual([
        [supplier.id, { linkId: made.id, kind: 'blocks', role: 'source', other: install.id }],
        [training.id, { linkId: before.id, kind: 'blocks', role: 'target', other: install.id }],
      ]);
    });
  });

  test('one link a pair: the reverse, or a related one, is LINK_EXISTS naming it; a related pair is stored one way; itself is 400', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const a = await anItem(world, 'A');
      const b = await anItem(world, 'B');
      const first = await linked(world, a, 'blocks', b);
      for (const kind of ['blocked_by', 'blocks', 'relates'] as const) {
        const again = await link(world, b, kind, a);
        expect(outcome(again)).toEqual({ status: 409, code: 'LINK_EXISTS' });
        expect(detailsOf(again)).toEqual({
          link: { id: first.id, kind: 'blocks', sourceId: a.id, targetId: b.id },
        });
      }
      const c = await anItem(world, 'C');
      const related = await linked(world, c, 'relates', a);
      expect([related.sourceId, related.targetId]).toEqual([a.id, c.id].toSorted());
      expect(titles((await dependenciesOf(world, a)).related)).toEqual(['C']);
      expect(titles((await dependenciesOf(world, c)).related)).toEqual(['A']);
      expect(outcome(await link(world, a, 'relates', a))).toEqual({
        status: 400,
        code: 'VALIDATION_FAILED',
      });
    });
  });

  test('an item cannot block, or be blocked by, its ancestor or descendant; related to one it may be', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const parent = await anItem(world, 'Üst', { project: world.izmir });
      const child = await anItem(world, 'Alt', { project: world.izmir, parent });
      const grandchild = await anItem(world, 'En alt', { project: world.izmir, parent: child });
      for (const [from, to] of [
        [parent, child],
        [child, parent],
        [parent, grandchild],
        [grandchild, parent],
      ] as const) {
        expect(outcome(await link(world, from, 'blocks', to))).toEqual({
          status: 400,
          code: 'VALIDATION_FAILED',
        });
      }
      expect(outcome(await link(world, grandchild, 'relates', parent))).toEqual({
        status: 201,
        code: undefined,
      });
    });
  });

  test('a link that would close a cycle through a parent is LINK_CYCLE naming the path; so is a parent change that would', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      // "P blocks A, A blocks B, B under P": nothing in it could ever finish.
      const p = await anItem(world, 'P', { project: world.izmir });
      const b = await anItem(world, 'B', { project: world.izmir, parent: p });
      const a = await anItem(world, 'A', { project: world.igdir });
      await linked(world, p, 'blocks', a);
      const closing = await link(world, a, 'blocks', b);
      expect(outcome(closing)).toEqual({ status: 409, code: 'LINK_CYCLE' });
      // From the link's target round to its source: B waits in P, P blocks A.
      expect(detailsOf(closing)).toEqual({
        path: [
          { id: b.id, key: `${world.izmir.key}-2`, title: 'B' },
          { id: p.id, key: `${world.izmir.key}-1`, title: 'P' },
          { id: a.id, key: `${world.igdir.key}-1`, title: 'A' },
        ],
      });
      expect((await dependenciesOf(world, a)).blocks).toEqual([]);

      // "P2 blocks A2, A2 blocks B2", then B2 moved under P2.
      const p2 = await anItem(world, 'P2', { project: world.izmir });
      const a2 = await anItem(world, 'A2', { project: world.igdir });
      const b2 = await anItem(world, 'B2', { project: world.izmir });
      await linked(world, p2, 'blocks', a2);
      await linked(world, a2, 'blocks', b2);
      const moved = await world.call(
        'PATCH',
        `/api/workspaces/${world.workspace}/work-items/${b2.id}`,
        world.mel,
        { parentId: p2.id },
      );
      expect(outcome(moved)).toEqual({ status: 409, code: 'LINK_CYCLE' });
      const still = await world.call(
        'GET',
        `/api/workspaces/${world.workspace}/work-items/${b2.id}`,
        world.mel,
      );
      expect((still.body as WorkItem).parentId).toBeNull();
      // A parent change that closes nothing lands.
      const fine = await world.call(
        'PATCH',
        `/api/workspaces/${world.workspace}/work-items/${b2.id}`,
        world.mel,
        { parentId: p.id },
      );
      expect(fine.status).toBe(200);
    });
  });

  test('a long cycle names at most LINK_CYCLE_PATH_MAX items of its path', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const chain: WorkItem[] = [];
      for (let at = 0; at < LINK_CYCLE_PATH_MAX + 3; at += 1)
        chain.push(await anItem(world, `Halka ${String(at)}`));
      for (let at = 0; at + 1 < chain.length; at += 1) {
        const from = chain[at];
        const to = chain[at + 1];
        if (from === undefined || to === undefined) throw new Error('a chain');
        await linked(world, from, 'blocks', to);
      }
      const last = chain[chain.length - 1];
      const first = chain[0];
      if (last === undefined || first === undefined) throw new Error('a chain');
      const closing = await link(world, last, 'blocks', first);
      expect(outcome(closing)).toEqual({ status: 409, code: 'LINK_CYCLE' });
      const path = detailsOf(closing)['path'] as readonly { title: string }[];
      expect(path.map((step) => step.title)).toEqual(
        chain.slice(0, LINK_CYCLE_PATH_MAX).map((item) => item.title),
      );
    });
  });

  test('a link to a done item is made; the fifty-first link of an item is LINKS_LIMIT', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const hub = await anItem(world, 'Merkez');
      const done = await anItem(world, 'Bitti');
      await world.call(
        'PATCH',
        `/api/workspaces/${world.workspace}/work-items/${done.id}`,
        world.mel,
        {
          state: 'done',
        },
      );
      await linked(world, done, 'blocks', hub);
      const spokes = Array.from({ length: WORK_ITEM_LINKS_PER_ITEM_MAX }, () => anId());
      await db
        .insertInto('work_items')
        .values(spokes.map((id) => ({ id, workspace_id: world.workspace, title: 'Kol' })))
        .execute();
      await db
        .insertInto('work_item_links')
        .values(
          spokes.slice(0, WORK_ITEM_LINKS_PER_ITEM_MAX - 1).map((id) => ({
            id: anId(),
            workspace_id: world.workspace,
            kind: 'relates' as const,
            source_id: id < hub.id ? id : hub.id,
            target_id: id < hub.id ? hub.id : id,
          })),
        )
        .execute();
      const last = spokes[WORK_ITEM_LINKS_PER_ITEM_MAX - 1] ?? '';
      const refused = await world.call('POST', linkPath(world, hub), world.mel, {
        kind: 'relates',
        otherId: last,
      });
      expect(outcome(refused)).toEqual({ status: 409, code: 'LINKS_LIMIT' });
      // Either end at the bound refuses it.
      const fresh = await anItem(world, 'Taze');
      expect(outcome(await link(world, fresh, 'blocks', hub))).toEqual({
        status: 409,
        code: 'LINKS_LIMIT',
      });
    });
  });

  test('a wait graph past the walk’s bound is WAIT_GRAPH_TOO_LARGE, and nothing is linked', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      // A chain of more items than one walk visits, each blocking the next, written in two statements.
      await sql`
        insert into work_items (id, workspace_id, title)
        select ('00000000-0000-7000-9000-' || lpad(n::text, 12, '0'))::uuid, ${world.workspace}, 'Zincir'
          from generate_series(0, ${WAIT_GRAPH_VISIT_MAX + 1}) as n`.execute(db);
      // Each table analysed once it holds the chain: the statistics a workspace's committed chain would have. These rows are
      // never committed, so autovacuum, running while this or another file's rows are in flight, can record the tables as pages
      // with no rows; planned on that, the walk scans both tables once a step (45 s and more, past the request's deadline) where
      // by the indexes it takes some 70 ms, and the links' insert checks its keys the same way. The lock is held until the
      // rollback.
      await sql`analyze work_items`.execute(db);
      await sql`
        insert into work_item_links (id, workspace_id, kind, source_id, target_id)
        select gen_random_uuid(), ${world.workspace}, 'blocks',
               ('00000000-0000-7000-9000-' || lpad(n::text, 12, '0'))::uuid,
               ('00000000-0000-7000-9000-' || lpad((n + 1)::text, 12, '0'))::uuid
          from generate_series(0, ${WAIT_GRAPH_VISIT_MAX}) as n`.execute(db);
      await sql`analyze work_item_links`.execute(db);
      const head = await anItem(world, 'Baş');
      // The head blocking the chain's first: the walk from the first runs down the whole chain looking for the head.
      const refused = await world.call('POST', linkPath(world, head), world.mel, {
        kind: 'blocks',
        otherId: '00000000-0000-7000-9000-000000000000',
      });
      expect(outcome(refused)).toEqual({ status: 409, code: 'WAIT_GRAPH_TOO_LARGE' });
      expect((await dependenciesOf(world, head)).blocks).toEqual([]);
      // A related link walks nothing.
      expect(
        outcome(
          await world.call('POST', linkPath(world, head), world.mel, {
            kind: 'relates',
            otherId: '00000000-0000-7000-9000-000000000000',
          }),
        ),
      ).toEqual({ status: 201, code: undefined });
    });
    // Some 3 s alone, most of it the chain's two inserts; room for a loaded run, not for a walk that scans.
  }, 15_000);

  test('a diamond-shaped graph is walked once an item, not once a path: a link over twenty layers of two is made', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      // Layer n's two items each block both of layer n + 1: 2^20 paths from the top to the bottom, 40 items.
      const LAYERS = 20;
      const layers = Array.from({ length: LAYERS }, () => [anId(), anId()] as const);
      await db
        .insertInto('work_items')
        .values(layers.flat().map((id) => ({ id, workspace_id: world.workspace, title: 'Elmas' })))
        .execute();
      await db
        .insertInto('work_item_links')
        .values(
          layers.slice(0, -1).flatMap((layer, at) =>
            layer.flatMap((source) =>
              (layers[at + 1] ?? []).map((target) => ({
                id: anId(),
                workspace_id: world.workspace,
                kind: 'blocks' as const,
                source_id: source,
                target_id: target,
              })),
            ),
          ),
        )
        .execute();
      const after = await anItem(world, 'Sonra');
      const top = layers[0]?.[0] ?? '';
      // The new item blocks the top: the walk from the top reaches every layer and never the new item.
      expect(
        outcome(
          await world.call('POST', linkPath(world, after), world.mel, {
            kind: 'blocks',
            otherId: top,
          }),
        ),
      ).toEqual({ status: 201, code: undefined });
    });
  });

  test('a link is removed by any member, once; the trail has it; a link not there is LINK_NOT_FOUND', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const a = await anItem(world, 'A');
      const b = await anItem(world, 'B');
      const made = await linked(world, a, 'blocks', b);
      const path = `/api/workspaces/${world.workspace}/work-item-links/${made.id}`;
      expect((await world.call('DELETE', path, world.oz)).status).toBe(204);
      expect(outcome(await world.call('DELETE', path, world.oz))).toEqual({
        status: 404,
        code: 'LINK_NOT_FOUND',
      });
      expect(
        outcome(
          await world.call(
            'DELETE',
            `/api/workspaces/${world.workspace}/work-item-links/nope`,
            world.oz,
          ),
        ),
      ).toEqual({ status: 404, code: 'LINK_NOT_FOUND' });
      expect((await dependenciesOf(world, b)).blockedBy).toEqual([]);
      const trail = await db
        .selectFrom('audit_log')
        .select(['target_id', 'metadata', 'actor_user_id'])
        .where('workspace_id', '=', world.workspace)
        .where('action', '=', 'work_item.link_removed')
        .execute();
      expect(trail).toEqual([
        {
          target_id: a.id,
          actor_user_id: world.oz.userId,
          metadata: { linkId: made.id, kind: 'blocks', role: 'source', other: b.id },
        },
      ]);
    });
  });
});

describe('integration: who may link, and where (plan G2, D-371)', () => {
  test('a guest reads an item’s links and makes or removes none', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const a = await anItem(world, 'A', { project: world.izmir });
      const b = await anItem(world, 'B', { project: world.izmir });
      const made = await linked(world, a, 'blocks', b);
      expect(titles((await dependenciesOf(world, b, world.gul)).blockedBy)).toEqual(['A']);
      expect(outcome(await link(world, b, 'relates', a, world.gul))).toEqual({
        status: 403,
        code: 'FORBIDDEN',
      });
      // Refused before the body is read: a broken body is the same refusal.
      expect(
        outcome(await world.call('POST', linkPath(world, a), world.gul, { kind: 'x' })),
      ).toEqual({
        status: 403,
        code: 'FORBIDDEN',
      });
      expect(
        outcome(
          await world.call(
            'DELETE',
            `/api/workspaces/${world.workspace}/work-item-links/${made.id}`,
            world.gul,
          ),
        ),
      ).toEqual({ status: 403, code: 'FORBIDDEN' });
    });
  });

  test('an archived project at either end freezes its links: none made or removed; one it holds is listed as archived', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const live = await anItem(world, 'Canlı', { project: world.izmir });
      const shelved = await anItem(world, 'Rafta', { project: world.igdir });
      const made = await linked(world, shelved, 'blocks', live);
      const archived = await world.call(
        'PATCH',
        `/api/workspaces/${world.workspace}/projects/${world.igdir.id}`,
        world.oz,
        { archived: true },
      );
      expect(archived.status).toBe(200);
      const [blocker] = (await dependenciesOf(world, live)).blockedBy;
      expect(blocker?.item).toMatchObject({ id: shelved.id, archived: true, projectName: 'Iğdır' });
      const other = await anItem(world, 'Başka', { project: world.izmir });
      for (const answer of [
        await link(world, other, 'blocked_by', shelved),
        await link(world, shelved, 'relates', other),
        // Refused before the body is read, whichever end is archived.
        await world.call('POST', linkPath(world, shelved), world.mel, { kind: 'x' }),
        await world.call('POST', linkPath(world, other), world.mel, {
          kind: 'x',
          otherId: shelved.id,
        }),
        await world.call(
          'DELETE',
          `/api/workspaces/${world.workspace}/work-item-links/${made.id}`,
          world.mel,
        ),
      ])
        expect(outcome(answer)).toEqual({ status: 409, code: 'PROJECT_ARCHIVED' });
      expect(titles((await dependenciesOf(world, live)).blockedBy)).toEqual(['Rafta']);
    });
  });

  test('another workspace’s item is not found from here, and nobody of another workspace reaches these links', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const a = await anItem(world, 'A');
      const b = await anItem(world, 'B');
      const made = await linked(world, a, 'blocks', b);
      expect(
        outcome(
          await world.call('POST', linkPath(world, a), world.mel, {
            kind: 'blocks',
            otherId: world.elsewhere.item.id,
          }),
        ),
      ).toEqual({ status: 404, code: 'WORK_ITEM_NOT_FOUND' });
      // From the other workspace, its own item and one of here: never a link, never a word of this one.
      expect(
        outcome(
          await world.call(
            'POST',
            `/api/workspaces/${world.elsewhere.workspace}/work-items/${world.elsewhere.item.id}/links`,
            world.stranger,
            { kind: 'blocks', otherId: a.id },
          ),
        ),
      ).toEqual({ status: 404, code: 'WORK_ITEM_NOT_FOUND' });
      expect(
        outcome(
          await world.call(
            'DELETE',
            `/api/workspaces/${world.elsewhere.workspace}/work-item-links/${made.id}`,
            world.stranger,
          ),
        ),
      ).toEqual({ status: 404, code: 'LINK_NOT_FOUND' });
      expect(
        outcome(
          await world.call(
            'GET',
            `/api/workspaces/${world.elsewhere.workspace}/work-items/${a.id}/links`,
            world.stranger,
          ),
        ),
      ).toEqual({ status: 404, code: 'WORK_ITEM_NOT_FOUND' });
      for (const [method, path] of [
        ['GET', linkPath(world, a)],
        ['DELETE', `/api/workspaces/${world.workspace}/work-item-links/${made.id}`],
      ] as const)
        expect(outcome(await world.call(method, path, world.stranger)).status).toBe(404);
      expect((await dependenciesOf(world, b)).blockedBy).toHaveLength(1);
    });
  });
});
