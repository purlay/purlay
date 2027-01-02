/**
 * The sockets of a suspended workspace (D-569): what is told inside no longer arrives, the members' tabs are told to read
 * their workspaces again, each frame a client may send is refused or comes to nothing, and the connections stay, for the
 * other workspaces of who holds them.
 *
 * @needs-modules chat
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  CLONE_HOOK_MS,
  cloneIntegrationDatabase,
  DROP_HOOK_MS,
  type ClonedDatabase,
} from '@purlay/db';
import { messageId, parseServerMessage, type ServerFrame } from '@purlay/types';
import { liveChannelScope } from '../../features/chat/channels/live-history';
import { requireChannelById } from '../../features/chat/channels/guard';
import { systemClock } from '../../platform/clock';
import { channelTopic } from '../../platform/events';
import {
  aLinkServer,
  call,
  ORIGIN,
  type LinkPerson,
  type LinkTestServer,
} from '../../testing/password-link-server';
import { untilOpen } from '../../testing/socket-open';
import {
  aSuspensionWorld,
  markSuspended,
  REASON,
  restore,
  suspend,
  type SuspensionWorld,
} from '../../testing/suspension-world';

let cloned: ClonedDatabase;
let server: LinkTestServer;
let port = 0;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  server = aLinkServer(cloned.db);
  port = server.app.listen(0);
}, CLONE_HOOK_MS);

afterAll(async () => {
  await server.app.stop();
  await cloned.drop();
}, DROP_HOOK_MS);

const ANSWER_MS = 4_000;

interface Client {
  /** What the server wrote since the last call, presence aside, up to the answer to a ping sent now: a socket keeps its order. */
  readonly heard: () => Promise<readonly ServerFrame[]>;
  /** Sends one, and answers what was heard by the time the server had dealt with it. */
  readonly send: (op: string, payload: unknown, id?: string) => Promise<readonly ServerFrame[]>;
  readonly isOpen: () => boolean;
  readonly close: () => void;
}

const connect = async (person: LinkPerson): Promise<Client> => {
  const socket = new WebSocket(`ws://localhost:${String(port)}/ws`, {
    headers: { cookie: person.cookie, origin: ORIGIN },
  } as unknown as string[]);
  let frames: ServerFrame[] = [];
  let asked: { readonly id: string; readonly answered: () => void } | undefined;
  socket.addEventListener('message', (event) => {
    const parsed = parseServerMessage(String(event.data));
    if (parsed.kind !== 'frame') return;
    if (parsed.frame.event === 'PONG') {
      if (asked?.id === parsed.frame.refId) asked?.answered();
    } else if (parsed.frame.event !== 'PRESENCE') frames.push(parsed.frame);
  });
  await untilOpen(socket);
  const heard = async (): Promise<readonly ServerFrame[]> => {
    await server.app.settled();
    const id = messageId(systemClock.now());
    await new Promise<void>((resolve, reject) => {
      const late = setTimeout(() => {
        reject(new Error('no answer to a ping'));
      }, ANSWER_MS);
      asked = {
        id,
        answered: (): void => {
          clearTimeout(late);
          resolve();
        },
      };
      socket.send(JSON.stringify({ id, op: 'PING', payload: {} }));
    });
    const seen = frames;
    frames = [];
    return seen;
  };
  await heard();
  return {
    heard,
    send: async (
      op,
      payload,
      id = messageId(systemClock.now()),
    ): Promise<readonly ServerFrame[]> => {
      socket.send(JSON.stringify({ id, op, payload }));
      return await heard();
    },
    isOpen: (): boolean => socket.readyState === WebSocket.OPEN,
    close: (): void => {
      socket.close();
    },
  };
};

interface Live extends SuspensionWorld {
  readonly channelId: string;
  /** The member's, subscribed to the channel. */
  readonly client: Client;
  readonly say: (content: string) => Promise<number>;
}

const toChannel = (channelId: string): unknown => ({
  channels: [{ channelId, afterMessageId: null }],
});

const live = async (): Promise<Live> => {
  const world = await aSuspensionWorld(server);
  const { owner, member, workspaceId } = world;
  const made = await call(server, 'POST', `/api/workspaces/${workspaceId}/channels`, {
    cookie: owner.cookie,
    body: { name: 'ops' },
  });
  const { id: channelId } = (await made.json()) as { id: string };
  expect(
    (await call(server, 'POST', `/api/channels/${channelId}/join`, { cookie: member.cookie })).ok,
  ).toBe(true);
  const client = await connect(member);
  expect(events(await client.send('SUBSCRIBE', toChannel(channelId)))).not.toContain(
    'ERROR CHANNEL_NOT_FOUND',
  );
  return {
    ...world,
    channelId,
    client,
    say: async (content) =>
      (
        await call(server, 'POST', `/api/channels/${channelId}/messages`, {
          cookie: owner.cookie,
          body: { id: messageId(systemClock.now()), content },
        })
      ).status,
  };
};

