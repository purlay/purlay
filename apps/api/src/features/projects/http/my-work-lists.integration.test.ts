/**
 * My work's items made and items followed (D-532) through HTTP: what each list holds, whoever the item is assigned to, its pages,
 * and what no list may show: an item in the trash, of an archived project, of another workspace, or anything at all to somebody who
 * no longer reaches projects there, though their name stays on what they made.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { Value } from '@sinclair/typebox/value';
import { closeIntegrationDatabase, withRollback } from '@purlay/db';
import { WorkItemPage, type MyWorkList, type ProjectDetail } from '@purlay/types';
import {
  aBranch,
  aWorld,
  anItem,
  code,
  deleted,
  person,
  restored,
  statusId,
  type World,
} from '../../../testing/trash-world';
import { memberAtWork } from '../../../testing/at-work';
import { countStatements } from '../../../testing/statement-counter';
import { aUniqueSlug } from '../../../testing/users';
import { myWorkItemsPage } from '../my-work-lists';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const pageOf = async (
  world: World,
  who: string,
  list: MyWorkList,
  more = '',
): Promise<WorkItemPage> => {
  const answer = await world.call(who, 'GET', `/my-work/items?list=${list}${more}`);
  expect(code(answer)).toEqual([200, undefined]);
  expect(Value.Check(WorkItemPage, answer.body)).toBe(true);
  return answer.body as WorkItemPage;
};

const titles = async (
  world: World,
  who: string,
  list: MyWorkList,
  more = '',
): Promise<readonly string[]> =>
  (await pageOf(world, who, list, more)).data.map((item) => item.title);

const follow = async (
  world: World,
  who: string,
  itemId: string,
  method: 'PUT' | 'DELETE' = 'PUT',
): Promise<void> => {
  expect((await world.call(who, method, `/work-items/${itemId}/follow`)).status).toBe(200);
};

describe('integration: the items I made and the items I follow (D-532)', () => {
  test('made: the caller’s own, whoever has them, in a project or in none, newest first; nobody else’s and no stage', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      expect(await pageOf(world, 'bob', 'made')).toEqual({
        data: [],
        nextCursor: null,
        blocked: {},
      });
      await anItem(world, 'Iğdır şubesini aç', { assigneeId: person(world, 'mel').userId });
      await anItem(world, 'Çay ısmarla 🍵', { projectId: undefined });
      await anItem(world, 'Mel’in açtığı', { assigneeId: person(world, 'bob').userId }, 'mel');
      expect(await titles(world, 'bob', 'made')).toEqual(['Çay ısmarla 🍵', 'Iğdır şubesini aç']);
      expect(await titles(world, 'mel', 'made')).toEqual(['Mel’in açtığı']);
      // The lead made the branch's stage, which is no work, as in My work.
      const { stage } = await aBranch(world);
      expect(stage.createdBy).toBe(person(world, 'lena').userId);
      expect(await titles(world, 'lena', 'made')).toEqual([]);
      expect(await titles(world, 'lena', 'following')).toEqual([]);
    });
  });

  test('following: what the caller follows, whoever made it, and no longer once they stop', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const theirs = await anItem(world, 'Şube sözleşmesi', {}, 'mel');
      await anItem(world, 'Takip edilmeyen', {}, 'mel');
      expect(await titles(world, 'bob', 'following')).toEqual([]);
      await follow(world, 'bob', theirs.id);
      expect(await titles(world, 'bob', 'following')).toEqual(['Şube sözleşmesi']);
      expect(await titles(world, 'bob', 'made')).toEqual([]);
      await follow(world, 'bob', theirs.id, 'DELETE');
      expect(await titles(world, 'bob', 'following')).toEqual([]);
      // Its maker still does.
      expect(await titles(world, 'mel', 'following')).toEqual([
        'Takip edilmeyen',
        'Şube sözleşmesi',
      ]);
    });
  });

  test('open and done apart, and why an open one is blocked', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const waiting = await anItem(world, 'Bekleyen');
      const holding = await anItem(world, 'Tutan', {}, 'mel');
      await anItem(world, 'Biten', { statusId: statusId(world.project, 'done') });
      expect(
        (
          await world.call('bob', 'POST', `/work-items/${waiting.id}/links`, {
            kind: 'blocked_by',
            otherId: holding.id,
          })
        ).status,
      ).toBe(201);
      expect(await titles(world, 'bob', 'made', '&state=done')).toEqual(['Biten']);
      const open = await pageOf(world, 'bob', 'made', '&state=open');
      expect(open.data.map((item) => item.title)).toEqual(['Bekleyen']);
      expect(open.blocked?.[waiting.id]).toMatchObject({ count: 1, first: { id: holding.id } });
      expect(await titles(world, 'bob', 'made')).toEqual(['Biten', 'Bekleyen']);
    });
  });

  test.each(['made', 'following'] as const)(
    '%s: every page once, by the cursor the last one gives, an item made meanwhile moving nothing',
    async (list) => {
      await withRollback(async (db) => {
        const world = await aWorld(db);
        for (const at of [1, 2, 3, 4, 5]) await anItem(world, `İş ${String(at)}`);
        const first = await pageOf(world, 'bob', list, '&limit=2');
        expect(first.data.map((item) => item.title)).toEqual(['İş 5', 'İş 4']);
        await anItem(world, 'Sonradan');
        const second = await pageOf(
          world,
          'bob',
          list,
          `&limit=2&before=${String(first.nextCursor)}`,
        );
        expect(second.data.map((item) => item.title)).toEqual(['İş 3', 'İş 2']);
        const last = await pageOf(
          world,
          'bob',
          list,
          `&limit=2&before=${String(second.nextCursor)}`,
        );
        expect(last.data.map((item) => item.title)).toEqual(['İş 1']);
        expect(last.nextCursor).toBeNull();
      });
    },
  );

  test('a page of many items asks the database no more often than a page of one', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { db: counted, count } = countStatements(db);
      const context = await memberAtWork(db, person(world, 'bob').userId, world.workspaceId);
      const asked = async (list: MyWorkList): Promise<number> => {
        const before = count();
        await myWorkItemsPage(counted, context, { list });
        return count() - before;
      };
      await anItem(world, 'Bir');
      const [made, following] = [await asked('made'), await asked('following')];
      for (const at of [2, 3, 4, 5, 6]) await anItem(world, `İş ${String(at)}`);
      expect([await asked('made'), await asked('following')]).toEqual([made, following]);
      expect(made).toBeGreaterThan(0);
    });
  });

  test('asks for a list by its name, and never whose', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      for (const query of [
        '',
        '?list=assigned',
        '?list=made&state=closed',
        '?list=made&limit=101',
        '?list=made&before=nonsense',
        `?list=made&user=${person(world, 'mel').userId}`,
        `?list=following&assignee=${person(world, 'mel').userId}`,
      ])
        expect({
          query,
          answer: code(await world.call('bob', 'GET', `/my-work/items${query}`)),
        }).toEqual({
          query,
          answer: [400, 'VALIDATION_FAILED'],
        });
    });
  });

  test.each(['made', 'following'] as const)(
    '%s: an item in the trash or of an archived project is gone from it, and back when it is brought back',
    async (list) => {
      await withRollback(async (db) => {
        const world = await aWorld(db);
        await anItem(world, 'Kalan', { projectId: undefined });
        const thrown = await anItem(world, 'Atılan', { projectId: undefined });
        await anItem(world, 'Arşivlenen');
        expect(await titles(world, 'bob', list)).toEqual(['Arşivlenen', 'Atılan', 'Kalan']);
        const deletion = await deleted(world, thrown);
        expect(await titles(world, 'bob', list)).toEqual(['Arşivlenen', 'Kalan']);
        await restored(world, deletion);
        expect(await titles(world, 'bob', list)).toEqual(['Arşivlenen', 'Atılan', 'Kalan']);
        const archive = async (archived: boolean): Promise<void> => {
          const answer = await world.call('oz', 'PATCH', `/projects/${world.project.id}`, {
            archived,
          });
          expect(code(answer)).toEqual([200, undefined]);
        };
        await archive(true);
        expect(await titles(world, 'bob', list)).toEqual(['Atılan', 'Kalan']);
        await archive(false);
        expect(await titles(world, 'bob', list)).toEqual(['Arşivlenen', 'Atılan', 'Kalan']);
      });
    },
  );

  test('a guest let into projects has what they follow; let into chat alone, or gone, nobody is answered, whatever bears their name', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = await anItem(world, 'Misafirin izlediği');
      await follow(world, 'gul', item.id);
      expect(await titles(world, 'gul', 'following')).toEqual(['Misafirin izlediği']);
      expect(await titles(world, 'gul', 'made')).toEqual([]);
      const member = async (
        who: string,
        now: {
          readonly access_kind?: 'guest';
          readonly guest_since?: Date;
          readonly guest_modules: ('chat' | 'projects')[];
        },
      ): Promise<void> => {
        await db
          .updateTable('workspace_members')
          .set(now)
          .where('workspace_id', '=', world.workspaceId)
          .where('user_id', '=', person(world, who).userId)
          .execute();
      };
      await member('gul', { guest_modules: ['chat'] });
      // A member made a guest without projects: what they made bears their name still.
      await member('bob', {
        access_kind: 'guest',
        guest_since: new Date(0),
        guest_modules: ['chat'],
      });
      for (const who of ['gul', 'bob', 'stranger'])
        for (const list of ['made', 'following'])
          expect({
            who,
            status: (await world.call(who, 'GET', `/my-work/items?list=${list}`)).status,
          }).toEqual({ who, status: 404 });
      // Let back in, they are read again: it is asked of the membership each time.
      await member('bob', { guest_modules: ['projects'] });
      expect(await titles(world, 'bob', 'made')).toEqual(['Misafirin izlediği']);
      expect(
        (await world.call('oz', 'DELETE', `/members/${person(world, 'bob').userId}`)).status,
      ).toBeLessThan(300);
      const kept = await db
        .selectFrom('work_items')
        .select('created_by')
        .where('id', '=', item.id)
        .executeTakeFirstOrThrow();
      expect(kept.created_by).toBe(person(world, 'bob').userId);
      expect(code(await world.call('bob', 'GET', '/my-work/items?list=made'))).toEqual([
        404,
        'WORKSPACE_NOT_FOUND',
      ]);
    });
  });

  test('a person of two workspaces reads in each what is in it', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      await anItem(world, 'Buradaki');
      const other = await db
        .insertInto('workspaces')
        .values({ name: 'Öteki', slug: aUniqueSlug('oteki') })
        .returning('id')
        .executeTakeFirstOrThrow();
      await db
        .insertInto('workspace_members')
        .values({ workspace_id: other.id, user_id: person(world, 'bob').userId, role: 'owner' })
        .execute();
      const there = `/api/workspaces/${other.id}`;
      const project = await world.call('bob', 'POST', `${there}/projects`, {
        templateId: 'simple-list',
        name: 'Öteki proje',
      });
      const made = await world.call('bob', 'POST', `${there}/work-items`, {
        title: 'Oradaki',
        projectId: (project.body as ProjectDetail).id,
      });
      expect(made.status).toBe(201);
      for (const list of ['made', 'following'] as const) {
        expect(await titles(world, 'bob', list)).toEqual(['Buradaki']);
        const answer = await world.call('bob', 'GET', `${there}/my-work/items?list=${list}`);
        expect((answer.body as WorkItemPage).data.map((item) => item.title)).toEqual(['Oradaki']);
      }
    });
  });
});
