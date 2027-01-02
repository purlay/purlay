import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  closeIntegrationDatabase,
  DatabaseUnavailableError,
  leasingExecutor,
  sql,
  type ClonedDatabase,
  type Executor,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
} from '@purlay/db';
import { messageId, type ServerFrame } from '@purlay/types';
import { itemReferenceMarkdown } from '@purlay/markdown';
import { fixedClock } from '../../../platform/clock';
import { withinRequest } from '../../../platform/logging';
import { anItem, projectsPorts } from '../../../testing/item-references';
import { NO_LOG, type EventBus } from '../../../platform/events';
import { atomicallyOn } from '../../../platform/transactions';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { aRecordingLogger } from '../../../testing/doubles';
import { aRoom, type Room } from '../../../testing/rooms';
import { aMemoryStore } from '../../../testing/storage';
import { discardUpload, storeUpload } from '../../../modules/attachments/uploads';
import { sweepOrphans } from '../../../modules/jobs/jobs';
import { sendMessage } from '../messages/messages';
import { cancelScheduledMessage, scheduleMessage, scheduledMessages } from './scheduled';
import { deliverScheduled, sendScheduledNow } from './delivery';
import { aSession } from '../../../testing/signed-in';
import { watchStatements } from '../../../testing/statement-counter';
import { markLifted, markSuspended } from '../../../testing/suspension-world';

/** Which draft holds a file, from chat's own table (D-250), or null when none does. */
const reservationOf = async (db: Executor, fileId: string): Promise<string | null> =>
  (
    await db
      .selectFrom('scheduled_message_attachments')
      .select('scheduled_message_id')
      .where('attachment_id', '=', fileId)
      .executeTakeFirst()
  )?.scheduled_message_id ?? null;

const now = new Date('2026-10-28T12:00:00Z');
const clock = fixedClock(now);
const due = fixedClock(new Date(now.getTime() + 60_000));
const sendAt = due.now().toISOString();
let cloned: ClonedDatabase;
beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);
afterAll(async () => {
  await cloned.drop();
  await closeIntegrationDatabase();
}, DROP_HOOK_MS);

const refusalOf = async (attempt: Promise<unknown>): Promise<unknown> => {
  try {
    await attempt;
  } catch (error) {
    return error;
  }
  throw new Error('expected a refusal');
};
const setup = async (): Promise<{
  db: ClonedDatabase['db'];
  room: Room;
  alice: Room['members'][string];
  bob: Room['members'][string];
  id: string;
  events: ServerFrame[];
  dependencies: Parameters<typeof deliverScheduled>[0];
  put: (content?: string, attachmentIds?: string[]) => ReturnType<typeof scheduleMessage>;
}> => {
  const db = cloned.db;
  const room = await aRoom(db, ['alice', 'bob']);
  const alice = room.members['alice'];
  const bob = room.members['bob'];
  if (alice === undefined || bob === undefined) throw new Error('missing test members');
  const id = messageId(now);
  const events: ServerFrame[] = [];
  const bus: EventBus = {
    publish: (_topic, frame) => {
      events.push(frame);
      return Promise.resolve();
    },
    subscribe: () => false,
    unsubscribe: () => {
      /* no subscriptions in this recorder */
    },
    forget: () => {
      /* no subscriptions in this recorder */
    },
  };
  const dependencies = { database: db, clock: due, bus, log: NO_LOG };
  const put = async (
    content = 'Tomorrow',
    attachmentIds?: string[],
  ): ReturnType<typeof scheduleMessage> =>
    await atomicallyOn(db)(
      async (tx) =>
        await scheduleMessage(tx, clock, alice.userId, room.channelId, id, {
          content,
          sendAt,
          ...(attachmentIds === undefined ? {} : { attachmentIds }),
        }),
    );
  return { db, room, alice, bob, id, events, dependencies, put };
};

