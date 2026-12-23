/** The words a workspace does not allow (D-480), at every place chat holds a person's words to them, over committed rows. */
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
import { NO_LOG, type EventBus } from '../../../platform/events';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import { aRoom, type Room } from '../../../testing/rooms';
import { createChannel } from '../channels/channels';
import { requireChannelById } from '../channels/guard';
import { updateChannel } from '../channels/settings';
import { deliverScheduled } from '../scheduled/delivery';
import { scheduleMessage } from '../scheduled/scheduled';
import type { ChatTx } from '../schema';
import { reviseMessage } from './edit';
import { sendMessage } from './messages';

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
const anId = (): string => {
  tick += 1;
  return messageId(new Date(NOW.getTime() + tick));
};

const forbid = async (room: Room, words: string[]): Promise<void> => {
  await cloned.db
    .updateTable('workspaces')
    .set({ forbidden_words: words })
    .where('id', '=', room.workspaceId)
    .execute();
};

const inOne = async <Result>(work: (tx: ChatTx) => Promise<Result>): Promise<Result> =>
  await atomicallyOn(cloned.db)(work);

/** `[field, word]` of a refusal for a forbidden word; the code of any other; `done` where there is none. */
const outcomeOf = async (work: Promise<unknown>): Promise<unknown> =>
  await work.then(
    () => 'done',
    (error: unknown) => {
      if (!(error instanceof AppError)) throw error;
      const { body } = error;
      return body.code === 'FORBIDDEN_WORD' ? [body.details.field, body.details.word] : body.code;
    },
  );

const aliceOf = (room: Room): Room['members'][string] => {
  const alice = room.members['alice'];
  if (alice === undefined) throw new Error('alice is not in the room');
  return alice;
};

const send = async (room: Room, content: string, id = anId()): Promise<string> => {
  await inOne(async (tx) => await sendMessage(tx, clock, aliceOf(room).context, { id, content }));
  return id;
};

const contentOf = async (id: string): Promise<string | undefined> =>
  (await cloned.db.selectFrom('messages').select('content').where('id', '=', id).executeTakeFirst())
    ?.content;

describe('integration: a message', () => {
  test('with a forbidden word is not written, disguised or not; one that only holds its letters is', async () => {
    const room = await aRoom(cloned.db, ['alice']);
    await forbid(room, ['darn', 'pislik']);
    for (const content of ['oh DARN', 'd4rn it', 'ne PİSLİK']) {
      const id = anId();
      expect(await outcomeOf(send(room, content, id))).toEqual([
        'content',
        content.includes('P') ? 'pislik' : 'darn',
      ]);
      expect(await contentOf(id)).toBeUndefined();
    }
    expect(await contentOf(await send(room, 'darning socks'))).toBe('darning socks');
  });

  test('in a direct message is held to the same list, and one of another workspace is not', async () => {
    const direct = await aRoom(cloned.db, ['alice', 'bob'], { type: 'direct_message' });
    const elsewhere = await aRoom(cloned.db, ['alice']);
    await forbid(direct, ['darn']);
    expect(await outcomeOf(send(direct, 'darn'))).toEqual(['content', 'darn']);
    expect(await outcomeOf(send(elsewhere, 'darn'))).toBe('done');
  });

  test('sent before its word was forbidden stays, and its retry is still answered', async () => {
    const room = await aRoom(cloned.db, ['alice']);
    const id = await send(room, 'darn');
    await forbid(room, ['darn']);
    expect(await outcomeOf(send(room, 'darn', id))).toBe('done');
    expect(await contentOf(id)).toBe('darn');
  });

  test('is not edited into one, and one that already was can be edited out of it', async () => {
    const room = await aRoom(cloned.db, ['alice']);
    const { userId } = aliceOf(room);
    const id = await send(room, 'fine');
    const old = await send(room, 'darn');
    await forbid(room, ['darn']);
    const edit = async (message: string, content: string): Promise<unknown> =>
      await outcomeOf(
        inOne(async (tx) => await reviseMessage(tx, clock, userId, message, content)),
      );
    expect(await edit(id, 'd a r n')).toEqual(['content', 'darn']);
    expect(await contentOf(id)).toBe('fine');
    expect(await edit(old, 'darn')).toBe('done');
    expect(await edit(old, 'darn, still')).toEqual(['content', 'darn']);
    expect(await edit(old, 'gone')).toBe('done');
    expect(await contentOf(old)).toBe('gone');
  });
});

