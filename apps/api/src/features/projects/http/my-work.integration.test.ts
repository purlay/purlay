/**
 * My work's personal sections through HTTP (D-386, plan G4, MW1): the caller's own list with each item's placement, placing,
 * moving, reordering and unplacing one item or many, who may, and what takes a placement away. Every request is the real
 * application's, on the harness's rolled-back transaction.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, withRollback, type Executor } from '@purlay/db';
import {
  MY_WORK_PLACEMENTS_PER_REQUEST_MAX,
  RANK_LENGTH_MAX,
  type MyWorkPage,
  type PlacedMyWork,
  type PlacedMyWorkBulk,
  type ProjectDetail,
  type WorkItem,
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
  /** The owner, an admin. */
  readonly oz: SignedInUser;
  /** The member whose work this is. */
  readonly ada: SignedInUser;
  /** Another member. */
  readonly bora: SignedInUser;
  /** A guest let into projects. */
  readonly gul: SignedInUser;
  /** Somebody of another workspace. */
  readonly stranger: SignedInUser;
  readonly workspace: string;
  readonly project: ProjectDetail;
  /** `/api/workspaces/:workspace/my-work`. */
  readonly myWork: string;
  readonly placements: string;
}

const aWorld = async (db: Executor): Promise<World> => {
  const call = caller(db);
  const { id: workspace } = await db
    .insertInto('workspaces')
    .values({ name: 'Benim işim', slug: aUniqueSlug('mw') })
    .returning('id')
    .executeTakeFirstOrThrow();
  const [oz, ada, bora, gul, stranger] = await Promise.all(
    ['oz', 'ada', 'bora', 'gul', 'stranger'].map(
      async (name) => await aSignedInUser(db, nextClock(), name),
    ),
  );
  if (
    oz === undefined ||
    ada === undefined ||
    bora === undefined ||
    gul === undefined ||
    stranger === undefined
  )
    throw new Error('five people');
  await db
    .insertInto('workspace_members')
    .values([
      { workspace_id: workspace, user_id: oz.userId, role: 'owner' },
      { workspace_id: workspace, user_id: ada.userId, role: 'member' },
      { workspace_id: workspace, user_id: bora.userId, role: 'member' },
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
  const { id: otherWorkspace } = await db
    .insertInto('workspaces')
    .values({ name: 'Başka', slug: aUniqueSlug('mw2') })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('workspace_members')
    .values({ workspace_id: otherWorkspace, user_id: stranger.userId, role: 'owner' })
    .execute();
  const project = (
    await call('POST', `/api/workspaces/${workspace}/projects`, oz, {
      templateId: 'simple-list',
      name: 'İzmir',
    })
  ).body as ProjectDetail;
  return {
    db,
    call,
    oz,
    ada,
    bora,
    gul,
    stranger,
    workspace,
    project,
    myWork: `/api/workspaces/${workspace}/my-work`,
    placements: `/api/workspaces/${workspace}/my-work/placements`,
  };
};

/** An item of the project, given to `assignee`; the make must succeed. */
const anItem = async (
  world: World,
  title: string,
  assignee: SignedInUser | null,
  extra: Record<string, unknown> = {},
): Promise<WorkItem> => {
  const answer = await world.call(
    'POST',
    `/api/workspaces/${world.workspace}/work-items`,
    world.oz,
    {
      title,
      projectId: world.project.id,
      ...(assignee === null ? {} : { assigneeId: assignee.userId }),
      ...extra,
    },
  );
  expect(answer.status).toBe(201);
  return answer.body as WorkItem;
};

const pageOf = async (world: World, who: SignedInUser, query = ''): Promise<MyWorkPage> => {
  const answer = await world.call('GET', `${world.myWork}${query}`, who);
  expect(answer.status).toBe(200);
  return answer.body as MyWorkPage;
};

const place = async (
  world: World,
  who: SignedInUser,
  itemId: string,
  body: Record<string, unknown>,
): Promise<Answer> => await world.call('PUT', `${world.placements}/${itemId}`, who, body);

/** Places an item; the write must succeed. */
const placed = async (
  world: World,
  who: SignedInUser,
  itemId: string,
  body: Record<string, unknown>,
): Promise<PlacedMyWork> => {
  const answer = await place(world, who, itemId, body);
  expect(outcome(answer)).toEqual({ status: 200, code: undefined });
  return answer.body as PlacedMyWork;
};

/** A section's items in their order, by title, as the caller's list says. */
const sectionOf = async (
  world: World,
  who: SignedInUser,
  section: string,
): Promise<readonly string[]> => {
  const page = await pageOf(world, who, '?limit=100');
  return page.data
    .filter((item) => page.placements[item.id]?.section === section)
    .sort((one, other) => {
      const a = page.placements[one.id]?.rank ?? '';
      const b = page.placements[other.id]?.rank ?? '';
      return a < b ? -1 : a > b ? 1 : one.id < other.id ? -1 : 1;
    })
    .map((item) => item.title);
};

const rowsOf = async (
  world: World,
): Promise<readonly { user_id: string; work_item_id: string; section: string }[]> =>
  await world.db
    .selectFrom('my_work_placements')
    .select(['user_id', 'work_item_id', 'section'])
    .where('workspace_id', '=', world.workspace)
    .orderBy('user_id')
    .orderBy('work_item_id')
    .execute();

describe('integration: My work, the caller’s own list with its placements (D-386)', () => {
  test('lists only the caller’s own work, outside archived projects and containers, each item’s placement null until placed', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const mine = await anItem(world, 'Işıkları kontrol et', world.ada, { dueOn: '2026-09-10' });
      const undated = await anItem(world, 'Çay ısmarla 🍵', world.ada);
      await anItem(world, 'Bora’nın işi', world.bora);
      await anItem(world, 'Kimsenin değil', null);
      const page = await pageOf(world, world.ada);
      expect(page.data.map((item) => item.title)).toEqual([mine.title, undated.title]);
      expect(page.placements).toEqual({ [mine.id]: null, [undated.id]: null });
      expect(page.nextCursor).toBeNull();
      // An item of an archived project drops out, as from every count.
      const archived = (
        await world.call('POST', `/api/workspaces/${world.workspace}/projects`, world.oz, {
          templateId: 'simple-list',
          name: 'Arşiv',
        })
      ).body as ProjectDetail;
      await anItem(world, 'Arşivde', world.ada, { projectId: archived.id });
      expect(
        (
          await world.call(
            'PATCH',
            `/api/workspaces/${world.workspace}/projects/${archived.id}`,
            world.oz,
            { archived: true },
          )
        ).status,
      ).toBe(200);
      // A container given to them (a stage) is not work, as the sidebar's count says.
      const staged = (
        await world.call('POST', `/api/workspaces/${world.workspace}/projects`, world.oz, {
          templateId: 'staged-delivery',
          name: 'Aşamalı',
        })
      ).body as ProjectDetail;
      await db
        .updateTable('work_items')
        .set({ assignee_id: world.ada.userId })
        .where('project_id', '=', staged.id)
        .execute();
      expect((await pageOf(world, world.ada)).data.map((item) => item.title)).toEqual([
        mine.title,
        undated.title,
      ]);
      // Nor is a container placed: it is not their work.
      const stage = await db
        .selectFrom('work_items')
        .select('id')
        .where('project_id', '=', staged.id)
        .executeTakeFirstOrThrow();
      expect(outcome(await place(world, world.ada, stage.id, { section: 'today' }))).toEqual({
        status: 404,
        code: 'WORK_ITEM_NOT_FOUND',
      });
    });
  });

  test('pages in due order by the cursor it gives, each page naming its own items’ placements', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const first = await anItem(world, 'Bir', world.ada, { dueOn: '2026-09-01' });
      const second = await anItem(world, 'İki', world.ada, { dueOn: '2026-09-02' });
      const third = await anItem(world, 'Üç', world.ada);
      await placed(world, world.ada, third.id, { section: 'later' });
      const one = await pageOf(world, world.ada, '?limit=2');
      expect(one.data.map((item) => item.id)).toEqual([first.id, second.id]);
      expect(Object.keys(one.placements).sort()).toEqual([first.id, second.id].sort());
      expect(one.nextCursor).not.toBeNull();
      const two = await pageOf(
        world,
        world.ada,
        `?limit=2&after=${encodeURIComponent(one.nextCursor ?? '')}`,
      );
      expect(two.data.map((item) => item.id)).toEqual([third.id]);
      expect(two.placements[third.id]?.section).toBe('later');
      expect(two.nextCursor).toBeNull();
      // Only open or only done work, when asked.
      expect((await pageOf(world, world.ada, '?state=done')).data).toEqual([]);
      // Whose work it is is never a filter: another person’s id is refused as the contract’s.
      expect(
        outcome(
          await world.call('GET', `${world.myWork}?assignee=${world.bora.userId}`, world.ada),
        ),
      ).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
      expect(outcome(await world.call('GET', `${world.myWork}?after=nonsense`, world.ada))).toEqual(
        { status: 400, code: 'VALIDATION_FAILED' },
      );
    });
  });

  test('Done lately: `state=done&completed_from` keeps the caller’s own work done since, in due order and in pages, with its placement', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const doneAt = async (
        title: string,
        assignee: SignedInUser,
        at: string,
        extra: Record<string, unknown> = {},
      ): Promise<WorkItem> => {
        const item = await anItem(world, title, assignee, extra);
        expect(
          (
            await world.call(
              'PATCH',
              `/api/workspaces/${world.workspace}/work-items/${item.id}`,
              world.oz,
              { state: 'done' },
            )
          ).status,
        ).toBe(200);
        await db
          .updateTable('work_items')
          .set({ completed_at: new Date(at) })
          .where('id', '=', item.id)
          .execute();
        return item;
      };
      const placedThenDone = await anItem(world, 'Planlandı, bitti', world.ada, {
        dueOn: '2026-12-03',
      });
      await placed(world, world.ada, placedThenDone.id, { section: 'today' });
      // Finished by its own person through the API, as the screen's Mark done does; only the moment is set by hand.
      expect(
        (
          await world.call(
            'PATCH',
            `/api/workspaces/${world.workspace}/work-items/${placedThenDone.id}`,
            world.ada,
            { state: 'done' },
          )
        ).status,
      ).toBe(200);
      await db
        .updateTable('work_items')
        .set({ completed_at: new Date('2026-12-08T12:00:00Z') })
        .where('id', '=', placedThenDone.id)
        .execute();
      await doneAt('Dün bitti', world.ada, '2026-12-09T08:00:00Z', { dueOn: '2026-12-01' });
      await doneAt('Tarihsiz bitti', world.ada, '2026-12-07T08:00:00Z');
      await doneAt('Çoktan bitti', world.ada, '2026-10-01T08:00:00Z', { dueOn: '2026-09-01' });
      await doneAt('Bora’nın bitirdiği', world.bora, '2026-12-09T08:00:00Z');
      await doneAt('Gül’ün bitirdiği', world.gul, '2026-12-09T08:00:00Z');
      await anItem(world, 'Hâlâ açık', world.ada, { dueOn: '2026-12-02' });
      const query = `?state=done&completed_from=${encodeURIComponent('2026-12-07T11:00:00+03:00')}`;
      for (const limit of [1, 2, 100]) {
        const titles: string[] = [];
        let after: string | null = null;
        for (let pages = 0; pages < 10; pages += 1) {
          const page: MyWorkPage = await pageOf(
            world,
            world.ada,
            `${query}&limit=${String(limit)}${after === null ? '' : `&after=${encodeURIComponent(after)}`}`,
          );
          titles.push(...page.data.map((item) => item.title));
          after = page.nextCursor;
          if (after === null) break;
        }
        expect({ limit, titles }).toEqual({
          limit,
          titles: ['Dün bitti', 'Planlandı, bitti', 'Tarihsiz bitti'],
        });
      }
      // A done item keeps its placement (D-386), so an Undo puts it back where it was.
      const all = await pageOf(world, world.ada, query);
      expect(all.placements[placedThenDone.id]?.section).toBe('today');
      // Only ever the caller's own: a guest's Done lately is theirs alone.
      expect((await pageOf(world, world.gul, query)).data.map((item) => item.title)).toEqual([
        'Gül’ün bitirdiği',
      ]);
      expect(
        outcome(
          await world.call('GET', `${world.myWork}?completed_from=2026-02-30T00:00:00Z`, world.ada),
        ),
      ).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
    });
  });

  test('a page names its blocked open items, with their open blockers’ count and first, as the list does', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const waiting = await anItem(world, 'Bekleyen', world.ada, { dueOn: '2026-12-02' });
      const free = await anItem(world, 'Serbest', world.ada, { dueOn: '2026-12-03' });
      const blocker = await anItem(world, 'Engel', world.bora);
      const linked = await world.call(
        'POST',
        `/api/workspaces/${world.workspace}/work-items/${blocker.id}/links`,
        world.oz,
        { kind: 'blocks', otherId: waiting.id },
      );
      expect(linked.status).toBe(201);
      const page = await pageOf(world, world.ada, '?state=open');
      expect(page.data.map((item) => item.id)).toEqual([waiting.id, free.id]);
      expect(page.blocked).toEqual({
        [waiting.id]: {
          count: 1,
          first: { id: blocker.id, key: expect.any(String) as string, title: 'Engel' },
        },
      });
    });
  });

  test('a stranger is not told the workspace is there, for a read or a write', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = await anItem(world, 'Gizli', world.ada);
      expect(outcome(await world.call('GET', world.myWork, world.stranger))).toEqual({
        status: 404,
        code: 'WORKSPACE_NOT_FOUND',
      });
      expect(outcome(await place(world, world.stranger, item.id, { section: 'today' }))).toEqual({
        status: 404,
        code: 'WORKSPACE_NOT_FOUND',
      });
      expect(await rowsOf(world)).toEqual([]);
    });
  });
});

