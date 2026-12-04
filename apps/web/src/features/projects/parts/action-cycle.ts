/**
 * An action button's one cycle (buttons v1 §5, option A chosen 2026-12-04): pressed, then a waiting look only when the answer is
 * still out after a short grace, then green "Added" or "Try again", then back at rest. The reducer is the whole of the rules; the
 * hook only keeps its timers, each one cleared when its phase ends and when the button goes, and drops an answer that lands
 * after the button has gone or after a newer press.
 */
import { useCallback, useEffect, useReducer, useRef } from 'react';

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
  /** How long "Try again" stays unless pressed; the reason is said beside it meanwhile. */
  failedHoldMs: 5000,
} as const;

/**
 * - `waiting`: pressed, the answer not yet in, still inside the grace: drawn at rest, but a second press is ignored.
 * - `pending`: the waiting look (a turning ring and "Adding…").
 */
export type ActionPhase = 'idle' | 'waiting' | 'pending' | 'done' | 'failed';
type Outcome = 'done' | 'failed';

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
   * say (a toast, a field's error), as it already is; the button says "Try again".
   */
  readonly press: (work: () => Promise<unknown>) => void;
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

  const timed = TIMED[state.phase];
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

  const press = useCallback((work: () => Promise<unknown>): void => {
    const now = latest.current;
    if (now.phase === 'waiting' || now.phase === 'pending') return;
    // Ahead of the render, so a second press in the same moment (a double click, Enter held) finds it working.
    latest.current = nextCycle(now, { type: 'press' });
    const { run } = latest.current;
    dispatch({ type: 'press' });
    const answer = (outcome: Outcome): void => {
      if (mounted.current) dispatch({ type: 'answer', run, outcome });
    };
    work().then(
      () => {
        answer('done');
      },
      () => {
        answer('failed');
      },
    );
  }, []);

  return { phase: state.phase, press };
};
