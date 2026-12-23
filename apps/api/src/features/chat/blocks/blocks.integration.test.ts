/** What a block does to the person who makes it, and what the other can learn of it (D-478). */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, withRollback, type Executor } from '@purlay/db';
import { BLOCKS_MAX, messageId } from '@purlay/types';
import { AppError } from '../../../platform/errors';
import { NO_LOG, type EventBus } from '../../../platform/events';
import { fixedClock } from '../../../platform/clock';
import { atomicallyOn } from '../../../platform/transactions';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { aRoom, counters, notificationsOf, type Room } from '../../../testing/rooms';
import { aUserRow } from '../../../testing/users';
import { chatUserErased } from '../channels/user-hooks';
import { openConversation, openDirectMessage } from '../channels/direct-messages';
import { catchUpIn } from '../channels/catch-up';
import { markRead } from '../channels/read-state';
import { requireChannelById } from '../channels/guard';
import { removeMessage } from '../messages/delete';
import { followedThreads } from '../messages/followed';
import { sendMessage } from '../messages/messages';
import { inboxOf } from '../notifications/notifications';
import { chatPushNotices } from '../notifications/push-notices';
import { deliverReminders } from '../reminders/delivery';
import { setReminder } from '../reminders/reminders';
import { blockedPeople, blockPerson, unblockPerson } from './blocks.testing';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const NOW = new Date('2026-12-23T12:00:00.000Z');
const clock = fixedClock(NOW);
const QUIET: EventBus = {
  publish: () => Promise.resolve(),
  subscribe: () => false,
  unsubscribe: () => {
    /* nobody listens */
  },
  forget: () => {
    /* nobody listens */
  },
};
let tick = 0;
const nextId = (): string => messageId(new Date(NOW.getTime() + (tick += 1)));

type Member = Room['members'][string];
const member = (room: Room, name: string): Member => {
  const found = room.members[name];
  if (found === undefined) throw new Error(`nobody called ${name}`);
  return found;
};

/** The code and the words a caller is refused with; undefined when they are not. */
const refusalOf = async (work: Promise<unknown>): Promise<unknown> => {
  try {
    await work;
    return undefined;
  } catch (error) {
    if (error instanceof AppError) return { code: error.body.code, message: error.body.message };
    throw error;
  }
};

const say = async (
  db: Executor,
  who: Member,
  content: string,
  parentId?: string,
): Promise<string> =>
  (
    await sendMessage(db, clock, who.context, {
      id: nextId(),
      content,
      ...(parentId === undefined ? {} : { parentId }),
    })
  ).message.id;

