/** What a live frame is for somebody who blocks the author of the words in it (D-478 §3), through the projector that writes it. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  CLONE_HOOK_MS,
  cloneIntegrationDatabase,
  DROP_HOOK_MS,
  type ClonedDatabase,
  sql,
} from '@purlay/db';
import { messageId, type ServerFrame } from '@purlay/types';
import { NO_SESSION_LIFETIME } from '../../../modules/auth/session-lifetime';
import { fixedClock } from '../../../platform/clock';
import { atomicallyOn } from '../../../platform/transactions';
import { aRoom } from '../../../testing/rooms';
import { aSession } from '../../../testing/signed-in';
import { blockPerson, unblockPerson } from '../blocks/blocks.testing';
import { sendMessage } from '../messages/messages';
import { wordsWithheld, withoutWords } from './withheld-frames';
import { workspaceFrameProjector } from './workspace-delivery';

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
const ts = NOW.getTime();

describe('integration: a live frame about somebody the recipient blocks', () => {
  test('carries no words of theirs to the blocker, and everything to everybody else', async () => {
    const db = cloned.db;
    const room = await aRoom(db, ['alice', 'bob', 'carol']);
    const { alice, bob, carol } = room.members;
    if (alice === undefined || bob === undefined || carol === undefined) throw new Error('room');
    const project = workspaceFrameProjector(db, clock, () => NO_SESSION_LIFETIME);
    const sessions = new Map<string, string>();
    for (const person of [alice, bob, carol])
      sessions.set(person.userId, (await aSession(db, clock, person.userId)).sessionId);
    /** One publication, projected for the three at once, as the hub does. */
    const heard = async (frame: ServerFrame): Promise<(ServerFrame | undefined)[]> =>
      await Promise.all(
        [alice, bob, carol].map(async ({ userId }) => {
          const result = await project(
            { userId, sessionId: sessions.get(userId) ?? '' },
            [room.channelId],
            frame,
            new AbortController().signal,
          );
          if (!('frame' in result)) throw new Error('refused the channel');
          return result.frame;
        }),
      );
    const send = async (
      from: typeof alice,
      content: string,
      parentId?: string,
    ): Promise<Extract<ServerFrame, { event: 'MESSAGE_CREATED' }>['data']> =>
      (
        await atomicallyOn(db)(
          async (tx) =>
            await sendMessage(tx, clock, from.context, {
              id: nextId(),
              content,
              ...(parentId === undefined ? {} : { parentId }),
            }),
        )
      ).message;

    const theirs = await send(alice, 'their words');
    const question = await send(carol, 'a question');
    const answer = await send(alice, 'their answer', question.id);
    const where = { channelId: room.channelId, messageId: theirs.id };
    const created: ServerFrame = { event: 'MESSAGE_CREATED', data: theirs, ts };
    const thread: ServerFrame = {
      event: 'THREAD_UPDATED',
      data: {
        channelId: room.channelId,
        messageId: question.id,
        thread: {
          replyCount: 1,
          lastReplyAt: NOW.toISOString(),
          resolvedAt: null,
          resolvedBy: null,
          knowledge: {
            version: 1,
            isQuestion: true,
            assigneeId: null,
            acceptedAnswer: { id: answer.id, content: 'their answer' },
            decisionNote: 'what we decided',
            decisionUrl: null,
          },
        },
      },
      version: 1,
      ts,
    };
    const revised = (deletedAt: string | null): ServerFrame => ({
      event: 'MESSAGE_REVISED',
      data: {
        ...where,
        parentId: null,
        content: deletedAt === null ? 'their other words' : '',
        editedAt: NOW.toISOString(),
        deletedAt,
        mentions: [],
      },
      version: 2,
      ts,
    });
    const reactions: ServerFrame = {
      event: 'REACTIONS_UPDATED',
      data: { ...where, reactions: [] },
      version: 3,
      ts,
    };
    const typing: ServerFrame = {
      event: 'TYPING',
      data: { channelId: room.channelId, userId: alice.userId, ttlMs: 3_000 },
      ts,
    };
    const every = [created, thread, revised(null), revised(NOW.toISOString()), reactions, typing];

    for (const frame of every) expect(await heard(frame)).toEqual([frame, frame, frame]);

    await atomicallyOn(db)(async (tx) => await blockPerson(tx, clock, bob.userId, alice.userId));
    const [toAlice, toBob, toCarol] = await heard(created);
    expect([toAlice, toCarol]).toEqual([created, created]);
    expect(toBob).toMatchObject({
      event: 'MESSAGE_CREATED',
      data: { id: theirs.id, content: '', blockedSender: true, sender: { id: alice.userId } },
    });
    const [, summary, unmasked] = await heard(thread);
    expect(unmasked).toEqual(thread);
    expect(summary).toMatchObject({
      data: {
        thread: {
          replyCount: 1,
          knowledge: {
            acceptedAnswer: { id: answer.id, content: '' },
            decisionNote: 'what we decided',
          },
        },
      },
    });
    for (const frame of [revised(null), reactions, typing])
      expect(await heard(frame)).toEqual([frame, undefined, frame]);
    // A deletion has no words in it, and the placeholder goes with the message.
    const gone = revised(NOW.toISOString());
    expect(await heard(gone)).toEqual([gone, gone, gone]);
    // Somebody else's message is whole for the blocker.
    const mine: ServerFrame = { event: 'MESSAGE_CREATED', data: question, ts };
    expect(await heard(mine)).toEqual([mine, mine, mine]);

    await atomicallyOn(db)(async (tx) => await unblockPerson(tx, bob.userId, alice.userId));
    for (const frame of every) expect(await heard(frame)).toEqual([frame, frame, frame]);
  });

  test('a frame that carries nobody’s words is withheld from nobody', async () => {
    const frames: ServerFrame[] = [
      { event: 'ACK', data: { channels: [] }, ts },
      { event: 'ERROR', data: { code: 'RATE_LIMITED', message: 'Slow down.' }, ts },
      { event: 'PONG', data: {}, ts },
      { event: 'SESSION_ENDED', data: { reason: 'signed-out' }, ts },
      { event: 'BLOCKS_UPDATED', data: { userId: crypto.randomUUID(), blocked: true }, ts },
    ];
    const channelId = crypto.randomUUID();
    frames.push({
      event: 'CHANNEL_STATE',
      data: {
        channelId,
        state: { lastReadMessageId: null, unreadCount: 0, unreadMentionCount: 0 },
      },
      version: 1,
      ts,
    });
    for (const frame of frames) {
      const asked = await sql<{ withheld: boolean }>`
        select ${wordsWithheld(frame, sql`${crypto.randomUUID()}::uuid`)} as withheld
      `.execute(cloned.db);
      expect(asked.rows).toEqual([{ withheld: false }]);
      expect(withoutWords(frame)).toBeUndefined();
    }
  });
});
