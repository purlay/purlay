/**
 * The socket door's open, when the identity cannot be read.
 *
 * Admission checked the session before the socket was bound; the read that
 * resolves the identity on open can still fail (the database went away between
 * the two). Left to throw, the framework answered with a raw `{"error":…}` body
 * that is not a frame — which the client takes for a malformed one and reconnects
 * into at once.
 */
import { nobodyActive } from '../../platform/attention';
import { describe, expect, test } from 'bun:test';
import { DatabaseUnavailableError } from '@purlay/db';
import { CLOSE_CODES, ServerFrame } from '@purlay/types';
import { Value } from '@sinclair/typebox/value';
import { SESSION_COOKIE } from '../../platform/cookies';
import { fixedClock } from '../../platform/clock';
import {
  aDatabaseThatMustNotBeTouched,
  anAuthThatMustNotBeTouched,
  aRecordingLogger,
  testConfig,
} from '../../testing/doubles';
import { inProcessRateLimiter, SOCKET_FRAME_BUDGET } from '../../realtime/rate-limiter';
import { offlinePresence } from '../../realtime/online';
import type { Auth } from '../../modules/auth/better-auth';
import { NO_SESSION_LIFETIME } from '../../modules/auth/session-lifetime';
import type { FrameProjection } from '../../platform/ports/channel-delivery';
import type { PresenceAnnouncer } from '../../platform/ports/presence';
import { inProcessBackplane, type Backplane, type InspectableEventBus } from '../../realtime/bus';
import { channelTopic } from '../../platform/events';
import { createSocketLifecycle, type SocketDependencies } from './socket';

const clock = fixedClock(new Date('2026-09-09T12:00:00.000Z'));

const opening = async (
  failure: Error,
): Promise<{ sent: unknown[]; closed: { code: number; reason: string }[]; logged: unknown[] }> => {
  const { log, lines } = aRecordingLogger();
  const lifecycle = createSocketLifecycle({
    config: testConfig(),
    // The read that fails is the session's: the seam is where the database is first reached.
    auth: anAuthThatMustNotBeTouched(failure),
    database: aDatabaseThatMustNotBeTouched(failure),
    clock,
    log,
    userWrites: inProcessRateLimiter(clock, SOCKET_FRAME_BUDGET),
    attention: nobodyActive,
    frameProjection: undefined,
  });
  const sent: unknown[] = [];
  const closed: { code: number; reason: string }[] = [];
  await lifecycle.open({
    id: 's1',
    raw: Object.assign(
      {
        send: (payload: string): number => {
          sent.push(JSON.parse(payload));
          return payload.length;
        },
      },
      { getBufferedAmount: (): number => 0 },
    ),
    data: {
      request: new Request('https://purlay.test/ws', {
        headers: { cookie: `${SESSION_COOKIE}=a-token` },
      }),
    },
    close: (code, reason) => {
      closed.push({ code, reason });
    },
  });
  return { sent, closed, logged: lines.filter((line) => line['msg'] === 'socket failed to open') };
};

describe('a socket whose identity cannot be read when it opens', () => {
  test('refuses a transport that cannot report its actual buffered bytes', async () => {
    const { log } = aRecordingLogger();
    const lifecycle = createSocketLifecycle({
      config: testConfig(),
      auth: anAuthThatMustNotBeTouched(),
      database: aDatabaseThatMustNotBeTouched(),
      clock,
      log,
      userWrites: inProcessRateLimiter(clock, SOCKET_FRAME_BUDGET),
      attention: nobodyActive,
      frameProjection: undefined,
    });
    const closed: number[] = [];
    const sent: unknown[] = [];
    try {
      await lifecycle.open({
        id: 'unbounded-transport',
        raw: {
          send: (text: string): number => {
            sent.push(JSON.parse(text));
            return text.length;
          },
        },
        data: { request: new Request('https://purlay.test/ws') },
        close: (code): void => {
          closed.push(code);
        },
      });
      expect(sent).toMatchObject([{ event: 'ERROR', data: { code: 'INTERNAL' } }]);
      expect(closed).toEqual([CLOSE_CODES.INTERNAL]);
    } finally {
      lifecycle.closeAll();
    }
  });

  test('is told in a frame from the contract and closed with the code that says why', async () => {
    const { sent, closed, logged } = await opening(new Error('the connection reset'));

    expect(sent).toHaveLength(1);
    // Every frame on the wire is one the contract declares.
    expect(Value.Check(ServerFrame, sent[0])).toBe(true);
    expect(sent[0]).toMatchObject({ event: 'ERROR', data: { code: 'INTERNAL' } });
    expect(closed).toEqual([{ code: CLOSE_CODES.INTERNAL, reason: 'failed-to-open' }]);
    // The cause is written once, for the operator; the client is told nothing of it.
    expect(logged).toHaveLength(1);
    expect(JSON.stringify(sent)).not.toContain('connection reset');
  });

  test('a database that is out of connections is a try-again-later, not an internal error', async () => {
    const { sent, closed } = await opening(new DatabaseUnavailableError(new Error('pool')));

    expect(Value.Check(ServerFrame, sent[0])).toBe(true);
    expect(sent[0]).toMatchObject({ event: 'ERROR', data: { code: 'DATABASE_UNAVAILABLE' } });
    expect(closed).toEqual([{ code: CLOSE_CODES.TOO_BUSY, reason: 'failed-to-open' }]);
  });
});

