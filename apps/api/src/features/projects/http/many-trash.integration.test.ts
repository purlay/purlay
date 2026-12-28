/**
 * Many items deleted in one request, and put back in one (D-511): each comes to what the items' own deletes and restores come to, in
 * an order that serves them best, with the same refusals word for word; the Undo of a delete of many leaves the project as it was;
 * and either request sent again does nothing twice.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, sql, withRollback } from '@purlay/db';
import {
  TRASH_ITEMS_MAX,
  WORK_ITEMS_PER_PROJECT_MAX,
  messageId,
  type Idea,
  type ProjectDetail,
  type WorkItem,
} from '@purlay/types';
import { NOW } from '../../../testing/doubles';
import {
  bothWays,
  deleteMany,
  deletionsOf,
  itemNow,
  outcomes,
  restoreMany,
  standing,
  type DeletedResult,
  type RestoredResult,
} from '../../../testing/many-world';
import {
  aBranch,
  aWorld,
  anItem,
  code,
  deleted,
  fillTheTrash,
  person,
  statusId,
  typeId,
  type Answer,
  type World,
} from '../../../testing/trash-world';

afterAll(async () => {
  await closeIntegrationDatabase();
});

let tick = 0;
const anId = (): string => messageId(new Date(NOW.getTime() + 50_000 + (tick += 1)));

/** Deletes the items in one request, and each by its own in the order of `singly`; answers the request's results. */
const deletedBothWays = async (
  world: World,
  who: string,
  items: readonly Pick<WorkItem, 'id'>[],
  singly: readonly Pick<WorkItem, 'id'>[] = items,
): Promise<readonly DeletedResult[]> =>
  await bothWays(
    world,
    async () =>
      await deleteMany(
        world,
        who,
        items.map(({ id }) => id),
      ),
    singly.map(({ id }) => ({
      itemId: id,
      send: async (): Promise<Answer> => await world.call(who, 'DELETE', `/work-items/${id}`),
    })),
  );

interface Gone {
  readonly itemId: string;
  readonly deletionId: string;
}

/** Puts the deletions back in one request, and each by its own in the order of `singly`; answers the request's results. */
const restoredBothWays = async (
  world: World,
  who: string,
  deletions: readonly Gone[],
  singly: readonly Gone[] = deletions,
): Promise<readonly RestoredResult[]> =>
  await bothWays(
    world,
    async () => await restoreMany(world, who, deletions),
    singly.map(({ itemId, deletionId }) => ({
      itemId,
      send: async (): Promise<Answer> =>
        await world.call(who, 'POST', `/trash/${deletionId}/restore`),
    })),
  );

const gone = async (world: World, item: Pick<WorkItem, 'id'>, who = 'bob'): Promise<Gone> => ({
  itemId: item.id,
  deletionId: await deleted(world, item, who),
});

const blocks = async (
  world: World,
  source: Pick<WorkItem, 'id'>,
  target: Pick<WorkItem, 'id'>,
): Promise<void> => {
  const answer = await world.call('oz', 'POST', `/work-items/${source.id}/links`, {
    kind: 'blocks',
    otherId: target.id,
  });
  expect(answer.status).toBe(201);
};

const archive = async (world: World, projectId: string): Promise<void> => {
  const answer = await world.call('oz', 'PATCH', `/projects/${projectId}`, { archived: true });
  expect(answer.status).toBe(200);
};

const another = async (world: World): Promise<ProjectDetail> =>
  (
    await world.call('oz', 'POST', '/projects', {
      templateId: 'simple-list',
      name: 'Öbür proje',
      startsOn: '2026-09-07',
    })
  ).body as ProjectDetail;