describe('integration: placing, moving and reordering one item (D-386)', () => {
  test('an item goes last of its section; the same request again changes nothing; a move to another section goes last there', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const a = await anItem(world, 'Ağaç', world.ada);
      const b = await anItem(world, 'Bahçe', world.ada);
      const c = await anItem(world, 'Çiçek', world.ada);
      const first = await placed(world, world.ada, a.id, { section: 'today' });
      expect(first).toMatchObject({ itemId: a.id, placement: { section: 'today' } });
      await placed(world, world.ada, b.id, { section: 'today' });
      await placed(world, world.ada, c.id, { section: 'today' });
      expect(await sectionOf(world, world.ada, 'today')).toEqual(['Ağaç', 'Bahçe', 'Çiçek']);
      // Again: the same place, the same key, the same moment.
      const again = await placed(world, world.ada, a.id, { section: 'today' });
      expect(again).toEqual(first);
      expect(await sectionOf(world, world.ada, 'today')).toEqual(['Ağaç', 'Bahçe', 'Çiçek']);
      await placed(world, world.ada, b.id, { section: 'later' });
      await placed(world, world.ada, a.id, { section: 'later' });
      expect(await sectionOf(world, world.ada, 'today')).toEqual(['Çiçek']);
      expect(await sectionOf(world, world.ada, 'later')).toEqual(['Bahçe', 'Ağaç']);
    });
  });

  test('placing, moving, reordering and unplacing never change the item: its due date, its time of change, its changer', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const dated = await anItem(world, 'Vadeli iş', world.ada, { dueOn: '2026-09-15' });
      const other = await anItem(world, 'Komşu', world.ada);
      const path = `/api/workspaces/${world.workspace}/work-items/${dated.id}`;
      const before = (await world.call('GET', path, world.ada)).body as WorkItem;
      expect(before.dueOn).toBe('2026-09-15');
      await placed(world, world.ada, other.id, { section: 'today' });
      await placed(world, world.ada, dated.id, { section: 'today' });
      await placed(world, world.ada, dated.id, { section: 'today', before: other.id });
      await placed(world, world.ada, dated.id, { section: 'later' });
      expect(
        (
          await world.call('PUT', world.placements, world.ada, {
            placements: [{ itemId: dated.id, section: 'next_week' }],
          })
        ).status,
      ).toBe(200);
      expect(
        (await world.call('DELETE', `${world.placements}/${dated.id}`, world.ada)).status,
      ).toBe(204);
      const after = (await world.call('GET', path, world.ada)).body as WorkItem;
      expect(after).toEqual(before);
    });
  });

  test('`after: null` puts it first, an id right after that item; an item of another section, or itself, is refused', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const a = await anItem(world, 'A', world.ada);
      const b = await anItem(world, 'B', world.ada);
      const c = await anItem(world, 'C', world.ada);
      const d = await anItem(world, 'D', world.ada);
      for (const item of [a, b, c])
        await placed(world, world.ada, item.id, { section: 'next_week' });
      await placed(world, world.ada, c.id, { section: 'next_week', after: null });
      expect(await sectionOf(world, world.ada, 'next_week')).toEqual(['C', 'A', 'B']);
      await placed(world, world.ada, b.id, { section: 'next_week', after: c.id });
      expect(await sectionOf(world, world.ada, 'next_week')).toEqual(['C', 'B', 'A']);
      // Repeated, the order holds.
      await placed(world, world.ada, b.id, { section: 'next_week', after: c.id });
      expect(await sectionOf(world, world.ada, 'next_week')).toEqual(['C', 'B', 'A']);
      // Placed after an item, it comes into a section from elsewhere.
      await placed(world, world.ada, d.id, { section: 'next_week', after: c.id });
      expect(await sectionOf(world, world.ada, 'next_week')).toEqual(['C', 'D', 'B', 'A']);
      await placed(world, world.ada, a.id, { section: 'today' });
      expect(
        outcome(await place(world, world.ada, b.id, { section: 'next_week', after: a.id })),
      ).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
      expect(
        outcome(await place(world, world.ada, b.id, { section: 'next_week', after: b.id })),
      ).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
      expect(await sectionOf(world, world.ada, 'next_week')).toEqual(['C', 'D', 'B']);
      // `before` puts it right before that item; the first, before the first; both at once is refused.
      await placed(world, world.ada, b.id, { section: 'next_week', before: d.id });
      expect(await sectionOf(world, world.ada, 'next_week')).toEqual(['C', 'B', 'D']);
      await placed(world, world.ada, a.id, { section: 'next_week', before: c.id });
      expect(await sectionOf(world, world.ada, 'next_week')).toEqual(['A', 'C', 'B', 'D']);
      await placed(world, world.ada, a.id, { section: 'next_week', before: c.id });
      expect(await sectionOf(world, world.ada, 'next_week')).toEqual(['A', 'C', 'B', 'D']);
      expect(
        outcome(
          await place(world, world.ada, b.id, { section: 'next_week', before: c.id, after: d.id }),
        ),
      ).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
      expect(
        outcome(await place(world, world.ada, b.id, { section: 'today', before: c.id })),
      ).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
    });
  });

  test('a section with no room between two keys is spread again, its order kept', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const a = await anItem(world, 'A', world.ada);
      const b = await anItem(world, 'B', world.ada);
      const c = await anItem(world, 'C', world.ada);
      await placed(world, world.ada, a.id, { section: 'today' });
      await placed(world, world.ada, b.id, { section: 'today' });
      // Two neighbours at the length bound, adjacent: no key between them fits.
      await db
        .updateTable('my_work_placements')
        .set({ rank: `${'V'.repeat(RANK_LENGTH_MAX - 1)}1` })
        .where('work_item_id', '=', a.id)
        .execute();
      await db
        .updateTable('my_work_placements')
        .set({ rank: `${'V'.repeat(RANK_LENGTH_MAX - 1)}2` })
        .where('work_item_id', '=', b.id)
        .execute();
      await placed(world, world.ada, c.id, { section: 'today', after: a.id });
      expect(await sectionOf(world, world.ada, 'today')).toEqual(['A', 'C', 'B']);
      const longest = await db
        .selectFrom('my_work_placements')
        .select((builder) => builder.fn.max(builder.fn('length', ['rank'])).as('length'))
        .where('user_id', '=', world.ada.userId)
        .executeTakeFirstOrThrow();
      expect(Number(longest.length)).toBeLessThan(RANK_LENGTH_MAX);
      // And after the last key at the bound, too.
      await db
        .updateTable('my_work_placements')
        .set({ rank: 'z'.repeat(RANK_LENGTH_MAX) })
        .where('work_item_id', '=', b.id)
        .execute();
      await placed(world, world.ada, c.id, { section: 'today' });
      await placed(world, world.ada, c.id, { section: 'later' });
      await placed(world, world.ada, c.id, { section: 'today' });
      expect(await sectionOf(world, world.ada, 'today')).toEqual(['A', 'B', 'C']);
    });
  });

  test('unplacing answers 204, again too; the item is unplaced and stays the caller’s work', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = await anItem(world, 'Sil beni', world.ada);
      await placed(world, world.ada, item.id, { section: 'today' });
      for (let time = 0; time < 2; time += 1)
        expect(
          (await world.call('DELETE', `${world.placements}/${item.id}`, world.ada)).status,
        ).toBe(204);
      const page = await pageOf(world, world.ada);
      expect(page.placements).toEqual({ [item.id]: null });
    });
  });

  test('the body is held to the contract: a section of the three, an id, nothing else', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = await anItem(world, 'Sınır', world.ada);
      for (const body of [
        { section: 'recently_assigned' },
        { section: 'Today' },
        {},
        { section: 'today', after: 'not-an-id' },
        { section: 'today', rank: 'V' },
      ])
        expect(outcome(await place(world, world.ada, item.id, body))).toEqual({
          status: 400,
          code: 'VALIDATION_FAILED',
        });
      // An id that is no UUID names no item.
      expect(outcome(await place(world, world.ada, 'nope', { section: 'today' }))).toEqual({
        status: 404,
        code: 'WORK_ITEM_NOT_FOUND',
      });
      expect(await rowsOf(world)).toEqual([]);
    });
  });
});