const events = (frames: readonly ServerFrame[]): readonly string[] =>
  frames.map((frame) => (frame.event === 'ERROR' ? `ERROR ${frame.data.code}` : frame.event));

describe('integration: the sockets of a suspended workspace', () => {
  test('are told to read again and hear nothing more of it, and stay open', async () => {
    const world = await live();
    const { client, channelId, workspaceId } = world;
    try {
      expect(await world.say('before')).toBe(201);
      expect(events(await client.heard())).toContain('MESSAGE_CREATED');
      expect((await suspend(server, world)).status).toBe(204);
      const told = await client.heard();
      expect(events(told)).toContain('WORKSPACE_UPDATED');
      expect(JSON.stringify(told)).not.toContain(REASON);
      // Said as another node would that had not heard of it: what stood there before is cut off here.
      expect(
        server.published.some(
          ([topic, frame]) => frame.event === 'ACCESS_REVOKED' && topic === channelTopic(channelId),
        ),
      ).toBe(true);
      expect(await world.say('during')).toBe(404);
      await client.heard();
      expect(client.isOpen()).toBe(true);

      expect((await restore(server, world)).status).toBe(204);
      expect(events(await client.heard())).toContain('WORKSPACE_UPDATED');
      expect(events(await client.send('SUBSCRIBE', toChannel(channelId)))).not.toContain(
        'ERROR CHANNEL_NOT_FOUND',
      );
      expect(await world.say('after')).toBe(201);
      expect(events(await client.heard())).toContain('MESSAGE_CREATED');
      expect(events(await client.send('ACTIVE', { workspaceId }))).toEqual([]);
    } finally {
      client.close();
    }
  });

  const closed = async (): Promise<Live> => {
    const world = await live();
    // In the row alone: what the frame asks is asked of the database, whoever heard of it.
    await markSuspended(cloned.db, world.workspaceId, server.clock.now());
    return world;
  };

  test('ACTIVE is refused with the reason', async () => {
    const { client, workspaceId } = await closed();
    try {
      const frames = await client.send('ACTIVE', { workspaceId });
      expect(events(frames)).toEqual(['ERROR WORKSPACE_SUSPENDED']);
      expect(frames[0]?.data).toMatchObject({ details: { workspaceId, reason: REASON } });
    } finally {
      client.close();
    }
  });

  test('SUBSCRIBE finds no channel', async () => {
    const { client, channelId } = await closed();
    try {
      const frames = await client.send('SUBSCRIBE', toChannel(channelId));
      expect(events(frames)).toContain('ERROR CHANNEL_NOT_FOUND');
      expect(JSON.stringify(frames)).not.toContain(REASON);
    } finally {
      client.close();
    }
  });

  test('MESSAGE_SEND finds no channel, and writes nothing', async () => {
    const { client, channelId } = await closed();
    try {
      const frames = await client.send('MESSAGE_SEND', { channelId, content: 'late' });
      expect(events(frames)).toEqual(['ERROR CHANNEL_NOT_FOUND']);
      expect(
        await cloned.db
          .selectFrom('messages')
          .select('id')
          .where('channel_id', '=', channelId)
          .execute(),
      ).toEqual([]);
    } finally {
      client.close();
    }
  });

  test('TYPING is told to nobody', async () => {
    const { client, channelId } = await closed();
    try {
      const before = server.published.length;
      expect(events(await client.send('TYPING', { channelId }))).toEqual([
        'ERROR CHANNEL_NOT_FOUND',
      ]);
      expect(server.published.slice(before).map(([, frame]) => frame.event)).not.toContain(
        'TYPING',
      );
    } finally {
      client.close();
    }
  });

  test('a subscription asked again at a guest’s end is over while it is suspended, and no failure', async () => {
    const { client, channelId, member, workspaceId } = await live();
    client.close();
    const context = await requireChannelById(cloned.db, member.userId, channelId);
    const { expiry } = liveChannelScope()(cloned.db, context);
    const signal = new AbortController().signal;
    expect(await expiry?.recheck(signal)).toBe(true);
    await markSuspended(cloned.db, workspaceId, server.clock.now());
    expect(await expiry?.recheck(signal)).toBe(false);
  });
});