describe('integration: many items deleted in one request', () => {
  test('an item named with one above it goes with that one, in one deletion, whatever the order named', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { stage, task, sub } = await aBranch(world);
      const alone = await anItem(world, 'Tek');
      const loose = await anItem(world, 'Projesiz', { projectId: undefined }, 'oz');
      const results = await deletedBothWays(
        world,
        'oz',
        [sub, alone, stage, loose, task],
        [stage, alone, loose],
      );
      expect(outcomes(results)).toEqual(['changed', 'changed', 'changed', 'changed', 'changed']);
      const [ofSub, ofAlone, ofStage, ofLoose, ofTask] = deletionsOf(results);
      expect([ofSub?.deletionId, ofTask?.deletionId]).toEqual([
        ofStage?.deletionId,
        ofStage?.deletionId,
      ]);
      expect(new Set([ofAlone, ofStage, ofLoose].map((each) => each?.deletionId)).size).toBe(3);
      expect(results.map((result) => ('subItems' in result ? result.subItems : null))).toEqual([
        0, 0, 2, 0, 0,
      ]);
    });
  });

  test('an item under one that is refused is a deletion of its own; what is not the caller’s to delete stays', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { stage, task, sub } = await aBranch(world);
      const theirs = await anItem(world, 'Mel’in', {}, 'mel');
      const results = await deletedBothWays(
        world,
        'bob',
        [sub, task, stage, theirs],
        [stage, task, theirs],
      );
      expect(outcomes(results)).toEqual(['changed', 'changed', 'FORBIDDEN', 'FORBIDDEN']);
    });
  });

  test('a blocker of open work goes with what it blocks, before or after it, and stays when that stays', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const [first, second, third, held, kept] = [
        await anItem(world, 'Birinci'),
        await anItem(world, 'İkinci'),
        await anItem(world, 'Üçüncü'),
        await anItem(world, 'Tutan'),
        await anItem(world, 'Kalan'),
      ];
      await blocks(world, first, second);
      await blocks(world, second, third);
      await blocks(world, held, kept);
      const results = await deletedBothWays(world, 'bob', [first, second, third, held]);
      expect(outcomes(results)).toEqual([
        'changed',
        'changed',
        'changed',
        'BLOCKING_LEAD_REQUIRED',
      ]);
    });
  });

  test('whoever waited on the last of them is told once, and nobody for an item that went too', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const mel = person(world, 'mel').userId;
      const [one, two] = [await anItem(world, 'Bir'), await anItem(world, 'İki')];
      const waiting = [
        await anItem(world, 'Bekleyen', { assigneeId: mel }),
        await anItem(world, 'Öbür bekleyen', { assigneeId: mel }),
      ];
      for (const item of waiting) {
        await blocks(world, one, item);
        await blocks(world, two, item);
      }
      const lena = await anItem(world, 'Giden bekleyen', {
        assigneeId: person(world, 'lena').userId,
      });
      await blocks(world, one, lena);
      await db.deleteFrom('inbox_entries').where('workspace_id', '=', world.workspaceId).execute();
      await deleteMany(world, 'oz', [one.id, lena.id, two.id]);
      const told = await db
        .selectFrom('inbox_entries')
        .select(['user_id', 'kind', 'params'])
        .where('workspace_id', '=', world.workspaceId)
        .execute();
      // Mel, whose the two are, and Bob, who made them and follows them: one notice each. Lena’s went too, so she hears nothing.
      const twoOfThem = { kind: 'work_item_unblocked', params: { others: 1 } };
      expect(told).toMatchObject([twoOfThem, twoOfThem]);
      expect(new Set(told.map((row) => row.user_id))).toEqual(
        new Set([mel, person(world, 'bob').userId]),
      );
    });
  });

  test('an archived project’s, one of another workspace, one that never was and one somebody else deleted are refused alone', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const elsewhere = await aWorld(db);
      const shelf = await another(world);
      const shelved = await anItem(world, 'Rafta', { projectId: shelf.id });
      await archive(world, shelf.id);
      const [mine, theirs] = [await anItem(world, 'Giden'), await anItem(world, 'Onun sildiği')];
      await deleted(world, theirs, 'oz');
      const results = await deletedBothWays(world, 'bob', [
        shelved,
        await anItem(elsewhere, 'Başka yerin'),
        { id: anId() },
        theirs,
        mine,
      ]);
      expect(outcomes(results)).toEqual([
        'PROJECT_ARCHIVED',
        'WORK_ITEM_NOT_FOUND',
        'WORK_ITEM_NOT_FOUND',
        'WORK_ITEM_NOT_FOUND',
        'changed',
      ]);
    });
  });

  test('a trash takes what fits whole and refuses what does not, each project’s and that of the items in none', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { stage } = await aBranch(world);
      const [one, two, three] = [
        await anItem(world, 'Bir'),
        await anItem(world, 'İki'),
        await anItem(world, 'Üç'),
      ];
      const loose = await anItem(world, 'Projesiz', { projectId: undefined });
      await fillTheTrash(world, TRASH_ITEMS_MAX - 2, world.project.id);
      await fillTheTrash(world, TRASH_ITEMS_MAX, null);
      const results = await deletedBothWays(world, 'oz', [stage, one, two, three, loose]);
      expect(outcomes(results)).toEqual([
        'TRASH_LIMIT',
        'changed',
        'changed',
        'TRASH_LIMIT',
        'TRASH_LIMIT',
      ]);
    });
  }, 30_000);

  test('sent again it deletes nothing and answers with the deletions it made', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { stage, task } = await aBranch(world);
      const ids = [stage.id, task.id, (await anItem(world, 'Tek')).id];
      const first = await deleteMany(world, 'oz', ids);
      const before = await standing(db, world.workspaceId);
      const second = await deleteMany(world, 'oz', ids);
      expect(second).toEqual(
        first.map((result) => ({ ...result, outcome: 'unchanged' }) as DeletedResult),
      );
      expect(await standing(db, world.workspaceId)).toEqual(before);
    });
  });
});

