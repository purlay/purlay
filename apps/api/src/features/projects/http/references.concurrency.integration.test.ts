/**
 * A reference's lock beside a delete (D-391): a comment on an item that names its own child, while the branch that holds both is
 * being deleted. The delete takes the branch deepest first, the child before its parent; the comment holds the parent. Were the
 * reference to wait on the child it would wait in a circle with the delete; it does not wait on an item held for a delete or a
 * move or any change of it (each holds the item for update), and answers that the item is busy, so each side finishes. And a change
 * that goes under an item holds that one before those its words refer to, which the delete of both may be about to ask for.
 *
 * @needs-modules projects
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  sql,
  type ClonedDatabase,
} from '@purlay/db';
import { itemReferenceMarkdown } from '@purlay/markdown';
import { messageId } from '@purlay/types';
import { fixedClock } from '../../../platform/clock';
import { AppError } from '../../../platform/errors';
import type { NotificationSink } from '../../../platform/ports/notification-sink';
import { memberAtWork } from '../../../testing/at-work';
import { atomicallyOn } from '../../../platform/transactions';
import { NOW } from '../../../testing/doubles';
import { aUniqueSlug, aUserRow } from '../../../testing/users';
import { inTurn, racingWriter, type RacingWriter } from '../../../testing/in-turn';
import {
  aMakeWorld,
  makeClock,
  makeIn,
  makePermissions,
  realInbox,
  toMake,
} from '../../../testing/make-world';
import { typeId } from '../../../testing/trash-world';
import { createComment } from '../comments';
import { deleteWorkItem } from '../trash';
import { updateWorkItem } from '../work-items';

const noInbox: NotificationSink = {
  notify: () => Promise.reject(new Error('nobody is assigned here')),
  notifyIn: () => Promise.resolve(undefined),
  notifyMany: () => Promise.resolve([]),
  notifyManyIn: () => Promise.resolve([]),
  announce: () => Promise.resolve(),
};

let cloned: ClonedDatabase;
let tick = 0;
const anId = (): string => messageId(new Date(NOW.getTime() + (tick += 1)));

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

describe('integration: a reference beside a delete of its branch', () => {
  test('a comment naming a child held for its delete answers that it is changing, at once, and the delete finishes', async () => {
    const db = cloned.db;
    const { id: workspaceId } = await db
      .insertInto('workspaces')
      .values({ name: 'Kilit', slug: aUniqueSlug('reflock') })
      .returning('id')
      .executeTakeFirstOrThrow();
    const { userId } = await aUserRow(db, 'reflock');
    await db
      .insertInto('workspace_members')
      .values({ workspace_id: workspaceId, user_id: userId, role: 'owner' })
      .execute();
    const [parent, child] = [anId(), anId()];
    await db
      .insertInto('work_items')
      .values([
        { id: parent, workspace_id: workspaceId, title: 'Parent', body: '' },
        { id: child, workspace_id: workspaceId, title: 'Child', body: '' },
      ])
      .execute();
    // The delete's first step, held open: the child for update, as a branch delete takes it before its parent.
    let release: () => void = () => undefined;
    const holding = new Promise<void>((resolve) => {
      release = resolve;
    });
    let held: () => void = () => undefined;
    const isHeld = new Promise<void>((resolve) => {
      held = resolve;
    });
    const deleting = db.transaction().execute(async (transaction) => {
      await sql`select id from work_items where id = ${child} for update`.execute(transaction);
      held();
      await holding;
      await transaction.deleteFrom('work_items').where('id', '=', child).execute();
    });
    await isHeld;
    const started = performance.now();
    const outcome = await atomicallyOn(db)(
      async (transaction) =>
        await createComment(
          transaction,
          fixedClock(NOW),
          await memberAtWork(transaction, userId, workspaceId),
          parent,
          `see ${itemReferenceMarkdown(child, 'K-2')}`,
          noInbox,
        ),
    ).then(
      () => 'written',
      (error: unknown) => (error instanceof AppError ? error.body.code : String(error)),
    );
    const waited = performance.now() - started;
    release();
    await deleting;
    // Its own code, not `WORK_ITEM_CHANGED`, which tells a client its own item is stale: here it is not, and a send again is the way.
    expect(outcome).toBe('REFERENCED_ITEM_BUSY');
    expect(waited).toBeLessThan(2_000);
    expect(
      await db.selectFrom('work_items').select('id').where('id', '=', child).executeTakeFirst(),
    ).toBeUndefined();
  }, 30_000);

  test('a change that names a stage and goes under a task of it, while the stage is deleted: neither ends the other', async () => {
    const world = await aMakeWorld(cloned.db);
    const stage = toMake(world, 'Aşama', { typeId: typeId(world.project, true) });
    const task = toMake(world, 'Görev', { parentId: stage.id });
    const free = toMake(world, 'Serbest');
    const made = racingWriter(cloned, world, async (transaction, context) => {
      await makeIn(transaction, context, [stage, task, free]);
      return 'made';
    });
    expect(await made()).toBe('made');
    // The delete holds the task, the deeper of the two, and has yet to ask for the stage when the change begins.
    const halfway: RacingWriter = async (hold) =>
      await racingWriter(cloned, world, async (transaction, context) => {
        await sql`select id from projects where id = ${world.project.id} for no key update`.execute(
          transaction,
        );
        await sql`select id from work_items where id = ${task.id} for update`.execute(transaction);
        await hold?.();
        await deleteWorkItem(transaction, makeClock, context, makePermissions, stage.id, realInbox);
        return 'deleted';
      })();
    const changing = racingWriter(cloned, world, async (transaction, context) => {
      await updateWorkItem(
        transaction,
        makeClock,
        context,
        makePermissions,
        free.id,
        { parentId: task.id, body: itemReferenceMarkdown(stage.id, 'K-1'), bodyFormat: 'markdown' },
        realInbox,
        () => Promise.resolve(),
      );
      return 'changed';
    });
    expect(await inTurn(cloned, halfway, changing)).toEqual({
      queued: true,
      first: 'deleted',
      second: 'VALIDATION_FAILED',
    });
  }, 30_000);
});
