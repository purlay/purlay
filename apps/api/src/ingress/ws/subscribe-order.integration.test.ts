/**
 * A subscription is made before its replay is read, so a message committed
 * between the two reaches the client once — in the replay, in the live stream, or
 * in both with the duplicate dropped — and never in neither.
 *
 * The race is made deterministic by the replay read's seam: the hook commits a
 * message at the exact point the old order lost one, rather than sleeping and
 * hoping to land there.
 */
import { nobodyActive } from '../../platform/attention';
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, withRollback, type Executor } from '@purlay/db';
import { CLOSE_CODES, messageId, type ServerFrame } from '@purlay/types';
import { createApp } from '../http/app';
import { aTestAuth, aSignedInUser, type SignedInUser } from '../../testing/signed-in';
import { testDependencies } from '../../testing/doubles';
import { missedIn } from '../../features/chat/messages/messages';
import { fixedClock } from '../../platform/clock';
import { channelTopic, publishAccessRevoked, userTopic } from '../../platform/events';
import { createLogger } from '../../platform/logging';
import { atomicallyOn } from '../../platform/transactions';
import { aUniqueSlug } from '../../testing/users';
import { inProcessEventBus, type InspectableEventBus } from '../../realtime/bus';
import { createSocketHub, type SocketHub } from '../../realtime/hub';
import { inProcessRateLimiter, SOCKET_FRAME_BUDGET } from '../../realtime/rate-limiter';
import { inMemoryPresenceRegistry } from '../../realtime/presence';
import { routeFrame, type RouterDependencies } from '../../realtime/router';
import { workspaceFrameProjector } from '../../features/chat/channels/workspace-delivery';
import { chatFrameHandlers, chatFrames } from '../../features/chat/frames';
import { NO_SESSION_LIFETIME } from '../../modules/auth/session-lifetime';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const ORIGIN = 'https://purlay.test';
const NOW = new Date('2026-09-09T12:00:00.000Z');
const clock = fixedClock(NOW);

