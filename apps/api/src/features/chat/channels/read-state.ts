import { loadReadScope, memberReadScope, saveReadScope } from './read-scope';
/**
 * Where a person has read to in a channel, and what is waiting beyond it
 * (D-99 §4, I-3, I-6).
 *
 * **Recomputed, not patched.** Moving the position sets both counters from the
 * rows past it. A decrement could underflow under a race, and two devices reading
 * at once would each subtract; a recount from rows cannot disagree with them. It
 * is bounded by what the person had not read, and the membership row is locked for
 * the transaction so two reads of one channel by one person take turns.
 *
 * **Forward only.** A position at or behind the current one is not an error — a
 * second device that is further behind is simply stale — and changes nothing, so
 * it also publishes nothing.
 *
 * **The position reads the feed, not the threads** (D-147). It reads the notifications of the
 * roots at or behind it; a reply's is read in its thread or in the inbox, so an answer the person
 * has not opened keeps waiting — and keeps counting as unread — however far the feed is read.
 */
import { notHiddenBy } from '../messages/hidden';
import { sql, type RawBuilder } from '@purlay/db';
import type { ChatTx } from '../schema';
import { NEEDS_YOU, type ChannelState } from '@purlay/types';
import { AppError } from '../../../platform/errors';
import type { Clock } from '../../../platform/clock';
import { visibleChannelsIn, withinMessageHistory, type ChannelContext } from './guard';
import type { WorkspaceContext } from '../../../platform/tenancy';
import { HISTORY_BEGINNING, unreadMessages } from './unread';

/**
 * The notifications still waiting for a person in one channel, of the kinds that need them: what
 * `unread_mention_count` is bounded by. One expression, for the read position and the inbox alike,
 * so the badge cannot be counted two ways (D-99 §4, D-106).
 */
export const waitingNotifications = (
  userId: string,
  /** A channel's id, or a reference to the row's own column when counting for many at once. */
  channelId: string | RawBuilder<unknown>,
): RawBuilder<number> => sql<number>`(
  select count(*)::int from notifications n
  join messages m on m.id = n.message_id and m.deleted_at is null
  where n.user_id = ${userId} and n.channel_id = ${channelId}
    and n.read_at is null and n.type in (${sql.join(NEEDS_YOU)})
    and ${notHiddenBy(userId, sql.ref('m.id'))}
)`;

export interface ReadOutcome {
  readonly state: ChannelState;
  /** False when neither the feed nor the explicitly requested thread baseline advanced. */
  readonly moved: boolean;
  /** The row's `state_version` the state was read at (0015). */
  readonly version: number;
}

/**
 * Records that `context.userId` has read up to `messageId` in this channel.
 *
 * A channel the person can see but has not joined has no position to move, and is
 * refused with the answer a stranger gets: a read position is meaningless without
 * a membership, and a second code would only add a fact to learn. A message that is
 * not in this channel — another channel's, another workspace's, or none — is
 * `MESSAGE_NOT_FOUND` whichever it was (I-3, D-34).
 */