describe('an open socket', () => {
  /** A connection whose session was signed out between the upgrade and the read that opens it. */
  const signedOut = async (
    more: Partial<Pick<SocketDependencies, 'backplane' | 'frameProjection'>> = {},
  ): Promise<{
    readonly lifecycle: ReturnType<typeof createSocketLifecycle>;
    readonly socket: Parameters<ReturnType<typeof createSocketLifecycle>['open']>[0];
    readonly sent: unknown[];
    readonly closed: { code: number; reason: string }[];
  }> => {
    const auth = {
      api: { getSession: () => Promise.resolve(null) },
      sessionHeaders: (headers: Headers) => Promise.resolve(headers),
      sessionLifetime: NO_SESSION_LIFETIME,
    } as unknown as Auth;
    const lifecycle = createSocketLifecycle({
      config: testConfig(),
      auth,
      database: aDatabaseThatMustNotBeTouched(),
      clock,
      log: aRecordingLogger().log,
      userWrites: inProcessRateLimiter(clock, SOCKET_FRAME_BUDGET),
      attention: nobodyActive,
      frameProjection: undefined,
      ...more,
    });
    const sent: unknown[] = [];
    const closed: { code: number; reason: string }[] = [];
    const socket = {
      id: 's1',
      raw: Object.assign(
        {
          send: (payload: string): number => {
            sent.push(JSON.parse(payload));
            return payload.length;
          },
        },
        { getBufferedAmount: (): number => 0 },
      ),
      data: { request: new Request('https://purlay.test/ws') },
      close: (code: number, reason: string): void => {
        closed.push({ code, reason });
      },
    };
    await lifecycle.open(socket);
    return { lifecycle, socket, sent, closed };
  };

  test('whose session has ended is served no frame: it is closed as signed out, and nothing is read for it', async () => {
    const { lifecycle, socket, sent, closed } = await signedOut();
    const told = sent.length;
    const before = closed.length;
    lifecycle.message(socket, { id: crypto.randomUUID(), op: 'PING', payload: {} });
    await lifecycle.settled();
    expect(sent).toHaveLength(told);
    expect(closed.slice(before)).toEqual([
      { code: CLOSE_CODES.SESSION_ENDED, reason: 'signed-out' },
    ]);
    lifecycle.closeAll();
  });

  test('is told to come back when the shared bus may have missed frames, so it replays them from its cursors', async () => {
    let missed: (() => void) | undefined;
    const shared = inProcessBackplane();
    const backplane: Backplane = {
      ...shared,
      node: (deliver, log, onGap) => {
        missed = onGap;
        return shared.node(deliver, log, onGap);
      },
    };
    const { lifecycle, closed } = await signedOut({ backplane });
    const before = closed.length;
    missed?.();
    expect(closed.slice(before)).toEqual([{ code: CLOSE_CODES.RESTARTING, reason: 'resync' }]);
    lifecycle.closeAll();
  });

  test('hears nothing more of a channel once its access to it is revoked, whichever node said so', async () => {
    let bus: InspectableEventBus | undefined;
    const shared = inProcessBackplane();
    const backplane: Backplane = {
      node: (deliver, log, onGap) => {
        bus = shared.node(deliver, log, onGap);
        return bus;
      },
    };
    const { lifecycle } = await signedOut({ backplane });
    const [kept, revoked] = [crypto.randomUUID(), crypto.randomUUID()];
    bus?.subscribe(channelTopic(kept), 's1');
    bus?.subscribe(channelTopic(revoked), 's1');
    const before = bus?.size().topics ?? 0;
    const elsewhere = shared.node(() => undefined, aRecordingLogger().log);
    await elsewhere.publish(channelTopic(revoked), {
      event: 'ACCESS_REVOKED',
      data: { channelIds: [revoked] },
      ts: clock.now().getTime(),
    });
    expect(bus?.size().topics).toBe(before - 1);
    // The one that went is the revoked one: listening to the other again adds nothing.
    expect(bus?.subscribe(channelTopic(kept), 's1')).toBe(false);
    expect(bus?.subscribe(channelTopic(revoked), 's1')).toBe(true);
    lifecycle.closeAll();
  });

  test('has its frames checked by how long a session lives now, not when the server started', async () => {
    let lifetime: Parameters<FrameProjection>[0]['lifetime'] | undefined;
    const frameProjection: FrameProjection = (source) => {
      lifetime = source.lifetime;
      const unasked = (): Promise<never> => Promise.reject(new Error('no frame was sent'));
      return { companyFrame: unasked, workspaceFrame: unasked };
    };
    const { lifecycle } = await signedOut({ frameProjection });
    expect(lifetime?.()).toEqual(NO_SESSION_LIFETIME);
    lifecycle.closeAll();
  });
});

