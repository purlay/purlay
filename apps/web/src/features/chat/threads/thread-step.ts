/**
 * The thread that covers the channel is a step in the browser's history (`UX.md` §2, D-122, #3035).
 *
 * **Where the panel covers the channel, Back closes it**, as it closes the Overview's drill list: opening the thread takes a
 * step, closing it any other way steps back over that step. Beside the feed a thread is no step, unless it had taken one before
 * the window was widened; narrowed until it covers the channel, it takes one.
 *
 * **A thread the address opened** (`?thread=`, `?message=`) is on the step the link made, so Back goes where the person came
 * from: a second step there would have to be left twice.
 */
import { useEffect, useRef } from 'react';
import { stepMark } from '../../../router/step-mark';

const THREAD_STEP = stepMark('chatThread');

/** The thread open on the current step, or null: after a reload, or coming back to the channel, it is open again. */
export const threadOnStep = THREAD_STEP.read;

/** Closed by something other than Back: goes back over the thread's step, unless something has opened or gone on since. */
export const leaveThreadStep = (stillClosed: () => boolean): void => {
  // After this turn: what closed the thread may go on to another address at once, which leaves the step behind it.
  setTimeout(() => {
    if (stillClosed() && threadOnStep() !== null) window.history.back();
  }, 0);
};

interface ThreadStepInput {
  readonly openId: string | null;
  /** The query of the address that opened the thread, or null for one the person opened. */
  readonly openedBy: string | null;
  /** Whether the panel covers the channel. */
  readonly covers: boolean;
  readonly open: (rootId: string) => void;
  readonly close: () => void;
}

export const useThreadStep = ({ openId, openedBy, covers, open, close }: ThreadStepInput): void => {
  // Whether the open thread has a step: kept here, for when Back is heard the entry is already another.
  const onStep = useRef(false);
  useEffect(() => {
    if (openId === null || openedBy !== null) return;
    const marked = threadOnStep();
    if (marked === null && covers) THREAD_STEP.step(openId);
    else if (marked !== null && marked !== openId) THREAD_STEP.rename(openId);
    onStep.current = marked !== null || covers;
  }, [openId, openedBy, covers]);

  const latest = useRef({ openId, openedBy, covers });
  latest.current = { openId, openedBy, covers };
  useEffect(() => {
    const here = window.location.pathname;
    const onPop = (): void => {
      // Another screen's step is that screen's to draw.
      if (window.location.pathname !== here) return;
      const marked = threadOnStep();
      const left = onStep.current;
      onStep.current = marked !== null;
      if (marked !== null) {
        if (marked !== latest.current.openId) open(marked);
        return;
      }
      const now = latest.current;
      const leaves =
        now.openedBy === null ? left : now.covers && now.openedBy !== window.location.search;
      if (leaves) close();
    };
    window.addEventListener('popstate', onPop);
    return (): void => {
      window.removeEventListener('popstate', onPop);
    };
  }, [open, close]);
};
