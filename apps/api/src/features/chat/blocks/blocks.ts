/**
 * The people a person blocks (D-478): their own list, and what blocking moves in what is stored.
 *
 * Whose words a reader is shown is decided as each message is read (`messages/hidden.ts`, `channels/workspace-delivery.ts`),
 * so a block writes over nothing and lifting it brings everything back. The one stored thing it moves is the reader's
 * unread counters, recounted here from the rows. The memberships are locked before the recount, in the order every other
 * writer takes them (channel, then person): a message being sent is either counted before and taken back here, or waits,
 * and finds the block when it counts (`countArrival`).
 */
import { sql, type RawBuilder } from '@purlay/db';
import type { ChatDb, ChatTx } from '../schema';
import { BLOCKS_MAX, type BlockedPerson, type BlockList } from '@purlay/types';
import { AppError } from '../../../platform/errors';
import { isoInstant, type Clock } from '../../../platform/clock';
import { activeWorkspaceMembership } from '../../../platform/tenancy';
import { memberReadScope } from '../channels/read-scope';
import { waitingNotifications } from '../channels/read-state';
import { unreadCondition, unreadMessages } from '../channels/unread';
import type { Told } from '../notifications/notifications';
import { openWorkspace } from '../../../platform/workspace-standing';

/** What a block, or lifting one, did: whether it changed the list, and the channels whose numbers moved. */
export interface BlockChange {
  readonly changed: boolean;
  readonly states: readonly Told[];
}

const personNotFound = (): AppError =>
  new AppError({ code: 'USER_NOT_FOUND', message: 'No such person here.' });

const asBlocked = (row: {
  readonly id: string;
  readonly username: string;
  readonly display_name: string;
  readonly avatar_url: string | null;
  readonly created_at: Date | string;
}): BlockedPerson => ({
  user: {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
  },
  blockedAt: isoInstant(row.created_at),
});

/**
 * What the caller's sign-in is limited to: one company's workspace, or nothing. Every read and change of the list is given it,
 * and one that is not limited says so, so a call that forgets it does not compile.
 */
export interface SignInLimit {
  readonly companyWorkspaceId: string | undefined;
}

/**
 * Whether the caller's sign-in reaches this person on the list, to read or to take off: one limited to a company's workspace
 * reaches the people of that workspace, and who is in the others is not its business. Whom it may add is `canSee`'s.
 */
const reaches = (
  { companyWorkspaceId }: SignInLimit,
  personId: 'users.id' | 'person_blocks.blocked_user_id',
): RawBuilder<boolean> =>
  companyWorkspaceId === undefined
    ? sql<boolean>`true`
    : sql<boolean>`exists (
        select 1 from workspace_members reached
        where reached.user_id = ${sql.ref(personId)} and reached.workspace_id = ${companyWorkspaceId}
      )`;

/** The caller's own list, the latest first; bounded by `BLOCKS_MAX`. `personId` asks for one of them. */
export const blockedPeople = async (
  executor: ChatDb,
  userId: string,
  only: SignInLimit & { readonly personId?: string },
): Promise<BlockList> => {
  const { personId } = only;
  const rows = await executor
    .selectFrom('person_blocks')
    .innerJoin('users', 'users.id', 'person_blocks.blocked_user_id')
    .select([
      'users.id',
      'users.username',
      'users.display_name',
      'users.avatar_url',
      'person_blocks.created_at',
    ])
    .where('person_blocks.user_id', '=', userId)
    .$if(personId !== undefined, (query) => query.where('users.id', '=', personId ?? ''))
    .where(reaches(only, 'users.id'))
    .orderBy('person_blocks.created_at', 'desc')
    .orderBy('person_blocks.blocked_user_id')
    .limit(BLOCKS_MAX)
    .execute();
  return rows.map(asBlocked);
};

/**
 * Whether the caller can see this person at all: a workspace they are both in, and for a guest a channel they are both in,
 * since a guest is not told who else the workspace has (D-300). For a limited sign-in that is its own workspace and no other
 * the two share. Anybody else is not found, exactly as nobody is.
 */
const canSee = async (
  executor: ChatDb,
  userId: string,
  otherId: string,
  { companyWorkspaceId }: SignInLimit,
): Promise<boolean> =>
  (await executor
    .selectFrom('workspaces')
    .innerJoin('workspace_members', 'workspace_members.workspace_id', 'workspaces.id')
    .innerJoin('workspace_members as theirs', 'theirs.workspace_id', 'workspaces.id')
    .innerJoin('users as other', 'other.id', 'theirs.user_id')
    .select('workspaces.id')
    .where(openWorkspace('workspaces'))
    .where('workspace_members.user_id', '=', userId)
    .where(activeWorkspaceMembership())
    .where('theirs.user_id', '=', otherId)
    .where('other.deleted_at', 'is', null)
    .$if(companyWorkspaceId !== undefined, (query) =>
      query.where('workspaces.id', '=', companyWorkspaceId ?? ''),
    )
    .where((eb) =>
      eb.or([
        eb('workspace_members.access_kind', '=', 'member'),
        eb.exists(
          eb
            .selectFrom('channel_members as mine')
            .innerJoin('channel_members as peer', 'peer.channel_id', 'mine.channel_id')
            .innerJoin('channels', 'channels.id', 'mine.channel_id')
            .select('mine.channel_id')
            .whereRef('channels.workspace_id', '=', 'workspaces.id')
            .where('channels.deleted_at', 'is', null)
            .where('mine.user_id', '=', userId)
            .where('peer.user_id', '=', otherId),
        ),
      ]),
    )
    .limit(1)
    .executeTakeFirst()) !== undefined;

