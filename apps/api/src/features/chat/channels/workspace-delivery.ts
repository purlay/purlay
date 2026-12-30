/** What each socket is written of a live frame. Whatever has to be asked for it is asked for every socket waiting at once (D-266). */
import { sql } from '@purlay/db';
import type { ServerFrame } from '@purlay/types';
import { askedTogether, type DeliveryLimits } from '../../../platform/asked-together';
import type { Clock } from '../../../platform/clock';
import type { WorkspaceFrameProjector } from '../../../platform/ports/channel-delivery';
import type { AskingSession, WorkspaceAccessLifetime } from '../../../platform/tenancy';
import type { ChatDb } from '../schema';
import { readChannelAudience, type ChannelQuestion, type Delivery } from './channel-audience';
import { readPeers, readWorkspaceAudience, type PeersQuestion } from './workspace-audience';

export const workspaceFrameProjector = (
  database: ChatDb,
  clock: Clock,
  lifetime: () => WorkspaceAccessLifetime,
  limits?: DeliveryLimits,
): WorkspaceFrameProjector => {
  const ofChannel = askedTogether<ChannelQuestion, Delivery>(
    async (channelId, questions) =>
      await readChannelAudience(database, clock, lifetime, channelId, questions),
    limits,
  );
  /** One line for each module: a guest's access names the modules it reaches. */
  const reaching = (
    module: string,
  ): ((workspaceId: string, session: AskingSession, signal: AbortSignal) => Promise<boolean>) =>
    askedTogether(
      async (workspaceId, sessions) =>
        await readWorkspaceAudience(database, clock, lifetime, workspaceId, module, sessions),
      limits,
    );
  const ofChat = reaching('chat');
  const ofProjects = reaching('projects');
  const peersOf = askedTogether<PeersQuestion, ReadonlyMap<string, ReadonlySet<string>>>(
    async (_key, questions) => await readPeers(database, questions),
    limits,
  );
  /** The workspace of each channel, for the one a company session may hear of. */
  const workspacesOf = askedTogether<readonly string[], ReadonlyMap<string, string>>(
    async (_key, questions) => {
      const rows = await database
        .selectFrom('channels')
        .select(['id', 'workspace_id'])
        .where(sql<boolean>`id = any(${[...new Set(questions.flat())]}::uuid[])`)
        .execute();
      const known = new Map(rows.map((row) => [row.id, row.workspace_id]));
      return questions.map(() => known);
    },
    limits,
  );
  const everGoverned = askedTogether<null, boolean>(async (workspaceId, questions) => {
    const workspace = await database
      .selectFrom('workspaces')
      .select('access_policy_epoch')
      .where('id', '=', workspaceId)
      .executeTakeFirst();
    return questions.map(() => workspace?.access_policy_epoch !== '0');
  }, limits);
  const membersOf = askedTogether<string, boolean>(async (workspaceId, userIds) => {
    const rows = await database
      .selectFrom('workspace_members')
      .select('user_id')
      .where('workspace_id', '=', workspaceId)
      .where(sql<boolean>`user_id = any(${[...new Set(userIds)]}::uuid[])`)
      .execute();
    const members = new Set(rows.map((row) => row.user_id));
    return userIds.map((userId) => members.has(userId));
  }, limits);

  return async (session, _channelIds, frame, signal, scope): Promise<Delivery> => {
    const company = session.companyWorkspaceId;
    const channel = async (channelId: string): Promise<Delivery> =>
      await ofChannel(channelId, { session, frame, scope }, signal);
    const workspace = async (asked: typeof ofChat, workspaceId: string): Promise<Delivery> => {
      // A company session hears of its own workspace only, and is not closed for another's frame.
      if (company !== undefined && company !== workspaceId) return { frame: undefined };
      return (await asked(workspaceId, session, signal))
        ? { frame }
        : { workspaceId, channelIds: [] };
    };
    switch (frame.event) {
      case 'SESSION_ENDED':
      case 'ACK':
      case 'ERROR':
      case 'PONG':
        return { frame };
      case 'ACCESS_REVOKED': {
        if (company === undefined) return { frame };
        const known = await workspacesOf('', frame.data.channelIds, signal);
        const channelIds = frame.data.channelIds.filter((id) => known.get(id) === company);
        const own: ServerFrame = { ...frame, data: { ...frame.data, channelIds } };
        return { frame: channelIds.length === 0 ? undefined : own };
      }
      case 'WORKSPACE_UPDATED': {
        const { workspaceId, accessChanged } = frame.data;
        if (company !== undefined && company !== workspaceId) return { frame: undefined };
        // Membership loss is a control hint, not content authority. Legacy guest resync remains unchanged.
        if (accessChanged !== true) return { frame };
        return (await everGoverned(workspaceId, null, signal)) ? { frame } : { restart: frame };
      }
      case 'BLOCKS_UPDATED':
        return company === undefined || (await membersOf(company, frame.data.userId, signal))
          ? { frame }
          : { frame: undefined };
      case 'PROJECT_CHANGED':
        return await workspace(ofProjects, frame.data.workspaceId);
      case 'DEEP_WORK_UPDATED':
      case 'INBOX_UPDATED':
      case 'SAVED_UPDATED':
      case 'REMINDERS_UPDATED':
      case 'NOTIFICATIONS_UPDATED':
      case 'CHANNELS_UPDATED':
        return await workspace(ofChat, frame.data.workspaceId);
      case 'CHANNEL_ADDED':
        return await channel(frame.data.id);
      case 'MESSAGE_CREATED':
      case 'MESSAGE_REVISED':
      case 'MESSAGE_HIDDEN':
      case 'THREAD_UPDATED':
      case 'REACTIONS_UPDATED':
      case 'CHANNEL_STATE':
      case 'CHANNEL_UPDATED':
      case 'PINS_UPDATED':
      case 'BOOKMARKS_UPDATED':
      case 'INCIDENT_UPDATED':
      case 'MESSAGE_VERSIONS_UPDATED':
      case 'TYPING':
        return await channel(frame.data.channelId);
      case 'PRESENCE': {
        const about = frame.data.changes.map((change) => change.userId);
        const shared = await peersOf('', { userId: session.userId, about }, signal);
        const shown = await Promise.all(
          [...shared].map(async ([workspaceId, peers]) =>
            (await ofChat(workspaceId, session, signal)) ? [...peers] : [],
          ),
        );
        const people = new Set(shown.flat());
        const changes = frame.data.changes.filter((change) => people.has(change.userId));
        return { frame: changes.length === 0 ? undefined : { ...frame, data: { changes } } };
      }
    }
  };
};
