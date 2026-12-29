/**
 * Items that repeat, written at the same moment (D-521): the second of two finds what the first committed and is refused by its code or
 * goes on, never by the database as a 500, and no item or day is made to repeat twice. On a cloned database, because commit order is
 * the behaviour under test and the harness's one rolled-back transaction has none (D-46).
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  type ClonedDatabase,
} from '@purlay/db';
import {
  ITEM_REPEATS_PER_PROJECT_MAX,
  ITEM_REPEATS_PER_WORKSPACE_MAX,
  type ItemRepeat,
  type ItemRepeatRule,
  type UpdateItemRepeatRequest,
} from '@purlay/types';
import { AppError } from '../../../platform/errors';
import { fixedClock } from '../../../platform/clock';
import { withoutRequest } from '../../../platform/logging';
import type { WorkspaceContext } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import { memberAtWork, somebodyWaits } from '../../../testing/at-work';
import { NOW } from '../../../testing/doubles';
import { aDefinition, anId, makePermissions } from '../../../testing/make-world';
import { aWorld, anItem, person, type World } from '../../../testing/trash-world';
import { createItemRepeat, deleteItemRepeat, updateItemRepeat } from '../item-repeat-changes';
import type { ProjectsTx } from '../schema';

let cloned: ClonedDatabase;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

let tick = 0;
/** A clock that stands a step later for each write, within one day. */
const nextClock = (): ReturnType<typeof fixedClock> =>
  fixedClock(new Date(NOW.getTime() + (tick += 1)));

const DAILY: ItemRepeatRule = { unit: 'day', every: 1 };

type Write = (transaction: ProjectsTx, context: WorkspaceContext) => Promise<unknown>;

/** A transaction of its own, of nobody's request: the ones before it were a person's. */
const inOne = async <Answer>(work: (transaction: ProjectsTx) => Promise<Answer>): Promise<Answer> =>
  await withoutRequest(async () => await atomicallyOn(cloned.db)(work));

/** A write in a transaction of its own, `before` its commit; answers its code, or that it was done. */
const written = async (
  world: World,
  write: Write,
  before: () => Promise<void> = () => Promise.resolve(),
): Promise<string> =>
  await inOne(async (transaction) => {
    const { userId } = person(world, 'oz');
    await write(transaction, await memberAtWork(transaction, userId, world.workspaceId));
    await before();
    return 'done';
  }).catch((error: unknown) => (error instanceof AppError ? error.body.code : String(error)));

/** `second` asks while `first` has written and not committed: it waits for it, and reads what it left. Answers both. */
const inTurn = async (world: World, first: Write, second: Write): Promise<readonly string[]> => {
  let other: Promise<string> | undefined;
  const one = await written(world, first, async () => {
    other = written(world, second);
    await somebodyWaits(cloned.db);
  });
  return [one, (await other) ?? 'never asked'];
};

const set =
  (world: World, fromItemId: string, id = anId(), projectId = world.project.id): Write =>
  async (transaction, context) =>
    await createItemRepeat(transaction, nextClock(), context, makePermissions, projectId, {
      id,
      fromItemId,
      rule: DAILY,
    });

const change =
  (
    world: World,
    repeat: ItemRepeat,
    given: Omit<UpdateItemRepeatRequest, 'expectedUpdatedAt'>,
  ): Write =>
  async (transaction, context) =>
    await updateItemRepeat(
      transaction,
      nextClock(),
      context,
      makePermissions,
      world.project.id,
      repeat.id,
      { expectedUpdatedAt: repeat.updatedAt, ...given },
    );

const remove =
  (world: World, repeat: ItemRepeat): Write =>
  async (transaction, context) => {
    await deleteItemRepeat(
      transaction,
      nextClock(),
      context,
      makePermissions,
      world.project.id,
      repeat.id,
    );
  };