describe('integration: whose a placement is (D-386)', () => {
  test('only the item’s assignee places it: anyone else, an admin included, is told it is not there, and nothing is written', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const adas = await anItem(world, 'Ada’nın', world.ada);
      const nobodys = await anItem(world, 'Sahipsiz', null);
      await placed(world, world.ada, adas.id, { section: 'today' });
      for (const who of [world.bora, world.oz])
        for (const [method, body] of [
          ['PUT', { section: 'later' }],
          ['DELETE', undefined],
        ] as const)
          expect(
            outcome(await world.call(method, `${world.placements}/${adas.id}`, who, body)),
          ).toEqual({ status: 404, code: 'WORK_ITEM_NOT_FOUND' });
      expect(outcome(await place(world, world.ada, nobodys.id, { section: 'today' }))).toEqual({
        status: 404,
        code: 'WORK_ITEM_NOT_FOUND',
      });
      // Ada's placement is as she left it, and nobody else's list names it.
      expect(await rowsOf(world)).toEqual([
        { user_id: world.ada.userId, work_item_id: adas.id, section: 'today' },
      ]);
      for (const who of [world.bora, world.oz]) {
        const page = await pageOf(world, who);
        expect(page.data).toEqual([]);
        expect(page.placements).toEqual({});
      }
    });
  });

  test('a write names its workspace: the caller’s item of another workspace of theirs is not there, and its placement stays', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { id: second } = await db
        .insertInto('workspaces')
        .values({ name: 'İkinci', slug: aUniqueSlug('mw3') })
        .returning('id')
        .executeTakeFirstOrThrow();
      await db
        .insertInto('workspace_members')
        .values({ workspace_id: second, user_id: world.ada.userId, role: 'owner' })
        .execute();
      const made = await world.call('POST', `/api/workspaces/${second}/work-items`, world.ada, {
        title: 'Öbür çalışma alanında',
        assigneeId: world.ada.userId,
      });
      expect(made.status).toBe(201);
      const there = made.body as WorkItem;
      const placedThere = await world.call(
        'PUT',
        `/api/workspaces/${second}/my-work/placements/${there.id}`,
        world.ada,
        { section: 'today' },
      );
      expect(placedThere.status).toBe(200);
      for (const [method, path, body] of [
        ['PUT', `${world.placements}/${there.id}`, { section: 'later' }],
        ['DELETE', `${world.placements}/${there.id}`, undefined],
        ['PUT', world.placements, { placements: [{ itemId: there.id, section: null }] }],
      ] as const)
        expect(outcome(await world.call(method, path, world.ada, body))).toEqual({
          status: 404,
          code: 'WORK_ITEM_NOT_FOUND',
        });
      const rows = await db
        .selectFrom('my_work_placements')
        .select(['workspace_id', 'section'])
        .where('work_item_id', '=', there.id)
        .execute();
      expect(rows).toEqual([{ workspace_id: second, section: 'today' }]);
      // Nor is it on this workspace's list.
      expect((await pageOf(world, world.ada)).placements).toEqual({});
    });
  });

  test('a placement left behind by anybody else on the caller’s item is never shown to the caller: who planned what never leaks', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = await anItem(world, 'Benim işim', world.ada);
      await db
        .insertInto('my_work_placements')
        .values({
          workspace_id: world.workspace,
          user_id: world.bora.userId,
          work_item_id: item.id,
          section: 'today',
          rank: 'V',
        })
        .execute();
      expect((await pageOf(world, world.ada)).placements).toEqual({ [item.id]: null });
      expect((await pageOf(world, world.bora)).placements).toEqual({});
      // Her own placement is hers alone, beside the row left behind.
      await placed(world, world.ada, item.id, { section: 'later' });
      expect((await pageOf(world, world.ada)).placements[item.id]?.section).toBe('later');
    });
  });

  test('a guest places what is assigned to them and they can see: a private plan, while the item stays theirs to read only', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = await anItem(world, 'Misafirin', world.gul);
      const adas = await anItem(world, 'Ada’nın', world.ada);
      expect(await placed(world, world.gul, item.id, { section: 'today' })).toMatchObject({
        itemId: item.id,
        placement: { section: 'today' },
      });
      expect((await pageOf(world, world.gul)).placements[item.id]?.section).toBe('today');
      const bulk = await world.call('PUT', world.placements, world.gul, {
        placements: [{ itemId: item.id, section: 'later' }],
      });
      expect(bulk.status).toBe(200);
      expect((await world.call('DELETE', `${world.placements}/${item.id}`, world.gul)).status).toBe(
        204,
      );
      // Only their own work: another person's item is not there for them.
      expect(outcome(await place(world, world.gul, adas.id, { section: 'today' }))).toEqual({
        status: 404,
        code: 'WORK_ITEM_NOT_FOUND',
      });
      // The item itself is still read only for them.
      expect(
        outcome(
          await world.call(
            'PATCH',
            `/api/workspaces/${world.workspace}/work-items/${item.id}`,
            world.gul,
            { dueOn: '2026-09-30' },
          ),
        ),
      ).toEqual({ status: 403, code: 'FORBIDDEN' });
    });
  });

  test('a guest whose access no longer reaches projects reads and places nothing, and their placements stay unread', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = await anItem(world, 'Misafirin', world.gul);
      await placed(world, world.gul, item.id, { section: 'next_week' });
      await db
        .updateTable('workspace_members')
        .set({ guest_modules: ['chat'] })
        .where('workspace_id', '=', world.workspace)
        .where('user_id', '=', world.gul.userId)
        .execute();
      const read = outcome(await world.call('GET', world.myWork, world.gul));
      const write = outcome(await place(world, world.gul, item.id, { section: 'today' }));
      expect(read.status).toBeGreaterThanOrEqual(400);
      expect(write).toEqual(read);
      expect(await rowsOf(world)).toEqual([
        { user_id: world.gul.userId, work_item_id: item.id, section: 'next_week' },
      ]);
    });
  });

  test('an archived project’s item is not placed, moved or unplaced; restored, its placement is back', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = await anItem(world, 'Arşivlenecek', world.ada);
      await placed(world, world.ada, item.id, { section: 'next_week' });
      const project = `/api/workspaces/${world.workspace}/projects/${world.project.id}`;
      expect((await world.call('PATCH', project, world.oz, { archived: true })).status).toBe(200);
      expect(outcome(await place(world, world.ada, item.id, { section: 'today' }))).toEqual({
        status: 409,
        code: 'PROJECT_ARCHIVED',
      });
      expect(
        outcome(await world.call('DELETE', `${world.placements}/${item.id}`, world.ada)),
      ).toEqual({ status: 409, code: 'PROJECT_ARCHIVED' });
      // Named in a bulk write, too, beside an item in no project that is hers.
      const loose = await anItem(world, 'Projesiz', world.ada, { projectId: undefined });
      expect(
        outcome(
          await world.call('PUT', world.placements, world.ada, {
            placements: [
              { itemId: loose.id, section: 'today' },
              { itemId: item.id, section: null },
            ],
          }),
        ),
      ).toEqual({ status: 409, code: 'PROJECT_ARCHIVED' });
      expect(await rowsOf(world)).toEqual([
        { user_id: world.ada.userId, work_item_id: item.id, section: 'next_week' },
      ]);
      expect((await pageOf(world, world.ada)).data.map((one) => one.id)).toEqual([loose.id]);
      expect((await world.call('PATCH', project, world.oz, { archived: false })).status).toBe(200);
      expect((await pageOf(world, world.ada)).placements[item.id]?.section).toBe('next_week');
    });
  });
});

