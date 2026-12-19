/**
 * Moving a read position: forward only, recounted from rows, refused for a message
 * that is not in the channel (D-99 §4, I-3, I-6).
 */
import { afterAll, describe, expect, test } from 'bun:test';
import {
  closeIntegrationDatabase,
  withRollback,
  type Executor,
  type Transaction,
} from '@purlay/db';
import { fixedClock } from '../../../platform/clock';
import { requireChannelById, withinMessageHistory, type ChannelContext } from './guard';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { aChannelWith, aConversation, aMessageIn } from '../../../testing/conversations';
import type { TestUser } from '../../../testing/users';
import { markAllRead, markRead } from './read-state';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const clock = fixedClock(new Date('2026-09-09T12:00:00.000Z'));

interface Setup {
  readonly workspaceId: string;
  readonly channelId: string;
  readonly reader: TestUser;
  readonly writer: TestUser;
  readonly context: ChannelContext;
  readonly say: (
    sender: TestUser,
    options?: { parentId?: string; deleted?: boolean },
  ) => Promise<string>;
}

const aReaderAndAWriter = async (db: Executor): Promise<Setup> => {
  const { workspaceId, users } = await aConversation(db, 'rs-reader', 'rs-writer');
  const [reader, writer] = users as [TestUser, TestUser];
  const channelId = await aChannelWith(db, workspaceId, 'talk', reader, writer);
  const context = await requireChannelById(db, reader.userId, channelId);
  return {
    workspaceId,
    channelId,
    reader,
    writer,
    context,
    say: async (sender, options) =>
      await aMessageIn(db, { workspaceId, channelId }, sender, options),
  };
};

const stateOf = async (db: Executor, setup: Setup): Promise<unknown> => {
  const row = await db
    .selectFrom('channel_members')
    .select(['last_read_message_id', 'unread_count', 'unread_mention_count'])
    .where('channel_id', '=', setup.channelId)
    .where('user_id', '=', setup.reader.userId)
    .executeTakeFirstOrThrow();
  return row;
};

const aNotification = async (
  db: Executor,
  setup: Setup,
  messageId: string,
  type: 'mention' | 'direct_message' | 'thread_reply' | 'thread_resolved',
): Promise<void> => {
  await db
    .insertInto('notifications')
    .values({
      user_id: setup.reader.userId,
      workspace_id: setup.workspaceId,
      channel_id: setup.channelId,
      message_id: messageId,
      type,
    })
    .execute();
};

