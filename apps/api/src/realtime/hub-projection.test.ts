/**
 * What the hub does with the answer of the module that checks each live frame before a socket writes it
 * (`platform/ports/channel-delivery.ts`): a frame narrowed, dropped or refused, a session or an access that ended while it was
 * asked, and an answer that never comes right. What chat answers is chat's to test (`features/chat/channels/`). And how a
 * connection ends with its session, and with the process.
 */
import { describe, expect, jest, test } from 'bun:test';
import { CLOSE_CODES, type ServerFrame } from '@purlay/types';
import type { Auth } from '../modules/auth/better-auth';
import { SESSION_CLOCK } from '../modules/auth/sessions';
import { fixedClock } from '../platform/clock';
import { COMPANY_SESSION_COOKIE, SESSION_COOKIE } from '../platform/cookies';
import { AppError } from '../platform/errors';
import { createLogger } from '../platform/logging';
import { DEFAULT_DEADLINE_MS } from '../platform/request-deadline';
import type {
  CompanyFrameProjector,
  WorkspaceFrameProjector,
} from '../platform/ports/channel-delivery';
import {
  createSocketHub,
  HELD_FRAMES_MAX,
  OUTBOUND_HIGH_WATER_MARK,
  type HubOptions,
  type SocketHub,
} from './hub';

const clock = fixedClock(new Date('2026-11-10T00:00:00Z'));
const ts = clock.now().getTime();
const USER = '11111111-1111-4111-8111-1111111111a1';
const SESSION = '11111111-1111-4111-8111-1111111111b1';
const COMPANY = '11111111-1111-4111-8111-1111111111c1';
const ELSEWHERE = '11111111-1111-4111-8111-1111111111c2';
const CHANNEL = '11111111-1111-4111-8111-1111111111d1';
const OTHER_CHANNEL = '11111111-1111-4111-8111-1111111111d2';

const revision = (channelId: string, content: string): ServerFrame => ({
  event: 'MESSAGE_REVISED',
  data: {
    channelId,
    messageId: '11111111-1111-4111-8111-1111111111e1',
    parentId: null,
    content,
    editedAt: null,
    deletedAt: null,
    mentions: [],
  },
  version: 1,
  ts,
});
const personal: ServerFrame = {
  event: 'NOTIFICATIONS_UPDATED',
  data: { workspaceId: COMPANY },
  ts,
};
const accessRequired = (): AppError =>
  new AppError({
    code: 'WORKSPACE_ACCESS_REQUIRED',
    message: 'Complete this workspace’s sign-in requirements.',
    details: { workspaceId: COMPANY },
  });

const SESSION_LASTS_MS = 60_000;

/** Sessions as the hub asks for them: one person's, of a company's workspace or of none, until `end`. */
const sessions = (
  companyWorkspaceId: string | undefined,
): { readonly auth: Auth; readonly end: () => void } => {
  let live = true;
  // By the clock sessions are judged by: a session just used is not written to when it is read.
  const at = SESSION_CLOCK.now();
  const auth: Pick<Auth, 'sessionHeaders' | 'sessionAuthority' | 'sessionLifetime'> & {
    readonly api: { readonly getSession: () => Promise<unknown> };
  } = {
    sessionHeaders: (headers) => Promise.resolve(headers),
    sessionAuthority: (): ReturnType<Auth['sessionAuthority']> =>
      Promise.resolve(
        live ? (companyWorkspaceId === undefined ? {} : { companyWorkspaceId }) : undefined,
      ),
    sessionLifetime: { sessionIdleTimeoutHours: null, sessionMaxAgeDays: null },
    api: {
      getSession: () =>
        Promise.resolve({
          session: {
            id: SESSION,
            createdAt: at,
            updatedAt: at,
            expiresAt: new Date(at.getTime() + SESSION_LASTS_MS),
          },
          user: { id: USER, deletedAt: null, suspendedAt: null, admissionState: 'approved' },
        }),
    },
  };
  return {
    auth: auth as unknown as Auth,
    end: (): void => {
      live = false;
    },
  };
};

interface Open {
  readonly hub: SocketHub;
  readonly sent: ServerFrame[];
  readonly closes: number[];
  readonly left: string[];
  readonly endSession: () => void;
  /** What the hub asked to be called later, and after how long. */
  readonly timers: { readonly call: () => void; readonly ms: number }[];
}