describe('integration: durable scheduled messages', () => {
  test('the personal limit holds while replacement at the limit remains possible', async () => {
    const { db, room, alice, id, put } = await setup();
    await db
      .insertInto('scheduled_messages')
      .values(
        Array.from({ length: 100 }, (_, index) => ({
          id: index === 0 ? id : messageId(now),
          user_id: alice.userId,
          workspace_id: room.workspaceId,
          channel_id: room.channelId,
          content: 'Pending',
          send_at: new Date(now.getTime() + 86_400_000),
        })),
      )
      .execute();
    await put('Replacement');
    expect(
      await refusalOf(
        atomicallyOn(db)(
          async (tx) =>
            await scheduleMessage(tx, clock, alice.userId, room.channelId, messageId(now), {
              content: 'Extra',
              sendAt,
            }),
        ),
      ),
    ).toMatchObject({ body: { code: 'SCHEDULED_MESSAGE_LIMIT' } });
    // Keep this test's due row out of the later delivery tests' global queue.
    await db.deleteFrom('scheduled_messages').where('user_id', '=', alice.userId).execute();
  });

  test('reply targets must be roots and failed replacements roll back attachment reservations', async () => {
    const { db, room, alice, put, id } = await setup();
    const atomically = atomicallyOn(db);
    const storage = aMemoryStore();
    const context = await requireWorkspaceMembership(db, alice.userId, room.workspaceId);
    const { attachment: file } = await storeUpload({ atomically, storage, log: NO_LOG }, context, {
      id: messageId(now),
      name: 'keep.txt',
      bytes: new Uint8Array([1]),
    });
    await put('Keep', [file.id]);
    expect(await refusalOf(put('Lose', [messageId(now)]))).toMatchObject({
      body: { code: 'ATTACHMENT_NOT_FOUND' },
    });
    expect(await reservationOf(db, file.id)).toBe(id);
    const root = await atomically(
      async (tx) =>
        await sendMessage(tx, clock, alice.context, { id: messageId(now), content: 'Root' }),
    );
    const reply = await atomically(
      async (tx) =>
        await sendMessage(tx, clock, alice.context, {
          id: messageId(now),
          content: 'Reply',
          parentId: root.message.id,
        }),
    );
    expect(
      await refusalOf(
        atomically(
          async (tx) =>
            await scheduleMessage(tx, clock, alice.userId, room.channelId, id, {
              content: 'Too deep',
              sendAt,
              parentId: reply.message.id,
            }),
        ),
      ),
    ).toMatchObject({ body: { code: 'VALIDATION_FAILED' } });
    await atomically(async (tx) => {
      await cancelScheduledMessage(tx, alice.userId, room.channelId, id);
    });
  });

  test('replacement is one private draft, and only its owner can change or cancel it', async () => {
    const { db, room, alice, bob, id, put } = await setup();
    await put();
    expect((await put('Edited')).content).toBe('Edited');
    const context = await requireWorkspaceMembership(db, alice.userId, room.workspaceId);
    expect(await scheduledMessages(db, context)).toHaveLength(1);
    expect(
      await scheduledMessages(
        db,
        await requireWorkspaceMembership(db, bob.userId, room.workspaceId),
      ),
    ).toEqual([]);
    expect(
      await refusalOf(
        atomicallyOn(db)(async (tx) => {
          await cancelScheduledMessage(tx, bob.userId, room.channelId, id);
        }),
      ),
    ).toMatchObject({ body: { code: 'SCHEDULED_MESSAGE_NOT_FOUND' } });
    await atomicallyOn(db)(async (tx) => {
      await cancelScheduledMessage(tx, alice.userId, room.channelId, id);
    });
    expect(await scheduledMessages(db, context)).toEqual([]);
  });

  test('two delivery processes and a restart send once, at the due time, through normal realtime', async () => {
    const { db, room, id, put, dependencies, events } = await setup();
    await put();
    expect(await deliverScheduled({ ...dependencies, clock })).toBe(0);
    const counts = await Promise.all([
      deliverScheduled(dependencies),
      deliverScheduled(dependencies),
    ]);
    expect(counts.reduce((a, b) => a + b, 0)).toBe(1);
    expect(await deliverScheduled(dependencies)).toBe(0);
    const messages = await db
      .selectFrom('messages')
      .selectAll()
      .where('channel_id', '=', room.channelId)
      .execute();
    expect(messages).toHaveLength(1);
    expect(messages[0]?.id).not.toBe(id);
    expect(messages[0]?.created_at.toISOString()).toBe(sendAt);
    expect(events.some((event) => event.event === 'MESSAGE_CREATED')).toBe(true);
    expect(await refusalOf(put())).toMatchObject({ body: { code: 'SCHEDULED_MESSAGE_SENT' } });
  });

  /** So many messages of alice's in the room, all due at the same moment. */
  const manyDue = async (
    { db, room, alice }: Awaited<ReturnType<typeof setup>>,
    many: number,
    at = due.now(),
  ): Promise<void> => {
    await db
      .insertInto('scheduled_messages')
      .values(
        Array.from({ length: many }, (_, index) => ({
          id: messageId(now),
          user_id: alice.userId,
          workspace_id: room.workspaceId,
          channel_id: room.channelId,
          content: `Number ${String(index)}`,
          send_at: at,
        })),
      )
      .execute();
  };
  /** The words of the messages in the room: one said twice is there twice. */
  const saidIn = async (db: Executor, room: Room): Promise<readonly string[]> =>
    (
      await db
        .selectFrom('messages')
        .select('content')
        .where('channel_id', '=', room.channelId)
        .execute()
    )
      .map((message) => message.content)
      .sort();
  const numbers = (many: number): readonly string[] =>
    Array.from({ length: many }, (_, index) => `Number ${String(index)}`).sort();

  test('one pass sends all that is due, however many chose the same minute, and begins none once it is to end (#2905)', async () => {
    const world = await setup();
    const many = 120;
    await manyDue(world, many);
    const { db, room, dependencies, events } = world;
    const stopping = (): boolean =>
      events.filter((event) => event.event === 'MESSAGE_CREATED').length >= 3;
    expect(await deliverScheduled({ ...dependencies, stopping })).toBe(3);
    expect(await saidIn(db, room)).toHaveLength(3);
    expect(await deliverScheduled(dependencies)).toBe(many - 3);
    expect(await saidIn(db, room)).toEqual(numbers(many));
  });

  test('two passes at once share what is due, and each message is sent once (#2905)', async () => {
    const world = await setup();
    const many = 130;
    await manyDue(world, many);
    const counts = await Promise.all([
      deliverScheduled(world.dependencies),
      deliverScheduled(world.dependencies),
    ]);
    expect(counts.reduce((all, count) => all + count, 0)).toBe(many);
    expect(await saidIn(world.db, world.room)).toEqual(numbers(many));
  });

  test('a workspace with many due does not keep the messages of another waiting behind them (#2905)', async () => {
    const crowded = await setup();
    await manyDue(crowded, 20, new Date(due.now().getTime() - 1_000));
    const quiet = await setup();
    await manyDue(quiet, 1);
    // Two are sent, both told on this bus: the crowd's first and then, though it came due later, the other's.
    const stopping = (): boolean =>
      crowded.events.filter((event) => event.event === 'MESSAGE_CREATED').length >= 2;
    await deliverScheduled({ ...crowded.dependencies, stopping });
    expect(await saidIn(quiet.db, quiet.room)).toEqual(numbers(1));
    expect(await deliverScheduled(crowded.dependencies)).toBe(19);
  });

  /** While it acts, every message whose words begin so fails in the database itself, which no rule of ours answers for. */
  const whileBroken = async (
    db: Executor,
    words: string,
    act: () => Promise<void>,
  ): Promise<void> => {
    await sql`create function break_message() returns trigger language plpgsql as
      $$ begin raise exception 'the disk said no' using errcode = 'XX000'; end $$`.execute(db);
    await sql`create trigger break_message before insert on messages for each row
      when (new.content like ${sql.lit(`${words}%`)}) execute function break_message()`.execute(db);
    try {
      await act();
    } finally {
      await sql`drop trigger break_message on messages`.execute(db);
      await sql`drop function break_message()`.execute(db);
    }
  };

  test('messages that fail unexpectedly, more than are read at a time, keep none behind them waiting: said once without their words, tried again by the next pass (#2905)', async () => {
    const broken = await setup();
    const many = 101;
    await broken.put('Behind them');
    await manyDue(broken, many, new Date(due.now().getTime() - 1_000));
    const { log, lines } = aRecordingLogger();
    let failures = 0;
    const countFailure = (): void => {
      failures += 1;
    };
    await whileBroken(broken.db, 'Number', async () => {
      // Ended rather than gone round in for ever, should it read the same ones again.
      const stopping = (): boolean => failures > many;
      expect(await deliverScheduled({ ...broken.dependencies, log, countFailure, stopping })).toBe(
        1,
      );
    });
    expect(await saidIn(broken.db, broken.room)).toEqual(['Behind them']);
    expect(failures).toBe(many);
    const said = lines.filter((line) => line['level'] === 'error');
    expect(said).toHaveLength(1);
    expect(said[0]).toMatchObject({ messages: many, err: { message: 'the disk said no' } });
    expect(JSON.stringify(lines)).not.toContain('Number ');
    // Nothing is written on them: whatever it was may be over.
    expect(await deliverScheduled(broken.dependencies)).toBe(many);
  });

  test('a database that is lost ends the pass at once, and the rest is the next one’s (#2905)', async () => {
    const world = await setup();
    await manyDue(world, 5);
    let asked = 0;
    // The first reads what is due, the second sends one: then there is no connection to be had.
    const database = leasingExecutor(world.db, () => {
      asked += 1;
      return asked > 2
        ? Promise.reject(new DatabaseUnavailableError(new Error('gone')))
        : Promise.resolve(undefined);
    });
    expect(await refusalOf(deliverScheduled({ ...world.dependencies, database }))).toBeInstanceOf(
      DatabaseUnavailableError,
    );
    expect(asked).toBe(3);
    expect(await deliverScheduled(world.dependencies)).toBe(4);
  });

  test('a message another connection holds is left to it, and the pass sends the rest and ends (#2905)', async () => {
    const world = await setup();
    const { db, room, dependencies } = world;
    await manyDue(world, 3);
    const held = Promise.withResolvers<undefined>();
    const letGo = Promise.withResolvers<undefined>();
    const holder = db.transaction().execute(async (transaction) => {
      await transaction
        .selectFrom('scheduled_messages')
        .select('id')
        .where('channel_id', '=', room.channelId)
        .where('content', '=', 'Number 0')
        .forUpdate()
        .execute();
      held.resolve(undefined);
      await letGo.promise;
    });
    await held.promise;
    try {
      expect(await deliverScheduled(dependencies)).toBe(2);
      expect(await saidIn(db, room)).toEqual(['Number 1', 'Number 2']);
    } finally {
      letGo.resolve(undefined);
      await holder;
    }
    expect(await deliverScheduled(dependencies)).toBe(1);
  });

  test('a reference to a work item is asked at delivery under the workspace’s grants: refused without projects (D-391)', async () => {
    const deliverUnder = async (granted: readonly string[]): Promise<unknown> => {
      const { db, room, id, put, dependencies } = await setup();
      const item = await anItem(db, room.workspaceId, now);
      await put(itemReferenceMarkdown(item, 'WEB-1'));
      await withinRequest(
        {
          requestId: 'worker:chat:deliver:scheduled',
          startedAt: 0,
          module: 'chat',
          entitlements: { effective: () => new Set(granted), refused: () => undefined },
        },
        async () => await deliverScheduled({ ...dependencies, ports: projectsPorts(db) }),
      );
      return await db
        .selectFrom('scheduled_messages')
        .select(['state', 'failure_code'])
        .where('id', '=', id)
        .executeTakeFirst();
    };
    expect(await deliverUnder(['chat', 'projects'])).toEqual({ state: 'sent', failure_code: null });
    expect(await deliverUnder(['chat'])).toEqual({
      state: 'failed',
      failure_code: 'VALIDATION_FAILED',
    });
  });

  test('lost membership fails without a message; editing after rejoining retries it', async () => {
    const { db, room, alice, id, put, dependencies } = await setup();
    await put();
    await db
      .deleteFrom('channel_members')
      .where('channel_id', '=', room.channelId)
      .where('user_id', '=', alice.userId)
      .execute();
    expect(await deliverScheduled(dependencies)).toBe(0);
    expect(
      await db
        .selectFrom('scheduled_messages')
        .select(['state', 'failure_code'])
        .where('id', '=', id)
        .executeTakeFirst(),
    ).toEqual({ state: 'failed', failure_code: 'NOT_A_CHANNEL_MEMBER' });
    expect(
      await db
        .selectFrom('messages')
        .select('id')
        .where('channel_id', '=', room.channelId)
        .execute(),
    ).toEqual([]);
    await db
      .insertInto('channel_members')
      .values({ channel_id: room.channelId, user_id: alice.userId })
      .execute();
    await put('Retry');
    expect(await deliverScheduled(dependencies)).toBe(1);
  });

  test('reserved files survive orphan cleanup and cannot be discarded or sent elsewhere', async () => {
    const { db, room, alice, id, put, dependencies } = await setup();
    const storage = aMemoryStore();
    const atomically = atomicallyOn(db);
    const context = await requireWorkspaceMembership(db, alice.userId, room.workspaceId);
    const { attachment: file } = await storeUpload({ atomically, storage, log: NO_LOG }, context, {
      id: messageId(now),
      name: 'notes.txt',
      bytes: new Uint8Array([1, 2]),
    });
    await put('', [file.id]);
    await db
      .updateTable('attachments')
      .set({ created_at: new Date(now.getTime() - 2 * 86_400_000) })
      .where('id', '=', file.id)
      .execute();
    await sweepOrphans({ database: db, clock, storage, log: NO_LOG });
    expect(await reservationOf(db, file.id)).toBe(id);
    expect(
      await refusalOf(discardUpload({ atomically, storage, log: NO_LOG }, alice.userId, file.id)),
    ).toMatchObject({ body: { code: 'ATTACHMENT_NOT_FOUND' } });
    expect(
      await refusalOf(
        atomically(
          async (tx) =>
            await sendMessage(tx, clock, alice.context, {
              id: messageId(now),
              content: '',
              attachmentIds: [file.id],
            }),
        ),
      ),
    ).toMatchObject({ body: { code: 'ATTACHMENT_NOT_FOUND' } });
    expect(await deliverScheduled(dependencies)).toBe(1);
    expect(await reservationOf(db, file.id)).toBeNull();
    const link = await db
      .selectFrom('message_attachments')
      .select('message_id')
      .where('attachment_id', '=', file.id)
      .executeTakeFirst();
    expect(link?.message_id).toBeDefined();
    const claim = await db
      .selectFrom('attachments')
      .select('claimed_at')
      .where('id', '=', file.id)
      .executeTakeFirstOrThrow();
    expect(claim.claimed_at).not.toBeNull();
  });

  test('a cancelled draft and one its channel took give their files back to the orphan sweep (D-250)', async () => {
    const { db, room, alice, put, id } = await setup();
    const atomically = atomicallyOn(db);
    const storage = aMemoryStore();
    const context = await requireWorkspaceMembership(db, alice.userId, room.workspaceId);
    const upload = async (name: string): Promise<string> =>
      (
        await storeUpload({ atomically, storage, log: NO_LOG }, context, {
          id: messageId(now),
          name,
          bytes: new Uint8Array([3]),
        })
      ).attachment.id;
    const claimOf = async (fileId: string): Promise<Date | null | undefined> =>
      (
        await db
          .selectFrom('attachments')
          .select('claimed_at')
          .where('id', '=', fileId)
          .executeTakeFirst()
      )?.claimed_at;
    const first = await upload('first.txt');
    await put('', [first]);
    expect(await claimOf(first)).not.toBeNull();
    await atomically(async (tx) => {
      await cancelScheduledMessage(tx, alice.userId, room.channelId, id);
    });
    expect(await reservationOf(db, first)).toBeNull();
    expect(await claimOf(first)).toBeNull();
    const second = await upload('second.txt');
    const other = messageId(now);
    await atomically(
      async (tx) =>
        await scheduleMessage(tx, clock, alice.userId, room.channelId, other, {
          content: '',
          sendAt,
          attachmentIds: [second],
        }),
    );
    await db.deleteFrom('scheduled_messages').where('id', '=', other).execute();
    expect(await claimOf(second)).toBeNull();
    await db
      .updateTable('attachments')
      .set({ created_at: new Date(now.getTime() - 2 * 86_400_000) })
      .where('id', 'in', [first, second])
      .execute();
    await sweepOrphans({ database: db, clock, storage, log: NO_LOG });
    expect(await claimOf(first)).toBeUndefined();
    expect(await claimOf(second)).toBeUndefined();
  });

  test('invalid times, empty content and a root in another channel are refused', async () => {
    const { db, room, alice, id } = await setup();
    for (const input of [
      { content: 'Past', sendAt: now.toISOString() },
      { content: '', sendAt },
      { content: 'Too far', sendAt: '2030-01-01T00:00:00Z' },
    ]) {
      expect(
        await refusalOf(
          atomicallyOn(db)(
            async (tx) => await scheduleMessage(tx, clock, alice.userId, room.channelId, id, input),
          ),
        ),
      ).toMatchObject({ body: { code: 'VALIDATION_FAILED' } });
    }
    expect(
      await refusalOf(
        atomicallyOn(db)(
          async (tx) =>
            await scheduleMessage(tx, clock, alice.userId, room.channelId, id, {
              content: 'Reply',
              sendAt,
              parentId: messageId(now),
            }),
        ),
      ),
    ).toMatchObject({ body: { code: 'MESSAGE_NOT_FOUND' } });
  });
});

