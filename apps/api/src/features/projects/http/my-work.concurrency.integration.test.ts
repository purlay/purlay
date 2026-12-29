/**
 * My work placements written at the same moment (D-386): one person's writes take turns on their own My work lock, so they
 * never draw one key; and a placement and the item's reassignment take turns on the item, so a placement never outlives the
 * item being given away, whichever commits first. On a cloned database, because commit order is the behaviour under test and
 * the harness's one rolled-back transaction has none (D-46).
 *
 * @needs-modules projects
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  type ClonedDatabase,
} from '@purlay/db';
import { messageId, type MyWorkSection } from '@purlay/types';
import { composition } from '../../../composition';
import { createApp } from '../../../ingress/http/app';
import { fixedClock } from '../../../platform/clock';
import { AppError } from '../../../platform/errors';
import type { WorkspaceContext } from '../../../platform/tenancy';
import { memberAtWork } from '../../../testing/at-work';
import { atomicallyOn } from '../../../platform/transactions';
import { NOW, testDependencies } from '../../../testing/doubles';
import { aSignedInUser, type SignedInUser } from '../../../testing/signed-in';
import { aUniqueSlug } from '../../../testing/users';
import { dropOthersPlacements, placeMyWorkItem } from '../my-work';
import type { ProjectsTx } from '../schema';

let cloned: ClonedDatabase;
let tick = 0;
const anId = (): string => messageId(new Date(NOW.getTime() + (tick += 1)));
const clock = fixedClock(NOW);
/** How long a write holds its transaction open before it commits, so the other has asked meanwhile. */
const HOLD_MS = 150;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

interface Place {
  readonly workspaceId: string;
  readonly ada: SignedInUser;
  readonly bora: SignedInUser;
}

const aPlace = async (name: string): Promise<Place> => {
  const ada = await aSignedInUser(cloned.db, clock, `${name}a`);
  const bora = await aSignedInUser(cloned.db, clock, `${name}b`);
  const workspace = await cloned.db
    .insertInto('workspaces')
    .values({ name: 'Eşzamanlı', slug: aUniqueSlug(name) })
    .returning('id')
    .executeTakeFirstOrThrow();
  await cloned.db
    .insertInto('workspace_members')
    .values([
      { workspace_id: workspace.id, user_id: ada.userId, role: 'owner' },
      { workspace_id: workspace.id, user_id: bora.userId, role: 'member' },
    ])
    .execute();
  return { workspaceId: workspace.id, ada, bora };
};

/** An item in no project, given to `assigneeId`. */
const anItem = async (place: Place, assigneeId: string): Promise<string> =>
  (
    await cloned.db
      .insertInto('work_items')
      .values({
        id: anId(),
        workspace_id: place.workspaceId,
        title: 'Aynı anda',
        assignee_id: assigneeId,
      })
      .returning('id')
      .executeTakeFirstOrThrow()
  ).id;

/** A write in a transaction of its own, held before it commits; answers `done`, or the code it was refused with. */
const held = async (
  place: Place,
  userId: string,
  write: (transaction: ProjectsTx, context: WorkspaceContext) => Promise<unknown>,
  done: string,
): Promise<string> =>
  await atomicallyOn(cloned.db)(async (transaction) => {
    const context = await memberAtWork(transaction, userId, place.workspaceId);
    await write(transaction, context);
    await new Promise((resolve) => setTimeout(resolve, HOLD_MS));
    return done;
  }).catch((error: unknown) => (error instanceof AppError ? error.body.code : String(error)));

const placing =
  (itemId: string, section: MyWorkSection) =>
  async (transaction: ProjectsTx, context: WorkspaceContext): Promise<unknown> =>
    await placeMyWorkItem(transaction, clock, context, itemId, { section });

/** What `PATCH work-items/:itemId` does to the item when it gives it away, in its order: the item, then its placements. */
const givingAway =
  (itemId: string, to: string) =>
  async (transaction: ProjectsTx): Promise<unknown> => {
    await transaction
      .selectFrom('work_items')
      .select('id')
      .where('id', '=', itemId)
      .forNoKeyUpdate()
      .execute();
    await transaction
      .updateTable('work_items')
      .set({ assignee_id: to })
      .where('id', '=', itemId)
      .execute();
    await dropOthersPlacements(transaction, [itemId]);
    return null;
  };

const placementsOf = async (
  itemIds: readonly string[],
): Promise<readonly { user_id: string; work_item_id: string; rank: string }[]> =>
  await cloned.db
    .selectFrom('my_work_placements')
    .select(['user_id', 'work_item_id', 'rank'])
    .where('work_item_id', 'in', itemIds)
    .execute();

const patch = async (
  place: Place,
  who: SignedInUser,
  itemId: string,
  body: unknown,
): Promise<number> => {
  const app = createApp(testDependencies({ database: cloned.db, clock, composition }));
  const response = await app.handle(
    new Request(`https://purlay.test/api/workspaces/${place.workspaceId}/work-items/${itemId}`, {
      method: 'PATCH',
      headers: { cookie: who.cookie, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );
  return response.status;
};

describe('integration: My work placements written together (D-386)', () => {
  test('one person’s placements at once take turns: each item once, every key its own', async () => {
    const place = await aPlace('mwkeys');
    const items = await Promise.all(
      Array.from({ length: 8 }, async () => await anItem(place, place.ada.userId)),
    );
    const answers = await Promise.all(
      items.map(
        async (itemId) => await held(place, place.ada.userId, placing(itemId, 'today'), 'placed'),
      ),
    );
    expect(answers).toEqual(items.map(() => 'placed'));
    const rows = await placementsOf(items);
    expect(rows).toHaveLength(items.length);
    expect(new Set(rows.map((row) => row.rank)).size).toBe(items.length);
  });

  test('one item placed twice at once is one placement, in the section of the one that committed last', async () => {
    const place = await aPlace('mwtwice');
    const itemId = await anItem(place, place.ada.userId);
    const answers = await Promise.all([
      held(place, place.ada.userId, placing(itemId, 'today'), 'today'),
      held(place, place.ada.userId, placing(itemId, 'later'), 'later'),
    ]);
    expect(answers.sort()).toEqual(['later', 'today']);
    const rows = await cloned.db
      .selectFrom('my_work_placements')
      .select('section')
      .where('work_item_id', '=', itemId)
      .execute();
    expect(rows).toHaveLength(1);
  });

  test('a placement held while the item is given away: the reassignment waits, then takes it', async () => {
    const place = await aPlace('mwfirst');
    const itemId = await anItem(place, place.ada.userId);
    const placed = held(place, place.ada.userId, placing(itemId, 'today'), 'placed');
    await new Promise((resolve) => setTimeout(resolve, HOLD_MS / 3));
    const [answer, status] = await Promise.all([
      placed,
      patch(place, place.ada, itemId, { assigneeId: place.bora.userId }),
    ]);
    expect([answer, status]).toEqual(['placed', 200]);
    expect(await placementsOf([itemId])).toEqual([]);
  });

  test('a reassignment held while the item is placed: the placement waits, then finds the item is not the caller’s', async () => {
    const place = await aPlace('mwsecond');
    const itemId = await anItem(place, place.ada.userId);
    const given = held(place, place.ada.userId, givingAway(itemId, place.bora.userId), 'given');
    await new Promise((resolve) => setTimeout(resolve, HOLD_MS / 3));
    const placed = held(place, place.ada.userId, placing(itemId, 'today'), 'placed');
    expect(await Promise.all([given, placed])).toEqual(['given', 'WORK_ITEM_NOT_FOUND']);
    expect(await placementsOf([itemId])).toEqual([]);
  });
});