describe('integration: a scheduled message', () => {
  const at = new Date(NOW.getTime() + 60_000);
  const schedule = async (room: Room, id: string, content: string): Promise<unknown> =>
    await outcomeOf(
      inOne(
        async (tx) =>
          await scheduleMessage(tx, clock, aliceOf(room).userId, room.channelId, id, {
            content,
            sendAt: at.toISOString(),
          }),
      ),
    );

  test('is refused when it is written and when it is changed, the draft kept as it was', async () => {
    const room = await aRoom(cloned.db, ['alice']);
    await forbid(room, ['darn']);
    const id = anId();
    expect(await schedule(room, id, 'darn')).toEqual(['content', 'darn']);
    expect(await schedule(room, id, 'fine')).toBe('done');
    expect(await schedule(room, id, 'darn')).toEqual(['content', 'darn']);
    expect(
      await cloned.db
        .selectFrom('scheduled_messages')
        .select('content')
        .where('id', '=', id)
        .execute(),
    ).toEqual([{ content: 'fine' }]);
  });

  test('whose word was forbidden meanwhile fails when it is due, and says why', async () => {
    const room = await aRoom(cloned.db, ['alice']);
    const id = anId();
    await cloned.db.deleteFrom('scheduled_messages').execute();
    expect(await schedule(room, id, 'darn')).toBe('done');
    await forbid(room, ['darn']);
    const bus: EventBus = {
      publish: () => Promise.resolve(),
      subscribe: () => false,
      unsubscribe: () => {
        /* nobody subscribes here */
      },
      forget: () => {
        /* nobody subscribes here */
      },
    };
    const run = { database: cloned.db, clock: fixedClock(at), bus, log: NO_LOG };
    expect(await deliverScheduled(run)).toBe(0);
    expect(
      await deliverScheduled({ database: cloned.db, clock: fixedClock(at), bus, log: NO_LOG }),
    ).toBe(0);
    expect(
      await cloned.db
        .selectFrom('scheduled_messages')
        .select(['state', 'failure_code'])
        .where('id', '=', id)
        .execute(),
    ).toEqual([{ state: 'failed', failure_code: 'FORBIDDEN_WORD' }]);
  });
});

describe('integration: a channel', () => {
  test('is not named for a forbidden word, nor its topic written with one', async () => {
    const room = await aRoom(cloned.db, ['alice']);
    await forbid(room, ['darn']);
    const create = async (input: { name: string; topic?: string }): Promise<unknown> =>
      await outcomeOf(
        inOne(async (tx) => {
          const member = await requireWorkspaceMembership(
            tx,
            aliceOf(room).userId,
            room.workspaceId,
          );
          return await createChannel(tx, clock, member, input);
        }),
      );
    expect(await create({ name: 'darn-it' })).toEqual(['name', 'darn']);
    expect(await create({ name: 'socks', topic: 'Darn!' })).toEqual(['topic', 'darn']);
    expect(await create({ name: 'socks', topic: 'darning' })).toBe('done');
  });

  test('is renamed though its topic, written before, holds one; what is new is held to the list', async () => {
    const room = await aRoom(cloned.db, ['alice']);
    const change = async (input: { name?: string; topic?: string }): Promise<unknown> =>
      await outcomeOf(
        inOne(async (tx) => {
          const context = await requireChannelById(tx, aliceOf(room).userId, room.channelId);
          return await updateChannel(tx, clock, context, input);
        }),
      );
    expect(await change({ topic: 'darn' })).toBe('done');
    await forbid(room, ['darn']);
    expect(await change({ name: 'renamed' })).toBe('done');
    expect(await change({ name: 'darn' })).toEqual(['name', 'darn']);
    expect(await change({ topic: 'darn!' })).toEqual(['topic', 'darn']);
    expect(await change({ topic: 'mended' })).toBe('done');
  });
});