export const markRead = async (
  executor: ChatTx,
  clock: Clock,
  context: ChannelContext,
  messageId: string,
  options: { readonly includeUnnotifiedReplies?: boolean } = {},
): Promise<ReadOutcome> => {
  const member = await executor
    .selectFrom('channel_members')
    .select(['last_read_message_id', 'unread_count', 'unread_mention_count', 'state_version'])
    .where('channel_id', '=', context.channelId)
    .where('user_id', '=', context.userId)
    // Held to the end of the transaction: two reads of one channel by one person
    // (two devices, two tabs) run one after the other.
    .forUpdate()
    .executeTakeFirst();
  if (member === undefined) {
    throw new AppError({ code: 'CHANNEL_NOT_FOUND', message: 'Channel not found.' });
  }
  const scope = await loadReadScope(executor, context.channelId, context.userId);

  const target = await executor
    .selectFrom('messages')
    .select('id')
    .where('id', '=', messageId)
    .where('channel_id', '=', context.channelId)
    .where(withinMessageHistory(executor, context))
    .executeTakeFirst();
  if (target === undefined) {
    throw new AppError({ code: 'MESSAGE_NOT_FOUND', message: 'Message not found.' });
  }

  const current = member.last_read_message_id;
  const previousThreadBaseline =
    scope.unread_since === null ? current : scope.thread_read_baseline_id;
  const threadBaseline =
    options.includeUnnotifiedReplies === true &&
    (previousThreadBaseline === null || previousThreadBaseline < messageId)
      ? messageId
      : previousThreadBaseline;
  const position = current !== null && current >= messageId ? current : messageId;
  // A UUIDv7 sorts by time and the text form is lower-case hex of fixed width, so
  // comparing strings is comparing positions (`SCHEMA.md` §6.3).
  if (current !== null && messageId <= current && threadBaseline === previousThreadBaseline) {
    return {
      moved: false,
      version: member.state_version,
      state: {
        lastReadMessageId: current,
        unreadCount: member.unread_count,
        unreadMentionCount: member.unread_mention_count,
      },
    };
  }

  // The roots at or behind the position: what is in the feed. A reply's notification is the
  // thread's to read (D-147).
  await executor
    .updateTable('notifications')
    .set({ read_at: clock.now() })
    .where('user_id', '=', context.userId)
    .where('channel_id', '=', context.channelId)
    .where('read_at', 'is', null)
    .where('message_id', '<=', position)
    .where((eb) =>
      eb.exists(
        eb
          .selectFrom('messages')
          .select('messages.id')
          .whereRef('messages.id', '=', 'notifications.message_id')
          .where('messages.parent_id', 'is', null),
      ),
    )
    .execute();

  const since = scope.unread_since ?? HISTORY_BEGINNING;
  await saveReadScope(executor, context.channelId, context.userId, {
    unread_since: since,
    unread_history_from: scope.unread_history_from,
    thread_read_baseline_id: threadBaseline,
  });
  const unread = unreadMessages(
    {
      userId: context.userId,
      position,
      threadBaseline,
      since,
      historyFrom: scope.unread_history_from,
      historyFloor: scope.history_floor,
    },
    context.channelId,
  );
  const updated = await executor
    .updateTable('channel_members')
    .set({
      last_read_message_id: position,
      state_version: sql<number>`state_version + 1`,
      unread_count: unread,
      // The lesser of the two, because a message that needs you is, first, one you
      // have not read (I-6). The notifications still unread are the ones past the
      // position and the replies behind it, which `unread` counts too.
      unread_mention_count: sql<number>`least(
        ${unread},
        ${waitingNotifications(context.userId, context.channelId)}
      )`,
    })
    .where('channel_id', '=', context.channelId)
    .where('user_id', '=', context.userId)
    .returning(['last_read_message_id', 'unread_count', 'unread_mention_count', 'state_version'])
    .executeTakeFirstOrThrow();

  return {
    moved: true,
    version: updated.state_version,
    state: {
      lastReadMessageId: updated.last_read_message_id,
      unreadCount: updated.unread_count,
      unreadMentionCount: updated.unread_mention_count,
    },
  };
};

/** One channel "mark every channel read" answered for, and what became of it. */
export interface ChannelReadOutcome extends ReadOutcome {
  readonly channelId: string;
}

/** What "mark every channel read" decided for one channel before anything is written. */
interface ReadTarget {
  readonly channelId: string;
  readonly position: string;
  readonly threadBaseline: string;
}

/**
 * "Mark every channel read" (D-238): each channel of the workspace the caller is in and can see, with
 * anything unread, is read to its newest message — a reply included, since replies count as unread
 * too — with the effect of `markRead` (`includeUnnotifiedReplies`) on each, so the notifications it
 * reads and the numbers it counts are a read's, and a reply whose notification still waits stays
 * unread (D-147).
 *
 * **Set-based:** the statements are the same for one channel or fifty — lock the memberships, then
 * read each channel's newest message and their scopes (after the locks, as `markRead` does), then read
 * the notifications, save the scopes and recount the counters of all the channels that move, one
 * statement each. Which channels move and to where is decided in memory, by the rules of `markRead`.
 *
 * **The memberships are locked first, in one order** — by channel, as the inbox's read takes them —
 * so two of these at once, or one beside a read of one channel, take turns instead of each holding a
 * row the other waits for. A channel with nothing unread is not touched and not answered; one whose
 * only unread is a waiting reply is answered as it is, with nothing moved, so the client can put back
 * what it painted.
 */
