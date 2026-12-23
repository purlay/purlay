/** Personal delivery shares a statement without sharing recipients' visibility. @needs-modules chat */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, withRollback } from '@purlay/db';
import type { ServerFrame } from '@purlay/types';
import { aRoom } from '../../testing/rooms';
import { aSession } from '../../testing/signed-in';
import { countStatements } from '../../testing/statement-counter';
import { aMovableClock } from '../../testing/doubles';
import { NO_SESSION_LIFETIME } from '../../modules/auth/session-lifetime';
import { workspaceFrameProjector } from '../../features/chat/channels/workspace-delivery';

afterAll(closeIntegrationDatabase);

describe('integration: personal delivery batches', () => {
  test('integration: personal batches retain each private-channel membership and recheck policy activation', async () => {
    await withRollback(async (db) => {
      const room = await aRoom(db, ['allowed', 'removed']);
      const foreign = await aRoom(db, ['foreign']);
      const clock = aMovableClock(new Date());
      const people = [room.members['allowed'], room.members['removed'], foreign.members['foreign']];
      const identities = await Promise.all(
        people.map(async (person) => {
          if (person === undefined) throw new Error('Missing personal batch member');
          const session = await aSession(db, clock, person.userId);
          return { userId: person.userId, sessionId: session.sessionId };
        }),
      );
      const removed = identities[1];
      if (removed === undefined) throw new Error('Missing removed member');
      await db
        .updateTable('channels')
        .set({ type: 'private' })
        .where('id', '=', room.channelId)
        .execute();
      await db
        .deleteFrom('channel_members')
        .where('channel_id', '=', room.channelId)
        .where('user_id', '=', removed.userId)
        .execute();
      const project = workspaceFrameProjector(db, clock, () => NO_SESSION_LIFETIME);
      const frame: ServerFrame = {
        event: 'TYPING',
        ts: 1,
        data: { channelId: room.channelId, userId: removed.userId, ttlMs: 5000 },
      };
      const deliver = async (): Promise<Awaited<ReturnType<typeof project>>[]> =>
        await Promise.all(
          identities.map(
            async (identity) =>
              await project(identity, [room.channelId], frame, new AbortController().signal),
          ),
        );
      const [allowed, gone, outsider] = await deliver();
      expect(allowed).toEqual({ frame });
      // Out of the private channel but still in the workspace: a hidden channel, not a refused workspace.
      expect(gone).toEqual({ frame: undefined });
      expect(outsider).toEqual({ workspaceId: room.workspaceId, channelIds: [] });
      await db
        .updateTable('workspaces')
        .set({ access_policy_epoch: '1' })
        .where('id', '=', room.workspaceId)
        .execute();
      for (const result of await deliver())
        expect(result).toEqual({ workspaceId: room.workspaceId, channelIds: [] });
    });
  });

  test('integration: a channel archived under a queued counter frame drops the frame, never the workspace (#1837)', async () => {
    await withRollback(async (db) => {
      const room = await aRoom(db, ['reader']);
      const person = room.members['reader'];
      if (person === undefined) throw new Error('Missing reader');
      const clock = aMovableClock(new Date());
      const session = await aSession(db, clock, person.userId);
      const identity = { userId: person.userId, sessionId: session.sessionId };
      const project = workspaceFrameProjector(db, clock, () => NO_SESSION_LIFETIME);
      const frame: ServerFrame = {
        event: 'CHANNEL_STATE',
        ts: 1,
        version: 1,
        data: {
          channelId: room.channelId,
          state: { lastReadMessageId: null, unreadCount: 0, unreadMentionCount: 0 },
        },
      };
      // The read published its counters; the archive committed before they were projected.
      await db
        .updateTable('channels')
        .set({ deleted_at: clock.now() })
        .where('id', '=', room.channelId)
        .execute();
      expect(
        await project(identity, [room.channelId], frame, new AbortController().signal),
      ).toEqual({ frame: undefined });
      // A workspace whose policy is on still refuses the workspace, not only the channel.
      await db
        .updateTable('workspaces')
        .set({ access_policy_epoch: '1' })
        .where('id', '=', room.workspaceId)
        .execute();
      expect(
        await project(identity, [room.channelId], frame, new AbortController().signal),
      ).toEqual({ workspaceId: room.workspaceId, channelIds: [] });
    });
  });

  test('integration: distinct counter frames use bounded routing reads and late recipients recheck visibility', async () => {
    await withRollback(async (db) => {
      const room = await aRoom(db, ['counter']);
      const person = room.members['counter'];
      if (person === undefined) throw new Error('Missing counter member');
      const clock = aMovableClock(new Date());
      const session = await aSession(db, clock, person.userId);
      const identity = { userId: person.userId, sessionId: session.sessionId };
      const { db: counted, count: reads } = countStatements(db);
      const project = workspaceFrameProjector(counted, clock, () => NO_SESSION_LIFETIME);
      const frames: ServerFrame[] = Array.from({ length: 48 }, (_, unreadCount) => ({
        event: 'CHANNEL_STATE',
        ts: 1,
        version: 1,
        data: {
          channelId: room.channelId,
          state: { lastReadMessageId: null, unreadCount, unreadMentionCount: 0 },
        },
      }));
      const results = await Promise.all(
        frames.map(
          async (frame) =>
            await project(identity, [room.channelId], frame, new AbortController().signal),
        ),
      );
      const batchReads = reads();
      expect(batchReads).toBeLessThanOrEqual(2);
      expect(results).toEqual(frames.map((frame) => ({ frame })));
      await db
        .deleteFrom('workspace_members')
        .where('workspace_id', '=', room.workspaceId)
        .where('user_id', '=', person.userId)
        .execute();
      const first = frames[0];
      if (first === undefined) throw new Error('Missing counter frame');
      expect(
        await project(identity, [room.channelId], first, new AbortController().signal),
      ).toEqual({
        workspaceId: room.workspaceId,
        channelIds: [],
      });
      const deniedReads = reads() - batchReads;
      expect(deniedReads).toBeGreaterThan(0);
      // The channel statement finds no row, and the workspace's own statement then denies it.
      expect(deniedReads).toBeLessThanOrEqual(3);
    });
  });
});
