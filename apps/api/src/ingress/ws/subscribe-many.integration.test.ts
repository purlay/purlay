/** One `SUBSCRIBE` that names many channels (#196, #197): what it costs, what its replay may send, and when it is refused. */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, withRollback, type Executor } from '@purlay/db';
import {
  MESSAGE_CONTENT_MAX,
  messageId,
  SUBSCRIBE_MAX_CHANNELS,
  type ServerFrame,
} from '@purlay/types';
import { chatFrameHandlers } from '../../features/chat/frames';
import { REPLAY_BYTES_MAX, replayPerChannel } from '../../features/chat/messages/replay';
import { NO_SESSION_LIFETIME } from '../../modules/auth/session-lifetime';
import { nobodyActive } from '../../platform/attention';
import { fixedClock } from '../../platform/clock';
import { channelTopic } from '../../platform/events';
import { createLogger } from '../../platform/logging';
import { atomicallyOn } from '../../platform/transactions';
import { inProcessEventBus } from '../../realtime/bus';
import { inMemoryPresenceRegistry } from '../../realtime/presence';
import { inProcessRateLimiter, SOCKET_FRAME_BUDGET } from '../../realtime/rate-limiter';
import { routeFrame } from '../../realtime/router';
import { testDependencies } from '../../testing/doubles';
import { aSignedInUser, type SignedInUser } from '../../testing/signed-in';
import { countStatements } from '../../testing/statement-counter';
import { aUniqueSlug } from '../../testing/users';
import { createApp } from '../http/app';

afterAll(closeIntegrationDatabase);

const ORIGIN = 'https://purlay.test';
const NOW = new Date('2026-09-09T12:00:00.000Z');
const clock = fixedClock(NOW);
const log = createLogger({ level: 'silent' });

const call = async (
  db: Executor,
  method: string,
  path: string,
  options: { cookie?: string; body?: unknown } = {},
): Promise<Response> =>
  await createApp(testDependencies({ database: db, clock })).handle(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers: {
        ...(options.cookie === undefined ? {} : { cookie: options.cookie }),
        ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    }),
  );

const signedIn = async (db: Executor, name: string): Promise<SignedInUser> =>
  await aSignedInUser(db, clock, name);

const aChannel = async (
  db: Executor,
  who: { cookie: string },
  slug: string,
): Promise<{ workspaceId: string; channelId: string }> => {
  const workspace = await call(db, 'POST', '/api/workspaces', {
    cookie: who.cookie,
    body: { name: slug, slug: aUniqueSlug(slug) },
  });
  const workspaceId = ((await workspace.json()) as { id: string }).id;
  const channel = await call(db, 'POST', `/api/workspaces/${workspaceId}/channels`, {
    cookie: who.cookie,
    body: { name: 'ops' },
  });
  return { workspaceId, channelId: ((await channel.json()) as { id: string }).id };
};

const route = async (
  db: Executor,
  identity: { userId: string; sessionId: string },
  raw: unknown,
  bus = inProcessEventBus(() => undefined, log),
): Promise<readonly ServerFrame[]> =>
  await routeFrame(
    {
      database: db,
      clock,
      bus,
      limiter: inProcessRateLimiter(clock, SOCKET_FRAME_BUDGET),
      userWrites: inProcessRateLimiter(clock, SOCKET_FRAME_BUDGET),
      frameHandlers: chatFrameHandlers,
      presence: inMemoryPresenceRegistry(clock),
      attention: nobodyActive,
      online: { active: () => undefined },
      sessionLifetime: () => NO_SESSION_LIFETIME,
      log,
      socket: {
        restrictChannel: () => undefined,
        releaseChannels: () => undefined,
        hold: () => undefined,
        isOpen: () => true,
        drop: () => undefined,
      },
      atomically: atomicallyOn(db),
    },
    { socketId: 's1', expiresAt: NOW, ...identity },
    raw,
  );