describe('integration: what takes a placement away (D-386)', () => {
  test('given to somebody else, the item’s placement goes; given back, it is unplaced, not where it was', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = await anItem(world, 'Devredilecek', world.ada);
      const kept = await anItem(world, 'Kalacak', world.ada);
      await placed(world, world.ada, item.id, { section: 'today' });
      await placed(world, world.ada, kept.id, { section: 'today' });
      const path = `/api/workspaces/${world.workspace}/work-items/${item.id}`;
      expect(
        (await world.call('PATCH', path, world.oz, { assigneeId: world.bora.userId })).status,
      ).toBe(200);
      expect(await rowsOf(world)).toEqual([
        { user_id: world.ada.userId, work_item_id: kept.id, section: 'today' },
      ]);
      // Changing anything else leaves the placement alone.
      expect(
        (
          await world.call(
            'PATCH',
            `/api/workspaces/${world.workspace}/work-items/${kept.id}`,
            world.oz,
            { title: 'Kalacak!', dueOn: '2026-09-30' },
          )
        ).status,
      ).toBe(200);
      expect(await rowsOf(world)).toHaveLength(1);
      expect(
        (await world.call('PATCH', path, world.oz, { assigneeId: world.ada.userId })).status,
      ).toBe(200);
      expect((await pageOf(world, world.ada)).placements[item.id]).toBeNull();
      // Taken off everybody, too.
      await placed(world, world.ada, item.id, { section: 'later' });
      expect((await world.call('PATCH', path, world.oz, { assigneeId: null })).status).toBe(200);
      expect(await rowsOf(world)).toEqual([
        { user_id: world.ada.userId, work_item_id: kept.id, section: 'today' },
      ]);
    });
  });

  test('a deleted item leaves My work, its placement kept with it in the trash; an erased account takes all of theirs', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const gone = await anItem(world, 'Silinecek', world.ada);
      const other = await anItem(world, 'Öteki', world.ada);
      const boras = await anItem(world, 'Bora’nın', world.bora);
      await placed(world, world.ada, gone.id, { section: 'today' });
      await placed(world, world.ada, other.id, { section: 'later' });
      await placed(world, world.bora, boras.id, { section: 'today' });
      expect(
        (
          await world.call(
            'DELETE',
            `/api/workspaces/${world.workspace}/work-items/${gone.id}`,
            world.oz,
          )
        ).status,
      ).toBe(200);
      // In the trash the item keeps its place, for a restore; a read of My work leaves both out.
      expect(await rowsOf(world)).toHaveLength(3);
      expect((await pageOf(world, world.ada)).data.map((entry) => entry.id)).toEqual([other.id]);
      const before = await db
        .selectFrom('users')
        .select('username')
        .where('id', '=', world.ada.userId)
        .executeTakeFirstOrThrow();
      await eraseAccount(
        db,
        nextClock(),
        { userId: world.ada.userId, sessionId: world.ada.sessionId },
        before.username,
        composition.userErased,
        PASSWORDS_ONLY,
      );
      expect(await rowsOf(world)).toEqual([
        { user_id: world.bora.userId, work_item_id: boras.id, section: 'today' },
      ]);
    });
  });
});

