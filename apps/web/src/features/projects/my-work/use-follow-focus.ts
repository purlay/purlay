import { useLayoutEffect, useMemo, useState } from 'react';
import type { WindowedRowsHandle } from '../../../ui/windowed-rows';
import type { ItemView } from '../views/view-handle';

/**
 * The focus of My work's rows: asked for by item, given once the rows are drawn with the change that moved it. `indexOf` says
 * where the item's row is drawn (`-1` where it is not).
 */
export const useFollowFocus = (
  handle: React.RefObject<WindowedRowsHandle | null>,
  indexOf: (itemId: string) => number,
): ItemView => {
  const [follow, setFollow] = useState<string | null>(null);
  useLayoutEffect(() => {
    if (follow === null) return;
    setFollow(null);
    const at = indexOf(follow);
    if (at !== -1) handle.current?.focusRow(at);
  }, [follow, indexOf, handle]);
  return useMemo(() => ({ focusItem: setFollow }), []);
};
