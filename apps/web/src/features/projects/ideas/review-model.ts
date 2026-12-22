/**
 * The review session (Gözden geçir, D-450 §5, approved design): one idea at a time, in a queue taken when it starts. Pure, so its
 * rules are tested without a page.
 *
 * - **The queue**: what awaits a decision, critical bugs first, then high ones, then the oldest of the rest (an idea, a bug of
 *   less or no severity alike), ideas captured at one moment by their numbers. Taken once: a score that changes an idea's place
 *   in a list does not move it in the session, and a decided idea stays where it was for K to come back to.
 * - **The marks**: each idea the session moved past is decided (Yap, Sonra, Hayır) or skipped; a decision changed on the way
 *   back counts once, as the new one; an Undo takes it out again.
 * - **The end**: past the last idea, or Esc; then the summary.
 */
import type { Idea, IdeaDecision } from '@purlay/types';

type ReviewMark = IdeaDecision['value'] | 'skip';

export interface ReviewSession {
  /** The ideas' ids, in the order the session shows them. */
  readonly queue: readonly string[];
  /** The idea on the card, by its place in the queue; at the queue's length past the last. */
  readonly at: number;
  readonly marks: Readonly<Partial<Record<string, ReviewMark>>>;
  /** Ended by Esc before the last idea. */
  readonly ended: boolean;
}

/** A bug's place at the queue's head: critical, then high; everything else after them, the oldest first. */
const urgency = (idea: Pick<Idea, 'detail'>): number => {
  if (idea.detail.kind !== 'bug') return 2;
  if (idea.detail.severity === 'critical') return 0;
  return idea.detail.severity === 'high' ? 1 : 2;
};

const awaits = (idea: Pick<Idea, 'state'>): boolean =>
  idea.state.status === 'new' || idea.state.status === 'evaluating';

/** The ideas a session reviews, in its order. */
export const reviewQueue = (ideas: readonly Idea[]): readonly string[] =>
  ideas
    .filter(awaits)
    .toSorted(
      (a, b) =>
        urgency(a) - urgency(b) || a.createdAt.localeCompare(b.createdAt) || a.number - b.number,
    )
    .map((idea) => idea.id);

export const startReview = (queue: readonly string[]): ReviewSession => ({
  queue,
  at: 0,
  marks: {},
  ended: false,
});

const moveOn = (session: ReviewSession): number => Math.min(session.at + 1, session.queue.length);

/** A decision saved on the card: marked, and the next idea comes. */
export const decidedHere = (
  session: ReviewSession,
  ideaId: string,
  value: IdeaDecision['value'],
): ReviewSession => ({
  ...session,
  marks: { ...session.marks, [ideaId]: value },
  at: moveOn(session),
});

/** J or →: the next idea; one not decided here is counted as skipped. */
export const skipOne = (session: ReviewSession): ReviewSession => {
  const id = session.queue[session.at];
  if (id === undefined) return session;
  return {
    ...session,
    marks: session.marks[id] === undefined ? { ...session.marks, [id]: 'skip' } : session.marks,
    at: moveOn(session),
  };
};

/** K or ←: the idea before, its decision shown to change; the first stays. */
export const backOne = (session: ReviewSession): ReviewSession => ({
  ...session,
  at: Math.max(0, session.at - 1),
});

/** An Undo put the idea back to await a decision: it leaves the count. */
export const undoneHere = (session: ReviewSession, ideaId: string): ReviewSession => {
  const marks = Object.fromEntries(Object.entries(session.marks).filter(([id]) => id !== ideaId));
  return { ...session, marks };
};

/** Esc: the session ends; the idea on the card was looked at, so one left undecided is counted as skipped. */
export const endReview = (session: ReviewSession): ReviewSession => {
  const id = session.queue[session.at];
  const marks =
    id === undefined || session.marks[id] !== undefined
      ? session.marks
      : { ...session.marks, [id]: 'skip' as const };
  return { ...session, marks, ended: true };
};

/** The summary is shown: the session was ended, or went past its last idea. */
export const isOver = (session: ReviewSession): boolean =>
  session.ended || session.at >= session.queue.length;

export interface ReviewSummary {
  /** Ideas the session moved past, decided or skipped. */
  readonly looked: number;
  readonly do: number;
  readonly later: number;
  readonly no: number;
  readonly skipped: number;
  /** Ideas of the queue still awaiting a decision. */
  readonly left: number;
}

export const summaryOf = (session: ReviewSession): ReviewSummary => {
  const marks = Object.values(session.marks);
  const count = (mark: ReviewMark): number => marks.filter((each) => each === mark).length;
  const decided = count('do') + count('later') + count('no');
  return {
    looked: marks.length,
    do: count('do'),
    later: count('later'),
    no: count('no'),
    skipped: count('skip'),
    left: session.queue.length - decided,
  };
};
