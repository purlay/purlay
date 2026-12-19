/**
 * "Mark every channel read" (D-238) beside a send that commits while it waits for a membership lock:
 * the message the send committed is the newest, so it is what the channel is read to. The newest
 * message is read after the locks are held; read in the statement that waits for them, it would be
 * the one before.
 *
 * Deterministic: the send holds the membership row until the read is seen waiting on a lock.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  closeIntegrationDatabase,
  sql,
  type ClonedDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
} from '@purlay/db';
import { fixedClock } from '../../../platform/clock';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { aChannelWith, aConversation, aMessageIn } from '../../../testing/conversations';
import type { TestUser } from '../../../testing/users';
import { markAllRead } from './read-state';

const clock = fixedClock(new Date('2026-12-19T12:00:00.000Z'));

let cloned: ClonedDatabase;
beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);
afterAll(async () => {
  await cloned.drop();
  await closeIntegrationDatabase();
}, DROP_HOOK_MS);

/** Whether a statement here is waiting on a lock, asked of the database until one is. */
const waitingOnALock = async (db: ClonedDatabase['db']): Promise<boolean> => {
  for (let look = 0; look < 500; look += 1) {
    const { rows } = await sql<{ count: number }>`
      select count(*)::int as count from pg_stat_activity
      where datname = current_database() and wait_event_type = 'Lock'`.execute(db);
    if ((rows[0]?.count ?? 0) > 0) return true;
  }
  return false;
};

describe('integration: marking every channel read while a send holds the membership', () => {
  test('reads the channel to the message the send committed, not the one before it', async () => {
    const db = cloned.db;
    const { workspaceId, users } = await aConversation(db, 'lk-reader', 'lk-writer');
    const [reader, writer] = users as [TestUser, TestUser];
    const channelId = await aChannelWith(db, workspaceId, 'talk', reader, writer);
    const before = await aMessageIn(db, { workspaceId, channelId }, writer);
    const scope = { workspaceId, channelId };
    const membership = db
      .updateTable('channel_members')
      .where('channel_id', '=', channelId)
      .where('user_id', '=', reader.userId);
    await membership.set({ unread_count: 1 }).execute();
    const context = await requireWorkspaceMembership(db, reader.userId, workspaceId);

    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked: () => void = () => undefined;
    const sendLocked = new Promise<void>((resolve) => {
      locked = resolve;
    });
    let sent = '';
    const send = db.transaction().execute(async (transaction) => {
      // What a send does first: take the recipient's membership, then write the message and its count.
      await sql`select 1 from channel_members where channel_id = ${channelId}
        and user_id = ${reader.userId} for update`.execute(transaction);
      locked();
      await held;
      sent = await aMessageIn(transaction, scope, writer);
      await transaction
        .updateTable('channel_members')
        .set({ unread_count: 2 })
        .where('channel_id', '=', channelId)
        .where('user_id', '=', reader.userId)
        .execute();
    });
    await sendLocked;
    const read = db
      .transaction()
      .execute(async (transaction) => await markAllRead(transaction, clock, context));

    // The read is waiting for the send's lock. Asserted, not hoped for: a read that did not wait
    // would have found `before` newest whatever the order of its statements.
    const waited = await waitingOnALock(db);
    // Let go before asserting, so a failure here does not leave the send's transaction open.
    release();
    expect(waited).toBe(true);
    await send;
    const outcomes = await read;

    expect(sent).not.toBe('');
    expect(sent > before).toBe(true);
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0]?.state).toEqual({
      lastReadMessageId: sent,
      unreadCount: 0,
      unreadMentionCount: 0,
    });
  });
});