describe('integration: moving a read position', () => {
  test('recounts what is past it from the messages, and ignores your own and deleted ones', async () => {
    await withRollback(async (db) => {
      const setup = await aReaderAndAWriter(db);
      const first = await setup.say(setup.writer);
      await setup.say(setup.writer);
      await setup.say(setup.reader);
      await setup.say(setup.writer, { deleted: true });
      await setup.say(setup.writer);
      // The counters as a send would have left them: three by others past nothing read.
      await db
        .updateTable('channel_members')
        .set({ unread_count: 3 })
        .where('user_id', '=', setup.reader.userId)
        .execute();

      const outcome = await markRead(db, clock, setup.context, first);
      expect(outcome.moved).toBe(true);
      // Past `first`: one more from the writer, the reader's own, a deleted one, one more from
      // the writer. Their own and the deleted one are not waiting for them.
      expect(outcome.state).toEqual({
        lastReadMessageId: first,
        unreadCount: 2,
        unreadMentionCount: 0,
      });
    });
  });

  test('replies count as unread, as roots do', async () => {
    await withRollback(async (db) => {
      const setup = await aReaderAndAWriter(db);
      const root = await setup.say(setup.reader);
      await setup.say(setup.writer, { parentId: root });

      const outcome = await markRead(db, clock, setup.context, root);
      expect(outcome.state.unreadCount).toBe(1);
    });
  });

  test('what needs you is the lesser of the unread messages and the unread notifications of its kinds', async () => {
    await withRollback(async (db) => {
      const setup = await aReaderAndAWriter(db);
      const first = await setup.say(setup.writer);
      const mention = await setup.say(setup.writer);
      const reply = await setup.say(setup.writer);
      await setup.say(setup.writer);
      await aNotification(db, setup, mention, 'mention');
      await aNotification(db, setup, reply, 'thread_reply');
      // Told, and not counted: a resolution is not a message.
      await aNotification(db, setup, reply, 'thread_resolved');

      const outcome = await markRead(db, clock, setup.context, first);
      expect(outcome.state).toEqual({
        lastReadMessageId: first,
        unreadCount: 3,
        unreadMentionCount: 2,
      });
    });
  });

  /** I-6: a mention can not outnumber the messages, whatever the notification rows say. */
  test('never reports more that need you than are unread', async () => {
    await withRollback(async (db) => {
      const setup = await aReaderAndAWriter(db);
      const first = await setup.say(setup.writer);
      const second = await setup.say(setup.writer);
      await aNotification(db, setup, second, 'mention');
      await aNotification(db, setup, second, 'direct_message');
      await aNotification(db, setup, second, 'thread_reply');

      const outcome = await markRead(db, clock, setup.context, first);
      expect(outcome.state.unreadCount).toBe(1);
      expect(outcome.state.unreadMentionCount).toBe(1);
    });
  });

  test('marks the notifications at or behind the position read, and only those', async () => {
    await withRollback(async (db) => {
      const setup = await aReaderAndAWriter(db);
      const behind = await setup.say(setup.writer);
      const at = await setup.say(setup.writer);
      const past = await setup.say(setup.writer);
      for (const id of [behind, at, past]) await aNotification(db, setup, id, 'mention');

      await markRead(db, clock, setup.context, at);
      const unread = await db
        .selectFrom('notifications')
        .select('message_id')
        .where('read_at', 'is', null)
        .execute();
      expect(unread.map((row) => row.message_id)).toEqual([past]);
    });
  });

  test('a position at or behind the current one changes nothing, and says so', async () => {
    await withRollback(async (db) => {
      const setup = await aReaderAndAWriter(db);
      const first = await setup.say(setup.writer);
      const second = await setup.say(setup.writer);
      await setup.say(setup.writer);
      await markRead(db, clock, setup.context, second);
      const afterSecond = await stateOf(db, setup);

      for (const behind of [second, first]) {
        const outcome = await markRead(db, clock, setup.context, behind);
        expect(outcome.moved).toBe(false);
        expect(outcome.state.lastReadMessageId).toBe(second);
        expect(outcome.state.unreadCount).toBe(1);
        expect(await stateOf(db, setup)).toEqual(afterSecond);
      }
    });
  });

  test('a message of another channel is MESSAGE_NOT_FOUND, not a database error', async () => {
    await withRollback(async (db) => {
      const setup = await aReaderAndAWriter(db);
      const elsewhere = await aChannelWith(db, setup.workspaceId, 'elsewhere', setup.writer);
      const theirs = await aMessageIn(
        db,
        { workspaceId: setup.workspaceId, channelId: elsewhere },
        setup.writer,
      );

      for (const id of [theirs, crypto.randomUUID()]) {
        const error = await markRead(db, clock, setup.context, id).catch((t: unknown) => t);
        expect(error).toMatchObject({ status: 404, body: { code: 'MESSAGE_NOT_FOUND' } });
      }
      expect((await stateOf(db, setup)) as { last_read_message_id: unknown }).toMatchObject({
        last_read_message_id: null,
      });
    });
  });

  test('a channel you can see and have not joined has no position to move', async () => {
    await withRollback(async (db) => {
      const setup = await aReaderAndAWriter(db);
      const stranger = await aConversation(db, 'rs-nobody');
      // Same workspace, public channel, not a member of it.
      const [outsider] = stranger.users;
      if (outsider === undefined) throw new Error('no outsider was made');
      await db
        .insertInto('workspace_members')
        .values({ workspace_id: setup.workspaceId, user_id: outsider.userId })
        .execute();
      const context = await requireChannelById(db, outsider.userId, setup.channelId);
      const message = await setup.say(setup.writer);

      const error = await markRead(db, clock, context, message).catch((t: unknown) => t);
      expect(error).toMatchObject({ status: 404, body: { code: 'CHANNEL_NOT_FOUND' } });
    });
  });
});