describe('integration: the list of blocked people', () => {
  test('is the caller’s own, the same twice, and empties again', async () => {
    await withRollback(async (tx) => {
      const room = await aRoom(tx, ['alice', 'bob']);
      const [alice, bob] = [member(room, 'alice'), member(room, 'bob')];
      const first = await blockPerson(tx, clock, bob.userId, alice.userId);
      expect(first).toMatchObject({
        changed: true,
        person: { user: { id: alice.userId }, blockedAt: NOW.toISOString() },
      });
      expect(await blockPerson(tx, clock, bob.userId, alice.userId)).toEqual({
        person: first.person,
        changed: false,
        states: [],
      });
      expect(await blockedPeople(tx, bob.userId)).toEqual([first.person]);
      expect(await blockedPeople(tx, alice.userId)).toEqual([]);
      expect((await unblockPerson(tx, bob.userId, alice.userId)).changed).toBe(true);
      expect(await unblockPerson(tx, bob.userId, alice.userId)).toEqual({
        changed: false,
        states: [],
      });
      expect(await blockedPeople(tx, bob.userId)).toEqual([]);
    });
  });

  test('takes nobody the caller cannot see: another workspace’s member is the answer for nobody', async () => {
    await withRollback(async (tx) => {
      const room = await aRoom(tx, ['alice', 'bob']);
      const elsewhere = await aRoom(tx, ['mallory']);
      const bob = member(room, 'bob');
      const nobody = await refusalOf(blockPerson(tx, clock, bob.userId, crypto.randomUUID()));
      expect(nobody).toMatchObject({ code: 'USER_NOT_FOUND' });
      expect(
        await refusalOf(blockPerson(tx, clock, bob.userId, member(elsewhere, 'mallory').userId)),
      ).toEqual(nobody);
      expect(await refusalOf(blockPerson(tx, clock, bob.userId, bob.userId))).toMatchObject({
        code: 'VALIDATION_FAILED',
      });
      expect(await blockedPeople(tx, bob.userId)).toEqual([]);
    });
  });

  test('a guest may block whom they share a channel with, and is not told who else there is', async () => {
    await withRollback(async (tx) => {
      const room = await aRoom(tx, ['alice', 'guest'], { outsiders: ['carol'] });
      const guest = member(room, 'guest');
      await tx
        .updateTable('workspace_members')
        .set({ access_kind: 'guest', guest_since: new Date('2026-01-01'), guest_modules: ['chat'] })
        .where('user_id', '=', guest.userId)
        .execute();
      const carol = room.outsiders['carol']?.userId ?? '';
      expect(await refusalOf(blockPerson(tx, clock, guest.userId, carol))).toEqual(
        await refusalOf(blockPerson(tx, clock, guest.userId, crypto.randomUUID())),
      );
      const known = await blockPerson(tx, clock, guest.userId, member(room, 'alice').userId);
      expect(known.changed).toBe(true);
    });
  });

  test('read by a session limited to one company’s workspace: those of that workspace, and nobody else', async () => {
    await withRollback(async (tx) => {
      const room = await aRoom(tx, ['alice', 'bob']);
      const elsewhere = await aRoom(tx, ['mallory']);
      const [alice, bob] = [member(room, 'alice'), member(room, 'bob')];
      const mallory = member(elsewhere, 'mallory');
      await tx
        .insertInto('workspace_members')
        .values({ workspace_id: mallory.context.workspaceId, user_id: bob.userId, role: 'member' })
        .execute();
      await blockPerson(tx, clock, bob.userId, alice.userId);
      await blockPerson(tx, clock, bob.userId, mallory.userId);
      const seenFrom = async (companyWorkspaceId: string | undefined): Promise<string[]> =>
        (await blockedPeople(tx, bob.userId, { companyWorkspaceId })).map(({ user }) => user.id);
      expect((await seenFrom(undefined)).sort()).toEqual([alice.userId, mallory.userId].sort());
      expect(await seenFrom(alice.context.workspaceId)).toEqual([alice.userId]);
      expect(await seenFrom(mallory.context.workspaceId)).toEqual([mallory.userId]);
    });
  });

  test('changed by a session limited to one company’s workspace: for the people of that workspace alone', async () => {
    await withRollback(async (tx) => {
      const room = await aRoom(tx, ['alice', 'bob']);
      const elsewhere = await aRoom(tx, ['mallory']);
      const [alice, bob] = [member(room, 'alice'), member(room, 'bob')];
      const mallory = member(elsewhere, 'mallory');
      await tx
        .insertInto('workspace_members')
        .values({ workspace_id: elsewhere.workspaceId, user_id: bob.userId, role: 'member' })
        .execute();
      const limit = { companyWorkspaceId: room.workspaceId };
      const nobody = await refusalOf(
        blockPerson(tx, clock, bob.userId, crypto.randomUUID(), limit),
      );
      const outside = async (): Promise<unknown> =>
        await refusalOf(blockPerson(tx, clock, bob.userId, mallory.userId, limit));
      expect(nobody).toMatchObject({ code: 'USER_NOT_FOUND' });
      expect(await outside()).toEqual(nobody);
      await blockPerson(tx, clock, bob.userId, mallory.userId);
      expect(await outside()).toEqual(nobody);
      expect(await unblockPerson(tx, bob.userId, mallory.userId, limit)).toEqual({
        changed: false,
        states: [],
      });
      expect((await blockPerson(tx, clock, bob.userId, alice.userId, limit)).changed).toBe(true);
      expect((await unblockPerson(tx, bob.userId, alice.userId, limit)).changed).toBe(true);
      expect((await blockedPeople(tx, bob.userId)).map(({ user }) => user.id)).toEqual([
        mallory.userId,
      ]);
    });
  });

  test('from a session limited to one workspace, whom the caller can see is decided in that workspace', async () => {
    await withRollback(async (tx) => {
      const room = await aRoom(tx, ['alice', 'guest'], { outsiders: ['carol'] });
      const guest = member(room, 'guest');
      const carol = room.outsiders['carol']?.userId ?? '';
      await tx
        .updateTable('workspace_members')
        .set({ access_kind: 'guest', guest_since: new Date('2026-01-01'), guest_modules: ['chat'] })
        .where('user_id', '=', guest.userId)
        .execute();
      const elsewhere = await aRoom(tx, ['mallory']);
      await tx
        .insertInto('workspace_members')
        .values(
          [guest.userId, carol].map((userId) => ({
            workspace_id: elsewhere.workspaceId,
            user_id: userId,
            role: 'member' as const,
          })),
        )
        .execute();
      const limit = { companyWorkspaceId: room.workspaceId };
      expect(await refusalOf(blockPerson(tx, clock, guest.userId, carol, limit))).toEqual(
        await refusalOf(blockPerson(tx, clock, guest.userId, crypto.randomUUID(), limit)),
      );
      expect(await blockedPeople(tx, guest.userId)).toEqual([]);
      const alice = member(room, 'alice').userId;
      expect((await blockPerson(tx, clock, guest.userId, alice, limit)).changed).toBe(true);
      expect((await blockPerson(tx, clock, guest.userId, carol)).changed).toBe(true);
    });
  });

  test('holds at most its bound, and somebody on it can still be asked for', async () => {
    await withRollback(async (tx) => {
      const room = await aRoom(tx, ['alice', 'bob', 'carol']);
      const [alice, bob, carol] = ['alice', 'bob', 'carol'].map((name) => member(room, name));
      if (alice === undefined || bob === undefined || carol === undefined) throw new Error('room');
      await blockPerson(tx, clock, bob.userId, alice.userId);
      const others = await Promise.all(
        Array.from(
          { length: BLOCKS_MAX - 1 },
          async (_, at) => await aUserRow(tx, `p${String(at)}`),
        ),
      );
      await tx
        .insertInto('person_blocks')
        .values(others.map((other) => ({ user_id: bob.userId, blocked_user_id: other.userId })))
        .execute();
      expect(await refusalOf(blockPerson(tx, clock, bob.userId, carol.userId))).toMatchObject({
        code: 'VALIDATION_FAILED',
      });
      expect((await blockPerson(tx, clock, bob.userId, alice.userId)).changed).toBe(false);
      expect(await blockedPeople(tx, bob.userId)).toHaveLength(BLOCKS_MAX);
    });
  }, 60_000);

  test('goes with its owner; an erased person stays on somebody else’s, and stays blocked', async () => {
    await withRollback(async (tx) => {
      const room = await aRoom(tx, ['owner', 'alice', 'bob']);
      const [alice, bob] = [member(room, 'alice'), member(room, 'bob')];
      await say(tx, alice, 'words');
      await blockPerson(tx, clock, bob.userId, alice.userId);
      await blockPerson(tx, clock, alice.userId, bob.userId);
      await chatUserErased().run(tx, alice.userId, () => undefined);
      expect(await blockedPeople(tx, alice.userId)).toEqual([]);
      expect(await blockedPeople(tx, bob.userId)).toHaveLength(1);
    });
  });
});

