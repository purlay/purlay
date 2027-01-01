/**
 * An estimate for several work items at once (D-511, #2939): each judged and guarded as its own change, the same request again
 * does nothing twice, and its Undo sends the values from before.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, withRollback } from '@purlay/db';
import { ESTIMATE_MAX_MINUTES, WORK_ITEMS_PER_REQUEST_MAX, type WorkItem } from '@purlay/types';
import {
  changeMany,
  itemNow,
  itemRows,
  outcomes,
  standing,
  type ItemChange,
} from '../../../testing/many-world';
import { aWorld, anItem, code, type World } from '../../../testing/trash-world';

afterAll(async () => {
  await closeIntegrationDatabase();
});

/** An item with an estimate, which a new one is not given. */
const estimated = async (
  world: World,
  title: string,
  estimateMinutes: number,
): Promise<WorkItem> => {
  const { id } = await anItem(world, title);
  await world.call('bob', 'PATCH', `/work-items/${id}`, { estimateMinutes });
  return await itemNow(world, id);
};

const setEach = (ids: readonly string[], estimateMinutes: number | null): ItemChange[] =>
  ids.map((itemId) => ({ itemId, set: { estimateMinutes } }));

describe('integration: an estimate given to several items', () => {
  test('each takes it, one that has it is unchanged, none clears it, and the same request again writes nothing', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const items = [
        await anItem(world, 'Bir'),
        await estimated(world, 'İki', 60),
        await estimated(world, 'Üç', 90),
      ];
      const ids = items.map(({ id }) => id);
      const first = await changeMany(world, 'bob', setEach(ids, 90));
      expect(outcomes(first)).toEqual(['changed', 'changed', 'unchanged']);
      for (const id of ids) expect((await itemNow(world, id)).estimateMinutes).toBe(90);
      const after = await standing(db, world.workspaceId);
      expect(outcomes(await changeMany(world, 'bob', setEach(ids, 90)))).toEqual([
        'unchanged',
        'unchanged',
        'unchanged',
      ]);
      expect(await standing(db, world.workspaceId)).toEqual(after);
      expect(outcomes(await changeMany(world, 'bob', setEach(ids, null)))).toEqual([
        'changed',
        'changed',
        'changed',
      ]);
      for (const id of ids) expect((await itemNow(world, id)).estimateMinutes).toBeNull();
    });
  });

  test('one changed by somebody else is refused alone, and the Undo leaves it and puts back the others', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const items = [
        await estimated(world, 'Bir', 30),
        await anItem(world, 'İki'),
        await anItem(world, 'Üç'),
      ];
      const [, second, third] = items;
      await world.call('ada', 'PATCH', `/work-items/${third?.id ?? ''}`, { estimateMinutes: 5 });
      const results = await changeMany(
        world,
        'bob',
        items.map(({ id, updatedAt }) => ({
          itemId: id,
          expectedUpdatedAt: updatedAt,
          set: { estimateMinutes: 120 },
        })),
      );
      expect(outcomes(results)).toEqual(['changed', 'changed', 'WORK_ITEM_CHANGED']);
      await world.call('ada', 'PATCH', `/work-items/${second?.id ?? ''}`, { estimateMinutes: 45 });
      const undo = items.slice(0, 2).map(({ id, estimateMinutes }, at): ItemChange => {
        const result = results[at];
        if (result === undefined || result.outcome === 'refused') throw new Error('not changed');
        return { itemId: id, expectedUpdatedAt: result.updatedAt, set: { estimateMinutes } };
      });
      expect(outcomes(await changeMany(world, 'bob', undo))).toEqual([
        'changed',
        'WORK_ITEM_CHANGED',
      ]);
      expect((await itemNow(world, items[0]?.id ?? '')).estimateMinutes).toBe(30);
      expect((await itemNow(world, second?.id ?? '')).estimateMinutes).toBe(45);
      expect((await itemNow(world, third?.id ?? '')).estimateMinutes).toBe(5);
    });
  });

  test('five hundred take it in one request, and give it back in one', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const ids = await itemRows(world, WORK_ITEMS_PER_REQUEST_MAX);
      for (const estimateMinutes of [240, null]) {
        const results = await changeMany(world, 'bob', setEach(ids, estimateMinutes));
        expect(new Set(outcomes(results))).toEqual(new Set(['changed']));
      }
      expect((await itemNow(world, ids.at(-1) ?? '')).estimateMinutes).toBeNull();
    });
  });

  test('a value the item’s own change does not take refuses the whole request, and a guest is refused', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { id: itemId } = await estimated(world, 'Tek', 15);
      for (const estimateMinutes of [-1, 1.5, ESTIMATE_MAX_MINUTES + 1, '60'])
        expect(
          code(
            await world.call('bob', 'POST', '/work-items/changes', {
              changes: [{ itemId, set: { estimateMinutes } }],
            }),
          ),
        ).toEqual([400, 'VALIDATION_FAILED']);
      expect(
        code(
          await world.call('gul', 'POST', '/work-items/changes', {
            changes: setEach([itemId], 60),
          }),
        ),
      ).toEqual([403, 'FORBIDDEN']);
      expect((await itemNow(world, itemId)).estimateMinutes).toBe(15);
      expect(
        outcomes(await changeMany(world, 'bob', setEach([itemId], ESTIMATE_MAX_MINUTES))),
      ).toEqual(['changed']);
    });
  });
});
