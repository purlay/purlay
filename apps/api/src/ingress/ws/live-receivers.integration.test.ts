/**
 * Who is written which live frame, through the hub and the check it asks (D-266): every kind of person beside every kind of
 * frame, asked together as one publication asks them. Each is on a socket of their own, subscribed to the channel while they
 * still could be or never, and what makes them the person they are named after happens before the frames are sent.
 * @needs-modules chat
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  cloneIntegrationDatabase,
  closeIntegrationDatabase,
  type ClonedDatabase,
  type Executor,
} from '@purlay/db';
import { messageId, type ServerFrame } from '@purlay/types';
import { NO_SESSION_LIFETIME } from '../../modules/auth/session-lifetime';
import { systemClock } from '../../platform/clock';
import { NO_LOG } from '../../platform/events';
import type { ChannelDeliveryScope } from '../../platform/ports/channel-delivery';
import { atomicallyOn } from '../../platform/transactions';
import { createSocketHub } from '../../realtime/hub';
import { aSignedInUser, aTestAuth, type SignedInUser } from '../../testing/signed-in';
import { aUniqueSlug } from '../../testing/users';
import { blockPerson } from '../../features/chat/blocks/blocks.testing';
import { readBuilt } from '../../features/chat/messages/reader';
import { chatModule } from '../../features/chat/module';
import { requireChannelById } from '../../features/chat/channels/guard';
import { liveChannelScope } from '../../features/chat/channels/live-history';

let cloned: ClonedDatabase;
let db: Executor;
beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  db = cloned.db;
}, CLONE_HOOK_MS);
afterAll(async () => {
  await cloned.drop();
  await closeIntegrationDatabase();
}, DROP_HOOK_MS);

const HOUR_MS = 3_600_000;
const inHours = (hours: number): Date =>
  new Date(systemClock.now().getTime() + Math.round(hours * HOUR_MS));

interface Rows {
  readonly workspaceId: string;
  readonly channelId: string;
  readonly author: string;
  readonly message: string;
}
interface Person {
  /** Of the workspace as a guest: which modules, since how long ago, until when. */
  readonly guest?: { readonly modules: string[]; readonly until?: number };
  readonly outside?: 'channel' | 'workspace';
  /** What happens to them after they subscribed. */
  readonly then?: (userId: string, rows: Rows) => Promise<unknown>;
}

const setMember = async (
  userId: string,
  { workspaceId }: Rows,
  values: {
    access_kind?: 'member' | 'guest';
    guest_since?: Date | null;
    guest_expires_at?: Date | null;
    guest_modules?: string[] | null;
  },
): Promise<unknown> =>
  await db
    .updateTable('workspace_members')
    .set(values)
    .where('workspace_id', '=', workspaceId)
    .where('user_id', '=', userId)
    .execute();
const leaveChannel = async (userId: string, { channelId }: Rows): Promise<unknown> =>
  await db
    .deleteFrom('channel_members')
    .where('channel_id', '=', channelId)
    .where('user_id', '=', userId)
    .execute();
const setUser = async (
  userId: string,
  values: { suspended_at?: Date; deleted_at?: Date },
): Promise<unknown> => await db.updateTable('users').set(values).where('id', '=', userId).execute();

const PEOPLE: Readonly<Record<string, Person>> = {
  author: {},
  member: {},
  'member outside the channel': { outside: 'channel' },
  guest: { guest: { modules: ['chat'] } },
  'guest for a while': { guest: { modules: ['chat', 'projects'], until: 1 } },
  'guest of projects': { guest: { modules: ['projects'] } },
  'guest whose time ran out': {
    guest: { modules: ['chat'] },
    then: (userId, rows) => setMember(userId, rows, { guest_expires_at: inHours(-0.1) }),
  },
  'guest whose time was extended': {
    guest: { modules: ['chat'], until: 1 },
    then: (userId, rows) => setMember(userId, rows, { guest_expires_at: inHours(2) }),
  },
  'guest who came again later': {
    guest: { modules: ['chat'] },
    then: (userId, rows) => setMember(userId, rows, { guest_since: inHours(-0.1) }),
  },
  'guest without chat now': {
    guest: { modules: ['chat'] },
    then: (userId, rows) => setMember(userId, rows, { guest_modules: ['projects'] }),
  },
  'member made a guest': {
    then: (userId, rows) =>
      setMember(userId, rows, {
        access_kind: 'guest',
        guest_since: inHours(-1),
        guest_modules: ['chat'],
      }),
  },
  'guest made a member': {
    guest: { modules: ['chat'] },
    then: (userId, rows) =>
      setMember(userId, rows, { access_kind: 'member', guest_since: null, guest_modules: null }),
  },
  'left the channel': { then: leaveChannel },
  'removed from the workspace': {
    then: async (userId, rows) => {
      await leaveChannel(userId, rows);
      await db
        .deleteFrom('workspace_members')
        .where('workspace_id', '=', rows.workspaceId)
        .where('user_id', '=', userId)
        .execute();
    },
  },
  suspended: { then: (userId) => setUser(userId, { suspended_at: systemClock.now() }) },
  erased: { then: (userId) => setUser(userId, { deleted_at: systemClock.now() }) },
  'blocks the author': {
    then: (userId, { author }) =>
      atomicallyOn(db)(async (tx) => {
        await blockPerson(tx, systemClock, userId, author);
      }),
  },
  'hid the answer': {
    then: (userId, { message, channelId, workspaceId }) =>
      db
        .insertInto('hidden_messages')
        .values({
          user_id: userId,
          message_id: message,
          channel_id: channelId,
          workspace_id: workspaceId,
        })
        .execute(),
  },
  'session ended': {
    then: (userId) =>
      db
        .updateTable('sessions')
        .set({ revoked_at: systemClock.now() })
        .where('user_id', '=', userId)
        .execute(),
  },
  'nobody here': { outside: 'workspace' },
};

