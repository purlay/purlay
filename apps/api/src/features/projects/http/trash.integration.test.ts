/**
 * The trash of work items over HTTP (D-508): what a delete puts there, what its list says, who puts it back and who deletes it for
 * good, where a restored item goes when its place is gone, what stops a restore, and that a number is never given twice.
 *
 * What every other reader says of an item in the trash is `trash-readers.integration.test.ts`.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { Value } from '@sinclair/typebox/value';
import { closeIntegrationDatabase, sql, withRollback } from '@purlay/db';
import {
  TrashPage,
  WORK_ITEMS_PER_PROJECT_MAX,
  messageId,
  type DeletedWorkItem,
  type Idea,
  type ProjectDetail,
  type ProjectSnapshot,
  type WorkItem,
  type WorkItemLinks,
} from '@purlay/types';
import { composition } from '../../../composition';
import { eraseAccount } from '../../../modules/users/erasure';
import { NOW } from '../../../testing/doubles';
import {
  aBranch,
  aWorld,
  anItem,
  code,
  deleted,
  nextClock,
  person,
  restore,
  restored,
  statusId,
  typeId,
  type Answer,
  type World,
} from '../../../testing/trash-world';
import { PASSWORDS_ONLY } from '../../../testing/passwords-only';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const DAY_MS = 86_400_000;

const trashOf = async (world: World, who = 'bob', query = ''): Promise<TrashPage> => {
  const answer = await world.call(who, 'GET', `/projects/${world.project.id}/trash${query}`);
  expect(answer.status).toBe(200);
  expect(Value.Check(TrashPage, answer.body)).toBe(true);
  return answer.body as TrashPage;
};

const itemOf = async (world: World, id: string): Promise<WorkItem> => {
  const answer = await world.call('oz', 'GET', `/work-items/${id}`);
  expect(answer.status).toBe(200);
  return answer.body as WorkItem;
};

/** The rows there are in the table, in use or not. */
const rowsOf = async (world: World): Promise<number> =>
  (
    await world.db
      .selectFrom('work_items')
      .select('id')
      .where('workspace_id', '=', world.workspaceId)
      .execute()
  ).length;

const trail = async (world: World): Promise<readonly unknown[]> =>
  await world.db
    .selectFrom('audit_log')
    .select(['action', 'actor_user_id', 'target_id', 'metadata'])
    .where('workspace_id', '=', world.workspaceId)
    .where('action', 'in', ['work_item.deleted', 'work_item.restored', 'work_item.purged'])
    .orderBy('id')
    .execute();

