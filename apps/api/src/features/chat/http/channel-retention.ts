/** How long a channel keeps its history beside its workspace's window: an owner's to read and to set (D-225). */
import { Elysia, type AnyElysia } from 'elysia';
import { SetChannelRetentionRequest, type ChannelRetention } from '@purlay/types';
import { requireSession } from '../../../ingress/http/session';
import { validated } from '../../../ingress/http/validate';
import { atomicallyIn } from '../../../modules/auth/sessions';
import { requireChannelById } from '../channels/guard';
import { readChannelRetention, setChannelRetention } from '../channels/retention';
import type { ChannelDependencies } from './channels';
import type { ChatRouteDependencies } from './dependencies';

/**
 * `GET /api/channels/:channelId/retention` — how long the channel keeps its history beside its
 * workspace's window, and what is kept: an owner's (D-225).
 */
const readChannelRetentionSetting = async (
  dependencies: ChannelDependencies,
  request: Request,
  channelId: string,
): Promise<ChannelRetention> => {
  const { database } = dependencies;
  const { userId } = await requireSession(dependencies.auth, request);
  const context = await requireChannelById(database, userId, channelId);
  return await readChannelRetention(database, context);
};

/**
 * `PUT /api/channels/:channelId/retention` — an owner lets the channel keep its history longer than
 * the workspace does, or follow it again (D-225). Nothing is told to any socket: only an owner reads it,
 * as the workspace's window (D-139 §4).
 */
const updateChannelRetentionSetting = async (
  dependencies: ChannelDependencies,
  request: Request,
  channelId: string,
  body: unknown,
): Promise<ChannelRetention> => {
  const { database, clock } = dependencies;
  const { userId, sessionId } = await requireSession(dependencies.auth, request);
  const context = await requireChannelById(database, userId, channelId);
  const { keepsAtLeast } = validated(SetChannelRetentionRequest, body);
  return await atomicallyIn(
    database,
    clock,
    sessionId,
    context,
    async (transaction) => await setChannelRetention(transaction, clock, context, keepsAtLeast),
  );
};

/** The routes of this file, as the plugin chat's slot supplies (D-280). */
export const channelRetentionRoutes = (context: ChatRouteDependencies): AnyElysia =>
  new Elysia()
    .get(
      '/api/channels/:channelId/retention',
      async ({ request, params }) =>
        await readChannelRetentionSetting(context, request, params.channelId),
    )
    .put(
      '/api/channels/:channelId/retention',
      async ({ request, params, body }) =>
        await updateChannelRetentionSetting(context, request, params.channelId, body),
    );