describe('integration: what a block does to the counts', () => {
  test('unread and mentions of the person go, everybody else’s stay, and lifting it counts them again', async () => {
    await withRollback(async (tx) => {
      const room = await aRoom(tx, ['alice', 'bob', 'carol']);
      const [alice, bob, carol] = [
        member(room, 'alice'),
        member(room, 'bob'),
        member(room, 'carol'),
      ];
      const own = await say(tx, bob, 'a thread of mine');
      await say(tx, alice, `@${bob.username} one`);
      await say(tx, alice, 'an answer', own);
      await say(tx, carol, `@${bob.username} from carol`);
      const others = (await counters(tx, room, carol.userId)).unread;
      expect(await counters(tx, room, bob.userId)).toMatchObject({ unread: 3, mentions: 3 });

      const blocked = await blockPerson(tx, clock, bob.userId, alice.userId);
      expect(blocked.states.map((state) => state.state)).toMatchObject([
        { unreadCount: 1, unreadMentionCount: 1 },
      ]);
      // What arrives while the block stands is for everybody but them.
      const during = await say(tx, alice, `@${bob.username} two`);
      expect((await notificationsOf(tx, bob.userId)).map((each) => each.messageId)).not.toContain(
        during,
      );
      expect(await counters(tx, room, bob.userId)).toMatchObject({ unread: 1, mentions: 1 });
      expect((await counters(tx, room, carol.userId)).unread).toBe(others + 1);

      // Told of nothing while it stood, and not told afterwards: the message is unread, and nobody was notified.
      await unblockPerson(tx, bob.userId, alice.userId);
      expect(await counters(tx, room, bob.userId)).toMatchObject({ unread: 4, mentions: 3 });
    });
  });

  test('a message deleted while its author is blocked is not taken back a second time', async () => {
    await withRollback(async (tx) => {
      const room = await aRoom(tx, ['alice', 'bob', 'carol']);
      const [alice, bob, carol] = [
        member(room, 'alice'),
        member(room, 'bob'),
        member(room, 'carol'),
      ];
      const theirs = await say(tx, alice, `@${bob.username} gone soon`);
      await say(tx, carol, 'still here');
      await blockPerson(tx, clock, bob.userId, alice.userId);
      await removeMessage(tx, clock, alice.userId, theirs);
      expect(await counters(tx, room, bob.userId)).toMatchObject({ unread: 1, mentions: 0 });
      await unblockPerson(tx, bob.userId, alice.userId);
      expect(await counters(tx, room, bob.userId)).toMatchObject({ unread: 1, mentions: 0 });
    });
  });

  test('what was read before the block stays read after it', async () => {
    await withRollback(async (tx) => {
      const room = await aRoom(tx, ['alice', 'bob']);
      const [alice, bob] = [member(room, 'alice'), member(room, 'bob')];
      const read = await say(tx, alice, 'read');
      await markRead(tx, clock, bob.context, read);
      const change = await blockPerson(tx, clock, bob.userId, alice.userId);
      expect(change).toMatchObject({ changed: true, states: [] });
      expect((await unblockPerson(tx, bob.userId, alice.userId)).states).toEqual([]);
      expect(await counters(tx, room, bob.userId)).toMatchObject({ unread: 0 });
    });
  });
});

