/**
 * `POST /api/messages/:messageId/idea` — "Fikre dönüştür" (D-460): a message becomes an idea in Fikirler.
 *
 * Chat says whether the caller may read the message, which only chat can, and projects keeps the idea, through the port it
 * provides (`projects.ideas`): projects knows nothing of chat, so chat is the one that asks. In order, before anything sent is
 * read: a session, then the message as `requireMessageById` finds it for the caller — one that is not there, is deleted, is in
 * another workspace or in a channel the caller cannot read is the one `404 MESSAGE_NOT_FOUND`, never a `403` — then the caller's
 * membership of the message's workspace, then the door (`404 ROUTE_NOT_FOUND` where projects is not run or not granted to the
 * workspace, as its own routes are), then whom the door refuses (a guest, `403 FORBIDDEN`). Only then is the body read. The check
 * and the capture are one transaction.
 */
import { Elysia, type AnyElysia } from 'elysia';
import { IdeaFromMessageRequest } from '@purlay/types';
import { requireLiveSession } from '../../../modules/auth/sessions';
import { AppError } from '../../../platform/errors';
import type { MessageIdea } from '../../../platform/ports/message-ideas';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import { requireSession } from '../../../ingress/http/session';
import { IN_CHARACTERS, validated } from '../../../ingress/http/validate';
import { requireMessageById } from '../channels/guard';
import type { ChatRouteDependencies } from './dependencies';

const noDoor = (): AppError => new AppError({ code: 'ROUTE_NOT_FOUND', message: 'No such route.' });

const postMessageIdea = async (
  { auth, database, clock, ports }: ChatRouteDependencies,
  request: Request,
  messageId: string,
  body: unknown,
): Promise<MessageIdea> => {
  const { userId, sessionId } = await requireSession(auth, request);
  return await atomicallyOn(database)(async (transaction) => {
    await requireLiveSession(transaction, clock, sessionId);
    const { context: channel } = await requireMessageById(transaction, userId, messageId);
    const context = await requireWorkspaceMembership(transaction, userId, channel.workspaceId);
    const ideas = ports.of(context)['projects.ideas'];
    if (ideas === undefined) throw noDoor();
    ideas.admits(context);
    const input = validated(IdeaFromMessageRequest, body, IN_CHARACTERS);
    // The message's transaction, handed by hand: the door writes, and its write commits with this check or not at all.
    return await ideas.capture({
      database: transaction,
      clock,
      context,
      messageId,
      id: input.id,
      title: input.title,
    });
  });
};

/** The route of this file, as the plugin chat's slot supplies (D-280). */
export const messageIdeaRoutes = (context: ChatRouteDependencies): AnyElysia =>
  new Elysia().post('/api/messages/:messageId/idea', async ({ request, params, body, set }) => {
    const { idea, made } = await postMessageIdea(context, request, params.messageId, body);
    set.status = made ? 201 : 200;
    return idea;
  });
