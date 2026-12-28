/** A trash emptied at once (D-508). */
import { afterAll, describe, expect, test } from 'bun:test';
import type { TrashPage, WorkItem } from '@purlay/types';
import { closeIntegrationDatabase, withRollback } from '@purlay/db';
import {
  aBranch,
  aWorld,
  anItem,
  code,
  deleted,
  person,
  type Answer,
  type World,
} from '../../../testing/trash-world';
import { PURGE_BATCH_ITEMS } from '../trash-purge';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const trashPath = (world: World): string => `/projects/${world.project.id}/trash`;

const trashOf = async (world: World, path = trashPath(world)): Promise<TrashPage> =>
  (await world.call('bob', 'GET', path)).body as TrashPage;

const empty = async (
  world: World,
  who: string,
  through: string,
  path = trashPath(world),
): Promise<Answer> => await world.call(who, 'DELETE', `${path}?through=${through}`);

const trail = async (world: World): Promise<readonly unknown[]> =>
  await world.db
    .selectFrom('audit_log')
    .select(['action', 'actor_user_id', 'target_type', 'target_id', 'metadata'])
    .where('workspace_id', '=', world.workspaceId)
    .where('action', 'in', ['work_item.purged', 'project.trash_emptied'])
    .execute();

describe('integration: a trash emptied', () => {
  test('all of it goes, sub-items too, with one line in the trail; what is in use, in another trash or deleted since stays', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const loose = await world.call('oz', 'POST', '/work-items', { title: 'Projesiz' });
      await deleted(world, loose.body as WorkItem);
      await anItem(world, 'Kullanımda');
      await deleted(world, (await aBranch(world)).stage);
      const seen = await deleted(world, await anItem(world, 'Görülen'));
      const since = await deleted(world, await anItem(world, 'Sorulurken silinen'));
      const before = await trashOf(world);
      const went = before.items - 1;
      expect(before.items).toBe(before.data.reduce((sum, entry) => sum + 1 + entry.subItems, 0));

      expect(await empty(world, 'lena', seen)).toMatchObject({
        status: 200,
        body: { items: went },
      });
      expect(await trashOf(world)).toMatchObject({ data: [{ deletionId: since }], items: 1 });
      expect((await trashOf(world, '/trash')).items).toBe(1);
      const left = await db
        .selectFrom('work_items')
        .select('title')
        .where('workspace_id', '=', world.workspaceId)
        .orderBy('title')
        .execute();
      expect(left.map((row) => row.title).toSorted()).toEqual([
        'Kullanımda',
        'Projesiz',
        'Sorulurken silinen',
      ]);
      const line = {
        action: 'project.trash_emptied',
        actor_user_id: person(world, 'lena').userId,
        target_type: 'project',
        target_id: world.project.id,
        metadata: { items: String(went) },
      };
      expect(await trail(world)).toEqual([line]);
      // Asked again there is nothing to do, and nothing more to tell.
      expect(await empty(world, 'lena', seen)).toMatchObject({ status: 200, body: { items: 0 } });
      expect(await trail(world)).toEqual([line]);
    });
  });

  test('more than a batch goes, batch by batch, and is told once with its whole number', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const row = await db
        .selectFrom('work_items')
        .selectAll()
        .where('id', '=', (await anItem(world, 'Örnek')).id)
        .executeTakeFirstOrThrow();
      const many = PURGE_BATCH_ITEMS + 7;
      await db
        .insertInto('work_items')
        .values(
          Array.from({ length: many }, (_, at) => {
            const id = Bun.randomUUIDv7();
            return {
              id,
              workspace_id: row.workspace_id,
              project_id: row.project_id,
              type_id: row.type_id,
              status_id: row.status_id,
              rank: row.rank,
              number: 1_000 + at,
              title: `Silinen ${String(at)}`,
              deleted_at: new Date(),
              deletion_id: id,
            };
          }),
        )
        .execute();
      const page = await trashOf(world);
      expect(page.items).toBe(many);
      const newest = page.data[0]?.deletionId ?? '';
      expect(await empty(world, 'oz', newest)).toMatchObject({ body: { items: many } });
      expect((await trashOf(world)).items).toBe(0);
      expect(await trail(world)).toMatchObject([{ metadata: { items: String(many) } }]);
    });
  });

  test('the lead, an owner or an admin alone; in no project no lead; nothing goes of an archived project, of another workspace or without what was seen', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const seen = await deleted(world, await anItem(world, 'Bob’un'), 'oz');
      const loose = await world.call('lena', 'POST', '/work-items', { title: 'Projesiz' });
      const looseSeen = await deleted(world, loose.body as WorkItem, 'lena');
      for (const who of ['bob', 'mel', 'gul'])
        expect(code(await empty(world, who, seen))).toEqual([403, 'FORBIDDEN']);
      expect(code(await empty(world, 'stranger', seen))).toEqual([404, 'WORKSPACE_NOT_FOUND']);
      expect(code(await empty(world, 'lena', looseSeen, '/trash'))).toEqual([403, 'FORBIDDEN']);
      const elsewhere = await aWorld(db);
      for (const id of [world.project.id, 'not-an-id'])
        expect(code(await empty(elsewhere, 'oz', seen, `/projects/${id}/trash`))).toEqual([
          404,
          'PROJECT_NOT_FOUND',
        ]);
      for (const query of ['', '?through=hepsi'])
        expect(code(await world.call('oz', 'DELETE', `${trashPath(world)}${query}`))).toEqual([
          400,
          'VALIDATION_FAILED',
        ]);
      const project = `/projects/${world.project.id}`;
      expect((await world.call('oz', 'PATCH', project, { archived: true })).status).toBe(200);
      expect(code(await empty(world, 'oz', seen))).toEqual([409, 'PROJECT_ARCHIVED']);
      expect((await trashOf(world)).items).toBe(1);
      expect(await empty(world, 'ada', looseSeen, '/trash')).toMatchObject({ body: { items: 1 } });
      expect(await trail(world)).toMatchObject([
        { target_type: 'workspace', target_id: world.workspaceId },
      ]);
    });
  });
});
