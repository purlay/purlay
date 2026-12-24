import { lengthPx } from '@purlay/tokens';
import { useCallback, useState } from 'react';
import { useNarrow } from '../../shell/narrow';
import { useOpenThread } from '../threads/thread-context';
import { useSidePanel } from './side-panel';

/**
 * A wide window's head narrower than this has no room for the views' words beside its name: at 564 the name had 30 px, and at
 * 664 one of fourteen letters was still cut. The width is the one a phone's window ends at, borrowed for a head.
 */
const FULL_VIEWS_FROM_PX = lengthPx['size-phone'];

/**
 * Whether the head draws its views as the glyph and count alone, the track giving up its centre to the name: beside a panel or a
 * thread, and wherever the head itself is narrow, the sidebar open or not. A narrow window's head has its own form.
 */
export const useCompactViews = (): {
  /** On the head, whose own width decides. */
  readonly head: (element: HTMLElement | null) => (() => void) | undefined;
  readonly compact: boolean;
} => {
  const { panel } = useSidePanel();
  const { openId } = useOpenThread();
  const narrow = useNarrow();
  const [tight, setTight] = useState(false);
  const head = useCallback((element: HTMLElement | null) => {
    if (element === null) return undefined;
    // No width is a head that is not laid out, not a narrow one.
    const read = (): void => {
      setTight(element.offsetWidth > 0 && element.offsetWidth < FULL_VIEWS_FROM_PX);
    };
    read();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(read);
    observer.observe(element);
    return (): void => {
      observer.disconnect();
    };
  }, []);
  return { head, compact: panel !== null || openId !== null || (tight && !narrow) };
};
