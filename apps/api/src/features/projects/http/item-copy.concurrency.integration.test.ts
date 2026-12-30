/**
 * An item copied while something else happens to it (D-526): the same copy asked for twice at once, two copies of one item, and an
 * item moved as it is copied. On a cloned database, because commit order is the behaviour under test and the harness's one
 * rolled-back transaction has none (D-46).
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  sql,
  type ClonedDatabase,
} from '@purlay/db';
import { AppError } from '../../../platform/errors';
import { atomicallyOn } from '../../../platform/transactions';
import { memberAtWork, somebodyWaits } from '../../../testing/at-work';
import {
  aMakeWorld,
  anId,
  makeClock,
  makePermissions,
  realInbox,
  type MakeWorld,
} from '../../../testing/make-world';
import { anItem, person } from '../../../testing/trash-world';
import { copyWorkItem } from '../item-copy';

let cloned: ClonedDatabase;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

/** Copies in a transaction of its own, `before` its commit; answers whether it made the copy, or its refusal's code. */
const copy = async (
  world: MakeWorld,
  itemId: string,
  id: string,
  before: () => Promise<void> = () => Promise.resolve(),
): Promise<string> =>
  await atomicallyOn(cloned.db)(async (transaction) => {
    const context = await memberAtWork(transaction, person(world, 'bob').userId, world.workspaceId);
    const { made } = await copyWorkItem(
      transaction,
      makeClock,
      context,
      makePermissions,
      itemId,
      { id, subItems: true },
      realInbox,
    );
    await before();
    return made ? 'made' : 'found';
  }).catch((error: unknown) => (error instanceof AppError ? error.body.code : String(error)));

const titlesUnder = async (parentId: string): Promise<readonly string[]> =>
  (
    await cloned.db
      .selectFrom('work_items')
      .select('title')
      .where('parent_id', '=', parentId)
      .orderBy('rank')
      .execute()
  ).map(({ title }) => title);

/** Two items under one, the first with one under it. */
const siblings = async (): Promise<{
  readonly world: MakeWorld;
  readonly parentId: string;
  readonly itemId: string;
}> => {
  const world = await aMakeWorld(cloned.db);
  const parent = await anItem(world, 'Üst');
  const item = await anItem(world, 'Bir', { parentId: parent.id });
  await anItem(world, 'İki', { parentId: parent.id });
  await anItem(world, 'Altında', { parentId: item.id });
  return { world, parentId: parent.id, itemId: item.id };
};

describe('integration: an item copied while something else happens (D-526)', () => {
  test('one request sent twice at once makes one copy; two copies at once each find a place', async () => {
    const { world, parentId, itemId } = await siblings();
    const id = anId();
    let later: Promise<string> | undefined;
    const earlier = await copy(world, itemId, id, async () => {
      later = copy(world, itemId, id);
      await somebodyWaits(cloned.db);
    });
    expect([earlier, await later]).toEqual(['made', 'found']);
    expect(await titlesUnder(parentId)).toEqual(['Bir', 'Bir', 'İki']);
    expect(await titlesUnder(id)).toEqual(['Altında']);
    expect(await Promise.all([copy(world, itemId, anId()), copy(world, itemId, anId())])).toEqual([
      'made',
      'made',
    ]);
    expect(await titlesUnder(parentId)).toEqual(['Bir', 'Bir', 'Bir', 'Bir', 'İki']);
  }, 60_000);

  test('an item moved while its copy waits for the project is not copied to where it was', async () => {
    const { world, parentId, itemId } = await siblings();
    let copying: Promise<string> | undefined;
    await atomicallyOn(cloned.db)(async (transaction) => {
      await memberAtWork(transaction, person(world, 'mel').userId, world.workspaceId);
      await transaction
        .selectFrom('projects')
        .select('id')
        .where('id', '=', world.project.id)
        .forNoKeyUpdate()
        .execute();
      copying = copy(world, itemId, anId());
      await somebodyWaits(cloned.db);
      await sql`update work_items set parent_id = null, parent_depth = null, depth = 1 where id = ${itemId}`.execute(
        transaction,
      );
      await sql`update work_items set parent_depth = 1, depth = 2 where parent_id = ${itemId}`.execute(
        transaction,
      );
    });
    expect(await copying).toBe('WORK_ITEM_CHANGED');
    expect(await titlesUnder(parentId)).toEqual(['İki']);
  }, 60_000);
});