describe('integration: the scheduled messages of a suspended workspace (D-569)', () => {
  const daysOn = (days: number): Date => new Date(due.now().getTime() + days * 86_400_000);
  const rowsOf = async (
    db: Executor,
    workspaceId: string,
  ): Promise<readonly { state: string; failure_code: string | null; updated_at: Date }[]> =>
    await db
      .selectFrom('scheduled_messages')
      .select(['state', 'failure_code', 'updated_at'])
      .where('workspace_id', '=', workspaceId)
      .orderBy('content')
      .execute();
  /** The words of the messages in the room. */
  const saidIn = async (db: Executor, room: Room): Promise<readonly string[]> =>
    (
      await db
        .selectFrom('messages')
        .select('content')
        .where('channel_id', '=', room.channelId)
        .execute()
    )
      .map((message) => message.content)
      .sort();
  /** A message of alice's that failed before anything closed. */
  const aFailedOne = async ({
    db,
    room,
    alice,
  }: Awaited<ReturnType<typeof setup>>): Promise<void> => {
    await db
      .insertInto('scheduled_messages')
      .values({
        id: messageId(now),
        user_id: alice.userId,
        workspace_id: room.workspaceId,
        channel_id: room.channelId,
        content: 'Earlier',
        send_at: now,
        state: 'failed',
        failure_code: 'CHANNEL_NOT_FOUND',
        updated_at: now,
      })
      .execute();
  };
  const ended = async (db: Executor, userId: string): Promise<string> => {
    const { sessionId } = await aSession(db, clock, userId);
    await db.updateTable('sessions').set({ revoked_at: now }).where('id', '=', sessionId).execute();
    return sessionId;
  };

  test('a message of a suspended workspace waits untouched however long, a failed one is kept, and another’s is sent', async () => {
    const closed = await setup();
    const open = await setup();
    await closed.put();
    await aFailedOne(closed);
    await open.put();
    const before = await rowsOf(closed.db, closed.room.workspaceId);
    await markSuspended(closed.db, closed.room.workspaceId, now);

    await deliverScheduled({ ...closed.dependencies, clock: fixedClock(daysOn(31)) });
    expect(await rowsOf(closed.db, closed.room.workspaceId)).toEqual(before);
    expect((await rowsOf(open.db, open.room.workspaceId)).map((row) => row.state)).toEqual([
      'sent',
    ]);
    expect(await saidIn(open.db, open.room)).toEqual(['Tomorrow']);

    // Lifted: the failed one is kept for a week more, and what has just failed for its thirty days.
    await markLifted(closed.db, closed.room.workspaceId, daysOn(31));
    await deliverScheduled({ ...closed.dependencies, clock: fixedClock(daysOn(32)) });
    expect((await rowsOf(closed.db, closed.room.workspaceId)).map((row) => row.state)).toEqual([
      'failed',
      'failed',
    ]);
    await deliverScheduled({ ...closed.dependencies, clock: fixedClock(daysOn(39)) });
    expect(
      (await rowsOf(closed.db, closed.room.workspaceId)).map((row) => row.failure_code),
    ).toEqual(['WORKSPACE_SUSPENDED']);
  });

  test('a scheduled message whose time passed during a suspension is not sent at the lift, and its author may send it', async () => {
    const { db, room, alice, id, put, dependencies } = await setup();
    await put('Bayram kutlu olsun');
    await markSuspended(db, room.workspaceId, now);
    const liftedAt = daysOn(1);
    await markLifted(db, room.workspaceId, liftedAt);
    const later = fixedClock(new Date(liftedAt.getTime() + 60_000));
    // One whose time is that of the lift, or after it, is sent as any other.
    await db
      .insertInto('scheduled_messages')
      .values({
        id: messageId(now),
        user_id: alice.userId,
        workspace_id: room.workspaceId,
        channel_id: room.channelId,
        content: 'After the lift',
        send_at: liftedAt,
      })
      .execute();

    await deliverScheduled({ ...dependencies, clock: later });
    expect(await saidIn(db, room)).toEqual(['After the lift']);
    expect(
      await db
        .selectFrom('scheduled_messages')
        .select(['state', 'failure_code'])
        .where('id', '=', id)
        .executeTakeFirstOrThrow(),
    ).toEqual({ state: 'failed', failure_code: 'WORKSPACE_SUSPENDED' });

    const { sessionId } = await aSession(db, later, alice.userId);
    await sendScheduledNow(
      { ...dependencies, clock: later },
      { userId: alice.userId, sessionId },
      room.channelId,
      id,
    );
    expect(await saidIn(db, room)).toEqual(['After the lift', 'Bayram kutlu olsun']);
  });

  test('a suspension between the listing and the sending leaves each message waiting, unmarked', async () => {
    const { db, room, alice, put, dependencies } = await setup();
    await put();
    // Its session has ended: refused before the row is claimed, and still not written on.
    await db
      .insertInto('scheduled_messages')
      .values({
        id: messageId(now),
        user_id: alice.userId,
        workspace_id: room.workspaceId,
        channel_id: room.channelId,
        content: 'Signed out',
        send_at: due.now(),
        source_session_id: await ended(db, alice.userId),
      })
      .execute();
    const before = await rowsOf(db, room.workspaceId);
    let closed = false;
    const database = watchStatements(db, async (statement) => {
      if (closed || !statement.includes('row_number() over')) return;
      closed = true;
      await markSuspended(db, room.workspaceId, now);
    });
    await deliverScheduled({ ...dependencies, database });
    expect(closed).toBe(true);
    expect(await rowsOf(db, room.workspaceId)).toEqual(before);
    expect(await saidIn(db, room)).toEqual([]);
  });

  test('one whose session ran out under the suspension fails with the suspension’s reason, not the session’s', async () => {
    const { db, room, alice, dependencies } = await setup();
    const { sessionId } = await aSession(db, clock, alice.userId);
    await db
      .insertInto('scheduled_messages')
      .values({
        id: messageId(now),
        user_id: alice.userId,
        workspace_id: room.workspaceId,
        channel_id: room.channelId,
        content: 'Tomorrow',
        send_at: due.now(),
        source_session_id: sessionId,
      })
      .execute();
    await markSuspended(db, room.workspaceId, now);
    await db
      .updateTable('sessions')
      .set({ expires_at: daysOn(1) })
      .where('id', '=', sessionId)
      .execute();
    await markLifted(db, room.workspaceId, daysOn(40));
    await deliverScheduled({ ...dependencies, clock: fixedClock(daysOn(40.1)) });
    expect((await rowsOf(db, room.workspaceId)).map((row) => row.failure_code)).toEqual([
      'WORKSPACE_SUSPENDED',
    ]);
    expect(await saidIn(db, room)).toEqual([]);
  });

  test('a suspension committed as the claim is answered leaves the message waiting', async () => {
    const { db, room, put, dependencies } = await setup();
    await put();
    let closed = false;
    const database = watchStatements(db, async (statement) => {
      if (closed || !statement.includes('for update skip locked')) return;
      closed = true;
      await markSuspended(db, room.workspaceId, now);
    });
    await deliverScheduled({ ...dependencies, database });
    expect(closed).toBe(true);
    expect((await rowsOf(db, room.workspaceId)).map((row) => row.state)).toEqual(['pending']);
    expect(await saidIn(db, room)).toEqual([]);
  });
});
