/**
 * How much a trash holds, and what counts what (D-508): a project's trash and that of the items in no project hold `TRASH_ITEMS_MAX`
 * items each, a delete past it is refused with everything left as it was, and nothing in it goes early to make room; and a restore
 * into a workspace at the operator's limit is refused, which an item in the trash does not count towards.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, withRollback } from '@purlay/db';
import { TRASH_ITEMS_MAX, type WorkItem } from '@purlay/types';
import {
  aBranch,
  aWorld,
  anItem,
  code,
  deleted,
  fillTheTrash,
  restore,
  restored,
  type Answer,
  type World,
} from '../../../testing/trash-world';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const remove = async (world: World, item: WorkItem, who = 'oz'): Promise<Answer> =>
  await world.call(who, 'DELETE', `/work-items/${item.id}`);

const inTheTrash = async (world: World): Promise<number> =>
  (
    await world.db
      .selectFrom('work_items')
      .select('id')
      .where('workspace_id', '=', world.workspaceId)
      .where('deletion_id', 'is not', null)
      .execute()
  ).length;

describe('integration: the ceiling of a trash', () => {
  test('a branch that does not fit whole is refused in words and stays, one that fits goes, and one deleted for good makes room', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { task, sub } = await aBranch(world);
      const last = await anItem(world, 'Sığan');
      await fillTheTrash(world, TRASH_ITEMS_MAX - 2, world.project.id);
      const first = await deleted(world, last);

      const refused = await remove(world, task);
      expect(code(refused)).toEqual([409, 'TRASH_LIMIT']);
      expect(JSON.stringify(refused.body)).toContain('delete something in it for good first');
      expect((await world.call('bob', 'GET', `/work-items/${sub.id}`)).status).toBe(200);
      expect(await inTheTrash(world)).toBe(TRASH_ITEMS_MAX - 1);

      // Neither the neighbour's trash nor that of the items in no project is this one.
      await deleted(world, await anItem(world, 'Projesiz', { projectId: undefined }));

      expect((await world.call('oz', 'DELETE', `/trash/${first}`)).status).toBe(204);
      await deleted(world, task);
      expect(code(await remove(world, await anItem(world, 'Bir fazla')))).toEqual([
        409,
        'TRASH_LIMIT',
      ]);
    });
  });

  test('the items in no project have the same ceiling, of their own', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      await fillTheTrash(world, TRASH_ITEMS_MAX, null);
      const loose = await anItem(world, 'Projesiz', { projectId: undefined });
      expect(code(await remove(world, loose))).toEqual([409, 'TRASH_LIMIT']);
      await deleted(world, await anItem(world, 'Projedeki'));
    });
  });

  test('a member who may not delete the item is told that, and not that the trash is full', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const item = await anItem(world, 'Bob’un');
      await fillTheTrash(world, TRASH_ITEMS_MAX, world.project.id);
      expect(code(await remove(world, item, 'mel'))).toEqual([403, 'FORBIDDEN']);
    });
  });
});

describe('integration: the operator’s limit of items and the trash', () => {
  test('one deleted makes room for one made, and the restore past the limit is refused until there is room', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      await db
        .insertInto('workspace_quotas')
        .values({
          workspace_id: world.workspaceId,
          kind: 'projects:items',
          limit_value: '2',
          reason: 'a test',
          changed_at: new Date(),
        })
        .execute();
      const [away] = [await anItem(world, 'Giden'), await anItem(world, 'Kalan')];
      const more = { title: 'Bir fazla', projectId: world.project.id };
      expect(code(await world.call('bob', 'POST', '/work-items', more))).toEqual([
        409,
        'WORK_ITEMS_LIMIT',
      ]);
      const deletionId = await deleted(world, away);
      const made = await world.call('bob', 'POST', '/work-items', more);
      expect(made.status).toBe(201);
      expect(code(await restore(world, deletionId))).toEqual([409, 'WORK_ITEMS_LIMIT']);
      await deleted(world, made.body as WorkItem);
      await restored(world, deletionId);
    });
  });
});
