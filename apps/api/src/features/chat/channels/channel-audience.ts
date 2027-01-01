/**
 * Who may have a live frame of a channel, asked for everyone it is for in one statement (D-266): who sees the channel now, how far
 * back a guest reads, whose words the frame carries, and whether the session still stands, all of one moment. Where the
 * workspace asks how its people sign in, what admits them is read first and that statement is the last (`askedOfStanding`): a
 * frame carries words, and whoever lost any of it before then is not told.
 */
import { sql, type RawBuilder } from '@purlay/db';
import type { ServerFrame } from '@purlay/types';
import type { Clock } from '../../../platform/clock';
import type {
  ChannelDeliveryScope,
  WorkspaceFrameProjector,
} from '../../../platform/ports/channel-delivery';
import {
  askedOfStanding,
  reachesModuleOf,
  type AskingSession,
  type WorkspaceAccessLifetime,
} from '../../../platform/tenancy';
import type { ChatDb } from '../schema';
import { activeAccounts, guestAccessOf, visibleChannels } from './guard';
import { guestMessageHistoryFor } from './history-access';
import { channelScopeKey } from './live-history';
import { NOBODYS_WORDS, wordsWithheld, withoutWords } from './withheld-frames';
import { openWorkspace } from '../../../platform/workspace-standing';

/** One socket, one frame of the channel, and what the socket subscribed under: absent for a frame told to the person. */
export interface ChannelQuestion {
  readonly session: AskingSession;
  readonly frame: ServerFrame;
  readonly scope: ChannelDeliveryScope | undefined;
}
export type Delivery = Awaited<ReturnType<WorkspaceFrameProjector>>;

interface Recipient {
  readonly workspaceId: string;
  readonly policyEpoch: string;
  /** The account is neither erased nor suspended. */
  readonly active: boolean;
  /** In the workspace, by an access that reaches chat, with a session that stands there. */
  readonly admitted: boolean;
  /** Null where the person does not see the channel; so are the four below. */
  readonly accessKind: string | null;
  readonly guestSince: Date | null;
  readonly guestExpiresAt: Date | null;
  readonly channelJoinedAt: Date | null;
  readonly historyAllowed: boolean | null;
  /** The words in the frame are of somebody they block (D-478), or of a message they deleted for themselves. */
  readonly wordsWithheld: boolean;
}

/** The message a frame is about: a guest has nothing of one from before they came. */
const messageOf = (frame: ServerFrame): string | null => {
  if (frame.event === 'MESSAGE_CREATED') return frame.data.id;
  return 'messageId' in frame.data ? frame.data.messageId : null;
};

