/**
 * `GET /api/workspaces/:workspaceId/record-mentions` — the messages that mention a work item, as the reader may read them (D-391,
 * `../references/mentions.ts`). The membership is the guard's; the item is asked of projects through chat's ports.
 */
import { Elysia, type AnyElysia } from 'elysia';
import { MessageMentionQuery, type MessageMentionPage } from '@purlay/types';
import { requireSession } from '../../../ingress/http/session';
import { queryOf, validated } from '../../../ingress/http/validate';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { messageMentionsOf } from '../references/mentions';
import type { ChatRouteDependencies } from './dependencies';

const readMentions = async (
  dependencies: ChatRouteDependencies,
  request: Request,
  workspaceId: string,
): Promise<MessageMentionPage> => {
  const { userId } = await requireSession(dependencies.auth, request);
  const context = await requireWorkspaceMembership(dependencies.database, userId, workspaceId);
  const query = validated(
    MessageMentionQuery,
    queryOf(new URL(request.url), { numbers: ['limit'] }),
  );
  return await messageMentionsOf(dependencies.database, dependencies.ports, context, query);
};

export const mentionRoutes = (context: ChatRouteDependencies): AnyElysia =>
  new Elysia().get(
    '/api/workspaces/:workspaceId/record-mentions',
    async ({ request, params }) => await readMentions(context, request, params.workspaceId),
  );