describe('integration: what is counted, or waits to be delivered, when it is read', () => {
  test('threads, catch-up, the inbox and the pushes on their way leave them out, and come back', async () => {
    await withRollback(async (tx) => {
      const room = await aRoom(tx, ['alice', 'bob', 'carol']);
      const [alice, bob, carol] = [
        member(room, 'alice'),
        member(room, 'bob'),
        member(room, 'carol'),
      ];
      const own = await say(tx, bob, 'a thread of mine');
      const theirs = await say(tx, alice, `@${bob.username} an answer`, own);
      await say(tx, carol, 'another answer', own);
      const root = await say(tx, alice, `@${bob.username} a root`);
      const remindAt = new Date(NOW.getTime() + 60_000);
      await setReminder(tx, clock, bob.userId, root, remindAt.toISOString());

      const workspace = await requireWorkspaceMembership(tx, bob.userId, room.workspaceId);
      const read = async (): Promise<unknown> => {
        const threads = await followedThreads(tx, workspace);
        const channel = await requireChannelById(tx, bob.userId, room.channelId);
        const waiting = await catchUpIn(tx, channel, {});
        const inbox = await inboxOf(tx, workspace, [room.channelId], {
          workspaceId: room.workspaceId,
        });
        return {
          followed: threads.data.map((row) => row.unread?.count),
          roots: waiting.roots.data.length,
          replies: waiting.threads.map((row) => row.unreadCount),
          inbox: inbox.data.length,
          pushed: await Promise.all(
            [theirs, root].map(
              async (id) => await chatPushNotices.canDeliver(tx, id, bob.userId, NOW),
            ),
          ),
          queued: (
            await Promise.all(
              [theirs, root].map(async (id) => await chatPushNotices.of(tx, id, [bob.userId])),
            )
          ).flat().length,
        };
      };
      const before = {
        followed: [2],
        roots: 1,
        replies: [2],
        inbox: 3,
        pushed: [true, true],
        queued: 2,
      };
      expect(await read()).toEqual(before);
      await blockPerson(tx, clock, bob.userId, alice.userId);
      expect(await read()).toEqual({
        followed: [1],
        roots: 0,
        replies: [1],
        inbox: 1,
        pushed: [false, false],
        queued: 0,
      });

      // A reminder of theirs that comes due meanwhile reaches no device, and waits in the inbox for the end of the block.
      const later = fixedClock(remindAt);
      await deliverReminders({
        database: tx,
        clock: later,
        bus: QUIET,
        log: NO_LOG,
      });
      expect(await chatPushNotices.canDeliver(tx, root, bob.userId, remindAt)).toBe(false);
      expect(await read()).toMatchObject({ inbox: 1, queued: 0 });
      await unblockPerson(tx, bob.userId, alice.userId);
      expect(await read()).toMatchObject({ ...before, inbox: 4, queued: 3 });
    });
  });
});