describe('integration: a delete puts an item in the trash and a restore brings it back', () => {
  test('a branch goes as one deletion and comes back whole: its places, numbers, comments, links, labels and followers', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { stage, task, sub } = await aBranch(world);
      const other = await anItem(world, 'Komşu');
      const says = { body: 'Şişli’de ölçü alındı' };
      expect((await world.call('mel', 'POST', `/work-items/${sub.id}/comments`, says)).status).toBe(
        201,
      );
      expect(
        (
          await world.call('bob', 'POST', `/work-items/${task.id}/links`, {
            kind: 'relates',
            otherId: other.id,
          })
        ).status,
      ).toBe(201);
      const before = await Promise.all([task, sub].map(async ({ id }) => await itemOf(world, id)));

      const gone = await world.call('oz', 'DELETE', `/work-items/${task.id}`);
      expect([gone.status, gone.body]).toMatchObject([200, { subItems: 1 }]);
      const { deletionId } = gone.body as DeletedWorkItem;
      expect(await rowsOf(world)).toBe(4);
      expect(code(await world.call('bob', 'GET', `/work-items/${sub.id}`))).toEqual([
        404,
        'WORK_ITEM_NOT_FOUND',
      ]);
      const page = await trashOf(world);
      expect(page).toEqual({
        data: [
          {
            deletionId,
            itemId: task.id,
            number: task.number,
            typeId: task.typeId,
            title: 'Görev',
            subItems: 1,
            deletedAt: expect.any(String) as string,
            deletedBy: person(world, 'oz').userId,
            purgeAt: expect.any(String) as string,
            mayRestore: false,
            mayPurge: false,
          },
        ],
        items: 2,
        nextCursor: null,
      });
      const [entry] = page.data;
      expect(Date.parse(entry?.purgeAt ?? '') - Date.parse(entry?.deletedAt ?? '')).toBe(
        30 * DAY_MS,
      );

      const answer = await restored(world, deletionId);
      expect(answer).toMatchObject({
        item: { id: task.id, parentId: stage.id, number: task.number },
        restored: 2,
        movedToTop: false,
        linksDropped: 0,
      });
      const after = await Promise.all([task, sub].map(async ({ id }) => await itemOf(world, id)));
      // Putting it back is a change of the item, by whoever did, and none of the items under it.
      const change = { updatedAt: answer.item.updatedAt, updatedBy: person(world, 'oz').userId };
      expect(after).toEqual(before.map((item, at) => (at === 0 ? { ...item, ...change } : item)));
      const comments = await world.call('bob', 'GET', `/work-items/${sub.id}/comments`);
      expect((comments.body as { data: readonly unknown[] }).data).toMatchObject([says]);
      const links = (await world.call('bob', 'GET', `/work-items/${task.id}/links`))
        .body as WorkItemLinks;
      expect(JSON.stringify(links)).toContain(other.id);
      expect((await trashOf(world)).data).toEqual([]);
      expect(await trail(world)).toEqual([
        {
          action: 'work_item.deleted',
          actor_user_id: person(world, 'oz').userId,
          target_id: task.id,
          metadata: { children: '1', links: '1' },
        },
        {
          action: 'work_item.restored',
          actor_user_id: person(world, 'oz').userId,
          target_id: task.id,
          metadata: { children: '1' },
        },
      ]);
    });
  });

  test('a List open elsewhere drops the row and gets it back with the validator it holds: the snapshot changes on a delete and on a restore', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const kept = await anItem(world, 'Kalan');
      const gone = await anItem(world, 'Giden');
      const path = `/projects/${world.project.id}/items`;
      const read = async (etag?: string): Promise<{ ids: string[]; etag: string }> => {
        const answer = await world.call('mel', 'GET', path, undefined, etag);
        expect(answer.status).toBe(200);
        return {
          ids: (answer.body as ProjectSnapshot).items.map(({ id }) => id),
          etag: answer.etag ?? '',
        };
      };
      const whole = await read();
      expect(whole.ids).toEqual([kept.id, gone.id]);
      const deletionId = await deleted(world, gone);
      const without = await read(whole.etag);
      expect(without.ids).toEqual([kept.id]);
      await restored(world, deletionId);
      const back = await read(without.etag);
      expect(back.ids).toEqual([kept.id, gone.id]);
      expect((await world.call('mel', 'GET', path, undefined, back.etag)).status).toBe(304);
    });
  });

  test('a sub-item deleted before its parent keeps its own deletion, and comes back alone to the top', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { task, sub } = await aBranch(world);
      const first = await deleted(world, sub);
      const second = await deleted(world, task);
      expect((await trashOf(world)).data.map((e) => [e.deletionId, e.subItems])).toEqual([
        [second, 0],
        [first, 0],
      ]);
      // Its parent is in the trash: the item goes to the top of its project, and the answer says so.
      expect(await restored(world, first)).toMatchObject({
        item: { id: sub.id, parentId: null, number: sub.number },
        restored: 1,
        movedToTop: true,
      });
      expect(await restored(world, second)).toMatchObject({ movedToTop: false });
    });
  });

  test('a parent that is finished, was moved to another project, or is too deep now takes it no more: the top, with its own branch under it', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const finished = await aBranch(world);
      const fromFinished = await deleted(world, finished.task);
      const close = { state: 'done' };
      expect(
        await world.call('oz', 'PATCH', `/work-items/${finished.stage.id}`, close),
      ).toMatchObject({ status: 200 });
      expect(await restored(world, fromFinished)).toMatchObject({
        item: { parentId: null },
        restored: 2,
        movedToTop: true,
      });
      expect((await itemOf(world, finished.sub.id)).parentId).toBe(finished.task.id);

      const elsewhere = (
        await world.call('oz', 'POST', '/projects', { templateId: 'simple-list', name: 'Öteki' })
      ).body as ProjectDetail;
      const holder = await anItem(world, 'Taşınan');
      const inside = await anItem(world, 'İçteki', { parentId: holder.id });
      const fromMoved = await deleted(world, inside);
      expect(
        (await world.call('oz', 'PATCH', `/work-items/${holder.id}`, { projectId: elsewhere.id }))
          .status,
      ).toBe(200);
      expect(await restored(world, fromMoved)).toMatchObject({
        item: { parentId: null, projectId: world.project.id },
        movedToTop: true,
      });

      // A task with a sub-task under it, its parent since put under a stage: the third level has no room for two.
      const stage = await anItem(world, 'Derin', { typeId: typeId(world.project, true) }, 'lena');
      const middle = await anItem(world, 'Orta', { typeId: typeId(world.project, true) }, 'lena');
      const low = await anItem(world, 'Alt', { parentId: middle.id });
      const lowest = await anItem(world, 'En alt', { parentId: low.id });
      const fromDeep = await deleted(world, low);
      await sql`update work_items set parent_id = ${stage.id}::uuid, parent_depth = 1, depth = 2 where id = ${middle.id}::uuid`.execute(
        db,
      );
      expect(await restored(world, fromDeep)).toMatchObject({
        item: { parentId: null },
        restored: 2,
        movedToTop: true,
      });
      expect((await itemOf(world, lowest.id)).parentId).toBe(low.id);
    });
  });

  test('a link that would close a circle of waiting items goes at the restore, the others stay, and the answer counts it', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const [a, b, c] = [
        await anItem(world, 'A'),
        await anItem(world, 'B'),
        await anItem(world, 'C'),
      ];
      const blocks = async (from: WorkItem, to: WorkItem): Promise<Answer> =>
        await world.call('oz', 'POST', `/work-items/${from.id}/links`, {
          kind: 'blocks',
          otherId: to.id,
        });
      expect((await blocks(a, b)).status).toBe(201);
      expect((await blocks(b, c)).status).toBe(201);
      const deletionId = await deleted(world, b);
      // With B away nothing leads from A to C: the other way round is sound now.
      expect((await blocks(c, a)).status).toBe(201);
      expect(await restored(world, deletionId)).toMatchObject({ linksDropped: 1 });
      const links = await db
        .selectFrom('work_item_links')
        .select(['source_id', 'target_id'])
        .where('workspace_id', '=', world.workspaceId)
        .orderBy('id')
        .execute();
      expect(links).toEqual([
        { source_id: b.id, target_id: c.id },
        { source_id: c.id, target_id: a.id },
      ]);
    });
  });

  test('an item whose blocker is in the trash waits on nothing: a member finishes it', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const [blocker, waits] = [await anItem(world, 'Engel'), await anItem(world, 'Bekleyen')];
      const link = { kind: 'blocks', otherId: waits.id };
      expect((await world.call('oz', 'POST', `/work-items/${blocker.id}/links`, link)).status).toBe(
        201,
      );
      const finish = async (): Promise<unknown> =>
        code(
          await world.call('bob', 'PATCH', `/work-items/${waits.id}`, {
            status: statusId(world.project, 'done'),
          }),
        );
      expect(await finish()).toEqual([409, 'BLOCKED_BY_OPEN_ITEM']);
      await deleted(world, blocker);
      expect(await finish()).toEqual([200, undefined]);
    });
  });

  test('the project’s recorded week says what the delete and the restore did to its health', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const late = await anItem(world, 'Geciken', { dueOn: '2026-09-01' });
      const healths = async (): Promise<readonly unknown[]> =>
        (
          await db
            .selectFrom('project_events')
            .select(['from_health', 'to_health', 'cause', 'actor_id'])
            .where('project_id', '=', world.project.id)
            .where('kind', '=', 'health_changed')
            .orderBy('id')
            .execute()
        ).slice(1);
      const by = person(world, 'oz').userId;
      const deletionId = await deleted(world, late);
      const better = {
        from_health: 'at_risk',
        to_health: 'empty',
        cause: 'no_items',
        actor_id: by,
      };
      expect(await healths()).toEqual([better]);
      await restored(world, deletionId);
      const worse = {
        from_health: 'empty',
        to_health: 'at_risk',
        cause: 'item_overdue',
        actor_id: by,
      };
      expect(await healths()).toEqual([better, worse]);
      // The end of the trash is no change of the project: it lost the item when it was deleted.
      expect(
        (await world.call('oz', 'DELETE', `/trash/${await deleted(world, late)}`)).status,
      ).toBe(204);
      expect(await healths()).toEqual([better, worse, better]);
    });
  });

  test('a number is never given twice: not while its item is in the trash, and not once it is gone for good', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const one = await anItem(world, 'Bir');
      const deletionId = await deleted(world, one);
      const two = await anItem(world, 'İki');
      expect(two.number).toBe((one.number ?? 0) + 1);
      expect((await world.call('oz', 'DELETE', `/trash/${deletionId}`)).status).toBe(204);
      expect((await anItem(world, 'Üç')).number).toBe((one.number ?? 0) + 2);
    });
  });
});