/** One open connection, whose frames are asked of `projectors`. */
const connected = async (
  projectors: Pick<HubOptions, 'companyFrame' | 'workspaceFrame'>,
  company?: string,
): Promise<Open> => {
  const sent: ServerFrame[] = [];
  const closes: number[] = [];
  const left: string[] = [];
  const timers: Open['timers'] = [];
  const { auth, end } = sessions(company);
  const hub = createSocketHub(auth, clock, {
    ...projectors,
    log: createLogger({ level: 'silent' }),
    leave: (channelId) => {
      left.push(channelId);
    },
    listen: () => undefined,
    timers: { set: (call, ms) => timers.push({ call, ms }), clear: () => undefined },
  });
  const cookie = company === undefined ? SESSION_COOKIE : COMPANY_SESSION_COOKIE;
  const identity = await hub.opened(
    's',
    {
      send: (payload) => {
        sent.push(JSON.parse(payload) as ServerFrame);
        return payload.length;
      },
      buffered: () => 0,
      close: (code) => {
        closes.push(code);
      },
    },
    new Request('https://purlay.test/ws', { headers: { cookie: `${cookie}=a-token` } }),
  );
  expect(identity?.sessionId).toBe(SESSION);
  return { hub, sent, closes, left, endSession: end, timers };
};

describe('a check that never answers', () => {
  /** A question nobody answers, and the signal it was asked with. */
  const unanswered = (): {
    readonly asked: Promise<AbortSignal>;
    readonly ask: (signal: AbortSignal) => Promise<never>;
  } => {
    const { promise, resolve } = Promise.withResolvers<AbortSignal>();
    return {
      asked: promise,
      ask: (signal): Promise<never> => {
        resolve(signal);
        return new Promise<never>(() => undefined);
      },
    };
  };

  test.each([
    [
      'the channel’s own',
      async (ask: (signal: AbortSignal) => Promise<never>): Promise<Open> => {
        const open = await connected({});
        open.hub.restrictChannel?.('s', CHANNEL, {
          key: 'channel',
          expiresAt: null,
          accepts: (_frame, signal) => ask(signal),
        });
        return open;
      },
    ],
    [
      'the workspace’s projector',
      (ask: (signal: AbortSignal) => Promise<never>): Promise<Open> =>
        connected({ workspaceFrame: (_identity, _channels, _frame, signal) => ask(signal) }),
    ],
    [
      'the company’s projector',
      (ask: (signal: AbortSignal) => Promise<never>): Promise<Open> =>
        connected({ companyFrame: (_identity, _frame, signal) => ask(signal) }, COMPANY),
    ],
  ] as const)(
    '%s is given up at the request deadline: the frame is not written and the connection resyncs',
    async (_which, open) => {
      const { asked, ask } = unanswered();
      const { hub, sent, closes } = await open(ask);
      jest.useFakeTimers();
      try {
        hub.deliver('s', revision(CHANNEL, 'never checked'));
        const signal = await asked;
        jest.advanceTimersByTime(DEFAULT_DEADLINE_MS - 1);
        expect({ aborted: signal.aborted, closes }).toEqual({ aborted: false, closes: [] });
        jest.advanceTimersByTime(1);
        await hub.settled();
        expect(signal.aborted).toBe(true);
      } finally {
        jest.useRealTimers();
      }
      expect({ sent, closes }).toEqual({ sent: [], closes: [CLOSE_CODES.RESYNC] });
    },
  );
});