describe('integration: a direct message where one blocks the other', () => {
  test('is closed both ways, says so only to the one who blocks, and opens again', async () => {
    await withRollback(async (tx) => {
      const room = await aRoom(tx, ['alice', 'bob'], { type: 'direct_message' });
      const [alice, bob] = [member(room, 'alice'), member(room, 'bob')];
      await blockPerson(tx, clock, bob.userId, alice.userId);
      expect(await refusalOf(say(tx, bob, 'hello'))).toMatchObject({ code: 'PERSON_BLOCKED' });
      const told = await refusalOf(say(tx, alice, 'hello'));
      expect(told).toMatchObject({ code: 'CONVERSATION_UNAVAILABLE' });
      expect(JSON.stringify(told)).not.toMatch(/block/i);
      const workspace = await requireWorkspaceMembership(tx, alice.userId, room.workspaceId);
      expect(await refusalOf(openDirectMessage(tx, clock, workspace, bob.userId))).toEqual(told);
      await unblockPerson(tx, bob.userId, alice.userId);
      expect(await refusalOf(say(tx, alice, 'hello again'))).toBeUndefined();
    });
  });

  test('gives the same answer for a person who is suspended, erased, or out of the workspace', async () => {
    const why = async (
      close: (tx: Executor, bob: Member, room: Room, alice: Member) => Promise<unknown>,
    ): Promise<unknown> => {
      let answer: unknown;
      await withRollback(async (tx) => {
        const room = await aRoom(tx, ['alice', 'bob'], { type: 'direct_message' });
        const [alice, bob] = [member(room, 'alice'), member(room, 'bob')];
        await close(tx, bob, room, alice);
        const workspace = await requireWorkspaceMembership(tx, alice.userId, room.workspaceId);
        answer = {
          sent: await refusalOf(say(tx, alice, 'hello')),
          opened: await refusalOf(openDirectMessage(tx, clock, workspace, bob.userId)),
        };
      });
      return answer;
    };
    const blocked = await why(
      async (tx, bob, _room, alice) =>
        await atomicallyOn(tx)(
          async (inner) => await blockPerson(inner, clock, bob.userId, alice.userId),
        ),
    );
    const closed = { code: 'CONVERSATION_UNAVAILABLE' };
    expect(blocked).toMatchObject({ sent: closed, opened: closed });
    const suspended = await why(
      async (tx, bob) =>
        await tx
          .updateTable('users')
          .set({ suspended_at: NOW })
          .where('id', '=', bob.userId)
          .execute(),
    );
    const erased = await why(
      async (tx, bob) =>
        await tx
          .updateTable('users')
          .set({ deleted_at: NOW })
          .where('id', '=', bob.userId)
          .execute(),
    );
    const left = await why(async (tx, bob, room) => {
      await tx
        .deleteFrom('channel_members')
        .where('user_id', '=', bob.userId)
        .where('channel_id', '=', room.channelId)
        .execute();
      await tx
        .deleteFrom('workspace_members')
        .where('user_id', '=', bob.userId)
        .where('workspace_id', '=', room.workspaceId)
        .execute();
    });
    // Somebody suspended is still in the member list, as somebody who blocks is: every answer is the same.
    expect(suspended).toEqual(blocked);
    // Somebody erased or gone is not in it, so opening says that nobody of that name is here.
    for (const gone of [erased, left])
      expect(gone).toMatchObject({ sent: closed, opened: { code: 'USER_NOT_FOUND' } });
  });

  test('a message stored before the block is still answered when it is sent again', async () => {
    await withRollback(async (tx) => {
      const room = await aRoom(tx, ['alice', 'bob'], { type: 'direct_message' });
      const [alice, bob] = [member(room, 'alice'), member(room, 'bob')];
      const input = { id: nextId(), content: 'did this arrive?' };
      const first = await sendMessage(tx, clock, alice.context, input);
      await blockPerson(tx, clock, bob.userId, alice.userId);
      const again = await sendMessage(tx, clock, alice.context, input);
      expect(again.message.id).toBe(first.message.id);
      expect(again.told).toEqual([]);
    });
  });

  test('a note to oneself and a group go on; a new conversation with the blocker does not begin', async () => {
    await withRollback(async (tx) => {
      const note = await aRoom(tx, ['alice'], { type: 'direct_message' });
      expect(await refusalOf(say(tx, member(note, 'alice'), 'to me'))).toBeUndefined();

      const group = await aRoom(tx, ['alice', 'bob', 'carol'], {
        type: 'direct_message',
        outsiders: ['dan'],
      });
      const [alice, bob, carol] = ['alice', 'bob', 'carol'].map((name) => member(group, name));
      if (alice === undefined || bob === undefined || carol === undefined) throw new Error('group');
      await blockPerson(tx, clock, bob.userId, alice.userId);
      expect(await refusalOf(say(tx, alice, 'to both'))).toBeUndefined();
      expect((await counters(tx, group, bob.userId)).unread).toBe(0);
      expect((await counters(tx, group, carol.userId)).unread).toBe(1);

      const workspace = await requireWorkspaceMembership(tx, alice.userId, group.workspaceId);
      const reopened = await openConversation(tx, clock, workspace, [bob.userId, carol.userId]);
      expect(reopened.channel.id).toBe(group.channelId);
      const dan = group.outsiders['dan']?.userId ?? '';
      expect(
        await refusalOf(openConversation(tx, clock, workspace, [bob.userId, dan])),
      ).toMatchObject({
        code: 'CONVERSATION_UNAVAILABLE',
      });
      // Two others are none of it.
      const others = await requireWorkspaceMembership(tx, carol.userId, group.workspaceId);
      expect(await refusalOf(openConversation(tx, clock, others, [alice.userId, dan]))).toBe(
        undefined,
      );
    });
  });
});

describe('integration: administration between two people of whom one blocks the other', () => {
  test('an owner still deletes the message of an admin who blocks them, and of one they block', async () => {
    await withRollback(async (tx) => {
      const room = await aRoom(tx, ['owner', 'alice']);
      const [owner, alice] = [member(room, 'owner'), member(room, 'alice')];
      const theirs = await say(tx, alice, 'to be removed');
      await blockPerson(tx, clock, owner.userId, alice.userId);
      await blockPerson(tx, clock, alice.userId, owner.userId);
      expect(await refusalOf(removeMessage(tx, clock, owner.userId, theirs))).toBeUndefined();
      expect(await requireChannelById(tx, owner.userId, room.channelId)).toBeDefined();
    });
  });
});