describe('integration: who sees the trash, puts back and deletes for good', () => {
  test('members see it; its deleter, the lead, the owner and an admin restore; only the last three delete for good; a guest and a stranger neither', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = await anItem(world, 'Bob’un');
      const deletionId = await deleted(world, item, 'bob');
      const rights = async (who: string): Promise<unknown> => {
        const [entry] = (await trashOf(world, who)).data;
        return [entry?.mayRestore, entry?.mayPurge];
      };
      expect(await rights('bob')).toEqual([true, false]);
      expect(await rights('mel')).toEqual([false, false]);
      for (const who of ['lena', 'ada', 'oz']) expect(await rights(who)).toEqual([true, true]);

      const list = `/projects/${world.project.id}/trash`;
      expect(code(await world.call('gul', 'GET', list))).toEqual([403, 'FORBIDDEN']);
      expect(code(await world.call('gul', 'GET', '/trash'))).toEqual([403, 'FORBIDDEN']);
      for (const [method, path] of [
        ['GET', list],
        ['GET', '/trash'],
        ['POST', `/trash/${deletionId}/restore`],
        ['DELETE', `/trash/${deletionId}`],
      ] as const)
        expect(code(await world.call('stranger', method, path))).toEqual([
          404,
          'WORKSPACE_NOT_FOUND',
        ]);
      for (const who of ['mel', 'gul'])
        expect(code(await restore(world, deletionId, who))).toEqual([403, 'FORBIDDEN']);
      for (const who of ['bob', 'mel', 'gul'])
        expect(code(await world.call(who, 'DELETE', `/trash/${deletionId}`))).toEqual([
          403,
          'FORBIDDEN',
        ]);
      expect((await trashOf(world)).data).toHaveLength(1);
      await restored(world, deletionId, 'bob');

      for (const who of ['lena', 'ada']) {
        await restored(world, await deleted(world, item, 'bob'), who);
        const theirs = await anItem(world, `${who} siler`);
        const gone = await deleted(world, theirs);
        expect((await world.call(who, 'DELETE', `/trash/${gone}`)).status).toBe(204);
        expect(code(await world.call(who, 'DELETE', `/trash/${gone}`))).toEqual([
          404,
          'WORK_ITEM_NOT_FOUND',
        ]);
        expect(code(await restore(world, gone))).toEqual([404, 'WORK_ITEM_NOT_FOUND']);
      }
      expect(await rowsOf(world)).toBe(1);
    });
  });

  test('the items in no project have a trash of their own; a project’s holds none of them, and another workspace’s deletion is not found', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const loose = await world.call('bob', 'POST', '/work-items', { title: 'Projesiz' });
      const deletionId = await deleted(world, loose.body as WorkItem, 'bob');
      expect((await trashOf(world)).data).toEqual([]);
      const page = (await world.call('bob', 'GET', '/trash')).body as TrashPage;
      expect(page.data).toMatchObject([
        { deletionId, number: null, title: 'Projesiz', mayRestore: true, mayPurge: false },
      ]);
      const elsewhere = await aWorld(db);
      for (const [method, path] of [
        ['POST', `/trash/${deletionId}/restore`],
        ['DELETE', `/trash/${deletionId}`],
        ['DELETE', '/trash/not-an-id'],
      ] as const)
        expect(code(await elsewhere.call('oz', method, path))).toEqual([
          404,
          'WORK_ITEM_NOT_FOUND',
        ]);
      for (const id of [world.project.id, 'not-an-id'])
        expect(code(await elsewhere.call('oz', 'GET', `/projects/${id}/trash`))).toEqual([
          404,
          'PROJECT_NOT_FOUND',
        ]);
      expect(await restored(world, deletionId, 'bob')).toMatchObject({
        item: { projectId: null },
        movedToTop: false,
      });
    });
  });

  test('pages, the last deleted first; a wrong cursor or limit is refused', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const deletions: string[] = [];
      for (const title of ['Bir', 'İki', 'Üç', 'Dört', 'Beş'])
        deletions.unshift(await deleted(world, await anItem(world, title)));
      const read: string[] = [];
      let query = '?limit=2';
      for (;;) {
        const page = await trashOf(world, 'mel', query);
        read.push(...page.data.map((entry) => entry.deletionId));
        if (page.nextCursor === null) break;
        query = `?limit=2&before=${page.nextCursor}`;
      }
      expect(read).toEqual(deletions);
      for (const wrong of ['?before=nope', '?limit=0', '?limit=101', '?after=x'])
        expect(
          code(await world.call('mel', 'GET', `/projects/${world.project.id}/trash${wrong}`)),
        ).toEqual([400, 'VALIDATION_FAILED']);
    });
  });

  test('an archived project’s trash is read and nothing in it is put back or deleted for good until the project is back', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const deletionId = await deleted(world, await anItem(world, 'Arşivde'));
      const archive = async (archived: boolean): Promise<void> => {
        const path = `/projects/${world.project.id}`;
        expect((await world.call('oz', 'PATCH', path, { archived })).status).toBe(200);
      };
      await archive(true);
      expect((await trashOf(world, 'oz')).data).toMatchObject([
        { deletionId, mayRestore: false, mayPurge: false },
      ]);
      expect(code(await restore(world, deletionId))).toEqual([409, 'PROJECT_ARCHIVED']);
      expect(code(await world.call('oz', 'DELETE', `/trash/${deletionId}`))).toEqual([
        409,
        'PROJECT_ARCHIVED',
      ]);
      await archive(false);
      await restored(world, deletionId);
    });
  });

  test('a project deleted takes its trash with it', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const deletionId = await deleted(world, await anItem(world, 'Birlikte'));
      expect((await world.call('oz', 'DELETE', `/projects/${world.project.id}`)).status).toBe(204);
      expect(await rowsOf(world)).toBe(0);
      expect(code(await restore(world, deletionId))).toEqual([404, 'WORK_ITEM_NOT_FOUND']);
    });
  });
});

