/**
 * Projects' side of `projects.ideas` (D-460, `platform/ports/message-ideas.ts`): a chat message as an idea. Chat has found the
 * message readable by the context's person in the context's workspace before it asks; this holds the person to Fikirler's own
 * rules — a context the framework minted, a full member and not a guest — and captures in the caller's transaction.
 */
import type { MessageIdeas } from '../../../platform/ports/message-ideas';
import { assertMinted, type WorkspaceContext } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import { captureIdeaFromMessage } from './ideas';
import { requireIdeasMember } from './idea-row';

const admits = (context: WorkspaceContext): void => {
  assertMinted(context);
  requireIdeasMember(context);
};

export const projectsMessageIdeas: MessageIdeas = {
  admits,
  capture: async ({ database, clock, context, messageId, id, title }) => {
    admits(context);
    return await atomicallyOn(database)(
      async (transaction) =>
        await captureIdeaFromMessage(transaction, clock, context, { id, title, messageId }),
    );
  },
};
