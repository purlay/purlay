import { useCallback, useRef } from 'react';
import { useWorkToast } from '../parts/work-toast';

/**
 * The Projects toast's `show`, one function for the life of the component: the store's own is made on every draw, and a
 * write's callbacks that held it would make every row draw again on each change.
 */
export const useStableToast = (): ReturnType<typeof useWorkToast>['show'] => {
  const { show } = useWorkToast();
  const latest = useRef(show);
  latest.current = show;
  return useCallback((input) => latest.current(input), []);
};
