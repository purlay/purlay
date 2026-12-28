/** How tall a box is as the page flows it, in whole pixels up: a fraction left over would scroll a fitted list by a pixel. */
import { useLayoutEffect, useState } from 'react';

/** The box's height, read again as it changes, while `measured`; the last one read, else none yet (0), while not. */
export const useFlowedHeight = (
  box: React.RefObject<HTMLElement | null>,
  measured: boolean,
): number => {
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const element = box.current;
    if (!measured || element === null) return;
    const read = (): void => {
      setHeight(Math.ceil(element.getBoundingClientRect().height));
    };
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(read);
    observer.observe(element);
    return (): void => {
      observer.disconnect();
    };
  }, [box, measured]);
  return height;
};