describe('a frame asked of the workspace’s projector', () => {
  const inWorkspace = (hub: SocketHub, channelId: string, workspaceId: string): void => {
    hub.restrictChannel?.('s', channelId, {
      key: channelId,
      expiresAt: null,
      expiry: { workspaceId, recheck: () => Promise.resolve(true) },
      accepts: () => Promise.resolve(true),
    });
  };

  test('is written as the projector answers it, and it is asked as the session the socket was opened with', async () => {
    const asked: Parameters<WorkspaceFrameProjector>[] = [];
    const { hub, sent } = await connected({
      workspaceFrame: (...question) => {
        asked.push(question);
        return Promise.resolve({ frame: revision(CHANNEL, 'narrowed') });
      },
    });
    inWorkspace(hub, CHANNEL, COMPANY);
    hub.deliver('s', revision(CHANNEL, 'all of it'));
    await hub.settled();
    expect(sent).toEqual([revision(CHANNEL, 'narrowed')]);
    expect(asked.map(([identity, channels, frame]) => ({ identity, channels, frame }))).toEqual([
      {
        identity: { sessionId: SESSION, userId: USER },
        channels: [CHANNEL],
        frame: revision(CHANNEL, 'all of it'),
      },
    ]);
  });

  test('is dropped when there is nothing of it to show, and the connection stays', async () => {
    const { hub, sent, closes } = await connected({
      workspaceFrame: () => Promise.resolve({ frame: undefined }),
    });
    hub.deliver('s', personal);
    await hub.settled();
    expect({ sent, closes }).toEqual({ sent: [], closes: [] });
  });

  test('an answer to start again is written and the connection is closed to resync', async () => {
    const restart: ServerFrame = {
      event: 'WORKSPACE_UPDATED',
      data: { workspaceId: COMPANY, accessChanged: true },
      ts,
    };
    const { hub, sent, closes } = await connected({
      workspaceFrame: () => Promise.resolve({ restart }),
    });
    hub.deliver('s', personal);
    await hub.settled();
    expect({ sent, closes }).toEqual({ sent: [restart], closes: [CLOSE_CODES.RESYNC] });
  });

  test('a workspace that refuses the session loses its channels, says so once, and leaves the others', async () => {
    const { hub, sent, closes, left } = await connected({
      workspaceFrame: (_identity, _channels, frame) =>
        Promise.resolve(
          frame.event === 'MESSAGE_REVISED' && frame.data.channelId === OTHER_CHANNEL
            ? { frame }
            : { workspaceId: COMPANY, channelIds: [CHANNEL] },
        ),
    });
    inWorkspace(hub, CHANNEL, COMPANY);
    inWorkspace(hub, OTHER_CHANNEL, ELSEWHERE);
    hub.deliver('s', revision(CHANNEL, 'refused'));
    hub.deliver('s', personal);
    hub.deliver('s', revision(OTHER_CHANNEL, 'another workspace’s'));
    await hub.settled();
    expect(sent).toEqual([
      {
        event: 'ERROR',
        workspaceId: COMPANY,
        ts,
        data: {
          code: 'WORKSPACE_ACCESS_REQUIRED',
          message: 'Complete this workspace’s sign-in requirements.',
          details: { workspaceId: COMPANY },
        },
      },
      revision(OTHER_CHANNEL, 'another workspace’s'),
    ]);
    expect(new Set(left)).toEqual(new Set([CHANNEL]));
    expect(closes).toEqual([]);
  });

  test('an access that changed is a hint to subscribe again, not a refusal', async () => {
    const { hub, sent, closes, left } = await connected({
      workspaceFrame: () =>
        Promise.resolve({ workspaceId: COMPANY, channelIds: [CHANNEL], changed: true }),
    });
    inWorkspace(hub, CHANNEL, COMPANY);
    hub.deliver('s', revision(CHANNEL, 'under the old access'));
    await hub.settled();
    expect(sent).toEqual([
      { event: 'WORKSPACE_UPDATED', ts, data: { workspaceId: COMPANY, accessChanged: true } },
    ]);
    expect({ left, closes }).toEqual({ left: [CHANNEL], closes: [] });
  });

  test('a hint that access changed ends only that workspace’s subscriptions', async () => {
    const { hub, sent, closes, left } = await connected({
      workspaceFrame: (_identity, _channels, frame) => Promise.resolve({ frame }),
    });
    inWorkspace(hub, CHANNEL, COMPANY);
    inWorkspace(hub, OTHER_CHANNEL, ELSEWHERE);
    const hint: ServerFrame = {
      event: 'WORKSPACE_UPDATED',
      data: { workspaceId: COMPANY, accessChanged: true },
      ts,
    };
    hub.deliver('s', hint);
    hub.deliver('s', revision(OTHER_CHANNEL, 'still heard'));
    await hub.settled();
    expect(sent).toEqual([hint, revision(OTHER_CHANNEL, 'still heard')]);
    expect({ left, closes }).toEqual({ left: [CHANNEL], closes: [] });
  });

  test('a projector that fails closes the connection to resync, and nothing is written', async () => {
    const { hub, sent, closes } = await connected({
      workspaceFrame: () => Promise.reject(new Error('the database went away')),
    });
    hub.deliver('s', personal);
    await hub.settled();
    expect({ sent, closes }).toEqual({ sent: [], closes: [CLOSE_CODES.RESYNC] });
  });

  test('an answer for a connection that closed while it was asked is written nowhere', async () => {
    const answer = Promise.withResolvers<{ readonly frame: ServerFrame }>();
    const { hub, sent, closes } = await connected({ workspaceFrame: () => answer.promise });
    hub.deliver('s', personal);
    hub.closed('s');
    answer.resolve({ frame: personal });
    await hub.settled();
    expect({ sent, closes }).toEqual({ sent: [], closes: [] });
  });

  test('an access refused at a guest’s deadline takes the workspace’s channels, not the connection', async () => {
    let now = clock.now();
    const moving = { now: (): Date => now };
    const sent: ServerFrame[] = [];
    const closes: number[] = [];
    const hub = createSocketHub(sessions(undefined).auth, moving, {
      log: createLogger({ level: 'silent' }),
      leave: () => undefined,
      listen: () => undefined,
      timers: { set: () => 0, clear: () => undefined },
    });
    await hub.opened(
      's',
      {
        send: (payload) => {
          sent.push(JSON.parse(payload) as ServerFrame);
          return payload.length;
        },
        buffered: () => 0,
        close: (code) => {
          closes.push(code);
        },
      },
      new Request('https://purlay.test/ws', { headers: { cookie: `${SESSION_COOKIE}=a-token` } }),
    );
    hub.restrictChannel?.('s', CHANNEL, {
      key: 'guest',
      expiresAt: ts + 1,
      expiry: { workspaceId: COMPANY, recheck: () => Promise.reject(accessRequired()) },
      accepts: () => Promise.resolve(true),
    });
    now = new Date(ts + 1_000);
    hub.deliver('s', revision(CHANNEL, 'too late'));
    await hub.settled();
    expect(sent).toMatchObject([
      { event: 'ERROR', workspaceId: COMPANY, data: { code: 'WORKSPACE_ACCESS_REQUIRED' } },
    ]);
    expect(closes).toEqual([]);
  });
});