const aChannel = async (db: Executor, who: SignedInUser): Promise<string> => {
  const app = createApp(testDependencies({ database: db, clock }));
  const post = async (path: string, body: unknown): Promise<{ id: string }> =>
    (await (
      await app.handle(
        new Request(`${ORIGIN}${path}`, {
          method: 'POST',
          headers: { cookie: who.cookie, 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
      )
    ).json()) as { id: string };
  const slug = aUniqueSlug('order');
  const workspace = await post('/api/workspaces', { name: slug, slug });
  return (await post(`/api/workspaces/${workspace.id}/channels`, { name: 'ops' })).id;
};

interface Rig {
  readonly hub: SocketHub;
  readonly bus: InspectableEventBus;
  readonly written: ServerFrame[];
  /** The codes its connection was closed with. */
  readonly closed: number[];
  readonly route: (
    raw: unknown,
    overrides?: Partial<RouterDependencies>,
    socketId?: string,
  ) => Promise<readonly ServerFrame[]>;
}

/** One hub holding one socket, 's1', with everything written to it recorded. */
const aRig = async (
  db: Executor,
  who: SignedInUser,
  /** What the deliveries ask, where a test holds them apart from what the frames of the socket do. */
  asked: Executor = db,
): Promise<Rig> => {
  const written: ServerFrame[] = [];
  const closed: number[] = [];
  const hub = createSocketHub(aTestAuth(db), clock, {
    log: createLogger({ level: 'silent' }),
    leave: (channelId, socketId) => {
      bus.unsubscribe(channelTopic(channelId), socketId);
    },
    listen: () => undefined,
    workspaceFrame: workspaceFrameProjector(asked, clock, () => NO_SESSION_LIFETIME),
  });
  const bus = inProcessEventBus(hub.deliver, createLogger({ level: 'silent' }));
  await hub.opened(
    's1',
    {
      send: (payload) => written.push(JSON.parse(payload) as ServerFrame),
      buffered: () => 0,
      close: (code) => closed.push(code),
    },
    new Request(`${ORIGIN}/ws`, { headers: { cookie: who.cookie } }),
  );
  const limiter = inProcessRateLimiter(clock, SOCKET_FRAME_BUDGET);
  return {
    hub,
    bus,
    written,
    closed,
    route: async (raw, overrides = {}, socketId = 's1') =>
      await routeFrame(
        {
          database: db,
          clock,
          bus,
          limiter,
          userWrites: inProcessRateLimiter(clock, SOCKET_FRAME_BUDGET),
          frameHandlers: chatFrameHandlers,
          presence: inMemoryPresenceRegistry(clock),
          attention: nobodyActive,
          online: { active: () => undefined },
          sessionLifetime: () => NO_SESSION_LIFETIME,
          log: createLogger({ level: 'silent' }),
          socket: hub,
          atomically: atomicallyOn(db),
          ...overrides,
        },
        { socketId, userId: who.userId, sessionId: who.sessionId, expiresAt: NOW },
        raw,
      ),
  };
};

const subscribeFrame = (channelId: string, after: string): unknown => ({
  id: messageId(NOW),
  op: 'SUBSCRIBE',
  payload: { channels: [{ channelId, afterMessageId: after }] },
});

const sendFrame = (channelId: string, id: string): unknown => ({
  id,
  op: 'MESSAGE_SEND',
  payload: { channelId, content: id },
});

const idsOf = (frames: readonly ServerFrame[]): string[] =>
  frames.flatMap((f) => (f.event === 'MESSAGE_CREATED' ? [f.data.id] : []));

const BEFORE = messageId(new Date(NOW.getTime() - 1));

interface Outcome {
  written: ServerFrame[];
  first: string;
  late: string;
  replies: ServerFrame[];
}

describe('integration: subscribe before replay', () => {
  const race = async (when: 'after-the-read' | 'before-the-read'): Promise<Outcome> => {
    let outcome: Outcome | undefined;
    await withRollback(async (db) => {
      const alice = await aSignedInUser(db, clock, `order-${when}`);
      const channelId = await aChannel(db, alice);
      const rig = await aRig(db, alice);

      const first = messageId(new Date(NOW.getTime() + 1));
      await rig.route(sendFrame(channelId, first));

      const late = messageId(new Date(NOW.getTime() + 2));
      const hooked: typeof missedIn = async (...args) => {
        // Another connection's send: committed, then published to the bus.
        const commit = async (): Promise<void> => {
          await rig.route(sendFrame(channelId, late), {}, 'other');
        };
        if (when === 'before-the-read') await commit();
        const replays = await missedIn(...args);
        if (when === 'after-the-read') await commit();
        return replays;
      };

      const replies = [
        ...(await rig.route(subscribeFrame(channelId, BEFORE), {
          frameHandlers: chatFrames(hooked),
        })),
      ];
      rig.hub.reply('s1', replies);
      await rig.hub.settled();
      rig.hub.closed('s1');
      outcome = { written: rig.written, first, late, replies };
    });
    if (outcome === undefined) throw new Error('the race did not run');
    return outcome;
  };

  test('a message committed after the replay was read is delivered, once, after it', async () => {
    const { written, first, late, replies } = await race('after-the-read');
    // Control: the replay did not carry it, so only the live stream can have.
    expect(idsOf(replies)).toEqual([first]);
    expect(written[0]?.event).toBe('ACK');
    expect(idsOf(written)).toEqual([first, late]);
  });

  test('a message committed before the read is in the replay and the live stream, and sent once', async () => {
    const { written, first, late, replies } = await race('before-the-read');
    // Control: it is in both, so the duplicate is real and is being dropped.
    expect(idsOf(replies)).toEqual([first, late]);
    expect(idsOf(written)).toEqual([first, late]);
  });

  test('a connection that closes while its replay is read is not left subscribed', async () => {
    await withRollback(async (db) => {
      const alice = await aSignedInUser(db, clock, 'order-closed');
      const channelId = await aChannel(db, alice);
      const rig = await aRig(db, alice);
      const closing: typeof missedIn = async (...args) => {
        const replays = await missedIn(...args);
        // What the socket's close handler does, mid-read.
        rig.bus.forget('s1');
        rig.hub.closed('s1');
        return replays;
      };
      await rig.route(subscribeFrame(channelId, BEFORE), { frameHandlers: chatFrames(closing) });
      expect(rig.bus.size()).toEqual({ topics: 0, sockets: 0 });
    });
  });

  test('a connection already closed when its channels are authorised subscribes nothing', async () => {
    await withRollback(async (db) => {
      const alice = await aSignedInUser(db, clock, 'order-gone');
      const channelId = await aChannel(db, alice);
      const rig = await aRig(db, alice);
      const replies = await rig.route(subscribeFrame(channelId, BEFORE), {
        socket: { hold: () => undefined, isOpen: () => false, drop: () => undefined },
      });
      expect(replies).toEqual([]);
      expect(rig.bus.size()).toEqual({ topics: 0, sockets: 0 });
    });
  });

  test.each(['restriction', 'release'] as const)(
    'a transport missing its %s gate refuses even a full-member subscription before replay',
    async (missing) => {
      await withRollback(async (db) => {
        const alice = await aSignedInUser(db, clock, 'order-legacy');
        const channelId = await aChannel(db, alice);
        const rig = await aRig(db, alice);
        let reads = 0;
        const read: typeof missedIn = async (...args) => {
          reads += 1;
          return await missedIn(...args);
        };
        const replies = await rig.route(subscribeFrame(channelId, BEFORE), {
          frameHandlers: chatFrames(read),
          socket: {
            hold: rig.hub.hold,
            isOpen: rig.hub.isOpen,
            drop: rig.hub.drop,
            ...(missing === 'restriction' ? {} : { restrictChannel: rig.hub.restrictChannel }),
            ...(missing === 'release' ? {} : { releaseChannels: rig.hub.releaseChannels }),
          },
        });
        expect(replies[0]).toMatchObject({ event: 'ERROR', data: { code: 'CHANNEL_NOT_FOUND' } });
        expect(reads).toBe(0);
        expect(rig.bus.size()).toEqual({ topics: 0, sockets: 0 });
        rig.hub.reply('s1', replies);
        await rig.hub.settled();
        rig.hub.closed('s1');
      });
    },
  );

  test('a subscription that fails leaves nothing subscribed, and a prior one intact', async () => {
    await withRollback(async (db) => {
      const alice = await aSignedInUser(db, clock, 'order-fails');
      const channelId = await aChannel(db, alice);
      const rig = await aRig(db, alice);
      const failing: typeof missedIn = async () => await Promise.reject(new Error('read failed'));

      const refused = await rig.route(subscribeFrame(channelId, BEFORE), {
        frameHandlers: chatFrames(failing),
      });
      rig.hub.reply('s1', refused);
      expect(refused[0]).toMatchObject({ event: 'ERROR', data: { code: 'INTERNAL' } });
      expect(rig.bus.size()).toEqual({ topics: 0, sockets: 0 });

      // Subscribed for real; a failing resubscribe must not undo it.
      rig.hub.reply('s1', await rig.route(subscribeFrame(channelId, BEFORE)));
      rig.hub.reply(
        's1',
        await rig.route(subscribeFrame(channelId, BEFORE), { frameHandlers: chatFrames(failing) }),
      );
      expect(rig.bus.size()).toEqual({ topics: 1, sockets: 1 });
      rig.hub.closed('s1');
    });
  });

  /**
   * The subscription is authorised, then the member is removed and told, then the
   * replay is read: it can carry what was written after the removal. It must not
   * reach the socket — and the notice, which is queued behind the replay, still does.
   */
  test('a replay read after a revocation does not carry that channel’s messages to the socket', async () => {
    await withRollback(async (db) => {
      const alice = await aSignedInUser(db, clock, 'order-revoked');
      const channelId = await aChannel(db, alice);
      const rig = await aRig(db, alice);
      rig.bus.subscribe(userTopic(alice.userId), 's1');

      const before = messageId(new Date(NOW.getTime() + 1));
      await rig.route(sendFrame(channelId, before));
      const afterRevocation = messageId(new Date(NOW.getTime() + 2));
      const hooked: typeof missedIn = async (...args) => {
        // Removed, and told, between authorising the subscription and reading its replay.
        await publishAccessRevoked(rig.bus, clock, alice.userId, [channelId]);
        // A message written after the removal; the read below sees it.
        await rig.route(sendFrame(channelId, afterRevocation), {}, 'other');
        return await missedIn(...args);
      };

      const replies = await rig.route(subscribeFrame(channelId, BEFORE), {
        frameHandlers: chatFrames(hooked),
      });
      // The control: the replay as read does hold both messages.
      expect(idsOf(replies)).toEqual([before, afterRevocation]);
      rig.written.length = 0;
      rig.hub.reply('s1', replies);
      await rig.hub.settled();

      expect(idsOf(rig.written)).toEqual([]);
      expect(rig.written.map((f) => f.event)).toEqual(['ACK', 'ACCESS_REVOKED']);
      rig.hub.closed('s1');
    });
  });

  test('a message is stored and answered while its delivery waits, and stays so when the delivery fails', async () => {
    await withRollback(async (db) => {
      const alice = await aSignedInUser(db, clock, 'order-apart');
      const channelId = await aChannel(db, alice);
      const asked = Promise.withResolvers<undefined>();
      const fail = Promise.withResolvers<never>();
      const held = db.withPlugin({
        transformQuery: (args) => args.node,
        transformResult: async () => {
          asked.resolve(undefined);
          return await fail.promise;
        },
      });
      const rig = await aRig(db, alice, held);
      rig.hub.reply('s1', await rig.route(subscribeFrame(channelId, BEFORE)));
      const id = messageId(NOW);
      expect(await rig.route(sendFrame(channelId, id))).toMatchObject([
        { event: 'ACK', data: { id } },
      ]);
      await asked.promise;
      const stored = async (): Promise<string[]> =>
        (await db.selectFrom('messages').select('id').where('id', '=', id).execute()).map(
          (row) => row.id,
        );
      expect(await stored()).toEqual([id]);
      expect(rig.closed).toEqual([]);

      // A server that stops waits for the delivery it began.
      let drained = false;
      const settled = rig.hub.settled().then(() => {
        drained = true;
      });
      await Promise.resolve();
      expect(drained).toBe(false);
      fail.reject(new Error('the database went away'));
      await settled;
      expect(idsOf(rig.written)).toEqual([]);
      expect(rig.closed).toEqual([CLOSE_CODES.RESYNC]);
      expect(await stored()).toEqual([id]);
      rig.hub.closed('s1');
    });
  });
});
