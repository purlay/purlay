/** A channel archived and brought back: an owner's or an admin's to do, and to list (D-123, D-232). */
import { Elysia, type AnyElysia } from 'elysia';
import type { ArchivedChannel } from '@purlay/types';
import { requireSession } from '../../../ingress/http/session';
import { atomicallyAs, atomicallyIn } from '../../../modules/auth/sessions';
import {
  NO_LOG,
  publication,
  publishAfterCommit,
  publishChannelRevoked,
  publishChannelsUpdated,
} from '../../../platform/events';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { requireChannelById } from '../channels/guard';
import { archiveChannel, archivedChannels, restoreChannel } from '../channels/settings';
import type { ChannelDependencies, ChannelWriteDependencies } from './channels';
import type { ChatRouteDependencies } from './dependencies';

/**
 * `DELETE /api/channels/:channelId` — an owner or an admin archives it (D-123). Everyone watching
 * it stops receiving it, on the channel's topic, and is told it was archived.
 */
const archive = async (
  dependencies: ChannelWriteDependencies,
  request: Request,
  channelId: string,
): Promise<void> => {
  const { database, clock, bus, log = NO_LOG } = dependencies;
  const { userId, sessionId } = await requireSession(dependencies.auth, request);
  const context = await requireChannelById(database, userId, channelId);
  await atomicallyIn(database, clock, sessionId, context, async (transaction) => {
    await archiveChannel(transaction, clock, context);
  });
  await publishAfterCommit(log, [
    [publication('ACCESS_REVOKED', () => publishChannelRevoked(bus, clock, channelId))],
  ]);
};

/**
 * `GET /api/workspaces/:workspaceId/archived-channels` — the archived channels this owner or admin may
 * bring back, the most recently archived first (D-232).
 */
const listArchived = async (
  dependencies: ChannelDependencies,
  request: Request,
  workspaceId: string,
): Promise<readonly ArchivedChannel[]> => {
  const { database } = dependencies;
  const { userId } = await requireSession(dependencies.auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  return await archivedChannels(database, context);
};

/**
 * `POST /api/channels/:channelId/restore` — an owner or an admin brings an archived channel back
 * (D-232). Each of its members reads their channels again, so it returns to their sidebars at once.
 */
const restore = async (
  dependencies: ChannelWriteDependencies,
  request: Request,
  channelId: string,
): Promise<void> => {
  const { database, clock, bus, log = NO_LOG } = dependencies;
  const { userId, sessionId } = await requireSession(dependencies.auth, request);
  const restored = await atomicallyAs(
    database,
    clock,
    sessionId,
    async (transaction) => await restoreChannel(transaction, clock, userId, channelId),
  );
  await publishAfterCommit(log, [
    restored.memberIds.map((memberId) =>
      publication('CHANNELS_UPDATED', () =>
        publishChannelsUpdated(bus, clock, memberId, restored.workspaceId),
      ),
    ),
  ]);
};

/** The routes of this file, as the plugin chat's slot supplies (D-280). */
export const channelArchiveRoutes = (context: ChatRouteDependencies): AnyElysia =>
  new Elysia()
    .get(
      '/api/workspaces/:workspaceId/archived-channels',
      async ({ request, params }) => await listArchived(context, request, params.workspaceId),
    )
    .delete('/api/channels/:channelId', async ({ request, params, set }) => {
      await archive(context, request, params.channelId);
      set.status = 204;
      return null;
    })
    .post('/api/channels/:channelId/restore', async ({ request, params, set }) => {
      await restore(context, request, params.channelId);
      set.status = 204;
      return null;
    });