describe('a frame for a session of a company', () => {
  const asIs: CompanyFrameProjector = (_identity, frame) => Promise.resolve(frame);

  test('is written as the company’s projector answers it, in the order the frames came', async () => {
    const first = Promise.withResolvers<ServerFrame | undefined>();
    let asked = 0;
    const { hub, sent } = await connected(
      {
        companyFrame: (identity, frame) => {
          expect(identity).toEqual({ sessionId: SESSION, userId: USER, workspaceId: COMPANY });
          asked += 1;
          return asked === 1 ? first.promise : Promise.resolve(frame);
        },
      },
      COMPANY,
    );
    hub.deliver('s', revision(CHANNEL, 'all of it'));
    hub.deliver('s', personal);
    first.resolve(revision(CHANNEL, 'narrowed'));
    await hub.settled();
    expect(sent).toEqual([revision(CHANNEL, 'narrowed'), personal]);
  });

  test('is dropped when the company may not see it', async () => {
    const { hub, sent, closes } = await connected(
      { companyFrame: () => Promise.resolve(undefined) },
      COMPANY,
    );
    hub.deliver('s', personal);
    await hub.settled();
    expect({ sent, closes }).toEqual({ sent: [], closes: [] });
  });

  test('is not written when the session has ended, which is said and closes the connection', async () => {
    const { hub, sent, closes, endSession } = await connected({ companyFrame: asIs }, COMPANY);
    endSession();
    hub.deliver('s', personal);
    await hub.settled();
    expect(sent).toEqual([{ event: 'SESSION_ENDED', data: { reason: 'signed-out' }, ts }]);
    expect(closes).toEqual([CLOSE_CODES.SESSION_ENDED]);
  });

  test('a frame of the client’s after that session ended is nobody’s, and says why', async () => {
    const { hub, sent, closes, endSession } = await connected({ companyFrame: asIs }, COMPANY);
    expect(await hub.identity('s')).toMatchObject({ companyWorkspaceId: COMPANY });
    endSession();
    expect(await hub.identity('s')).toBeUndefined();
    expect(sent).toEqual([{ event: 'SESSION_ENDED', data: { reason: 'signed-out' }, ts }]);
    expect(closes).toEqual([CLOSE_CODES.SESSION_ENDED]);
  });

  test('a company that asks more of the session is said, and its channels are left', async () => {
    const { hub, sent, closes, left } = await connected(
      { companyFrame: () => Promise.reject(accessRequired()) },
      COMPANY,
    );
    hub.restrictChannel?.('s', CHANNEL, {
      key: 'channel',
      expiresAt: null,
      accepts: () => Promise.resolve(true),
    });
    hub.deliver('s', revision(CHANNEL, 'not yet'));
    await hub.settled();
    expect(sent).toMatchObject([
      { event: 'ERROR', workspaceId: COMPANY, data: { code: 'WORKSPACE_ACCESS_REQUIRED' } },
    ]);
    expect({ left, closes }).toEqual({ left: [CHANNEL], closes: [] });
  });

  test.each([
    ['fails', { companyFrame: (): Promise<never> => Promise.reject(new Error('gone')) }],
    ['is missing', {}],
  ] as const)(
    'a projector that %s closes the connection to resync, and nothing is written',
    async (_how, projectors) => {
      const { hub, sent, closes } = await connected(projectors, COMPANY);
      hub.deliver('s', personal);
      await hub.settled();
      expect({ sent, closes }).toEqual({ sent: [], closes: [CLOSE_CODES.RESYNC] });
    },
  );

  test('the frames waiting for an answer are bounded: past the mark the connection resyncs', async () => {
    const never = Promise.withResolvers<ServerFrame | undefined>();
    const { hub, sent, closes } = await connected({ companyFrame: () => never.promise }, COMPANY);
    const large = revision(CHANNEL, 'x'.repeat(OUTBOUND_HIGH_WATER_MARK / 2));
    hub.deliver('s', large);
    expect(closes).toEqual([]);
    hub.deliver('s', large);
    expect(closes).toEqual([CLOSE_CODES.RESYNC]);
    hub.deliver('s', personal);
    never.resolve(large);
    await hub.settled();
    expect({ sent, closes }).toEqual({ sent: [], closes: [CLOSE_CODES.RESYNC] });
  });

  test('live frames kept during a replay follow it, and are asked of the company then', async () => {
    const asked: string[] = [];
    const { hub, sent } = await connected(
      {
        companyFrame: (_identity, frame) => {
          asked.push(frame.event);
          return Promise.resolve(frame);
        },
      },
      COMPANY,
    );
    hub.hold('s');
    hub.deliver('s', personal);
    await hub.settled();
    expect(asked).toEqual([]);
    const ack: ServerFrame = { event: 'ACK', data: { channels: [] }, ts };
    hub.reply('s', [ack]);
    await hub.settled();
    expect(sent).toEqual([ack, personal]);
    expect(asked).toEqual(['ACK', 'NOTIFICATIONS_UPDATED']);
  });

  test('more live frames than a replay may keep close the connection to resync', async () => {
    const { hub, sent, closes } = await connected({ companyFrame: asIs }, COMPANY);
    hub.hold('s');
    for (let kept = 0; kept < HELD_FRAMES_MAX; kept += 1) hub.deliver('s', personal);
    expect(closes).toEqual([]);
    hub.deliver('s', personal);
    await hub.settled();
    expect({ sent, closes }).toEqual({ sent: [], closes: [CLOSE_CODES.RESYNC] });
  });

  test('with a workspace projector too, that one is asked and the company’s is not', async () => {
    const { hub, sent } = await connected(
      {
        companyFrame: () => Promise.reject(new Error('asked twice')),
        workspaceFrame: (identity, _channels, frame) => {
          expect(identity).toEqual({
            sessionId: SESSION,
            userId: USER,
            companyWorkspaceId: COMPANY,
          });
          return Promise.resolve({ frame });
        },
      },
      COMPANY,
    );
    hub.deliver('s', personal);
    await hub.settled();
    expect(sent).toEqual([personal]);
  });
});