/** A repeat set and committed before a race. */
const aRepeat = async (world: World): Promise<ItemRepeat> => {
  const item = await anItem(world, 'Rapor');
  return await inOne(async (transaction) => {
    const { userId } = person(world, 'oz');
    const context = await memberAtWork(transaction, userId, world.workspaceId);
    const input = { id: anId(), fromItemId: item.id, rule: DAILY };
    return (
      await createItemRepeat(
        transaction,
        nextClock(),
        context,
        makePermissions,
        world.project.id,
        input,
      )
    ).repeat;
  });
};

const countOf = async (world: World): Promise<number> =>
  (
    await cloned.db
      .selectFrom('project_item_repeats')
      .select('id')
      .where('workspace_id', '=', world.workspaceId)
      .execute()
  ).length;

const fill = async (world: World, projectId: string, count: number): Promise<void> => {
  await cloned.db
    .insertInto('project_item_repeats')
    .values(
      Array.from({ length: count }, () => ({
        id: anId(),
        workspace_id: world.workspaceId,
        project_id: projectId,
        definition: JSON.stringify(aDefinition(world)),
        rule: JSON.stringify(DAILY),
        starts_on: '2026-09-09',
        next_on: '2026-09-10',
      })),
    )
    .execute();
};

describe('integration: items that repeat, written together (D-521)', () => {
  test('two who set one item to repeat: it repeats once', async () => {
    const world = await aWorld(cloned.db);
    const { id } = await anItem(world, 'Rapor');
    expect(await inTurn(world, set(world, id), set(world, id))).toEqual([
      'done',
      'ITEM_HAS_REPEAT',
    ]);
    expect(await countOf(world)).toBe(1);
  }, 30_000);

  test('a request sent twice at once sets one, and both are answered', async () => {
    const world = await aWorld(cloned.db);
    const { id } = await anItem(world, 'Rapor');
    const repeatId = anId();
    expect(await inTurn(world, set(world, id, repeatId), set(world, id, repeatId))).toEqual([
      'done',
      'done',
    ]);
    expect(await countOf(world)).toBe(1);
  }, 30_000);

  test('of two one below the project’s limit, the first is the last; so of two in two projects, one below the workspace’s', async () => {
    const world = await aWorld(cloned.db);
    const [one, two] = [await anItem(world, 'Bir'), await anItem(world, 'İki')];
    await fill(world, world.project.id, ITEM_REPEATS_PER_PROJECT_MAX - 1);
    expect(await inTurn(world, set(world, one.id), set(world, two.id))).toEqual([
      'done',
      'ITEM_REPEATS_LIMIT',
    ]);
    expect(await countOf(world)).toBe(ITEM_REPEATS_PER_PROJECT_MAX);

    const wide = await aWorld(cloned.db);
    const projectOf = async (name: string): Promise<string> => {
      const made = await wide.call('oz', 'POST', '/projects', { templateId: 'simple-list', name });
      return (made.body as { readonly id: string }).id;
    };
    const [full, other] = [await projectOf('Dolu'), await projectOf('Öteki')];
    await fill(wide, full, ITEM_REPEATS_PER_WORKSPACE_MAX - 1);
    const [here, there] = [
      await anItem(wide, 'Burada'),
      await anItem(wide, 'Orada', { projectId: other }),
    ];
    expect(await inTurn(wide, set(wide, here.id), set(wide, there.id, anId(), other))).toEqual([
      'done',
      'ITEM_REPEATS_LIMIT',
    ]);
    expect(await countOf(wide)).toBe(ITEM_REPEATS_PER_WORKSPACE_MAX);
  }, 30_000);

  test('an item being deleted for good as it is set to repeat: whichever is second finds what the first left', async () => {
    const world = await aWorld(cloned.db);
    const purge =
      (id: string): Write =>
      async (transaction) =>
        await transaction.deleteFrom('work_items').where('id', '=', id).execute();
    const first = await anItem(world, 'Bir');
    expect(await inTurn(world, purge(first.id), set(world, first.id))).toEqual([
      'done',
      'WORK_ITEM_NOT_FOUND',
    ]);
    const second = await anItem(world, 'İki');
    expect(await inTurn(world, set(world, second.id), purge(second.id))).toEqual(['done', 'done']);
    expect(await countOf(world)).toBe(1);
  }, 30_000);

  test('two changes as both read it: the second is told, and writes nothing over the first', async () => {
    const world = await aWorld(cloned.db);
    const repeat = await aRepeat(world);
    expect(
      await inTurn(
        world,
        change(world, repeat, { rule: { unit: 'day', every: 5 } }),
        change(world, repeat, { paused: true }),
      ),
    ).toEqual(['done', 'ITEM_REPEAT_CHANGED']);
    const row = await cloned.db
      .selectFrom('project_item_repeats')
      .select(['rule', 'paused_at'])
      .where('id', '=', repeat.id)
      .executeTakeFirstOrThrow();
    expect(row).toEqual({ rule: { unit: 'day', every: 5 }, paused_at: null });
  }, 30_000);

  test('a change and a delete: whichever is second finds what the first left', async () => {
    const world = await aWorld(cloned.db);
    const first = await aRepeat(world);
    expect(
      await inTurn(world, remove(world, first), change(world, first, { paused: true })),
    ).toEqual(['done', 'ITEM_REPEAT_NOT_FOUND']);
    const second = await aRepeat(world);
    expect(
      await inTurn(world, change(world, second, { paused: true }), remove(world, second)),
    ).toEqual(['done', 'done']);
    expect(await countOf(world)).toBe(0);
  }, 30_000);

  test('a day made while a change waits for it is not made again', async () => {
    const world = await aWorld(cloned.db);
    const repeat = await aRepeat(world);
    // As the worker will: the project's row, then the day, which moves no `updated_at`.
    const makesTomorrow: Write = async (transaction) => {
      await transaction
        .selectFrom('projects')
        .select('id')
        .where('id', '=', world.project.id)
        .forNoKeyUpdate()
        .execute();
      await transaction
        .insertInto('project_item_repeat_runs')
        .values({
          repeat_id: repeat.id,
          occurs_on: '2026-09-10',
          workspace_id: world.workspaceId,
        })
        .execute();
      await transaction
        .updateTable('project_item_repeats')
        .set({ next_on: '2026-09-11' })
        .where('id', '=', repeat.id)
        .execute();
    };
    expect(
      await inTurn(
        world,
        makesTomorrow,
        change(world, repeat, { rule: { unit: 'day', every: 2 } }),
      ),
    ).toEqual(['done', 'done']);
    const row = await cloned.db
      .selectFrom('project_item_repeats')
      .select((builder) => builder.cast<string>(builder.ref('next_on'), 'text').as('next'))
      .where('id', '=', repeat.id)
      .executeTakeFirstOrThrow();
    // Every second day from the 9th: the 11th, past the 10th that was made meanwhile.
    expect(row.next).toBe('2026-09-11');
  }, 30_000);

  test('a set, a change and a delete that waited behind an archiving write nothing: the project is read again under its row', async () => {
    const world = await aWorld(cloned.db);
    const repeat = await aRepeat(world);
    const item = await anItem(world, 'Geç');
    const archive =
      (at: Date | null): Write =>
      async (transaction) =>
        await transaction
          .updateTable('projects')
          .set({ archived_at: at })
          .where('id', '=', world.project.id)
          .execute();
    for (const late of [
      set(world, item.id),
      change(world, repeat, { paused: true }),
      remove(world, repeat),
    ]) {
      expect(await inTurn(world, archive(NOW), late)).toEqual(['done', 'PROJECT_ARCHIVED']);
      expect(await written(world, archive(null))).toBe('done');
    }
    expect(await countOf(world)).toBe(1);
  }, 30_000);
});
