/** What a socket subscribed to a channel under, and how it is asked again when a guest's time ends. */
import type { ChannelDeliveryScope } from '../../../platform/ports/channel-delivery';
import { currentRequest, withinRequest } from '../../../platform/logging';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { AppError } from '../../../platform/errors';
import { refusesTheWorkspace } from '../../../platform/workspace-standing';
import type { GuestMembershipAccess } from '@purlay/types';
import type { ChatDb } from '../schema';
import type { ChannelContext } from './guard';

/** The access one subscribed under: a frame is written only while what they have now has the same key (`channel-audience.ts`). */
export const channelScopeKey = ({
  workspaceId,
  channelId,
  userId,
  guest,
}: Pick<ChannelContext, 'workspaceId' | 'channelId' | 'userId'> & {
  readonly guest?: GuestMembershipAccess | undefined;
}): string =>
  JSON.stringify([
    workspaceId,
    channelId,
    userId,
    guest === undefined ? null : [guest.historySince, guest.expiresAt],
  ]);

export const liveChannelScope = (): ((
  database: ChatDb,
  context: ChannelContext,
) => ChannelDeliveryScope) => {
  const expiryReads = new WeakMap<ChatDb, Map<string, Promise<boolean>>>();
  return (database, context) => {
    const guest = context.guest;
    const source = currentRequest();

    return {
      key: channelScopeKey(context),
      expiresAt: guest?.expiresAt == null ? null : new Date(guest.expiresAt).getTime(),
      expiry: {
        workspaceId: context.workspaceId,
        recheck: async (signal): Promise<boolean> => {
          const key = JSON.stringify([
            context.workspaceId,
            context.userId,
            guest?.expiresAt ?? null,
            source?.sessionId ?? null,
          ]);
          const reads = expiryReads.get(database) ?? new Map<string, Promise<boolean>>();
          expiryReads.set(database, reads);
          let pending = reads.get(key);
          if (pending === undefined) {
            pending = withinRequest(
              {
                requestId: `live:chat:expiry:${context.workspaceId}`,
                startedAt: performance.now(),
                module: 'chat',
                signal,
                ...(source?.sessionId === undefined ? {} : { sessionId: source.sessionId }),
                ...(source?.companySession === undefined
                  ? {}
                  : { companySession: source.companySession }),
                ...(source?.workspaceAccess === undefined
                  ? {}
                  : { workspaceAccess: source.workspaceAccess }),
              },
              async () => {
                try {
                  await requireWorkspaceMembership(database, context.userId, context.workspaceId);
                  return true;
                } catch (error) {
                  if (
                    refusesTheWorkspace(error) ||
                    (error instanceof AppError && error.body.code === 'ROUTE_NOT_FOUND')
                  )
                    return false;
                  throw error;
                }
              },
            );
            reads.set(key, pending);
          }
          try {
            return await pending;
          } finally {
            if (reads.get(key) === pending) reads.delete(key);
          }
        },
      },
    };
  };
};
