/**
 * What a request of many changes comes to: each judged in the order asked, as if they were sent one after another, and one that was
 * refused for how another item stood judged again once that one stands otherwise. So a stage and its items, or a chain of
 * blockers, finish together in whatever order they are named. Pure.
 */
import { AppError } from '../../../platform/errors';
import { NotYet, accept, judge, type Accepted, type Change, type Plan } from './judge';
import { ClosesCircle } from './waits';

/** What became of one change. */
type Outcome =
  | { readonly kind: 'changed'; readonly accepted: Accepted }
  | { readonly kind: 'unchanged' }
  | { readonly kind: 'refused'; readonly error: AppError }
  /** Refused for a circle, whose items its refusal is still to name. */
  | { readonly kind: 'circle'; readonly path: readonly string[] };

export interface Planned {
  /** By item id, one for each change. */
  readonly outcomes: ReadonlyMap<string, Outcome>;
  /** The changes to write, in the order they were accepted. */
  readonly accepted: readonly Accepted[];
}

interface Judged {
  readonly outcome: Outcome;
  /** Set when it may come right: whether what refused it still stands. */
  readonly still?: () => boolean;
}

const judgedOne = (plan: Plan, change: Change): Judged => {
  try {
    const accepted = judge(plan, change);
    if (accepted === null) return { outcome: { kind: 'unchanged' } };
    accept(plan, accepted, change.set);
    return { outcome: { kind: 'changed', accepted } };
  } catch (error) {
    if (error instanceof NotYet)
      return { outcome: { kind: 'refused', error: error.refusal }, still: error.still };
    // Another item of the circle may move out of it.
    if (error instanceof ClosesCircle)
      return { outcome: { kind: 'circle', path: error.path }, still: () => false };
    if (error instanceof AppError) return { outcome: { kind: 'refused', error } };
    throw error;
  }
};

export const planChanges = (plan: Plan, changes: readonly Change[]): Planned => {
  const outcomes = new Map<string, Outcome>();
  const accepted: Accepted[] = [];
  let waiting = changes.map((change) => ({ change, still: (): boolean => false }));
  // The last pass, once nothing goes through any more, judges every one left: its refusal says how the others stand in the end.
  for (let last = false; waiting.length > 0;) {
    let went = false;
    const left: typeof waiting = [];
    for (const { change, still } of waiting) {
      if (!last && still()) {
        left.push({ change, still });
        continue;
      }
      const judged = judgedOne(plan, change);
      outcomes.set(change.itemId, judged.outcome);
      if (judged.outcome.kind === 'changed') {
        accepted.push(judged.outcome.accepted);
        went = true;
      }
      if (judged.still !== undefined) left.push({ change, still: judged.still });
    }
    waiting = left;
    if (!went && last) break;
    last = !went;
  }
  return { outcomes, accepted };
};
