/** Whether what is drawn is still on screen: asked by an answer that comes later, which would else close what is open by then. */
import { useCallback, useEffect, useRef } from 'react';

export const useStillHere = (): (() => boolean) => {
  const here = useRef(true);
  // Set on every mount, not only the first: StrictMode mounts, unmounts and mounts again.
  useEffect(() => {
    here.current = true;
    return (): void => {
      here.current = false;
    };
  }, []);
  return useCallback(() => here.current, []);
};