const written = async (
  channelId: string,
  workspaceId: string,
  sender: string,
  at: Date,
): Promise<Extract<ServerFrame, { event: 'MESSAGE_CREATED' }>> => {
  const id = messageId(at);
  await db
    .insertInto('messages')
    .values({
      id,
      channel_id: channelId,
      workspace_id: workspaceId,
      sender_id: sender,
      content: 'Şimdi',
      created_at: at,
    })
    .execute();
  const built = await readBuilt(db, id);
  if (built === undefined) throw new Error('Missing message');
  return { event: 'MESSAGE_CREATED', data: built, ts: 1 };
};

const aWorld = async (): Promise<{
  readonly people: ReadonlyMap<string, SignedInUser>;
  readonly scopes: ReadonlyMap<string, ChannelDeliveryScope>;
  readonly rows: Rows;
  readonly ofChannel: Readonly<Record<string, ServerFrame>>;
  readonly ofPerson: Readonly<Record<string, ServerFrame>>;
}> => {
  const people = new Map<string, SignedInUser>();
  for (const name of Object.keys(PEOPLE))
    people.set(name, await aSignedInUser(db, systemClock, 'canli'));
  const id = (name: string): string => people.get(name)?.userId ?? '';
  const { id: workspaceId } = await db
    .insertInto('workspaces')
    .values({ name: 'Canlı', slug: aUniqueSlug('live') })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('workspace_members')
    .values(
      Object.entries(PEOPLE).flatMap(([name, person]) =>
        person.outside === 'workspace'
          ? []
          : [
              {
                workspace_id: workspaceId,
                user_id: id(name),
                role: name === 'author' ? ('owner' as const) : ('member' as const),
                access_kind: person.guest === undefined ? ('member' as const) : ('guest' as const),
                guest_modules: person.guest?.modules ?? null,
                guest_since: person.guest === undefined ? null : inHours(-1),
                guest_expires_at:
                  person.guest?.until === undefined ? null : inHours(person.guest.until),
              },
            ],
      ),
    )
    .execute();
  const aChannel = async (
    type: 'private' | 'public' | 'direct_message',
    members: readonly string[],
  ): Promise<string> => {
    const channel = await db
      .insertInto('channels')
      .values({
        workspace_id: workspaceId,
        name: type === 'direct_message' ? null : `canli-${type}`,
        type,
        dm_key: type === 'direct_message' ? [...members].sort().join(':') : null,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await db
      .insertInto('channel_members')
      .values(
        members.map((user_id) => ({ channel_id: channel.id, user_id, joined_at: inHours(-3) })),
      )
      .execute();
    return channel.id;
  };
  const inside = Object.keys(PEOPLE).filter((name) => PEOPLE[name]?.outside === undefined);
  const channelId = await aChannel('private', inside.map(id));
  const open = await aChannel('public', [id('author')]);
  const direct = await aChannel('direct_message', [id('author'), id('member')]);
  const author = id('author');
  const { userId: stranger } = await aSignedInUser(db, systemClock, 'yabanci');
  const recent = await written(channelId, workspaceId, author, inHours(-0.5));
  const old = await written(channelId, workspaceId, author, inHours(-2));
  const message = { channelId, messageId: recent.data.id };

  const scopes = new Map<string, ChannelDeliveryScope>();
  const scope = liveChannelScope();
  for (const name of inside) {
    const context = await requireChannelById(db, id(name), channelId).catch(() => undefined);
    if (context !== undefined) scopes.set(name, scope(db, context));
  }
  return {
    people,
    scopes,
    rows: { workspaceId, channelId, author, message: recent.data.id },
    ofChannel: {
      'a message': recent,
      'a message from before the guests': old,
      'its edit': {
        event: 'MESSAGE_REVISED',
        data: {
          ...message,
          parentId: null,
          content: 'Sonra',
          editedAt: null,
          deletedAt: null,
          mentions: [],
        },
        version: 2,
        ts: 1,
      },
      'its reactions': {
        event: 'REACTIONS_UPDATED',
        data: { ...message, reactions: [] },
        version: 3,
        ts: 1,
      },
      'a thread it answers': {
        event: 'THREAD_UPDATED',
        data: {
          ...message,
          thread: {
            replyCount: 1,
            lastReplyAt: null,
            resolvedAt: null,
            resolvedBy: null,
            knowledge: {
              version: 1,
              isQuestion: true,
              assigneeId: null,
              acceptedAnswer: { id: recent.data.id, content: 'Şimdi' },
              decisionNote: '',
              decisionUrl: null,
            },
          },
        },
        version: 1,
        ts: 1,
      },
      'its versions': { event: 'MESSAGE_VERSIONS_UPDATED', data: message, ts: 1 },
      'it hidden': {
        event: 'MESSAGE_HIDDEN',
        data: { ...message, workspaceId, hiddenAt: inHours(0).toISOString() },
        ts: 1,
      },
      'the author typing': {
        event: 'TYPING',
        data: { channelId, userId: author, ttlMs: 3_000 },
        ts: 1,
      },
      'a counter': {
        event: 'CHANNEL_STATE',
        data: {
          channelId,
          state: { lastReadMessageId: null, unreadCount: 1, unreadMentionCount: 0 },
        },
        version: 1,
        ts: 1,
      },
      pins: { event: 'PINS_UPDATED', data: { channelId }, ts: 1 },
      bookmarks: { event: 'BOOKMARKS_UPDATED', data: { channelId }, ts: 1 },
    },
    ofPerson: {
      'a message of a public channel': await written(open, workspaceId, author, inHours(-0.5)),
      'a direct message': await written(direct, workspaceId, author, inHours(-0.5)),
      inbox: { event: 'INBOX_UPDATED', data: { workspaceId }, ts: 1 },
      notifications: { event: 'NOTIFICATIONS_UPDATED', data: { workspaceId }, ts: 1 },
      'channel list': { event: 'CHANNELS_UPDATED', data: { workspaceId }, ts: 1 },
      'a project': {
        event: 'PROJECT_CHANGED',
        data: { workspaceId, projectId: crypto.randomUUID(), what: 'fields' },
        ts: 1,
      },
      'the author online': {
        event: 'PRESENCE',
        data: { changes: [{ userId: author, online: true, away: false, version: 1 }] },
        ts: 1,
      },
      'a stranger online': {
        event: 'PRESENCE',
        data: { changes: [{ userId: stranger, online: true, away: false, version: 1 }] },
        ts: 1,
      },
      'a block of their own': {
        event: 'BLOCKS_UPDATED',
        data: { userId: author, blocked: true },
        ts: 1,
      },
      'access taken': { event: 'ACCESS_REVOKED', data: { channelIds: [channelId] }, ts: 1 },
      'access changed': {
        event: 'WORKSPACE_UPDATED',
        data: { workspaceId, accessChanged: true },
        ts: 1,
      },
    },
  };
};

/** One letter for what a socket was written: see `GIVEN`. */
const letterOf = (frame: ServerFrame, sent: readonly string[], closed: number): string => {
  const [first] = sent;
  if (first === undefined) return closed === 0 ? '.' : '!';
  if (first === JSON.stringify(frame)) return 'T';
  const { event } = JSON.parse(first) as ServerFrame;
  if (event === frame.event) return 'w';
  if (event === 'ACCESS_REVOKED') return 'R';
  return event === 'WORKSPACE_UPDATED' ? 'S' : event === 'ERROR' ? 'X' : '?';
};

describe('integration: who is written which live frame', () => {
  test('is what it was, asked all at once', async () => {
    const world = await aWorld();
    const projection = chatModule.frameProjection({
      database: db,
      clock: systemClock,
      lifetime: () => NO_SESSION_LIFETIME,
    });
    const hub = createSocketHub(aTestAuth(db), systemClock, {
      log: NO_LOG,
      leave: () => undefined,
      listen: () => undefined,
      ...projection,
    });
    const sockets = new Map<string, { readonly sent: string[]; closed: number }>();
    const open = async (key: string, person: SignedInUser): Promise<void> => {
      const socket = { sent: [] as string[], closed: 0 };
      sockets.set(key, socket);
      const identity = await hub.opened(
        key,
        {
          buffered: () => 0,
          close: () => {
            socket.closed += 1;
          },
          send: (text) => {
            socket.sent.push(text);
            return text.length;
          },
        },
        new Request('https://purlay.test/ws', { headers: { cookie: person.cookie } }),
      );
      expect(identity?.userId).toBe(person.userId);
    };
    const asked: { readonly key: string; readonly frame: ServerFrame }[] = [];
    for (const [name, person] of world.people) {
      const scope = world.scopes.get(name);
      for (const [kind, frame] of Object.entries(world.ofChannel)) {
        if (scope !== undefined) {
          const key = `${name}|${kind}|subscribed`;
          await open(key, person);
          hub.restrictChannel?.(key, world.rows.channelId, scope);
          asked.push({ key, frame });
        }
        const key = `${name}|${kind}|not`;
        await open(key, person);
        asked.push({ key, frame });
      }
      for (const [kind, frame] of Object.entries(world.ofPerson)) {
        const key = `${name}|${kind}|told`;
        await open(key, person);
        asked.push({ key, frame });
      }
    }
    for (const [name, { userId }] of world.people) await PEOPLE[name]?.then?.(userId, world.rows);

    for (const { key, frame } of asked) hub.deliver(key, frame);
    await hub.settled();

    const letters = (name: string, kinds: readonly string[], how: string): string =>
      kinds
        .map((kind) => {
          const key = `${name}|${kind}|${how}`;
          const socket = sockets.get(key);
          const frame = asked.find((one) => one.key === key)?.frame;
          return socket === undefined || frame === undefined
            ? '-'
            : letterOf(frame, socket.sent, socket.closed);
        })
        .join('');
    const given = Object.fromEntries(
      [...world.people.keys()].map((name) => [
        name,
        [
          letters(name, Object.keys(world.ofChannel), 'subscribed'),
          letters(name, Object.keys(world.ofChannel), 'not'),
          letters(name, Object.keys(world.ofPerson), 'told'),
        ].join(' '),
      ]),
    );
    for (const { key } of asked) hub.closed(key);
    await hub.settled();
    expect(given).toEqual(GIVEN);
  }, 60_000);
});

/**
 * A row's three words are the channel's frames to a socket that subscribed, the same to one that did not, and those told to the
 * person: a letter for each kind, in the order they are written above. `T` told whole, `w` without the author's words, `.` nothing,
 * `X` the workspace refused, `R` the channel taken from them, `S` their access changed and to be asked for again, `-` never asked.
 */
const GIVEN: Readonly<Record<string, string>> = {
  author: 'TTTTTTTTTTT TTTTTTTTTTT TTTTTTT.TTT',
  member: 'TTTTTTTTTTT TTTTTTTTTTT TTTTTTT.TTT',
  'member outside the channel': '----------- ........... T.TTTTT.TTT',
  guest: 'T.TTTTTTTTT T.TTTTTTTTT ..TTTXT.TTT',
  'guest for a while': 'T.TTTTTTTTT T.TTTTTTTTT ..TTTTT.TTT',
  'guest of projects': '----------- XXXXXXXXXXX XXXXXT..TTT',
  'guest whose time ran out': 'RRRRRRRRRRR XXXXXXXXXXX XXXXXX..TTT',
  'guest whose time was extended': 'SSSSSSSSSSS T.TTTTTTTTT ..TTTXT.TTT',
  'guest who came again later': 'SSSSSSSSSSS .......TTTT ..TTTXT.TTT',
  'guest without chat now': 'RRRRRRRRRRR XXXXXXXXXXX XXXXXT..TTT',
  'member made a guest': 'SSSSSSSSSSS T.TTTTTTTTT ..TTTXT.TTT',
  'guest made a member': 'SSSSSSSSSSS TTTTTTTTTTT T.TTTTT.TTT',
  'left the channel': 'RRRRRRRRRRR ........... T.TTTTT.TTT',
  'removed from the workspace': 'RRRRRRRRRRR XXXXXXXXXXX XXXXXX..TTT',
  // Their sockets are ended by the suspension and the erasing themselves.
  suspended: 'RRRRRRRRRRR TTTTTTTTTTT T.TTTTT.TTT',
  erased: 'RRRRRRRRRRR TTTTTTTTTTT T.TTTTT.TTT',
  'blocks the author': 'ww..wTT.TTT ww..wTT.TTT w.TTTTT.TTT',
  'hid the answer': 'TTTTwTTTTTT TTTTwTTTTTT T.TTTTT.TTT',
  // Its socket is ended by the ending of the session.
  'session ended': 'TTTTTTTTTTT TTTTTTTTTTT T.TTTTT.TTT',
  'nobody here': '----------- XXXXXXXXXXX XXXXXX..TTT',
};