describe('integration: many deletions put back in one request', () => {
  test('the Undo of a delete of many leaves every item where it was, and sent again it changes nothing', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { stage, task, sub } = await aBranch(world);
      const other = await anItem(world, 'Aşamada kalan', { parentId: stage.id });
      const [one, two] = [await anItem(world, 'Bir'), await anItem(world, 'İki')];
      await blocks(world, one, two);
      const loose = await anItem(world, 'Projesiz', { projectId: undefined }, 'oz');
      const places = async (): Promise<unknown> => {
        const { items, links } = await standing(db, world.workspaceId);
        // Whoever put it back changed it, as after a single restore.
        return {
          links,
          items: items?.map((item) => ({ ...(item as Record<string, unknown>), updated_by: null })),
        };
      };
      const before = await places();
      const went = deletionsOf(
        await deleteMany(world, 'oz', [one.id, sub.id, task.id, loose.id, two.id]),
      );
      const results = await restoredBothWays(
        world,
        'oz',
        went,
        went.filter(({ itemId }) => itemId !== sub.id),
      );
      expect(outcomes(results)).toEqual(['changed', 'changed', 'changed', 'changed', 'changed']);
      expect(results.map((result) => ('restored' in result ? result.restored : null))).toEqual([
        1, 0, 2, 1, 1,
      ]);
      expect(await places()).toEqual(before);
      expect((await itemNow(world, other.id)).parentId).toBe(stage.id);
      const again = await restoreMany(world, 'oz', went);
      expect(outcomes(again)).toEqual([
        'unchanged',
        'unchanged',
        'unchanged',
        'unchanged',
        'unchanged',
      ]);
      expect(await places()).toEqual(before);
      for (const result of again)
        expect(result).toMatchObject({
          restored: 0,
          updatedAt: (await itemNow(world, result.itemId)).updatedAt,
        });
    });
  });

  test('an item deleted before its parent comes back under it, though it is named first', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { stage, task, sub } = await aBranch(world);
      const [ofSub, ofTask, ofStage] = [
        await gone(world, sub),
        await gone(world, task),
        await gone(world, stage, 'oz'),
      ];
      const results = await restoredBothWays(
        world,
        'oz',
        [ofSub, ofTask, ofStage],
        [ofStage, ofTask, ofSub],
      );
      expect(outcomes(results)).toEqual(['changed', 'changed', 'changed']);
      expect(results).toMatchObject([
        { movedToTop: false },
        { movedToTop: false },
        { movedToTop: false },
      ]);
    });
  });

  test('those whose parent takes them no more go to the top, after what is there, in their order', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { stage, task, sub } = await aBranch(world);
      const other = await anItem(world, 'Yan', { parentId: stage.id });
      const deep = await anItem(world, 'Derin', { parentId: other.id });
      const went = [
        await gone(world, sub),
        await gone(world, deep),
        await gone(world, task),
        await gone(world, other),
      ];
      const [ofSub, ofDeep, ofTask, ofOther] = went as [Gone, Gone, Gone, Gone];
      expect(
        (await world.call('lena', 'PATCH', `/work-items/${stage.id}`, { state: 'done' })).status,
      ).toBe(200);
      const results = await restoredBothWays(
        world,
        'oz',
        [ofSub, ofDeep, ofTask, ofOther],
        [ofTask, ofSub, ofOther, ofDeep],
      );
      expect(results.map((result) => ('movedToTop' in result ? result.movedToTop : null))).toEqual([
        false,
        false,
        true,
        true,
      ]);
    });
  });

  test('a branch grown too tall for its parent goes to the top, and one whose parent is in another project now', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { stage, task, sub } = await aBranch(world);
      const holder = await anItem(world, 'Tutan', { parentId: stage.id });
      const ofTask = await gone(world, task);
      // What it was under is one level deeper by the time it comes back.
      const above = await anItem(world, 'Üst');
      const ofSub = { itemId: sub.id, deletionId: ofTask.deletionId };
      expect((await itemNow(world, holder.id)).parentId).toBe(stage.id);
      const parent = await anItem(world, 'Ara');
      const child = await anItem(world, 'Çocuk', { parentId: parent.id });
      const grandchild = await anItem(world, 'Torun', { parentId: child.id });
      const ofChild = await gone(world, child);
      expect(
        (await world.call('bob', 'PATCH', `/work-items/${parent.id}`, { parentId: above.id }))
          .status,
      ).toBe(200);
      const moved = await anItem(world, 'Taşınan');
      const left = await anItem(world, 'Geride', { parentId: moved.id });
      const ofLeft = await gone(world, left);
      const elsewhere = await another(world);
      expect(
        (await world.call('oz', 'PATCH', `/work-items/${moved.id}`, { projectId: elsewhere.id }))
          .status,
      ).toBe(200);
      const results = await restoredBothWays(
        world,
        'oz',
        [ofSub, ofTask, ofChild, ofLeft],
        [ofTask, ofChild, ofLeft],
      );
      expect(outcomes(results)).toEqual(['changed', 'changed', 'changed', 'changed']);
      expect(results.map((result) => ('movedToTop' in result ? result.movedToTop : null))).toEqual([
        false,
        false,
        true,
        true,
      ]);
      expect((await itemNow(world, grandchild.id)).parentId).toBe(child.id);
    });
  });

  test('somebody else’s, an archived project’s, one deleted again and one gone for good are refused alone; one in use is as asked', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const shelf = await another(world);
      const shelved = await gone(world, await anItem(world, 'Rafta', { projectId: shelf.id }));
      await archive(world, shelf.id);
      const theirs = await gone(world, await anItem(world, 'Oz’un sildiği'), 'oz');
      const twice = await anItem(world, 'İki kez');
      const before = await gone(world, twice);
      expect((await world.call('bob', 'POST', `/trash/${before.deletionId}/restore`)).status).toBe(
        200,
      );
      await deleted(world, twice, 'bob');
      const purged = await gone(world, await anItem(world, 'Kalıcı silinen'));
      expect((await world.call('oz', 'DELETE', `/trash/${purged.deletionId}`)).status).toBe(204);
      const mine = await gone(world, await anItem(world, 'Dönen'));
      const results = await restoredBothWays(world, 'bob', [shelved, theirs, before, purged, mine]);
      expect(outcomes(results)).toEqual([
        'PROJECT_ARCHIVED',
        'FORBIDDEN',
        'WORK_ITEM_NOT_FOUND',
        'WORK_ITEM_NOT_FOUND',
        'changed',
      ]);
      const inUse = await anItem(world, 'Kullanılan');
      expect(
        outcomes(await restoreMany(world, 'bob', [{ itemId: inUse.id, deletionId: anId() }])),
      ).toEqual(['unchanged']);
    });
  });

  test('a status, a project and a workspace take as many as they have room for, a deletion whole or not at all', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { stage, task } = await aBranch(world);
      const [one, two] = [await anItem(world, 'Bir'), await anItem(world, 'İki')];
      const went = [
        await gone(world, one),
        await gone(world, task),
        await gone(world, two),
        await gone(world, stage, 'oz'),
      ];
      const inTurn = [went[0], went[3], went[1], went[2]].filter((each) => each !== undefined);
      await sql`savepoint limits`.execute(db);
      await db
        .updateTable('project_statuses')
        .set({ wip_limit: 2, wip_mode: 'hard' })
        .where('id', '=', statusId(world.project, 'open'))
        .execute();
      expect(outcomes(await restoredBothWays(world, 'oz', went, inTurn))).toEqual([
        'changed',
        'WIP_LIMIT_REACHED',
        'changed',
        'changed',
      ]);
      await sql`rollback to savepoint limits`.execute(db);

      await db
        .insertInto('workspace_quotas')
        .values({
          workspace_id: world.workspaceId,
          kind: 'projects:items',
          limit_value: '3',
          reason: 'a test',
          changed_at: new Date(),
        })
        .execute();
      expect(outcomes(await restoredBothWays(world, 'oz', went, inTurn))).toEqual([
        'changed',
        'WORK_ITEMS_LIMIT',
        'changed',
        'changed',
      ]);
      await sql`rollback to savepoint limits`.execute(db);

      await sql`
        insert into work_items (id, workspace_id, title, project_id, type_id, status_id, number, depth, rank)
        select gen_random_uuid(), ${world.workspaceId}::uuid, 'Dolgu ' || n, ${world.project.id}::uuid,
               ${typeId(world.project, false)}::uuid, ${statusId(world.project, 'open')}::uuid, 100 + n, 1, 'a1'
          from generate_series(1, ${WORK_ITEMS_PER_PROJECT_MAX - 3}::int) as n`.execute(db);
      expect(outcomes(await restoredBothWays(world, 'oz', went, inTurn))).toEqual([
        'changed',
        'PROJECT_ITEMS_LIMIT',
        'changed',
        'changed',
      ]);
    });
  });

  test('a deletion with too many cards for two statuses is refused by the same one as a single restore', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      // Two open cards in it, the task and its sub-task, and two finished ones.
      const { stage } = await aBranch(world);
      for (const title of ['Biten', 'O da biten']) {
        const { id } = await anItem(world, title, { parentId: stage.id });
        const done = await world.call('oz', 'PATCH', `/work-items/${id}`, { state: 'done' });
        expect(code(done)).toEqual([200, undefined]);
      }
      const went = [await gone(world, stage, 'oz'), await gone(world, await anItem(world, 'Tek'))];
      await db
        .updateTable('project_statuses')
        .set({ wip_limit: 1, wip_mode: 'hard' })
        .where('id', 'in', [statusId(world.project, 'open'), statusId(world.project, 'done')])
        .execute();
      expect(outcomes(await restoredBothWays(world, 'oz', went))).toEqual([
        'WIP_LIMIT_REACHED',
        'changed',
      ]);
    });
  });

  test('the links that would close a circle go, each counted with the deletion it leads into', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const [a, b, c, d] = [
        await anItem(world, 'A'),
        await anItem(world, 'B'),
        await anItem(world, 'C'),
        await anItem(world, 'D'),
      ];
      await blocks(world, a, b);
      await blocks(world, b, c);
      await blocks(world, a, d);
      const went = [await gone(world, b, 'oz'), await gone(world, d)];
      // With B away nothing leads from A to C: the other way round is sound now.
      await blocks(world, c, a);
      const results = await restoredBothWays(world, 'oz', went);
      expect(results).toMatchObject([{ linksDropped: 1 }, { linksDropped: 0 }]);
    });
  });

  test('an idea’s work comes back as its work, but not beside another convert’s of the same request', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const convert = async (idea: Idea): Promise<WorkItem> => {
        const made = await world.call('oz', 'POST', `/ideas/${idea.id}/convert`, {
          id: anId(),
          projectId: world.project.id,
          shape: 'single',
        });
        expect(code(made)).toEqual([201, undefined]);
        const [item] = (made.body as { items: readonly WorkItem[] }).items;
        if (item === undefined) throw new Error('no work');
        return item;
      };
      const decided = async (title: string): Promise<Idea> => {
        const captured = await world.call('bob', 'POST', '/ideas', {
          id: anId(),
          title,
          detail: { kind: 'idea' },
          source: 'web',
        });
        const idea = captured.body as Idea;
        const decision = { value: 'do', basedOn: null };
        expect(
          (await world.call('oz', 'POST', `/ideas/${idea.id}/decision`, decision)).status,
        ).toBe(200);
        return idea;
      };
      const twice = await decided('İki kez dönüşen');
      const first = await gone(world, await convert(twice), 'oz');
      const second = await gone(world, await convert(twice), 'oz');
      const dropped = await decided('Vazgeçilen');
      const third = await gone(world, await convert(dropped), 'oz');
      await db
        .updateTable('ideas')
        .set({ decision: 'no', decision_reason: 'Vazgeçildi' })
        .where('id', '=', dropped.id)
        .execute();
      const inUse = await decided('İşi süren');
      const fourth = await gone(world, await convert(inUse), 'oz');
      const living = await convert(inUse);
      const all = [first, second, third, fourth];
      expect(outcomes(await restoredBothWays(world, 'oz', all))).toEqual(all.map(() => 'changed'));
      await restoreMany(world, 'oz', all);
      const works = await db
        .selectFrom('idea_work_items')
        .select('work_item_id')
        .where('workspace_id', '=', world.workspaceId)
        .orderBy('work_item_id')
        .execute();
      expect(works.map(({ work_item_id: id }) => id)).toEqual([first.itemId, living.id].toSorted());
    });
  });
});
