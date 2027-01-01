import { useEffect, useRef } from 'react';

/**
 * Reads a query again when the window itself takes the focus back (G0c CO-P9). The query's own `refetchOnWindowFocus` hears
 * only a tab shown again (`visibilitychange`); a person who comes back from another window in front of the browser, the tab
 * never hidden, was shown the list as it was. A read already on its way is not asked twice.
 */
export const useRefetchOnWindowFocus = (
  refetch: (options: { readonly cancelRefetch: boolean }) => unknown,
  enabled = true,
): void => {
  const latest = useRef(refetch);
  latest.current = refetch;
  useEffect(() => {
    if (!enabled) return;
    const again = (): void => {
      void latest.current({ cancelRefetch: false });
    };
    window.addEventListener('focus', again);
    return (): void => {
      window.removeEventListener('focus', again);
    };
  }, [enabled]);
};
