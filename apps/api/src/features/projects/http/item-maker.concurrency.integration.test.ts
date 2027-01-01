/**
 * Items made for somebody who is not there, beside that person's departure (`item-maker.ts`, `lock-order.ts`): whichever comes first,
 * the other waits and the database ends neither. Made first, the items are theirs; made second, nobody's. On a cloned database,
 * because commit order is the behaviour under test and one rolled-back transaction has none (D-46).
 *
 * @needs-modules projects
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  cloneIntegrationDatabase,
  type ClonedDatabase,
  type Transaction,
} from '@purlay/db';
import { holdWorkspace } from '../../../modules/auth/person-locks';
import { eraseAccount } from '../../../modules/users/erasure';
import { noWorkspaceChannels } from '../../../modules/workspaces/channels-port';
import { removeMember } from '../../../modules/workspaces/members';
import { hookList } from '../../../platform/hooks';
import { inTurn, racingWriter, type RacingWriter } from '../../../testing/in-turn';
import {
  aMakeWorld,
  makeClock,
  aDefinition,
  anId,
  makeForAbsent,
  makeOfDefinition,
  toMake,
  type MakeWorld,
} from '../../../testing/make-world';
import { person } from '../../../testing/trash-world';
import type { ItemToMake } from '../make-items';
import { PASSWORDS_ONLY } from '../../../testing/passwords-only';

let cloned: ClonedDatabase;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

/** A worker's own transaction, through the workspace's gate as every write there goes (`lock-order.ts`). */
const makingFor =
  (world: MakeWorld, ownerId: string, item: ItemToMake): RacingWriter =>
  async (hold) =>
    await cloned.db
      .transaction()
      .execute(async (transaction) => {
        await holdWorkspace(transaction, world.workspaceId);
        await makeForAbsent(transaction, world, ownerId, [item]);
        await hold?.();
        return 'made';
      })
      .catch(String);

/** What any departure ends in, by itself: without the workspace's row, which every real one holds first. */
const endMembership = async (
  transaction: Transaction,
  world: MakeWorld,
  userId: string,
): Promise<void> => {
  await transaction
    .deleteFrom('workspace_members')
    .where('workspace_id', '=', world.workspaceId)
    .where('user_id', '=', userId)
    .execute();
};

const DEPARTURES: readonly (readonly [string, (world: MakeWorld) => RacingWriter])[] = [
  [
    'removal',
    (world): RacingWriter =>
      racingWriter(cloned, world, async (transaction, context) => {
        await removeMember(
          transaction,
          makeClock,
          context,
          person(world, 'bob').userId,
          noWorkspaceChannels,
          () => Promise.resolve(),
          PASSWORDS_ONLY,
        );
        return 'gone';
      }),
  ],
  [
    'erasure',
    (world): RacingWriter =>
      async (hold) =>
        await cloned.db
          .transaction()
          .execute(async (transaction) => {
            const bob = person(world, 'bob');
            await eraseAccount(
              transaction,
              makeClock,
              bob,
              bob.username,
              hookList(),
              PASSWORDS_ONLY,
            );
            await hold?.();
            return 'gone';
          })
          .catch(String),
  ],
  [
    // It is the person who is held, not only the workspace the departures above take first.
    'membership’s end',
    (world): RacingWriter =>
      async (hold) =>
        await cloned.db
          .transaction()
          .execute(async (transaction) => {
            await endMembership(transaction, world, person(world, 'bob').userId);
            await hold?.();
            return 'gone';
          })
          .catch(String),
  ],
];

const ownerOfRow = async (id: string): Promise<string | null> =>
  (
    await cloned.db
      .selectFrom('work_items')
      .select('created_by')
      .where('id', '=', id)
      .executeTakeFirstOrThrow()
  ).created_by;

describe('integration: items made for somebody beside their departure', () => {
  for (const [what, leaving] of DEPARTURES) {
    test(`made before the ${what}, they are theirs`, async () => {
      const world = await aMakeWorld(cloned.db);
      const { userId: bob } = person(world, 'bob');
      const item = toMake(world, 'Haftalık rapor');
      expect(await inTurn(cloned, makingFor(world, bob, item), leaving(world))).toEqual({
        queued: true,
        first: 'made',
        second: 'gone',
      });
      expect(await ownerOfRow(item.id)).toBe(bob);
    });

    test(`made after the ${what}, they are nobody’s`, async () => {
      const world = await aMakeWorld(cloned.db);
      const item = toMake(world, 'Haftalık rapor');
      expect(
        await inTurn(cloned, leaving(world), makingFor(world, person(world, 'bob').userId, item)),
      ).toEqual({ queued: true, first: 'gone', second: 'made' });
      expect(await ownerOfRow(item.id)).toBeNull();
      const followers = await cloned.db
        .selectFrom('work_item_followers')
        .select('user_id')
        .where('item_id', '=', item.id)
        .execute();
      expect(followers).toEqual([]);
    });
  }

  test('a definition’s make waits for who leaves before it holds the project, so it never keeps them waiting in turn', async () => {
    const world = await aMakeWorld(cloned.db);
    const { userId: bob } = person(world, 'bob');
    const id = anId();
    const leavesAndChangesTheProject: RacingWriter = async (hold) =>
      await cloned.db
        .transaction()
        .execute(async (transaction) => {
          await endMembership(transaction, world, bob);
          await hold?.();
          await transaction
            .selectFrom('projects')
            .select('id')
            .where('id', '=', world.project.id)
            .forNoKeyUpdate()
            .execute();
          return 'gone';
        })
        .catch(String);
    const makes: RacingWriter = async () =>
      await cloned.db
        .transaction()
        .execute(async (transaction) => {
          await holdWorkspace(transaction, world.workspaceId);
          const made = { id, day: '2031-03-31' };
          await makeOfDefinition(transaction, world, bob, aDefinition(world), made);
          return 'made';
        })
        .catch(String);
    expect(await inTurn(cloned, leavesAndChangesTheProject, makes)).toEqual({
      queued: true,
      first: 'gone',
      second: 'made',
    });
    expect(await ownerOfRow(id)).toBeNull();
  });
});