/** By the place of the question; a channel that is no more has none. */
const readRecipients = async (
  database: ChatDb,
  channelId: string,
  questions: readonly ChannelQuestion[],
  stands: RawBuilder<boolean>,
): Promise<ReadonlyMap<number, Recipient>> => {
  const recipient = sql.ref<string>('asked.user_id');
  // Most frames carry nobody's words. One that does is judged for each it is for, and written once however many they are.
  const spoken = new Map<ServerFrame, { readonly number: number; readonly withheld: unknown }>();
  for (const { frame } of questions) {
    if (spoken.has(frame)) continue;
    const withheld = wordsWithheld(frame, recipient);
    if (withheld !== NOBODYS_WORDS) spoken.set(frame, { number: spoken.size + 1, withheld });
  }
  const asked = sql<{ user_id: string; message_id: string | null; words: number; place: string }>`
    unnest(${questions.map((one) => one.session.sessionId)}::uuid[],
      ${questions.map((one) => one.session.userId)}::uuid[],
      ${questions.map((one) => one.session.companyWorkspaceId ?? null)}::uuid[],
      ${questions.map((one) => messageOf(one.frame))}::uuid[],
      ${questions.map((one) => spoken.get(one.frame)?.number ?? 0)}::int[]
    ) with ordinality`.as<'asked'>(
    sql`asked(session_id, user_id, company_workspace_id, message_id, words, place)`,
  );
  const seen = visibleChannels(database, recipient, { visibilityOnly: true })
    .where('channels.id', '=', channelId)
    .select((eb) => [
      'workspace_members.access_kind as accessKind',
      'workspace_members.guest_since as guestSince',
      'workspace_members.guest_expires_at as guestExpiresAt',
      'channel_members.joined_at as channelJoinedAt',
      eb
        .or([
          eb('workspace_members.access_kind', '=', 'member'),
          sql<boolean>`asked.message_id is null`,
          eb.exists(
            eb
              .selectFrom('messages as frame_message')
              .select('frame_message.id')
              .where('frame_message.id', '=', sql.ref<string>('asked.message_id'))
              .whereRef('frame_message.channel_id', '=', 'channels.id')
              .whereRef('frame_message.workspace_id', '=', 'channels.workspace_id')
              .where(guestMessageHistoryFor('frame_message')),
          ),
        ])
        .as('historyAllowed'),
    ]);
  const rows = await database
    .selectFrom('channels as room')
    .innerJoin('workspaces as house', 'house.id', 'room.workspace_id')
    .innerJoin(asked, (join) => join.onTrue())
    .leftJoinLateral(seen.as('seen'), (join) => join.onTrue())
    .where('room.id', '=', channelId)
    .select((eb) => [
      sql<string>`asked.place`.as('place'),
      'house.id as workspaceId',
      'house.access_policy_epoch as policyEpoch',
      // Fetched by the key, as the membership is, for the reason said there.
      sql<boolean>`((${activeAccounts(database).select('users.id').where('users.id', '=', recipient)}) is not null)`.as(
        'active',
      ),
      eb
        .and([
          openWorkspace('house'),
          reachesModuleOf('chat', recipient, sql.ref('house.id')),
          stands,
        ])
        .$castTo<boolean>()
        .as('admitted'),
      'seen.accessKind',
      'seen.guestSince',
      'seen.guestExpiresAt',
      'seen.channelJoinedAt',
      sql<boolean | null>`seen."historyAllowed"`.as('historyAllowed'),
      (spoken.size === 0
        ? NOBODYS_WORDS
        : sql<boolean>`(case asked.words ${sql.join(
            [...spoken.values()].map((one) => sql`when ${one.number}::int then ${one.withheld}`),
            sql` `,
          )} else false end)`
      ).as('wordsWithheld'),
    ])
    .execute();
  return new Map(rows.map(({ place, ...row }) => [Number(place) - 1, row]));
};

/** What one is to be done with: the frame, less of it, nothing, or the end of a subscription. Refused wherever it is not sure. */
const judge = (
  channelId: string,
  { session, frame, scope }: ChannelQuestion,
  row: Recipient | undefined,
): Delivery => {
  const sees = row !== undefined && row.accessKind !== null;
  if (scope !== undefined) {
    if (!sees || !row.active) return { subscription: 'revoked' };
    const guest = row.accessKind === 'guest' ? guestAccessOf(row) : undefined;
    // What they subscribed under is not what they have now: another history, another end, or no longer a guest's.
    const now = { workspaceId: row.workspaceId, channelId, userId: session.userId, guest };
    if (channelScopeKey(now) !== scope.key) return { subscription: 'changed' };
  }
  if (row === undefined) return { frame: undefined };
  // A company session hears of its own workspace only, and is not closed for another's frame.
  if (session.companyWorkspaceId !== undefined && session.companyWorkspaceId !== row.workspaceId)
    return { frame: undefined };
  if (!row.admitted) return { workspaceId: row.workspaceId, channelIds: [] };
  // The workspace is theirs and the channel is not: a hidden resource, never a refused workspace (#1837).
  if (!sees || row.historyAllowed !== true) return { frame: undefined };
  return { frame: row.wordsWithheld ? withoutWords(frame) : frame };
};

/** What each question of one channel is answered, in their order. */
export const readChannelAudience = async (
  database: ChatDb,
  clock: Clock,
  lifetime: () => WorkspaceAccessLifetime,
  channelId: string,
  questions: readonly ChannelQuestion[],
): Promise<readonly Delivery[]> => {
  const rows = await askedOfStanding(
    database,
    { sessions: questions.map((one) => one.session), clock, lifetime },
    async (stands) => await readRecipients(database, channelId, questions, stands),
  );
  return questions.map((question, at) => judge(channelId, question, rows.get(at)));
};