export const markAllRead = async (
  executor: ChatTx,
  clock: Clock,
  context: WorkspaceContext,
): Promise<readonly ChannelReadOutcome[]> => {
  const visibleIds = (await visibleChannelsIn(executor, context)).map(
    (channel) => channel.channelId,
  );
  if (visibleIds.length === 0) return [];
  // A mention is an unread message first (I-6, held by the table's check), so this is everything.
  const waiting = (
    await sql<{
      channel_id: string;
      last_read_message_id: string | null;
      unread_count: number;
      unread_mention_count: number;
      state_version: number;
    }>`
      select member.channel_id, member.last_read_message_id, member.unread_count,
        member.unread_mention_count, member.state_version
      from channel_members member
      where member.user_id = ${context.userId} and member.channel_id = any(${visibleIds}::uuid[])
        and member.unread_count > 0
      order by member.channel_id
      for update of member
    `.execute(executor)
  ).rows;
  if (waiting.length === 0) return [];

  // Both read after the locks are held: a send or a read of one of these channels that waited for a
  // lock has committed by now, and its message and its scope are seen.
  const waitingIds = waiting.map((member) => member.channel_id);
  const newestIds = new Map(
    (
      await sql<{ channel_id: string; newest_id: string }>`
        select channels.channel_id, newest.id as newest_id
        from unnest(${waitingIds}::uuid[]) as channels(channel_id)
        cross join lateral (
          select message.id from messages message
          where message.channel_id = channels.channel_id
            and ${withinMessageHistory(executor, context, 'message')}
          order by message.id desc limit 1
        ) as newest
      `.execute(executor)
    ).rows.map((row) => [row.channel_id, row.newest_id]),
  );
  const scopes = new Map(
    (
      await executor
        .selectFrom('channel_read_scopes')
        .select(['channel_id', 'unread_since', 'thread_read_baseline_id'])
        .where('user_id', '=', context.userId)
        .where('channel_id', 'in', waitingIds)
        .execute()
    ).map((scope) => [scope.channel_id, scope]),
  );

  const targets = new Map<string, ReadTarget>();
  for (const member of waiting) {
    const newest = newestIds.get(member.channel_id);
    // A count with no message left to read past has no position to move to: answered as it is.
    if (newest === undefined) continue;
    const scope = scopes.get(member.channel_id);
    const current = member.last_read_message_id;
    const previousThreadBaseline =
      scope?.unread_since == null ? current : (scope.thread_read_baseline_id ?? null);
    const threadBaseline =
      previousThreadBaseline === null || previousThreadBaseline < newest
        ? newest
        : previousThreadBaseline;
    // A UUIDv7 sorts by time and its text form is fixed-width lower-case hex, so comparing strings
    // is comparing positions (`SCHEMA.md` §6.3).
    if (current !== null && newest <= current && threadBaseline === previousThreadBaseline) {
      continue;
    }
    targets.set(member.channel_id, {
      channelId: member.channel_id,
      position: current !== null && current >= newest ? current : newest,
      threadBaseline,
    });
  }

  const moved = await readTargets(executor, clock, context.userId, [...targets.values()]);
  return waiting.map((member) => {
    const state = moved.get(member.channel_id);
    return {
      channelId: member.channel_id,
      moved: state !== undefined,
      version: state?.version ?? member.state_version,
      state: state?.state ?? {
        lastReadMessageId: member.last_read_message_id,
        unreadCount: member.unread_count,
        unreadMentionCount: member.unread_mention_count,
      },
    };
  });
};

/**
 * Moves the positions of `targets`, each in the locked turn of its membership, in three statements
 * whatever their number: what `markRead` does per channel — reads the notifications of the roots at
 * or behind the position, saves the scope, recounts the counters from the rows — for all of them.
 */