describe('a socket that closes', () => {
  test('says what its frame budget met: frames, the busiest second, refusals (O-4)', () => {
    const { log, lines } = aRecordingLogger();
    const lifecycle = createSocketLifecycle({
      config: testConfig(),
      auth: anAuthThatMustNotBeTouched(),
      database: aDatabaseThatMustNotBeTouched(new Error('unused')),
      clock,
      log,
      userWrites: inProcessRateLimiter(clock, SOCKET_FRAME_BUDGET),
      attention: nobodyActive,
      frameProjection: undefined,
    });
    lifecycle.close(
      {
        id: 's9',
        raw: Object.assign({ send: (): number => 0 }, { getBufferedAmount: (): number => 0 }),
        data: { request: new Request('https://purlay.test/ws') },
        close: () => undefined,
      },
      1000,
    );
    expect(lines.find((line) => line['msg'] === 'socket closed')).toMatchObject({
      socketId: 's9',
      closeCode: 1000,
      frames: 0,
      peakPerSecond: 0,
      refused: 0,
    });
  });
});

describe('who is online, in a process that does not run chat', () => {
  const announcePresence: PresenceAnnouncer = () => Promise.resolve();
  const lifecycleWith = (
    closedEvent?: (event: string) => boolean,
    announced = true,
  ): ReturnType<typeof createSocketLifecycle> => {
    const { log } = aRecordingLogger();
    const dependencies: SocketDependencies = {
      config: testConfig(),
      auth: anAuthThatMustNotBeTouched(),
      database: aDatabaseThatMustNotBeTouched(),
      clock,
      log,
      userWrites: inProcessRateLimiter(clock, SOCKET_FRAME_BUDGET),
      attention: nobodyActive,
      frameProjection: undefined,
      ...(closedEvent === undefined ? {} : { closedEvent }),
      ...(announced ? { announcePresence } : {}),
    };
    return createSocketLifecycle(dependencies);
  };

  test('is nobody, where no module announces presence: the node counts none and tells none', () => {
    expect(lifecycleWith(undefined, false).online).toBe(offlinePresence);
  });

  test('is nobody, when the news of presence is closed: the node counts none and tells none', () => {
    const lifecycle = lifecycleWith((event) => event === 'PRESENCE');
    expect(lifecycle.online).toBe(offlinePresence);
  });

  test('is counted as before where presence is open, and where another event only is closed', () => {
    for (const closedEvent of [undefined, (event: string): boolean => event === 'TYPING']) {
      const lifecycle = lifecycleWith(closedEvent);
      expect(lifecycle.online).not.toBe(offlinePresence);
      lifecycle.online.stop();
    }
  });
});