/**
 * One subscription, bounded work, whatever it names (#196). Before, each channel
 * cost its own authorisation and its own replay query; a frame naming hundreds
 * was thousands of queries for one rate-limit token.
 */
describe('integration: a subscription naming many channels', () => {
  /** Public channels in one workspace Alice owns, each with `missed` messages. */
  const manyChannels = async (
    db: Executor,
    alice: { userId: string; cookie: string },
    count: number,
    missed: number,
    content: (i: number) => string = (i) => `m${String(i)}`,
  ): Promise<string[]> => {
    const { workspaceId } = await aChannel(db, alice, `rt-many-${String(count)}-${String(missed)}`);
    const channels = await db
      .insertInto('channels')
      .values(
        Array.from({ length: count }, (_, i) => ({
          workspace_id: workspaceId,
          name: `c${String(i)}`,
          type: 'public' as const,
          created_by: alice.userId,
        })),
      )
      .returning('id')
      .execute();
    const messages = channels.flatMap(({ id }) =>
      Array.from({ length: missed }, (_, i) => ({
        id: messageId(new Date(NOW.getTime() + i)),
        workspace_id: workspaceId,
        channel_id: id,
        sender_id: alice.userId,
        content: content(i),
        created_at: NOW,
      })),
    );
    if (messages.length > 0) await db.insertInto('messages').values(messages).execute();
    return channels.map(({ id }) => id);
  };

  const subscribeTo = (channelIds: readonly string[], afterMessageId: string | null): unknown => ({
    id: messageId(NOW),
    op: 'SUBSCRIBE',
    payload: { channels: channelIds.map((channelId) => ({ channelId, afterMessageId })) },
  });

  test('costs the same number of queries for one channel as for thirty', async () => {
    await withRollback(async (db) => {
      const alice = await signedIn(db, 'rt-cost');
      const channels = await manyChannels(db, alice, 30, 3);
      const cursor = messageId(new Date(NOW.getTime() - 1));

      const queriesFor = async (channelIds: readonly string[]): Promise<number> => {
        const { db: counted, count } = countStatements(db);
        const replies = await route(counted, alice, subscribeTo(channelIds, cursor));
        expect(replies[0]?.event).toBe('ACK');
        return count();
      };

      const one = await queriesFor(channels.slice(0, 1));
      const thirty = await queriesFor(channels);
      expect(one).toBeGreaterThan(0);
      expect(thirty).toBe(one);
    });
  });

  test('shares one replay budget, and says where each channel stopped', async () => {
    await withRollback(async (db) => {
      const alice = await signedIn(db, 'rt-budget');
      const channels = await manyChannels(db, alice, 20, 60);
      const replies = await route(
        db,
        alice,
        subscribeTo(channels, messageId(new Date(NOW.getTime() - 120_000))),
      );

      const ack = replies[0];
      if (ack?.event !== 'ACK' || !('channels' in ack.data)) throw new Error('no subscription ACK');
      const perChannel = replayPerChannel(20);
      expect(perChannel).toBe(50);
      expect(ack.data.channels).toHaveLength(20);
      expect(ack.data.channels.every((state) => state.nextCursor !== null)).toBe(true);
      expect(replies.slice(1)).toHaveLength(20 * perChannel);
    });
  });

  /**
   * The byte budget can stop a replay mid-channel, or before a channel starts.
   * Either way the cursor it returns must lose nothing: continuing every channel
   * over HTTP from its cursor yields exactly what was missed (#197).
   */
  test('a replay cut by its byte budget loses nothing when continued', async () => {
    await withRollback(async (db) => {
      const alice = await signedIn(db, 'rt-bytes');
      const channels = await manyChannels(db, alice, 3, 30, (i) =>
        String(i).padEnd(MESSAGE_CONTENT_MAX, 'z'),
      );
      const replies = await route(
        db,
        alice,
        subscribeTo(channels, messageId(new Date(NOW.getTime() - 120_000))),
      );
      const ack = replies[0];
      if (ack?.event !== 'ACK' || !('channels' in ack.data)) throw new Error('no subscription ACK');
      const replayed = replies.slice(1);
      const bytes = replayed.reduce(
        (sum, f) => sum + Buffer.byteLength(JSON.stringify(f), 'utf8'),
        0,
      );
      expect(bytes).toBeLessThanOrEqual(REPLAY_BYTES_MAX);
      expect(replayed.length).toBeLessThan(90);

      const recovered = new Map<string, string[]>(channels.map((id) => [id, []]));
      for (const f of replayed) {
        const message = f.data as { id: string; channelId: string };
        recovered.get(message.channelId)?.push(message.id);
      }
      for (const state of ack.data.channels) {
        let cursor = state.nextCursor;
        while (cursor !== null) {
          const response = await call(
            db,
            'GET',
            `/api/channels/${state.channelId}/messages?after=${cursor}&limit=100`,
            { cookie: alice.cookie },
          );
          const page = (await response.json()) as {
            data: { id: string }[];
            nextCursor: string | null;
          };
          recovered.get(state.channelId)?.push(...page.data.map((m) => m.id));
          cursor = page.nextCursor;
        }
      }
      for (const channelId of channels) {
        const all = await db
          .selectFrom('messages')
          .select('id')
          .where('channel_id', '=', channelId)
          .orderBy('id')
          .execute();
        expect(recovered.get(channelId)).toEqual(all.map((row) => row.id));
      }
    });
  });

  test('one channel the caller cannot see refuses the frame, and nothing is subscribed', async () => {
    await withRollback(async (db) => {
      const alice = await signedIn(db, 'rt-all-or-none');
      const bob = await signedIn(db, 'rt-all-or-none-other');
      const [visible = ''] = await manyChannels(db, alice, 1, 0);
      const { channelId: hidden } = await aChannel(db, bob, 'rt-all-or-none-bob');

      const delivered: ServerFrame[] = [];
      const bus = inProcessEventBus(
        (_socketId, frame) => {
          delivered.push(frame);
        },
        createLogger({ level: 'silent' }),
      );
      const replies = await route(db, alice, subscribeTo([visible, hidden], null), bus);
      expect(replies).toMatchObject([{ event: 'ERROR', data: { code: 'CHANNEL_NOT_FOUND' } }]);

      await bus.publish(channelTopic(visible), {
        event: 'PONG',
        data: {},
        ts: NOW.getTime(),
      });
      expect(delivered).toEqual([]);
    });
  });

  test('a replay cursor that is not a v7 id is refused, naming the field', async () => {
    await withRollback(async (db) => {
      const alice = await signedIn(db, 'rt-v4-cursor');
      const channels = await manyChannels(db, alice, 1, 0);
      const replies = await route(
        db,
        alice,
        subscribeTo(channels, '0b1a8c9e-4f5d-4c3b-9a2e-1d0f3e4c5b6a'),
      );
      expect(replies).toMatchObject([
        {
          event: 'ERROR',
          data: {
            code: 'VALIDATION_FAILED',
            details: { fields: { afterMessageId: 'is not a message id' } },
          },
        },
      ]);
    });
  });

  test('a channel named twice, or more than the limit, is refused with the field', async () => {
    await withRollback(async (db) => {
      const alice = await signedIn(db, 'rt-limits');
      const channels = await manyChannels(db, alice, 1, 0);
      const twice = await route(db, alice, subscribeTo([...channels, ...channels], null));
      expect(twice).toMatchObject([
        {
          event: 'ERROR',
          data: {
            code: 'VALIDATION_FAILED',
            details: { fields: { 'payload/channels': 'names a channel more than once' } },
          },
        },
      ]);

      const tooMany = Array.from(
        { length: SUBSCRIBE_MAX_CHANNELS + 1 },
        (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
      );
      const over = await route(db, alice, subscribeTo(tooMany, null));
      expect(over[0]).toMatchObject({ event: 'ERROR', data: { code: 'VALIDATION_FAILED' } });
    });
  });
});
