/** An item looked for in the trash by its own id, for whoever opens it by its address (D-508). */
import { afterAll, describe, expect, test } from 'bun:test';
import { Value } from '@sinclair/typebox/value';
import { TrashedItem } from '@purlay/types';
import { closeIntegrationDatabase, withRollback } from '@purlay/db';
import {
  aBranch,
  aWorld,
  code,
  deleted,
  restored,
  type Answer,
} from '../../../testing/trash-world';

afterAll(async () => {
  await closeIntegrationDatabase();
});

describe('integration: an item looked for in the trash', () => {
  test('answers the deletion that holds it, a sub-item’s too, with what the caller may do; one in use, gone or elsewhere is not found', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { stage: top, sub: under } = await aBranch(world);
      const find = async (who: string, id: string): Promise<Answer> =>
        await world.call(who, 'GET', `/work-items/${id}/trash`);
      const missing = [404, 'WORK_ITEM_NOT_FOUND'];
      expect(code(await find('bob', under.id))).toEqual(missing);
      const deletionId = await deleted(world, top);
      const found = await find('bob', under.id);
      expect(Value.Check(TrashedItem, found.body)).toBe(true);
      expect(found.body).toMatchObject({
        projectId: world.project.id,
        entry: { deletionId, itemId: top.id, mayRestore: false, mayPurge: false },
      });
      expect((await find('lena', top.id)).body).toMatchObject({
        entry: { mayRestore: true, mayPurge: true },
      });
      expect(code(await find('gul', top.id))).toEqual([403, 'FORBIDDEN']);
      expect(code(await find('bob', 'not-an-id'))).toEqual(missing);
      expect(
        code(await (await aWorld(db)).call('oz', 'GET', `/work-items/${top.id}/trash`)),
      ).toEqual(missing);
      await restored(world, deletionId);
      expect(code(await find('oz', top.id))).toEqual(missing);
    });
  });
});
