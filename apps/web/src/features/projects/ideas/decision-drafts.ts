/**
 * What was typed for a decision that was sent and not taken (#2270): it outlives the decision bar, so a refused one is there
 * to send again, and says which decision it was written over. Kept in the query cache, which a sign-out forgets (#2367).
 */
import type { QueryClient } from '@tanstack/react-query';
import type { RevisitIn } from '@purlay/types';

export interface DecisionDraft {
  readonly reason: string;
  readonly revisitIn: RevisitIn;
  /** The decision it was written over, as a request names it: `null` for an idea that had none. */
  readonly basedOn: string | null;
}

const DRAFTS = ['idea-decision-draft'] as const;

export const decisionDraftsOf = (
  client: QueryClient,
  userId: string,
  ideaId: string,
): {
  readonly read: () => DecisionDraft | undefined;
  readonly keep: (draft: DecisionDraft) => void;
  readonly drop: () => void;
} => {
  const queryKey = [...DRAFTS, userId, ideaId];
  return {
    read: () => client.getQueryData<DecisionDraft>(queryKey),
    keep: (draft): void => {
      // Nothing observes it: without this it would be swept away in minutes.
      client.setQueryDefaults(DRAFTS, { gcTime: Number.POSITIVE_INFINITY });
      client.setQueryData(queryKey, draft);
    },
    drop: (): void => {
      client.removeQueries({ queryKey, exact: true });
    },
  };
};
