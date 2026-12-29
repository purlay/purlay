/**
 * Items made together beside another writer (`make-items.ts`, `lock-order.ts`): two makes that name the same people the other way
 * round, a make while its parent, a label or an option it gives is deleted, and two makes into a status with one place left. One
 * waits for the other and then finds what it left; the database ends neither. On a cloned database, because commit order is the
 * behaviour under test and one rolled-back transaction has none (D-46).
 *
 * @needs-modules projects
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  cloneIntegrationDatabase,
  sql,
  type ClonedDatabase,
  type Transaction,
} from '@purlay/db';
import type { WorkspaceContext } from '../../../platform/tenancy';
import { inTurn, racingWriter, type RacingWriter } from '../../../testing/in-turn';
import {
  aMakeWorld,
  makeClock,
  makeIn,
  makePermissions,
  realInbox,
  toMake,
  type MakeWorld,
} from '../../../testing/make-world';
import { person, statusId } from '../../../testing/trash-world';
import { deleteOption } from '../fields';
import { deleteLabel } from '../labels';
import type { ItemToMake } from '../make-items';
import { deleteWorkItem } from '../trash';

let cloned: ClonedDatabase;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

const making = (world: MakeWorld, items: readonly ItemToMake[]): RacingWriter =>
  racingWriter(cloned, world, async (transaction, context) => {
    await makeIn(transaction, context, items);
    return 'made';
  });

const rowsOf = async (world: MakeWorld): Promise<number> => {
  const { rows } = await sql<{ count: number }>`select count(*)::int as count from work_items
    where workspace_id = ${world.workspaceId} and deleted_at is null`.execute(cloned.db);
  return rows[0]?.count ?? -1;
};

describe('integration: items made together beside another writer', () => {
  test('two makes that name the same two people the other way round are both made, their numbers apart', async () => {
    const world = await aMakeWorld(cloned.db);
    const [bob, mel] = [person(world, 'bob').userId, person(world, 'mel').userId];
    const given = (people: readonly string[]): readonly ItemToMake[] =>
      people.map((assigneeId) => toMake(world, 'İş', { assigneeId }));
    expect(
      await inTurn(cloned, making(world, given([bob, mel])), making(world, given([mel, bob]))),
    ).toEqual({ queued: true, first: 'made', second: 'made' });
    const { rows } = await sql<{ number: number; rank: string }>`select number, rank from work_items
      where workspace_id = ${world.workspaceId} order by number`.execute(cloned.db);
    expect(new Set(rows.map(({ number }) => number)).size).toBe(4);
    expect(rows.map(({ rank }) => rank)).toEqual(rows.map(({ rank }) => rank).toSorted());
  });

  test('two makes into a status with one place left: one is made, and the other refused', async () => {
    const world = await aMakeWorld(cloned.db);
    await sql`update project_statuses set wip_limit = 3, wip_mode = 'hard'
              where project_id = ${world.project.id}`.execute(cloned.db);
    const two = (): RacingWriter => making(world, [toMake(world, 'Bir'), toMake(world, 'İki')]);
    expect(await inTurn(cloned, two(), two())).toEqual({
      queued: true,
      first: 'made',
      second: 'WIP_LIMIT_REACHED',
    });
    expect(await rowsOf(world)).toBe(2);
  });

  interface Prepared {
    readonly given: Partial<ItemToMake['input']>;
    readonly remove: RacingWriter;
  }

  /** What a make names, how it is deleted, and what the make is told when it comes second. */
  const NAMED: readonly (readonly [
    what: string,
    refused: string,
    prepare: (world: MakeWorld) => Promise<Prepared>,
  ])[] = [
    [
      'the item it goes under',
      'VALIDATION_FAILED',
      async (world): Promise<Prepared> => {
        const parent = toMake(world, 'Üst');
        expect(await making(world, [parent])()).toBe('made');
        return {
          given: { parentId: parent.id },
          remove: racingWriter(cloned, world, async (transaction, context) => {
            await deleteWorkItem(
              transaction,
              makeClock,
              context,
              makePermissions,
              parent.id,
              realInbox,
            );
            return 'deleted';
          }),
        };
      },
    ],
    [
      'a label it wears',
      'VALIDATION_FAILED',
      (world): Promise<Prepared> =>
        Promise.resolve({
          given: { labelIds: [world.labels[0]] },
          remove: racingWriter(cloned, world, async (transaction, context) => {
            await deleteLabel(
              transaction,
              makeClock,
              context,
              makePermissions,
              world.project.id,
              world.labels[0],
            );
            return 'deleted';
          }),
        }),
    ],
    [
      'an option it is given',
      'VALIDATION_FAILED',
      (world): Promise<Prepared> =>
        Promise.resolve({
          given: { fieldValues: { [world.fields.choice]: [world.options[0]] } },
          remove: racingWriter(cloned, world, async (transaction, context) => {
            await deleteOption(
              transaction,
              makeClock,
              context,
              makePermissions,
              world.project.id,
              world.fields.choice,
              world.options[0],
            );
            return 'deleted';
          }),
        }),
    ],
  ];

  for (const [what, refused, prepare] of NAMED)
    test(`a make beside the delete of ${what}: made first it goes with it, second it is refused`, async () => {
      const before = await aMakeWorld(cloned.db);
      const first = await prepare(before);
      const named = [toMake(before, 'Bir', first.given), toMake(before, 'İki', first.given)];
      expect(await inTurn(cloned, making(before, named), first.remove)).toEqual({
        queued: true,
        first: 'made',
        second: 'deleted',
      });
      const after = await aMakeWorld(cloned.db);
      const second = await prepare(after);
      const held = await rowsOf(after);
      const late = [toMake(after, 'Bir'), toMake(after, 'İki', second.given)];
      expect(await inTurn(cloned, second.remove, making(after, late))).toEqual({
        queued: true,
        first: 'deleted',
        second: refused,
      });
      // None of the two is made: what was there is there, but for a parent that was deleted.
      expect(await rowsOf(after)).toBe(held === 0 ? 0 : held - 1);
    });

  const deleting = (
    transaction: Transaction,
    context: WorkspaceContext,
    id: string,
  ): ReturnType<typeof deleteWorkItem> =>
    deleteWorkItem(transaction, makeClock, context, makePermissions, id, realInbox);

  for (const count of [1, 2])
    test(`a make of ${String(count)} whose words name an item being deleted: neither ends the other, whichever came first`, async () => {
      const world = await aMakeWorld(cloned.db);
      const [one, two] = [toMake(world, 'Anılan'), toMake(world, 'Öteki anılan')];
      expect(await making(world, [one, two])()).toBe('made');
      const naming = (target: ItemToMake): readonly ItemToMake[] =>
        Array.from({ length: count }, () =>
          toMake(world, 'Anan', {
            body: `[X](purlay:item/${target.id})`,
            bodyFormat: 'markdown',
          }),
        );
      // The delete holds the project, as its first step does, and has yet to ask for the item when the make begins.
      const halfway: RacingWriter = async (hold) =>
        await racingWriter(cloned, world, async (transaction, context) => {
          await transaction
            .selectFrom('projects')
            .select('id')
            .where('id', '=', world.project.id)
            .forNoKeyUpdate()
            .execute();
          await hold?.();
          await deleting(transaction, context, one.id);
          return 'deleted';
        })();
      expect(await inTurn(cloned, halfway, making(world, naming(one)))).toEqual({
        queued: true,
        first: 'deleted',
        second: 'VALIDATION_FAILED',
      });
      const wholly = racingWriter(cloned, world, async (transaction, context) => {
        await deleting(transaction, context, two.id);
        return 'deleted';
      });
      expect(await inTurn(cloned, making(world, naming(two)), wholly)).toEqual({
        queued: true,
        first: 'made',
        second: 'deleted',
      });
    });

  test('the hard limits of two statuses are held by id, so a writer that takes them so too waits in no circle', async () => {
    const world = await aMakeWorld(cloned.db);
    const [open, done] = [statusId(world.project, 'open'), statusId(world.project, 'done')];
    const [low, high] = open < done ? [open, done] : [done, open];
    // Limited last, the lower lies behind the higher in the table: a statement that names no order may take the higher first.
    for (const id of [high, low])
      await sql`update project_statuses set wip_limit = 50, wip_mode = 'hard' where id = ${id}`.execute(
        cloned.db,
      );
    // As it reads a table of a page once its statistics are taken, which autovacuum does: whole, not by its key.
    await sql`analyze project_statuses`.execute(cloned.db);
    const byId = racingWriter(cloned, world, async (transaction) => {
      for (const id of [low, high])
        await sql`select id from project_statuses where id = ${id} for no key update`.execute(
          transaction,
        );
      return 'counted';
    });
    const halfway: RacingWriter = async (hold) =>
      await racingWriter(cloned, world, async (transaction) => {
        await sql`select id from project_statuses where id = ${low} for no key update`.execute(
          transaction,
        );
        await hold?.();
        await sql`select id from project_statuses where id = ${high} for no key update`.execute(
          transaction,
        );
        return 'counted';
      })();
    const items = [high, low].map((id) => toMake(world, 'Kart', { statusId: id }));
    expect(await inTurn(cloned, halfway, making(world, items))).toEqual({
      queued: true,
      first: 'counted',
      second: 'made',
    });
    const more = [high, low].map((id) => toMake(world, 'Kart', { statusId: id }));
    expect(await inTurn(cloned, making(world, more), byId)).toEqual({
      queued: true,
      first: 'made',
      second: 'counted',
    });
  });
});
