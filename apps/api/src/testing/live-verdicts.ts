/** What a socket that subscribed to a channel is to be written of a frame of it, for tests of who may still have it. */
import type { Executor } from '@purlay/db';
import type { ServerFrame } from '@purlay/types';
import type { ChannelContext } from '../features/chat/channels/guard';
import { workspaceFrameProjector } from '../features/chat/channels/workspace-delivery';
import { NO_SESSION_LIFETIME } from '../modules/auth/session-lifetime';
import { systemClock } from '../platform/clock';
import type { ChannelDeliveryScope } from '../platform/ports/channel-delivery';

export type LiveVerdict = 'told' | 'nothing' | 'revoked' | 'changed' | 'refused';

export const liveVerdicts = (
  db: Executor,
): ((
  context: ChannelContext,
  scope: ChannelDeliveryScope,
  frame: ServerFrame,
) => Promise<LiveVerdict>) => {
  const project = workspaceFrameProjector(db, systemClock, () => NO_SESSION_LIFETIME);
  return async ({ userId, channelId }, scope, frame) => {
    const result = await project(
      { userId, sessionId: crypto.randomUUID() },
      [channelId],
      frame,
      new AbortController().signal,
      scope,
    );
    if ('subscription' in result) return result.subscription;
    if ('frame' in result) return result.frame === undefined ? 'nothing' : 'told';
    return 'refused';
  };
};
