import { useEffect } from 'react';

/** Opens a field asked for from elsewhere (its key, ⌘K), once for each ask; one the viewer may not change stays shut. */
export const useAsked = (asked: number | undefined, canEdit: boolean, open: () => void): void => {
  useEffect(() => {
    if (asked !== undefined && canEdit) open();
  }, [asked]);
};
