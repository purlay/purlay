/**
 * Several items made in one request while something else happens (D-535): the same request twice at once, two lists at once, a refusal
 * after rows were written, and the project archived or the stage deleted before the make holds them. On a cloned database, because
 * commit order and a transaction's own rollback are the behaviour under test and the harness's one rolled-back transaction has
 * neither (D-46).
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  sql,
  type ClonedDatabase,
  type Transaction,
} from '@purlay/db';
import type { CreateWorkItemsRequest } from '@purlay/types';
import { AppError } from '../../../platform/errors';
import { withoutRequest } from '../../../platform/logging';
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
import { makeWorkItems } from '../item-batch';

let cloned: ClonedDatabase;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

const linesOf = (
  world: MakeWorld,
  parentId: string,
  titles: readonly string[],
): CreateWorkItemsRequest => ({
  items: titles.map((title) => ({ id: anId(), title, projectId: world.project.id, parentId })),
});

/** A transaction of its own, with no request about it: the world's own, made just before, would be taken for its session. */
const inOneTransaction = async <Answer>(
  write: (transaction: Transaction) => Promise<Answer>,
): Promise<Answer> => await withoutRequest(async () => await atomicallyOn(cloned.db)(write));

/** Makes them in a transaction of its own, `before` its commit; answers whether it made them, or its refusal's code. */
const make = async (
  world: MakeWorld,
  request: CreateWorkItemsRequest,
  before: () => Promise<void> = () => Promise.resolve(),
): Promise<string> =>
  await inOneTransaction(async (transaction) => {
    const context = await memberAtWork(transaction, person(world, 'bob').userId, world.workspaceId);
    const { made } = await makeWorkItems(
      transaction,
      makeClock,
      context,
      makePermissions,
      request,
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
      .orderBy('id')
      .execute()
  ).map(({ title }) => title);

describe('integration: several items made while something else happens (D-535)', () => {
  test('one request sent twice at once makes them once; two lists at once are both made, each together', async () => {
    const world = await aMakeWorld(cloned.db);
    const { id: parentId } = await anItem(world, 'Üst');
    const request = linesOf(world, parentId, ['Bir', 'İki']);
    let later: Promise<string> | undefined;
    const earlier = await make(world, request, async () => {
      later = make(world, request);
      await somebodyWaits(cloned.db);
    });
    expect([earlier, await later]).toEqual(['made', 'found']);
    expect(await titlesUnder(parentId)).toEqual(['Bir', 'İki']);
    const other = await anItem(world, 'Öteki üst');
    expect(
      await Promise.all([
        make(world, linesOf(world, other.id, ['A1', 'A2', 'A3'])),
        make(world, linesOf(world, other.id, ['B1', 'B2', 'B3'])),
      ]),
    ).toEqual(['made', 'made']);
    const order = await titlesUnder(other.id);
    expect(order.map((title) => title.slice(0, 1)).join('')).toMatch(/^(?:AAABBB|BBBAAA)$/);
  }, 60_000);

  test('refused after some rows were written, none of them stays', async () => {
    const world = await aMakeWorld(cloned.db);
    const { id: parentId } = await anItem(world, 'Üst');
    const hand = await anItem(world, 'Elle', {}, 'bob');
    const { items } = linesOf(world, parentId, ['Bir', 'İki', 'Üç']);
    const [first, second, third] = items;
    if (first === undefined || second === undefined || third === undefined)
      throw new Error('three lines');
    expect(await make(world, { items: [first, second, { ...third, id: hand.id }] })).toBe(
      'WORK_ITEM_ID_REUSED',
    );
    expect(await titlesUnder(parentId)).toEqual([]);
    // The ids it was refused with are free still.
    expect(await make(world, { items: [first, second] })).toBe('made');
  }, 60_000);

  test('the project archived, or the stage deleted, while the make waits for the workspace: refused, and nothing made', async () => {
    const world = await aMakeWorld(cloned.db);
    const { id: parentId } = await anItem(world, 'Üst');
    const { id: goingId } = await anItem(world, 'Giden');
    const beside = async (
      request: CreateWorkItemsRequest,
      statement: ReturnType<typeof sql>,
    ): Promise<string> => {
      let making: Promise<string> | undefined;
      await inOneTransaction(async (transaction) => {
        await memberAtWork(transaction, person(world, 'mel').userId, world.workspaceId);
        await transaction
          .selectFrom('workspaces')
          .select('id')
          .where('id', '=', world.workspaceId)
          .forNoKeyUpdate()
          .execute();
        making = make(world, request);
        await somebodyWaits(cloned.db);
        await statement.execute(transaction);
      });
      return (await making) ?? 'never asked';
    };
    expect(
      await beside(
        linesOf(world, goingId, ['Bir', 'İki']),
        sql`update work_items set deleted_at = now(), deletion_id = uuidv7() where id = ${goingId}`,
      ),
    ).toBe('VALIDATION_FAILED');
    expect(
      await beside(
        linesOf(world, parentId, ['Bir', 'İki']),
        sql`update projects set archived_at = now() where id = ${world.project.id}`,
      ),
    ).toBe('PROJECT_ARCHIVED');
    expect([...(await titlesUnder(goingId)), ...(await titlesUnder(parentId))]).toEqual([]);
  }, 60_000);
});
