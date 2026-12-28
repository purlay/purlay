/**
 * What a request of many changes comes to: each judged in the order asked, as if they were sent one after another, and one that was
 * refused for how another item stood judged again once that one stands otherwise (`turns.ts`). So a stage and its items, or a chain
 * of blockers, finish together in whatever order they are named. Pure.
 */
import { AppError } from '../../../platform/errors';
import { NotYet, accept, judge, type Accepted, type Change, type Plan } from './judge';
import { ON_NOTHING, inTurns, type Turn } from './turns';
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

const NOTHING_HAPPENED: Turn = { happened: [] };

export const planChanges = (plan: Plan, changes: readonly Change[]): Planned => {
  const outcomes = new Map<string, Outcome>();
  const accepted: Accepted[] = [];
  const turnOf = (change: Change): Turn => {
    const { itemId, set } = change;
    try {
      const judged = judge(plan, change);
      if (judged === null) {
        outcomes.set(itemId, { kind: 'unchanged' });
        return NOTHING_HAPPENED;
      }
      outcomes.set(itemId, { kind: 'changed', accepted: judged });
      accepted.push(judged);
      return { happened: accept(plan, judged, set) };
    } catch (error) {
      if (error instanceof ClosesCircle) {
        outcomes.set(itemId, { kind: 'circle', path: error.path });
        return { waitsOn: error.waitsOn };
      }
      if (error instanceof NotYet) {
        outcomes.set(itemId, { kind: 'refused', error: error.refusal });
        return { waitsOn: error.waitsOn };
      }
      if (!(error instanceof AppError)) throw error;
      outcomes.set(itemId, { kind: 'refused', error });
      return { waitsOn: ON_NOTHING };
    }
  };
  inTurns([[...changes.keys()]], (place) => {
    const change = changes[place];
    return change === undefined ? NOTHING_HAPPENED : turnOf(change);
  });
  return { outcomes, accepted };
};
