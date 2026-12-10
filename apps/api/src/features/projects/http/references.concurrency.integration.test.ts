/**
 * A reference's lock beside a delete (D-391): a comment on an item that names its own child, while the branch that holds both is
 * being deleted. The delete takes the branch deepest first, the child before its parent; the comment holds the parent. Were the
 * reference to wait on the child it would wait in a circle with the delete; it does not wait on an item held for a delete or a
 * move or any change of it (each holds the item for update), and answers that the item is busy, so each side finishes.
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
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import { NOW } from '../../../testing/doubles';
import { aUniqueSlug, aUserRow } from '../../../testing/users';
import { createComment } from '../comments';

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
    const context = await requireWorkspaceMembership(db, userId, workspaceId);
    // The delete's first step, held open: the child for update, as a branch delete takes it before its parent.
    let release: () => void = () => undefined;
    const holding = new Promise<void>((resolve) => {
      release = resolve;
    });
    let held: () => void = () => undefined;
    const isHeld = new Promise<void>((resolve) => {
      held = resolve;
    });
    const deleting = atomicallyOn(db)(async (transaction) => {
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
          context,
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
});