const readTargets = async (
  executor: ChatTx,
  clock: Clock,
  userId: string,
  targets: readonly ReadTarget[],
): Promise<ReadonlyMap<string, { state: ChannelState; version: number }>> => {
  if (targets.length === 0) return new Map();
  const channelIds = targets.map((target) => target.channelId);
  const positions = targets.map((target) => target.position);
  const baselines = targets.map((target) => target.threadBaseline);

  // The roots at or behind the position: what is in the feed. A reply's notification is the
  // thread's to read (D-147).
  await sql`
    update notifications
    set read_at = ${clock.now()}
    from unnest(${channelIds}::uuid[], ${positions}::uuid[]) as moving(channel_id, position)
    where notifications.user_id = ${userId} and notifications.channel_id = moving.channel_id
      and notifications.read_at is null and notifications.message_id <= moving.position
      and exists (
        select 1 from messages root
        where root.id = notifications.message_id and root.parent_id is null
      )
  `.execute(executor);

  // An absent scope is a legacy unknown one, made explicit by its first read (`HISTORY_BEGINNING`).
  await sql`
    insert into channel_read_scopes (channel_id, user_id, unread_since, thread_read_baseline_id)
    select moving.channel_id, ${userId}, ${HISTORY_BEGINNING}::timestamptz, moving.baseline
    from unnest(${channelIds}::uuid[], ${baselines}::uuid[]) as moving(channel_id, baseline)
    on conflict (channel_id, user_id) do update set
      unread_since = coalesce(channel_read_scopes.unread_since, excluded.unread_since),
      thread_read_baseline_id = excluded.thread_read_baseline_id
  `.execute(executor);

  // Counted after the two writes above, against the new positions, as `markRead` counts.
  const scope = memberReadScope('counted', false);
  const unread = unreadMessages(
    {
      ...scope,
      position: sql.ref('targets.position'),
      threadBaseline: sql.ref('targets.baseline'),
    },
    sql.ref('targets.channel_id'),
  );
  const updated = await sql<{
    channel_id: string;
    last_read_message_id: string;
    unread_count: number;
    unread_mention_count: number;
    state_version: number;
  }>`
    update channel_members as member
    set
      last_read_message_id = moving.position,
      state_version = member.state_version + 1,
      unread_count = moving.unread,
      -- The lesser of the two, because a message that needs you is, first, one you have not read (I-6).
      unread_mention_count = least(
        moving.unread,
        ${waitingNotifications(userId, sql.ref('moving.channel_id'))}
      )
    from (
      select counted.channel_id, counted.user_id, targets.position, targets.baseline, ${unread} as unread
      from unnest(${channelIds}::uuid[], ${positions}::uuid[], ${baselines}::uuid[])
        as targets(channel_id, position, baseline)
      join channel_members counted on counted.channel_id = targets.channel_id and counted.user_id = ${userId}
    ) as moving
    where member.channel_id = moving.channel_id and member.user_id = moving.user_id
    returning member.channel_id, member.last_read_message_id, member.unread_count,
      member.unread_mention_count, member.state_version
  `.execute(executor);
  return new Map(
    updated.rows.map((row) => [
      row.channel_id,
      {
        version: row.state_version,
        state: {
          lastReadMessageId: row.last_read_message_id,
          unreadCount: row.unread_count,
          unreadMentionCount: row.unread_mention_count,
        },
      },
    ]),
  );
};

/**
 * "Mark unread from here" (D-212): the read position moves back to the newest message before this
 * one, so it and everything after it is unread again — the one way the position moves backwards, and
 * only when the person asks. A reply marks its thread's root: the feed is what the position reads
 * (D-147). The counters are recounted from the rows, as a read's are, in the same locked turn.
 *
 * Already unread from here or earlier, nothing moves and nothing is published. Notifications are not
 * touched: what the inbox has read stays read there (D-106), so the badge counts what still waits.
 */
