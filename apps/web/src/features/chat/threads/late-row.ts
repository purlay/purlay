/**
 * A thread closed before its message is drawn (#3043): a page read again on a slow connection has the panel before the channel's
 * messages, so Back or Close can come first. The page holds the focus until then, and the message has it as it comes.
 */
import { focusOnArrival } from '../../../ui/ask-for-focus';
import { isNowhere, personGoneOn } from '../../../ui/focus-home';
import { MAIN_ID } from '../../../ui/main';

/** Where nobody put the focus: nowhere, on the page itself, or in the channel's box, which takes it by itself as it comes. */
const isUnclaimed = (): boolean => {
  const active = document.activeElement;
  return (
    isNowhere(active) ||
    active?.id === MAIN_ID ||
    (active?.closest('[data-composer-card]') ?? null) !== null
  );
};

/** Asked as the thread closes: gives its message the focus once drawn, unless the person has gone on or something else has it. */
export const focusWhenDrawn = (): ((row: HTMLElement | null) => void) => {
  const goneOn = personGoneOn();
  return (row) => {
    // The feed places itself as it opens: the focus does not move it.
    if (!goneOn() && isUnclaimed()) focusOnArrival(row, { preventScroll: true });
  };
};