describe('integration: the limits, and what an item in the trash does not count towards', () => {
  test('a project at its limit takes a new item in place of one deleted, and then refuses the restore, changing nothing', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { task } = await aBranch(world);
      const held = await rowsOf(world);
      await sql`
        insert into work_items (id, workspace_id, title, project_id, type_id, status_id, number, depth, rank)
        select gen_random_uuid(), ${world.workspaceId}::uuid, 'Dolgu ' || n, ${world.project.id}::uuid,
               ${typeId(world.project, false)}::uuid, ${statusId(world.project, 'open')}::uuid, 100 + n, 1, 'a1'
          from generate_series(1, ${WORK_ITEMS_PER_PROJECT_MAX - held}::int) as n`.execute(db);
      const more = { title: 'Bir fazla', projectId: world.project.id };
      expect(code(await world.call('bob', 'POST', '/work-items', more))).toEqual([
        409,
        'PROJECT_ITEMS_LIMIT',
      ]);
      const deletionId = await deleted(world, task);
      // Two went: one new item fits, and then one place is left for the two.
      expect((await world.call('bob', 'POST', '/work-items', more)).status).toBe(201);
      expect(code(await restore(world, deletionId))).toEqual([409, 'PROJECT_ITEMS_LIMIT']);
      expect((await trashOf(world)).data).toMatchObject([{ deletionId, subItems: 1 }]);
    });
  });

  test('a status with a hard limit takes the deletion’s cards together or refuses it', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { stage, task } = await aBranch(world);
      const status = statusId(world.project, 'open');
      const deletionId = await deleted(world, stage);
      await db
        .updateTable('project_statuses')
        .set({ wip_limit: 2, wip_mode: 'hard' })
        .where('id', '=', status)
        .execute();
      const card = await anItem(world, 'Araya giren', { statusId: status });
      // The stage is no card; its task and sub-task are two.
      expect(code(await restore(world, deletionId))).toEqual([409, 'WIP_LIMIT_REACHED']);
      await deleted(world, card);
      await restored(world, deletionId);
      expect((await itemOf(world, task.id)).parentId).toBe(stage.id);
    });
  });
});