describe('integration: placing many items at once (D-386)', () => {
  test('each goes last of its section in the order given, `null` unplaces; the answer names each as it is now', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const a = await anItem(world, 'Ayva', world.ada);
      const b = await anItem(world, 'Böğürtlen', world.ada);
      const c = await anItem(world, 'Ceviz', world.ada);
      await placed(world, world.ada, c.id, { section: 'today' });
      const answer = await world.call('PUT', world.placements, world.ada, {
        placements: [
          { itemId: b.id, section: 'today' },
          { itemId: a.id, section: 'today' },
          { itemId: c.id, section: null },
        ],
      });
      expect(answer.status).toBe(200);
      const body = answer.body as PlacedMyWorkBulk;
      expect(body.placements.map((one) => [one.itemId, one.placement?.section ?? null])).toEqual([
        [b.id, 'today'],
        [a.id, 'today'],
        [c.id, null],
      ]);
      expect(await sectionOf(world, world.ada, 'today')).toEqual(['Böğürtlen', 'Ayva']);
      // Again: nothing moves.
      const again = await world.call('PUT', world.placements, world.ada, {
        placements: [
          { itemId: a.id, section: 'today' },
          { itemId: b.id, section: 'today' },
          { itemId: c.id, section: null },
        ],
      });
      expect(again.status).toBe(200);
      expect(await sectionOf(world, world.ada, 'today')).toEqual(['Böğürtlen', 'Ayva']);
    });
  });

  test('all or nothing: one item that is not the caller’s refuses the request and nothing changes', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const mine = await anItem(world, 'Benim', world.ada);
      const boras = await anItem(world, 'Bora’nın', world.bora);
      const answer = await world.call('PUT', world.placements, world.ada, {
        placements: [
          { itemId: mine.id, section: 'today' },
          { itemId: boras.id, section: 'today' },
        ],
      });
      expect(outcome(answer)).toEqual({ status: 404, code: 'WORK_ITEM_NOT_FOUND' });
      expect(await rowsOf(world)).toEqual([]);
    });
  });

  test('a bulk write that finds no room after the last key spreads the section, its order kept', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const a = await anItem(world, 'Önce', world.ada);
      const b = await anItem(world, 'Sonra', world.ada);
      await placed(world, world.ada, a.id, { section: 'later' });
      await db
        .updateTable('my_work_placements')
        .set({ rank: 'z'.repeat(RANK_LENGTH_MAX) })
        .where('work_item_id', '=', a.id)
        .execute();
      const answer = await world.call('PUT', world.placements, world.ada, {
        placements: [{ itemId: b.id, section: 'later' }],
      });
      expect(answer.status).toBe(200);
      expect(await sectionOf(world, world.ada, 'later')).toEqual(['Önce', 'Sonra']);
    });
  });

  test('in a bulk write, another person’s item of an archived project is refused as archived, as everywhere (D-371)', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const boras = await anItem(world, 'Bora’nın', world.bora);
      const project = `/api/workspaces/${world.workspace}/projects/${world.project.id}`;
      expect((await world.call('PATCH', project, world.oz, { archived: true })).status).toBe(200);
      expect(
        outcome(
          await world.call('PUT', world.placements, world.ada, {
            placements: [{ itemId: boras.id, section: 'today' }],
          }),
        ),
      ).toEqual({ status: 409, code: 'PROJECT_ARCHIVED' });
    });
  });

  test('at most the cap, each item once, at least one', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = await anItem(world, 'Tek', world.ada);
      const tooMany = Array.from({ length: MY_WORK_PLACEMENTS_PER_REQUEST_MAX + 1 }, () => ({
        itemId: item.id,
        section: 'today',
      }));
      for (const placements of [
        tooMany,
        [
          { itemId: item.id, section: 'today' },
          { itemId: item.id, section: 'later' },
        ],
        [],
      ])
        expect(
          outcome(await world.call('PUT', world.placements, world.ada, { placements })),
        ).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
      expect(await rowsOf(world)).toEqual([]);
    });
  });

  test('every write spends the person’s write budget', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = await anItem(world, 'Hızlı', world.ada);
      // One application, so one bucket: `caller` makes an application per request.
      const app = createApp(
        testDependencies({
          database: db,
          clock: nextClock(),
          composition,
          rateBudgets: {
            auth: { perSecond: 1000, burst: 1000 },
            writes: { perSecond: 0.001, burst: 2 },
            costlyReads: { perSecond: 1000, burst: 1000 },
            setup: { perSecond: 1000, burst: 1000 },
            setupSecrets: { perSecond: 1000, burst: 1000 },
            nativeTokens: { perSecond: 1000, burst: 1000 },
            find: { perSecond: 1000, burst: 1000 },
            inbox: { perSecond: 1000, burst: 1000 },
          },
        }),
      );
      const statuses: number[] = [];
      for (let time = 0; time < 3; time += 1) {
        const response = await app.handle(
          new Request(`${ORIGIN}${world.placements}/${item.id}`, {
            method: 'PUT',
            headers: { cookie: world.ada.cookie, 'content-type': 'application/json' },
            body: JSON.stringify({ section: 'today' }),
          }),
        );
        statuses.push(response.status);
      }
      expect(statuses).toEqual([200, 200, 429]);
    });
  });
});