describe('integration: marking every channel read (D-238)', () => {
  interface Workspace {
    readonly workspaceId: string;
    readonly reader: TestUser;
    readonly writer: TestUser;
    /** A channel both are in, and something in it. */
    readonly channel: (name: string) => Promise<string>;
    readonly say: (
      channelId: string,
      sender: TestUser,
      options?: { parentId?: string },
    ) => Promise<string>;
    /** The reader's counters as sends would have left them. */
    readonly unread: (channelId: string, count: number, mentions?: number) => Promise<void>;
    readonly row: (channelId: string) => Promise<{
      last_read_message_id: string | null;
      unread_count: number;
      unread_mention_count: number;
      state_version: number;
    }>;
    readonly readAll: () => ReturnType<typeof markAllRead>;
  }

  const aWorkspace = async (db: Transaction): Promise<Workspace> => {
    const { workspaceId, users } = await aConversation(db, 'ra-reader', 'ra-writer');
    const [reader, writer] = users as [TestUser, TestUser];
    return {
      workspaceId,
      reader,
      writer,
      channel: async (name) => await aChannelWith(db, workspaceId, name, reader, writer),
      say: async (channelId, sender, options) =>
        await aMessageIn(db, { workspaceId, channelId }, sender, options),
      unread: async (channelId, count, mentions = 0): Promise<void> => {
        await db
          .updateTable('channel_members')
          .set({ unread_count: count, unread_mention_count: mentions })
          .where('channel_id', '=', channelId)
          .where('user_id', '=', reader.userId)
          .execute();
      },
      row: async (channelId) =>
        await db
          .selectFrom('channel_members')
          .select(['last_read_message_id', 'unread_count', 'unread_mention_count', 'state_version'])
          .where('channel_id', '=', channelId)
          .where('user_id', '=', reader.userId)
          .executeTakeFirstOrThrow(),
      readAll: async () =>
        await markAllRead(
          db,
          clock,
          await requireWorkspaceMembership(db, reader.userId, workspaceId),
        ),
    };
  };

  test('reads each channel with something unread to its newest message, a reply included', async () => {
    await withRollback(async (db) => {
      const space = await aWorkspace(db);
      const ops = await space.channel('ops');
      const dev = await space.channel('dev');
      const quiet = await space.channel('quiet');
      await space.say(ops, space.writer);
      const opsNewest = await space.say(ops, space.writer);
      const root = await space.say(dev, space.reader);
      // The channel's newest message is a reply: the feed is read past it too.
      const reply = await space.say(dev, space.writer, { parentId: root });
      await space.say(quiet, space.writer);
      await space.unread(ops, 2);
      await space.unread(dev, 1);
      const quietBefore = await space.row(quiet);

      const outcomes = await space.readAll();

      expect(outcomes.map((outcome) => outcome.channelId)).toEqual([ops, dev].sort());
      for (const outcome of outcomes) expect(outcome.moved).toBe(true);
      expect(await space.row(ops)).toMatchObject({
        last_read_message_id: opsNewest,
        unread_count: 0,
        unread_mention_count: 0,
      });
      expect(await space.row(dev)).toMatchObject({
        last_read_message_id: reply,
        unread_count: 0,
        unread_mention_count: 0,
      });
      // Nothing unread there: not touched, so not answered and no version spent.
      expect(await space.row(quiet)).toEqual(quietBefore);
    });
  });

  test('the notifications of the roots are read; a reply still waiting stays unread (D-147)', async () => {
    await withRollback(async (db) => {
      const space = await aWorkspace(db);
      const ops = await space.channel('ops');
      const root = await space.say(ops, space.reader);
      const mention = await space.say(ops, space.writer);
      const answer = await space.say(ops, space.writer, { parentId: root });
      for (const [messageId, type] of [
        [mention, 'mention'],
        [answer, 'thread_reply'],
      ] as const) {
        await db
          .insertInto('notifications')
          .values({
            user_id: space.reader.userId,
            workspace_id: space.workspaceId,
            channel_id: ops,
            message_id: messageId,
            type,
          })
          .execute();
      }
      await space.unread(ops, 2, 2);

      const [outcome] = await space.readAll();

      expect(outcome?.state).toEqual({
        lastReadMessageId: answer,
        unreadCount: 1,
        unreadMentionCount: 1,
      });
      const waiting = await db
        .selectFrom('notifications')
        .select('message_id')
        .where('user_id', '=', space.reader.userId)
        .where('read_at', 'is', null)
        .execute();
      expect(waiting.map((row) => row.message_id)).toEqual([answer]);
    });
  });

  test('again, only what still waits is answered, as it is, and nothing moves', async () => {
    await withRollback(async (db) => {
      const space = await aWorkspace(db);
      const ops = await space.channel('ops');
      const dev = await space.channel('dev');
      const root = await space.say(ops, space.reader);
      const answer = await space.say(ops, space.writer, { parentId: root });
      await space.say(dev, space.writer);
      await db
        .insertInto('notifications')
        .values({
          user_id: space.reader.userId,
          workspace_id: space.workspaceId,
          channel_id: ops,
          message_id: answer,
          type: 'thread_reply',
        })
        .execute();
      await space.unread(ops, 1, 1);
      await space.unread(dev, 1);
      await space.readAll();
      const version = (await space.row(ops)).state_version;

      const again = await space.readAll();

      expect(again).toEqual([
        {
          channelId: ops,
          moved: false,
          version,
          state: { lastReadMessageId: answer, unreadCount: 1, unreadMentionCount: 1 },
        },
      ]);
      expect((await space.row(ops)).state_version).toBe(version);
    });
  });

  test('an archived channel, one not joined and another workspace are left as they are', async () => {
    await withRollback(async (db) => {
      const space = await aWorkspace(db);
      const archived = await space.channel('archived');
      await space.say(archived, space.writer);
      await space.unread(archived, 1);
      await db
        .updateTable('channels')
        .set({ deleted_at: new Date('2026-09-01T00:00:00.000Z') })
        .where('id', '=', archived)
        .execute();
      // Public and seen, never joined: no position to move.
      const notJoined = await aChannelWith(db, space.workspaceId, 'elsewhere', space.writer);
      await space.say(notJoined, space.writer);
      // The reader's membership in another workspace, with something unread.
      const other = await aConversation(db, 'ra-other');
      await db
        .insertInto('workspace_members')
        .values({ workspace_id: other.workspaceId, user_id: space.reader.userId })
        .execute();
      const away = await aChannelWith(db, other.workspaceId, 'away', space.reader);
      await aMessageIn(db, { workspaceId: other.workspaceId, channelId: away }, space.writer);
      await db
        .updateTable('channel_members')
        .set({ unread_count: 1 })
        .where('channel_id', '=', away)
        .where('user_id', '=', space.reader.userId)
        .execute();
      const archivedBefore = await space.row(archived);
      const awayBefore = await space.row(away);

      expect(await space.readAll()).toEqual([]);
      expect(await space.row(archived)).toEqual(archivedBefore);
      expect(await space.row(away)).toEqual(awayBefore);
    });
  });

  test('a count with no message left to read past is answered as it is, not refused', async () => {
    await withRollback(async (db) => {
      const space = await aWorkspace(db);
      const ops = await space.channel('ops');
      await space.unread(ops, 1);
      const before = await space.row(ops);

      expect(await space.readAll()).toEqual([
        {
          channelId: ops,
          moved: false,
          version: before.state_version,
          state: { lastReadMessageId: null, unreadCount: 1, unreadMentionCount: 0 },
        },
      ]);
      expect(await space.row(ops)).toEqual(before);
    });
  });
});