describe('integration: ideas, people and the trash', () => {
  test('an idea’s work comes back as its work, unless the idea has been given other work or another decision since', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      let at = NOW.getTime() + 50_000;
      const anId = (): string => messageId(new Date((at += 1)));
      const work = async (
        title: string,
      ): Promise<{ readonly idea: Idea; readonly item: WorkItem }> => {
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
        return { idea, item: await convert(idea) };
      };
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
      const workOf = async (idea: Idea): Promise<readonly string[]> =>
        (
          await db
            .selectFrom('idea_work_items')
            .select('work_item_id')
            .where('idea_id', '=', idea.id)
            .execute()
        ).map((row) => row.work_item_id);

      const same = await work('Aynı kalan');
      await restored(world, await deleted(world, same.item));
      expect(await workOf(same.idea)).toEqual([same.item.id]);

      const anew = await work('Yeniden yapılan');
      const deletionId = await deleted(world, anew.item);
      const second = await convert(anew.idea);
      await restored(world, deletionId);
      expect(await workOf(anew.idea)).toEqual([second.id]);

      const dropped = await work('Vazgeçilen');
      const away = await deleted(world, dropped.item);
      await db
        .updateTable('ideas')
        .set({ decision: 'no', decision_reason: 'Vazgeçildi' })
        .where('id', '=', dropped.idea.id)
        .execute();
      await restored(world, away);
      expect(await workOf(dropped.idea)).toEqual([]);
      expect((await itemOf(world, dropped.item.id)).title).toBe('Vazgeçilen');
    });
  });

  test('an erased account leaves the items in the trash as it leaves the others: nobody’s, still there, still put back by the lead', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const bob = person(world, 'bob');
      const mine = await anItem(world, 'Bob’a verilen', { assigneeId: bob.userId });
      expect(
        (await world.call('bob', 'POST', `/work-items/${mine.id}/comments`, { body: 'Benden' }))
          .status,
      ).toBe(201);
      const deletionId = await deleted(world, mine, 'bob');
      const { username } = await db
        .selectFrom('users')
        .select('username')
        .where('id', '=', bob.userId)
        .executeTakeFirstOrThrow();
      await eraseAccount(
        db,
        nextClock(),
        { userId: bob.userId, sessionId: bob.sessionId },
        username,
        composition.userErased,
        PASSWORDS_ONLY,
      );
      const [row] = await db
        .selectFrom('work_items')
        .select(['assignee_id', 'created_by', 'deleted_by'])
        .where('id', '=', mine.id)
        .execute();
      // What they did stays under the anonymised account, as on an item in use; what they were given does not.
      expect(row).toEqual({
        assignee_id: null,
        created_by: bob.userId,
        deleted_by: bob.userId,
      });
      expect(
        await db.selectFrom('users').select('display_name').where('id', '=', bob.userId).execute(),
      ).not.toEqual([{ display_name: username }]);
      expect((await trashOf(world, 'lena')).data).toMatchObject([
        { deletionId, deletedBy: bob.userId },
      ]);
      expect(await restored(world, deletionId, 'lena')).toMatchObject({
        item: { assigneeId: null },
      });
    });
  });
});
