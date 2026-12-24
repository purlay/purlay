import { useLayoutEffect, useState } from 'react';

/**
 * Whether an element is narrower than `limit`, for what a stylesheet cannot say of it: no width is one not laid out, not a
 * narrow one. A yes or no, so a width dragged on one side of the limit draws nothing again. Read as the element comes and as
 * the limit changes, before the paint: a new limit comes with a new width (a panel closed beside a head), which the observer
 * tells only afterwards. Where the width cannot be watched, those are the only reads.
 */
export const useNarrowerThan = (
  limit: number,
): {
  /** On the element. */
  readonly ref: (element: HTMLElement | null) => void;
  readonly narrower: boolean;
} => {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const [narrower, setNarrower] = useState(false);
  useLayoutEffect(() => {
    if (element === null) return undefined;
    const read = (): void => {
      const width = element.offsetWidth;
      setNarrower(width > 0 && width < limit);
    };
    read();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(read);
    observer.observe(element);
    return (): void => {
      observer.disconnect();
    };
  }, [element, limit]);
  return { ref: setElement, narrower };
};