describe('a connection ends', () => {
  const passing: Pick<HubOptions, 'workspaceFrame'> = {
    workspaceFrame: (_identity, _channels, frame) => Promise.resolve({ frame }),
  };

  test('when its session expires: it is told why, and then closed', async () => {
    const { sent, closes, timers, hub } = await connected(passing);
    expect(timers).toHaveLength(1);
    const [expiry] = timers;
    expect(expiry?.ms).toBeGreaterThan(0);
    expect(expiry?.ms).toBeLessThanOrEqual(SESSION_LASTS_MS);
    expect({ sent, closes }).toEqual({ sent: [], closes: [] });
    expiry?.call();
    await hub.settled();
    expect(sent).toEqual([{ event: 'SESSION_ENDED', data: { reason: 'expired' }, ts }]);
    expect(closes).toEqual([CLOSE_CODES.SESSION_ENDED]);
  });

  test('when the process does: every open one is closed, with the code it is given', async () => {
    const { closes, hub } = await connected(passing);
    hub.closeAll(CLOSE_CODES.RESTARTING, 'restarting');
    expect(closes).toEqual([CLOSE_CODES.RESTARTING]);
    hub.closed('s');
    hub.closeAll(CLOSE_CODES.RESTARTING, 'restarting');
    expect(closes).toHaveLength(1);
  });
});
