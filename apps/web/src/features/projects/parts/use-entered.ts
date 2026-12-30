import { useLayoutEffect, useState } from 'react';

/** Its entrance, drawn by the style sheet; none where motion is reduced, or where it came with the address. */
const entranceOf = (element: Element): readonly Animation[] =>
  // Absent in the tests' page, which plays no animation.
  typeof element.getAnimations === 'function' ? element.getAnimations() : [];

/**
 * What a panel that slides in is asked to open on, held back (`null`) until it stands in its place: what opens over it is placed
 * by where its field is drawn, so opened while the panel still slides it stood off the window, and jumped there long after. At
 * once where nothing moves.
 */
export const useOnceEntered = <Ask>(
  panel: React.RefObject<Element | null>,
  ask: Ask | null,
): Ask | null => {
  const [entered, setEntered] = useState(false);
  useLayoutEffect(() => {
    const entrance = panel.current === null ? [] : entranceOf(panel.current);
    if (entrance.length === 0) {
      setEntered(true);
      return;
    }
    let gone = false;
    // One cut short (`cancel`) is over too.
    void Promise.allSettled(entrance.map((each) => each.finished)).then(() => {
      if (!gone) setEntered(true);
    });
    return (): void => {
      gone = true;
    };
  }, []);
  return entered ? ask : null;
};
