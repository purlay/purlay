import { useEffect } from 'react';

/** The item a window is of, as it is now. Gone from the screen's items the window is closed, so it does not open by itself as the item comes back. */
export const useOpenItem = <T extends { readonly id: string }>(
  items: readonly T[],
  itemId: string,
  close: () => void,
): T | undefined => {
  const item = items.find((each) => each.id === itemId);
  const gone = item === undefined;
  useEffect(() => {
    if (gone) close();
  }, [gone, close]);
  return item;
};
