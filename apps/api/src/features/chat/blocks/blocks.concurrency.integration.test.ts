/**
 * A block and a message at the same instant take turns on the membership (D-478 §7), shown by holding one of them open.
 * Either the message is there first and the block takes its count back, or the block is, and the message finds it.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  CLONE_HOOK_MS,
  cloneIntegrationDatabase,
  DROP_HOOK_MS,
  type ClonedDatabase,
} from '@purlay/db';
import { messageId } from '@purlay/types';
import { fixedClock } from '../../../platform/clock';
import { AppError } from '../../../platform/errors';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import { BLOCKED_FOR_MS, holdOpen } from '../../../testing/gates';
import {
  aRoom,
  counters,
  notificationsOf,
  type Room,
  type RoomOptions,
} from '../../../testing/rooms';
import { openConversation } from '../channels/direct-messages';
import { sendMessage } from '../messages/messages';
import { blockPerson, unblockPerson } from './blocks.testing';

let cloned: ClonedDatabase;
beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);
afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

const NOW = new Date('2026-12-23T12:00:00.000Z');
const clock = fixedClock(NOW);
let tick = 0;
const nextId = (): string => messageId(new Date(NOW.getTime() + (tick += 1)));

const settles = async (work: Promise<unknown>): Promise<boolean> =>
  await Promise.race([
    work.then(
      () => true,
      () => true,
    ),
    Bun.sleep(BLOCKED_FOR_MS).then(() => false),
  ]);

type Member = Room['members'][string];

const people = async (
  options: RoomOptions = {},
): Promise<{ readonly room: Room; readonly alice: Member; readonly bob: Member }> => {
  const room = await aRoom(cloned.db, ['alice', 'bob'], options);
  const alice = room.members['alice'];
  const bob = room.members['bob'];
  if (alice === undefined || bob === undefined) throw new Error('missing people');
  return { room, alice, bob };
};

describe('integration: a new conversation that is refused', () => {
  test('leaves nothing behind: each of its people is answered for themselves, and it opens once the block ends', async () => {
    const room = await aRoom(cloned.db, ['alice', 'bob', 'carol']);
    const { alice, bob, carol } = room.members;
    if (alice === undefined || bob === undefined || carol === undefined) throw new Error('people');
    await atomicallyOn(cloned.db)(
      async (tx) => await blockPerson(tx, clock, bob.userId, alice.userId),
    );
    const open = async (who: string, others: readonly string[]): Promise<unknown> => {
      const context = await requireWorkspaceMembership(cloned.db, who, room.workspaceId);
      return await atomicallyOn(cloned.db)(
        async (tx) => await openConversation(tx, clock, context, others),
      ).then(
        (opened) => opened.created,
        (error: unknown) => (error instanceof AppError ? error.body.code : error),
      );
    };
    expect(await open(alice.userId, [bob.userId, carol.userId])).toBe('CONVERSATION_UNAVAILABLE');
    expect(await open(bob.userId, [alice.userId, carol.userId])).toBe('PERSON_BLOCKED');
    expect(await open(alice.userId, [bob.userId])).toBe('CONVERSATION_UNAVAILABLE');
    const made = await cloned.db
      .selectFrom('channels')
      .select('id')
      .where('workspace_id', '=', room.workspaceId)
      .where('type', '=', 'direct_message')
      .execute();
    expect(made).toEqual([]);
    await atomicallyOn(cloned.db)(async (tx) => await unblockPerson(tx, bob.userId, alice.userId));
    expect(await open(alice.userId, [bob.userId, carol.userId])).toBe(true);
  });
});

describe('integration: a block beside a send', () => {
  test('a message on its way in a channel is taken back from the counts by the block that waited for it', async () => {
    const { room, alice, bob } = await people();
    const held = holdOpen(atomicallyOn(cloned.db));
    const sending = held.atomically(
      async (tx) =>
        await sendMessage(tx, clock, alice.context, {
          id: nextId(),
          content: `@${bob.username} first`,
        }),
    );
    await held.holding;
    const blocking = atomicallyOn(cloned.db)(
      async (tx) => await blockPerson(tx, clock, bob.userId, alice.userId),
    );
    expect(await settles(blocking)).toBe(false);
    held.release();
    await Promise.all([sending, blocking]);
    expect(await counters(cloned.db, room, bob.userId)).toMatchObject({ unread: 0, mentions: 0 });
  });

  test('a message that waited for the block is not counted, and tells the blocker nothing', async () => {
    const { room, alice, bob } = await people();
    const held = holdOpen(atomicallyOn(cloned.db));
    const blocking = held.atomically(
      async (tx) => await blockPerson(tx, clock, bob.userId, alice.userId),
    );
    await held.holding;
    const sending = atomicallyOn(cloned.db)(
      async (tx) =>
        await sendMessage(tx, clock, alice.context, {
          id: nextId(),
          content: `@${bob.username} second`,
        }),
    );
    expect(await settles(sending)).toBe(false);
    held.release();
    await Promise.all([sending, blocking]);
    expect(await counters(cloned.db, room, bob.userId)).toMatchObject({ unread: 0, mentions: 0 });
  });

  test('a direct message that waited for the block is refused by it, and nothing of it stays', async () => {
    const { room, alice, bob } = await people({ type: 'direct_message' });
    const held = holdOpen(atomicallyOn(cloned.db));
    const blocking = held.atomically(
      async (tx) => await blockPerson(tx, clock, bob.userId, alice.userId),
    );
    await held.holding;
    const id = nextId();
    const sending = atomicallyOn(cloned.db)(
      async (tx) => await sendMessage(tx, clock, alice.context, { id, content: 'too late' }),
    );
    const refused = sending.then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(await settles(sending)).toBe(false);
    held.release();
    await blocking;
    expect(await refused).toMatchObject({ body: { code: 'CONVERSATION_UNAVAILABLE' } });
    const stored = await cloned.db
      .selectFrom('messages')
      .select('id')
      .where('channel_id', '=', room.channelId)
      .execute();
    expect(stored).toEqual([]);
    expect(await notificationsOf(cloned.db, bob.userId)).toEqual([]);
  });

  test('blocks, unblocks and sends from everywhere at once leave the counts a recount would find', async () => {
    const { room, alice, bob } = await people();
    const work: Promise<unknown>[] = [];
    for (let round = 0; round < 12; round += 1) {
      work.push(
        atomicallyOn(cloned.db)(
          async (tx) =>
            await sendMessage(tx, clock, alice.context, {
              id: nextId(),
              content: `@${bob.username} ${String(round)}`,
            }),
        ),
        atomicallyOn(cloned.db)(async (tx) =>
          round % 2 === 0
            ? await blockPerson(tx, clock, bob.userId, alice.userId)
            : await unblockPerson(tx, bob.userId, alice.userId),
        ),
      );
    }
    await Promise.all(work);
    // Whatever the order was: a block empties the counts, and lifting it finds all twelve.
    await atomicallyOn(cloned.db)(
      async (tx) => await blockPerson(tx, clock, bob.userId, alice.userId),
    );
    expect(await counters(cloned.db, room, bob.userId)).toMatchObject({ unread: 0, mentions: 0 });
    await atomicallyOn(cloned.db)(async (tx) => await unblockPerson(tx, bob.userId, alice.userId));
    expect((await counters(cloned.db, room, bob.userId)).unread).toBe(12);
  });
});
