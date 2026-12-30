/**
 * An action button's one cycle (buttons v1 §5, option A chosen 2026-12-04): pressed, then a waiting look only when the answer is
 * still out after a short grace, then green "Added" or "Try again", then back at rest. The reducer is the whole of the rules; the
 * hook only keeps its timers, each one cleared when its phase ends and when the button goes, and drops an answer that lands
 * after the button has gone or after a newer press.
 */
import { useCallback, useEffect, useReducer, useRef } from 'react';
import { useReducedMotion } from '../../../ui/reduced-motion';

/**
 * The cycle's lengths, in ms. They time states, not motion, and run under reduced motion too, so they are here rather than in
 * the motion tokens (which are 0 there and capped at 300).
 */
export const ACTION_TIMING = {
  /** No waiting look before this: a quick answer goes straight to done, with no flash of a spinner. */
  graceMs: 200,
  /** Once shown, the waiting look stays at least this long, so it never flickers. */
  minPendingMs: 400,
  /** How long "Added" stays before the button is at rest again. */
  doneHoldMs: 1400,
  /**
   * How long "Created" shows before a dialog or form that ends on success goes (the spec's 600 ms in a dialog): the green is
   * shown on every success, a quick answer included, or the owner would never see it. Counted from Created, not the press.
   */
  closeHoldMs: 600,
  /** The same under reduced motion: the words cross in a 100 ms fade, so this is the fade and a moment to read. */
  closeHoldReducedMs: 400,
  /** How long "Try again" stays unless pressed; the reason is said beside it meanwhile. */
  failedHoldMs: 5000,
} as const;

/**
 * - `waiting`: pressed, the answer not yet in, still inside the grace: drawn at rest, but a second press is ignored.
 * - `pending`: the waiting look (a turning ring and "Adding…").
 */
type ActionPhase = 'idle' | 'waiting' | 'pending' | 'done' | 'failed';
type Outcome = 'done' | 'failed' | 'idle';

/** What work resolves with where its form is on something else by then, of which nothing is done: the button is at rest at once. */
export const AT_REST = Symbol('at rest');

export interface CycleState {
  readonly phase: ActionPhase;
  /** Which press this is: an answer to an older one is ignored. */
  readonly run: number;
  /** While `pending`: whether the waiting look has been shown its least time yet. */
  readonly shownLongEnough: boolean;
  /** While `pending`: an answer that came before the waiting look's least time was up, kept until it is. */
  readonly early: Outcome | null;
}

export type CycleEvent =
  | { readonly type: 'press' }
  | { readonly type: 'grace' }
  | { readonly type: 'least' }
  | { readonly type: 'answer'; readonly run: number; readonly outcome: Outcome }
  | { readonly type: 'hold' };

export const RESTING: CycleState = { phase: 'idle', run: 0, shownLongEnough: false, early: null };

const ended = (state: CycleState, outcome: Outcome): CycleState => ({
  ...state,
  phase: outcome,
  shownLongEnough: false,
  early: null,
});

export const nextCycle = (state: CycleState, event: CycleEvent): CycleState => {
  switch (event.type) {
    case 'press':
      // A press while it works is ignored; from done or failed it starts afresh at once.
      return state.phase === 'waiting' || state.phase === 'pending'
        ? state
        : { phase: 'waiting', run: state.run + 1, shownLongEnough: false, early: null };
    case 'grace':
      return state.phase === 'waiting' ? { ...state, phase: 'pending' } : state;
    case 'least':
      if (state.phase !== 'pending') return state;
      return state.early === null ? { ...state, shownLongEnough: true } : ended(state, state.early);
    case 'answer':
      if (event.run !== state.run) return state;
      if (state.phase === 'waiting') return ended(state, event.outcome);
      if (state.phase !== 'pending') return state;
      return state.shownLongEnough
        ? ended(state, event.outcome)
        : { ...state, early: event.outcome };
    case 'hold':
      return state.phase === 'done' || state.phase === 'failed'
        ? { ...state, phase: 'idle' }
        : state;
  }
};

/** How long a phase lasts before the event that ends it by itself, or none for one only an answer or a press ends. */
const TIMED: Readonly<Partial<Record<ActionPhase, { ms: number; event: CycleEvent }>>> = {
  waiting: { ms: ACTION_TIMING.graceMs, event: { type: 'grace' } },
  pending: { ms: ACTION_TIMING.minPendingMs, event: { type: 'least' } },
  done: { ms: ACTION_TIMING.doneHoldMs, event: { type: 'hold' } },
  failed: { ms: ACTION_TIMING.failedHoldMs, event: { type: 'hold' } },
};

export interface ActionCycle {
  readonly phase: ActionPhase;
  /**
   * Runs the work, unless the last press is still working. A rejected promise is the failure: its reason is the caller's to
   * say (a toast, a field's error), as it already is; the button says "Try again". `afterDone` is what a dialog or form does
   * once it is made (close, go on): it runs once, `closeHoldMs` after Created shows, never on a failure and never if the
   * button has gone first; a press during that hold is ignored, as a second press would make it twice.
   */
  readonly press: (work: () => Promise<unknown>, afterDone?: () => void) => void;
}

export const useActionCycle = (): ActionCycle => {
  const [state, dispatch] = useReducer(nextCycle, RESTING);
  const latest = useRef(state);
  latest.current = state;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return (): void => {
      mounted.current = false;
    };
  }, []);

  const reduced = useReducedMotion();
  const afterDone = useRef<(() => void) | null>(null);
  const timed = TIMED[state.phase];
  useEffect(() => {
    if (state.phase !== 'done' || afterDone.current === null) return undefined;
    const timer = setTimeout(
      () => {
        const finish = afterDone.current;
        afterDone.current = null;
        finish?.();
      },
      reduced ? ACTION_TIMING.closeHoldReducedMs : ACTION_TIMING.closeHoldMs,
    );
    return (): void => {
      clearTimeout(timer);
    };
  }, [state.phase, state.run, reduced]);
  // Keyed on the phase and the press, so a fresh press restarts the grace and leaving a phase clears its timer.
  useEffect(() => {
    if (timed === undefined) return undefined;
    const timer = setTimeout(() => {
      dispatch(timed.event);
    }, timed.ms);
    return (): void => {
      clearTimeout(timer);
    };
  }, [timed, state.run]);

  const press = useCallback((work: () => Promise<unknown>, finish?: () => void): void => {
    const now = latest.current;
    if (now.phase === 'waiting' || now.phase === 'pending') return;
    // Made, and only waiting to go: another press would make it again.
    if (now.phase === 'done' && afterDone.current !== null) return;
    afterDone.current = finish ?? null;
    // Ahead of the render, so a second press in the same moment (a double click, Enter held) finds it working.
    latest.current = nextCycle(now, { type: 'press' });
    const { run } = latest.current;
    dispatch({ type: 'press' });
    const answer = (outcome: Outcome): void => {
      if (mounted.current) dispatch({ type: 'answer', run, outcome });
    };
    work().then(
      (made) => {
        answer(made === AT_REST ? 'idle' : 'done');
      },
      () => {
        answer('failed');
      },
    );
  }, []);

  return { phase: state.phase, press };
};