/**
 * Recounts the reader's numbers in every channel where a message of the author is unread by position. Called after the row
 * is written or deleted, in the same transaction. The memberships are locked by a statement of their own, so the recount
 * reads a snapshot taken after every send that held one of them has committed.
 */
const recount = async (
  executor: ChatTx,
  userId: string,
  authorId: string,
): Promise<readonly Told[]> => {
  await executor
    .selectFrom('channel_members')
    .select('channel_id')
    .where('user_id', '=', userId)
    .orderBy('channel_id')
    .forUpdate()
    .execute();
  const scope = memberReadScope('counted');
  const changed = await sql<{
    channel_id: string;
    last_read_message_id: string | null;
    unread_count: number;
    unread_mention_count: number;
    state_version: number;
  }>`
    update channel_members as member
    set unread_count = recounted.unread,
        unread_mention_count = recounted.mentions,
        state_version = member.state_version + 1
    from (
      select numbers.channel_id, numbers.unread, least(numbers.unread, numbers.waiting) as mentions
      from (
        select counted.channel_id,
          ${unreadMessages(scope, sql.ref('counted.channel_id'))} as unread,
          ${waitingNotifications(userId, sql.ref('counted.channel_id'))} as waiting
        from channel_members counted
        where counted.user_id = ${userId} and exists (
          select 1 from messages theirs
          where theirs.channel_id = counted.channel_id and theirs.sender_id = ${authorId}
            and theirs.deleted_at is null and ${unreadCondition(scope, 'theirs')}
        )
      ) as numbers
    ) as recounted
    where member.user_id = ${userId} and member.channel_id = recounted.channel_id
      and (member.unread_count, member.unread_mention_count)
        is distinct from (recounted.unread, recounted.mentions)
    returning member.channel_id, member.last_read_message_id, member.unread_count,
      member.unread_mention_count, member.state_version
  `.execute(executor);
  return changed.rows.map((row) => ({
    channelId: row.channel_id,
    version: row.state_version,
    state: {
      lastReadMessageId: row.last_read_message_id,
      unreadCount: row.unread_count,
      unreadMentionCount: row.unread_mention_count,
    },
  }));
};

/** Puts a person on the caller's list. On it already, nothing changes, whether or not they can still be seen. */
export const blockPerson = async (
  executor: ChatTx,
  clock: Clock,
  userId: string,
  otherId: string,
  limit: SignInLimit,
): Promise<BlockChange & { readonly person: BlockedPerson }> => {
  if (userId === otherId) {
    throw new AppError({
      code: 'VALIDATION_FAILED',
      message: 'You cannot block yourself.',
      details: { fields: { userId: 'is the caller' } },
    });
  }
  // One person's list changes in turns, so two devices at the bound cannot both add the last one.
  await executor
    .selectFrom('users')
    .select('id')
    .where('id', '=', userId)
    .forNoKeyUpdate()
    .execute();
  const [known] = await blockedPeople(executor, userId, { ...limit, personId: otherId });
  if (known !== undefined) return { person: known, changed: false, states: [] };
  if (!(await canSee(executor, userId, otherId, limit))) throw personNotFound();
  const { held } = await executor
    .selectFrom('person_blocks')
    .select((eb) => eb.fn.countAll<string>().as('held'))
    .where('user_id', '=', userId)
    .executeTakeFirstOrThrow();
  if (Number(held) >= BLOCKS_MAX) {
    throw new AppError({
      code: 'VALIDATION_FAILED',
      message: `You can block at most ${String(BLOCKS_MAX)} people.`,
      details: { fields: { userId: 'the list is full' } },
    });
  }
  await executor
    .insertInto('person_blocks')
    .values({ user_id: userId, blocked_user_id: otherId, created_at: clock.now() })
    .execute();
  const states = await recount(executor, userId, otherId);
  const [person] = await blockedPeople(executor, userId, { ...limit, personId: otherId });
  if (person === undefined) throw personNotFound();
  return { person, changed: true, states };
};

/** Takes a person off the caller's list; somebody not on it, or out of the sign-in's reach, is the same answer. */
export const unblockPerson = async (
  executor: ChatTx,
  userId: string,
  otherId: string,
  limit: SignInLimit,
): Promise<BlockChange> => {
  const gone = await executor
    .deleteFrom('person_blocks')
    .where('user_id', '=', userId)
    .where('blocked_user_id', '=', otherId)
    .where(reaches(limit, 'person_blocks.blocked_user_id'))
    .returning('blocked_user_id')
    .executeTakeFirst();
  if (gone === undefined) return { changed: false, states: [] };
  return { changed: true, states: await recount(executor, userId, otherId) };
};
