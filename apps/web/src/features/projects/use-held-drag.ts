/**
 * What the pointer carries on the Board, in the List and in My work, held apart from what is drawn of it (#1952): the
 * browser may hand over the last move and the release before React has drawn the move, and a thing let go then lands where
 * the pointer is, not where it was last drawn. The window's handlers read `held`, the screen draws `drawn`.
 */
import { useCallback, useRef, useState } from 'react';

export const useHeldDrag = <T extends object>(): {
  readonly drawn: T | null;
  /** The carried thing as the pointer last left it, null while nothing is carried. */
  readonly held: { readonly current: T | null };
  readonly hold: (next: T | null) => void;
} => {
  const [drawn, setDrawn] = useState<T | null>(null);
  const held = useRef<T | null>(null);
  const hold = useCallback((next: T | null): void => {
    held.current = next;
    setDrawn(next);
  }, []);
  return { drawn, held, hold };
};
