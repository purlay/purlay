import { useState } from 'react';

/**
 * Whether a menu is open, closing it as its button leaves the page (`gone`): an open menu would have nothing to stand by.
 * Only as it leaves: one that never stood on this window is opened by nothing but a test.
 */
export const useOpenUntilGone = (
  gone: boolean,
): {
  readonly open: boolean;
  readonly setOpen: (open: boolean) => void;
  /** It last closed because its button left, so the focus is not the button's to take back. */
  readonly closedAsGone: boolean;
} => {
  const [open, setOpen] = useState(false);
  const [wasGone, setWasGone] = useState(gone);
  const [closedAsGone, setClosedAsGone] = useState(false);
  if (gone !== wasGone) {
    setWasGone(gone);
    if (gone && open) {
      setOpen(false);
      setClosedAsGone(true);
    }
  }
  return {
    open,
    setOpen: (next): void => {
      setOpen(next);
      if (next) setClosedAsGone(false);
    },
    closedAsGone,
  };
};