export const markUnread = async (
  executor: ChatTx,
  context: ChannelContext,
  messageId: string,
): Promise<ReadOutcome> => {
  const member = await executor
    .selectFrom('channel_members')
    .select(['last_read_message_id', 'unread_count', 'unread_mention_count', 'state_version'])
    .where('channel_id', '=', context.channelId)
    .where('user_id', '=', context.userId)
    .forUpdate()
    .executeTakeFirst();
  if (member === undefined) {
    throw new AppError({ code: 'CHANNEL_NOT_FOUND', message: 'Channel not found.' });
  }
  const scope = await loadReadScope(executor, context.channelId, context.userId);

  const target = await executor
    .selectFrom('messages')
    .select(['id', 'parent_id'])
    .where('id', '=', messageId)
    .where('channel_id', '=', context.channelId)
    .where(withinMessageHistory(executor, context))
    .executeTakeFirst();
  if (target === undefined) {
    throw new AppError({ code: 'MESSAGE_NOT_FOUND', message: 'Message not found.' });
  }
  const from = target.parent_id ?? target.id;

  const unchanged = (): ReadOutcome => ({
    moved: false,
    version: member.state_version,
    state: {
      lastReadMessageId: member.last_read_message_id,
      unreadCount: member.unread_count,
      unreadMentionCount: member.unread_mention_count,
    },
  });
  const behind = member.last_read_message_id === null || member.last_read_message_id < from;
  const includesHistory =
    scope.unread_since === null ||
    scope.unread_since.getTime() === 0 ||
    (scope.unread_history_from !== null && scope.unread_history_from <= from);
  const readReplies = await executor
    .selectFrom('thread_reads')
    .select('root_id')
    .where('channel_id', '=', context.channelId)
    .where('user_id', '=', context.userId)
    .where('last_read_message_id', '>=', from)
    .limit(1)
    .executeTakeFirst();
  if (behind && includesHistory && readReplies === undefined) return unchanged();

  const previous = await executor
    .selectFrom('messages')
    .select('id')
    .where('channel_id', '=', context.channelId)
    .where('id', '<', from)
    .where(withinMessageHistory(executor, context))
    .orderBy('id', 'desc')
    .limit(1)
    .executeTakeFirst();
  const boundary = previous?.id ?? null;
  const position = behind ? member.last_read_message_id : boundary;
  if (boundary === null) {
    await executor
      .deleteFrom('thread_reads')
      .where('channel_id', '=', context.channelId)
      .where('user_id', '=', context.userId)
      .where('last_read_message_id', '>=', from)
      .execute();
  } else {
    await executor
      .updateTable('thread_reads')
      .set({ last_read_message_id: boundary })
      .where('channel_id', '=', context.channelId)
      .where('user_id', '=', context.userId)
      .where('last_read_message_id', '>=', from)
      .execute();
  }
  const since = scope.unread_since ?? HISTORY_BEGINNING;
  const previousThreadBaseline =
    scope.unread_since === null ? member.last_read_message_id : scope.thread_read_baseline_id;
  const threadBaseline =
    boundary === null
      ? null
      : previousThreadBaseline !== null && previousThreadBaseline > boundary
        ? boundary
        : previousThreadBaseline;
  const historyFrom =
    scope.unread_history_from === null || from < scope.unread_history_from
      ? from
      : scope.unread_history_from;
  await saveReadScope(executor, context.channelId, context.userId, {
    unread_since: since,
    unread_history_from: historyFrom,
    thread_read_baseline_id: threadBaseline,
  });
  const unread = unreadMessages(
    {
      userId: context.userId,
      position,
      threadBaseline,
      since,
      historyFrom,
      historyFloor: scope.history_floor,
    },
    context.channelId,
  );
  const updated = await executor
    .updateTable('channel_members')
    .set({
      last_read_message_id: position,
      state_version: sql<number>`state_version + 1`,
      unread_count: unread,
      unread_mention_count: sql<number>`least(
        ${unread},
        ${waitingNotifications(context.userId, context.channelId)}
      )`,
    })
    .where('channel_id', '=', context.channelId)
    .where('user_id', '=', context.userId)
    .returning(['last_read_message_id', 'unread_count', 'unread_mention_count', 'state_version'])
    .executeTakeFirstOrThrow();

  return {
    moved: true,
    version: updated.state_version,
    state: {
      lastReadMessageId: updated.last_read_message_id,
      unreadCount: updated.unread_count,
      unreadMentionCount: updated.unread_mention_count,
    },
  };
};
