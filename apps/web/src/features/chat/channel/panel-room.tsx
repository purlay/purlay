/**
 * The room a conversation shares with what opens beside it, a thread or a panel (D-122 §3).
 *
 * **Beside it where both fit, over it where they do not.** The panel has its own width; where what is left for the
 * conversation would be under `size-field`, the panel covers the conversation, as it does on a narrow window. It is judged
 * by the row the two share and not by the window, for the sidebar takes a part of the window that a person hides and shows.
 *
 * **One answer for the whole channel:** the panels' classes, what is hidden under them, and the step a covering thread takes
 * in the history all read it from here, so they cannot disagree.
 */
import { lengthPx } from '@purlay/tokens';
import { createContext, useContext, useLayoutEffect, useRef } from 'react';
import { cn } from '../../../ui/cn';
import { useNarrowerThan } from '../../../ui/use-narrower-than';
import { useNarrow } from '../../shell/narrow';

/** The narrowest room in which the panel and a conversation still stand side by side. */
const BESIDE_FROM_PX = lengthPx['size-thread'] + lengthPx['size-field'];

const NarrowRoom = createContext(false);

/** Whether a panel or a thread, where one is open, lies over the conversation. */
export const usePanelCovers = (): boolean => {
  const narrowRoom = useContext(NarrowRoom);
  return useNarrow() || narrowRoom;
};

/** The row the conversation and its panel share; its own width decides. */
export const PanelRoom = ({
  children,
}: {
  readonly children: React.ReactNode;
}): React.JSX.Element => {
  const { ref, narrower } = useNarrowerThan(BESIDE_FROM_PX);
  return (
    <div ref={ref} data-panel-room="" className="relative flex min-h-0 flex-1">
      <NarrowRoom.Provider value={narrower}>{children}</NarrowRoom.Provider>
    </div>
  );
};

/** The frame of a panel or a thread: its own width beside the conversation, all of the room over it. */
export const panelSideClasses = (covers: boolean): string =>
  cn(
    'flex shrink-0 flex-col border-l-hairline bg-surface-100',
    covers
      ? 'absolute inset-0 z-sticky w-full border-transparent'
      : 'w-thread border-border-subtle',
  );

/**
 * A width that brings the panel over the conversation hides what held the focus there: the panel's heading takes it, and it
 * goes back once the two stand side by side again, unless the person has taken it elsewhere meanwhile.
 */
export const useCoveredFocus = (
  column: React.RefObject<HTMLElement | null>,
  open: boolean,
  covers: boolean,
): void => {
  const taken = useRef<{ readonly from: HTMLElement; readonly to: HTMLElement } | null>(null);
  const covered = useRef(covers);
  useLayoutEffect(() => {
    const crossed = covered.current !== covers;
    covered.current = covers;
    if (!open) taken.current = null;
    if (!crossed) return;
    const active = document.activeElement;
    if (covers) {
      const heading = column.current?.parentElement?.querySelector<HTMLElement>(
        ':scope > [data-side-panel] h2',
      );
      if (heading == null || !(active instanceof HTMLElement)) return;
      if (!column.current?.contains(active)) return;
      taken.current = { from: active, to: heading };
      heading.focus();
      return;
    }
    const held = taken.current;
    taken.current = null;
    if (held?.from.isConnected !== true) return;
    if (active === held.to || active === document.body) held.from.focus({ preventScroll: true });
  }, [column, open, covers]);
};
