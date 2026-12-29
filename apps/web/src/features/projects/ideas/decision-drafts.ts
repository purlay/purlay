/**
 * What was typed for a decision that was sent and not taken (#2270): it outlives the decision bar, so a refused one is there
 * to send again, and says which decision it was written over. Kept in the browser's storage (`begun-words.ts`), so it waits
 * for the same person through a sign-in that loads the page again (#2367).
 */
import { REVISIT_INS, type RevisitIn } from '@purlay/types';
import { begunInBrowser } from '../../../data/begun-words';
import { useClientStorage } from '../../../data/storage-provider';
import { useSession } from '../../session/session';

export interface DecisionDraft {
  readonly reason: string;
  readonly revisitIn: RevisitIn;
  /** The decision it was written over, as a request names it: `null` for an idea that had none. */
  readonly basedOn: string | null;
}

export const decisionDrafts = begunInBrowser<DecisionDraft>({
  prefix: 'purlay.decision.',
  name: 'decision-draft',
  readAs: ({ reason, revisitIn, basedOn }) => {
    const kept = REVISIT_INS.find((each) => each === revisitIn);
    if (typeof reason !== 'string' || kept === undefined) return undefined;
    if (basedOn !== null && typeof basedOn !== 'string') return undefined;
    return { reason, revisitIn: kept, basedOn };
  },
});

/** The signed-in person's draft of one idea's decision. */
export const useDecisionDraft = (
  ideaId: string,
): {
  readonly read: () => DecisionDraft | undefined;
  readonly keep: (draft: DecisionDraft) => void;
  readonly drop: () => void;
} => {
  const drafts = decisionDrafts(useClientStorage());
  const userId = useSession().user.id;
  return {
    read: () => drafts.read(userId, ideaId),
    keep: (draft): void => {
      drafts.keep(userId, ideaId, draft);
    },
    drop: (): void => {
      drafts.drop(userId, ideaId);
    },
  };
};