describe('integration: marking every channel read is set-based', () => {
  const unreadSeed = async (
    db: Executor,
    workspaceId: string,
    channelId: string,
    user: TestUser,
    writer: TestUser,
  ): Promise<void> => {
    const root = await aMessageIn(db, { workspaceId, channelId }, writer);
    await aMessageIn(db, { workspaceId, channelId }, writer);
    await aMessageIn(db, { workspaceId, channelId }, writer, { parentId: root });
    await db
      .insertInto('notifications')
      .values({
        user_id: user.userId,
        workspace_id: workspaceId,
        channel_id: channelId,
        message_id: root,
        type: 'mention',
      })
      .execute();
    await db
      .updateTable('channel_members')
      .set({ unread_count: 3, unread_mention_count: 1 })
      .where('channel_id', '=', channelId)
      .where('user_id', '=', user.userId)
      .execute();
  };

  /** The statements one call sends, counted at the executor. */
  const countStatements = async <T>(
    db: Transaction,
    body: (counted: Transaction) => Promise<T>,
  ): Promise<number> => {
    let statements = 0;
    await body(
      db.withPlugin({
        // Building a nested expression also transforms its AST; only a completed result is a call.
        transformQuery: (args) => args.node,
        transformResult: (args) => {
          statements += 1;
          return Promise.resolve(args.result);
        },
      }),
    );
    return statements;
  };

  test('the statements sent do not grow with the number of channels read', async () => {
    const statementsFor = async (channels: number): Promise<number> => {
      let sent = 0;
      await withRollback(async (db) => {
        const { workspaceId, users } = await aConversation(db, 'sb-reader', 'sb-writer');
        const [reader, writer] = users as [TestUser, TestUser];
        for (let index = 0; index < channels; index += 1) {
          const channelId = await aChannelWith(
            db,
            workspaceId,
            `c${String(index)}`,
            reader,
            writer,
          );
          await unreadSeed(db, workspaceId, channelId, reader, writer);
        }
        const context = await requireWorkspaceMembership(db, reader.userId, workspaceId);
        let answered = 0;
        const statements = await countStatements(db, async (counted) => {
          answered = (await markAllRead(counted, clock, context)).length;
        });
        expect(answered).toBe(channels);
        sent = statements;
      });
      return sent;
    };

    const one = await statementsFor(1);
    const many = await statementsFor(12);

    expect(many).toBe(one);
    expect(many).toBeLessThanOrEqual(7);
  });

  type Kind =
    | 'fresh'
    | 'behind'
    | 'scoped'
    | 'caught-up'
    | 'replied'
    | 'empty'
    | 'ahead'
    | 'conversation'
    | 'before-history';

  /** Older than a guest's history floor: their admission and their joining both come later. */
  const BEFORE_HISTORY = new Date('2025-06-01T00:00:00.000Z');

  /**
   * Two readers alike — members, or guests whose history starts at their admission — in a channel of
   * each kind. One marks every channel read; the other reads each channel by itself to the newest
   * message they can see. What each leaves must be the same.
   */
  const expectTheSetToMatchEach = async (
    db: Transaction,
    readers: 'members' | 'guests',
    kinds: readonly Kind[],
  ): Promise<void> => {
    // The writer owns the workspace, so either reader can be made a guest.
    const { workspaceId, users } = await aConversation(db, 'eq-writer', 'eq-set', 'eq-each');
    const [writer, bySet, byEach] = users as [TestUser, TestUser, TestUser];
    if (readers === 'guests') {
      await db
        .updateTable('workspace_members')
        .set({
          access_kind: 'guest',
          guest_since: new Date('2026-01-01T00:00:00.000Z'),
          guest_modules: ['chat'],
        })
        .where('workspace_id', '=', workspaceId)
        .where('user_id', 'in', [bySet.userId, byEach.userId])
        .execute();
    }
    const backdated = async (messageId: string): Promise<string> => {
      await db
        .updateTable('messages')
        .set({ created_at: BEFORE_HISTORY })
        .where('id', '=', messageId)
        .execute();
      return messageId;
    };
    // A conversation of three: the readers can share it, as they share a channel.
    const aGroupConversation = async (): Promise<string> => {
      const channel = await db
        .insertInto('channels')
        .values({
          workspace_id: workspaceId,
          type: 'direct_message',
          dm_key: [bySet.userId, byEach.userId, writer.userId].sort().join(':'),
          created_by: writer.userId,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      await db
        .insertInto('channel_members')
        .values(
          [bySet, byEach, writer].map((user) => ({
            channel_id: channel.id,
            user_id: user.userId,
          })),
        )
        .execute();
      return channel.id;
    };
    const channels: { kind: Kind; channelId: string }[] = [];
    for (const kind of kinds) {
      const channelId =
        kind === 'conversation'
          ? await aGroupConversation()
          : await aChannelWith(db, workspaceId, kind, bySet, byEach, writer);
      channels.push({ kind, channelId });
      if (kind === 'empty') {
        // A count with no message left to read past: answered as it is, and nothing is written.
        await db
          .updateTable('channel_members')
          .set({ unread_count: 2, unread_mention_count: 1 })
          .where('channel_id', '=', channelId)
          .execute();
        continue;
      }
      // A guest's channel starts with a message from before their history: never theirs to read.
      if (readers === 'guests')
        await backdated(await aMessageIn(db, { workspaceId, channelId }, writer));
      // Every message of this one is from before it, so a guest has none to read past.
      const seeded = async (parentId?: string): Promise<string> => {
        const id = await aMessageIn(
          db,
          { workspaceId, channelId },
          writer,
          parentId === undefined ? {} : { parentId },
        );
        return kind === 'before-history' ? await backdated(id) : id;
      };
      const root = await seeded();
      const second = await seeded();
      const reply = await seeded(root);
      const newest = await seeded();
      const placements: Record<Kind, string | null> = {
        fresh: null,
        behind: root,
        scoped: root,
        'caught-up': newest,
        replied: second,
        empty: null,
        // Read to the newest, with a thread baseline recorded beyond it: still nothing to move.
        ahead: newest,
        conversation: root,
        'before-history': null,
      };
      const beyond = Bun.randomUUIDv7();
      for (const user of [bySet, byEach]) {
        await db
          .updateTable('channel_members')
          .set({
            last_read_message_id: placements[kind],
            unread_count: 2,
            unread_mention_count: kind === 'replied' ? 2 : 1,
          })
          .where('channel_id', '=', channelId)
          .where('user_id', '=', user.userId)
          .execute();
        await db
          .insertInto('notifications')
          .values({
            user_id: user.userId,
            workspace_id: workspaceId,
            channel_id: channelId,
            message_id: root,
            type: kind === 'conversation' ? 'direct_message' : 'mention',
          })
          .execute();
        await db
          .insertInto('notifications')
          .values({
            user_id: user.userId,
            workspace_id: workspaceId,
            channel_id: channelId,
            message_id: reply,
            type: 'thread_reply',
          })
          .execute();
        if (kind === 'ahead') {
          await db
            .insertInto('channel_read_scopes')
            .values({
              channel_id: channelId,
              user_id: user.userId,
              unread_since: new Date('2026-01-01T00:00:00.000Z'),
              unread_history_from: null,
              thread_read_baseline_id: beyond,
            })
            .execute();
        }
        if (kind === 'scoped') {
          await db
            .insertInto('channel_read_scopes')
            .values({
              channel_id: channelId,
              user_id: user.userId,
              unread_since: new Date('2026-01-01T00:00:00.000Z'),
              unread_history_from: root,
              thread_read_baseline_id: second,
            })
            .execute();
        }
      }
    }
    // One channel with nothing unread must stay out of both.
    const quiet = await aChannelWith(db, workspaceId, 'quiet', bySet, byEach, writer);
    await aMessageIn(db, { workspaceId, channelId: quiet }, writer);

    const outcomes = await markAllRead(
      db,
      clock,
      await requireWorkspaceMembership(db, bySet.userId, workspaceId),
    );
    const reference = new Map<string, Awaited<ReturnType<typeof markRead>>>();
    for (const { channelId } of [...channels].sort((a, b) =>
      a.channelId.localeCompare(b.channelId),
    )) {
      // The newest message this reader can see: a guest's history starts at their admission.
      const newest = await db
        .selectFrom('messages')
        .select('id')
        .where('channel_id', '=', channelId)
        .where(withinMessageHistory(db, await requireChannelById(db, byEach.userId, channelId)))
        .orderBy('id', 'desc')
        .limit(1)
        .executeTakeFirst();
      if (newest === undefined) {
        const member = await db
          .selectFrom('channel_members')
          .select(['last_read_message_id', 'unread_count', 'unread_mention_count', 'state_version'])
          .where('channel_id', '=', channelId)
          .where('user_id', '=', byEach.userId)
          .executeTakeFirstOrThrow();
        reference.set(channelId, {
          moved: false,
          version: member.state_version,
          state: {
            lastReadMessageId: member.last_read_message_id,
            unreadCount: member.unread_count,
            unreadMentionCount: member.unread_mention_count,
          },
        });
        continue;
      }
      reference.set(
        channelId,
        await markRead(
          db,
          clock,
          await requireChannelById(db, byEach.userId, channelId),
          newest.id,
          { includeUnnotifiedReplies: true },
        ),
      );
    }

    // Every channel with a count is answered, the empty one as it is; the quiet one is not.
    expect(outcomes.map((outcome) => outcome.channelId)).toEqual(
      channels.map((channel) => channel.channelId).sort(),
    );
    for (const outcome of outcomes) {
      const expected = reference.get(outcome.channelId);
      if (expected === undefined) throw new Error(`no reference for ${outcome.channelId}`);
      expect({ moved: outcome.moved, version: outcome.version, state: outcome.state }).toEqual(
        expected,
      );
    }
    // Both branches are exercised, not just agreed on: these stay where they were, the rest move.
    const stayed = new Set<Kind>(['caught-up', 'empty', 'ahead', 'before-history']);
    for (const { kind, channelId } of channels) {
      expect(outcomes.find((outcome) => outcome.channelId === channelId)?.moved).toBe(
        !stayed.has(kind),
      );
    }
    const leftFor = async (user: TestUser): Promise<unknown> => ({
      members: await db
        .selectFrom('channel_members')
        .select([
          'channel_id',
          'last_read_message_id',
          'unread_count',
          'unread_mention_count',
          'state_version',
        ])
        .where('user_id', '=', user.userId)
        .orderBy('channel_id')
        .execute(),
      scopes: await db
        .selectFrom('channel_read_scopes')
        .select(['channel_id', 'unread_since', 'unread_history_from', 'thread_read_baseline_id'])
        .where('user_id', '=', user.userId)
        .orderBy('channel_id')
        .execute(),
      notifications: (
        await db
          .selectFrom('notifications')
          .select(['channel_id', 'message_id', 'read_at'])
          .where('user_id', '=', user.userId)
          .orderBy('message_id')
          .execute()
      ).map((row) => ({ ...row, read: row.read_at !== null })),
    });
    expect(await leftFor(bySet)).toEqual(await leftFor(byEach));
  };

  test('leaves exactly what reading each channel by itself leaves, scopes, notifications and versions included', async () => {
    await withRollback(async (db) => {
      await expectTheSetToMatchEach(db, 'members', [
        'fresh',
        'behind',
        'scoped',
        'caught-up',
        'replied',
        'empty',
        'ahead',
        'conversation',
      ]);
    });
  });

  test("a guest's: read to the newest message of their history, never one from before it", async () => {
    await withRollback(async (db) => {
      await expectTheSetToMatchEach(db, 'guests', [
        'fresh',
        'behind',
        'scoped',
        'caught-up',
        'replied',
        'empty',
        'ahead',
        'before-history',
      ]);
    });
  });
});
