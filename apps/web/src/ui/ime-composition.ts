/**
 * Whether a key belongs to an IME composition (a Japanese or Chinese candidate being chosen), for every box
 * people write in — the composer, the editor of a sent message, a picker's field — so there is one answer (D-188).
 *
 * The flag is kept by native listeners, not React props: React only wires composition events where the
 * engine advertises `CompositionEvent`, and the answer must not depend on that.
 */
import { useCallback, useEffect, useRef } from 'react';

/** Keeps the flag by the element's composition events, until what it returns is called. */
const keepFlag = (element: HTMLElement, composing: React.RefObject<boolean>): (() => void) => {
  const start = (): void => {
    composing.current = true;
  };
  const end = (): void => {
    // Safari fires the keydown that ends a composition *after* compositionend, so the
    // flag is cleared a turn later, once that key has been seen and ignored.
    window.setTimeout(() => {
      composing.current = false;
    }, 0);
  };
  element.addEventListener('compositionstart', start);
  element.addEventListener('compositionend', end);
  return (): void => {
    element.removeEventListener('compositionstart', start);
    element.removeEventListener('compositionend', end);
    // A field taken away in the middle of a composition never says it ended.
    composing.current = false;
  };
};

/** The flag the composition events keep, for `duringComposition`. */
export const useComposition = (
  field: React.RefObject<HTMLElement | null>,
): React.RefObject<boolean> => {
  const composing = useRef(false);
  useEffect(
    () => (field.current === null ? undefined : keepFlag(field.current, composing)),
    [field],
  );
  return composing;
};

/** The same flag for a field that comes and goes while its component stays, as one in a popover: `watch` is the field's ref. */
export const useCompositionOfMounted = (): {
  readonly composing: React.RefObject<boolean>;
  readonly watch: (field: HTMLElement | null) => (() => void) | undefined;
} => {
  const composing = useRef(false);
  const watch = useCallback(
    (field: HTMLElement | null) => (field === null ? undefined : keepFlag(field, composing)),
    [],
  );
  return { composing, watch };
};

/**
 * A key that ends or belongs to a composition is not the person pressing it: the event says so itself,
 * an engine that reports `Process` says so with the key, and one that fires `compositionend` first
 * (Safari) is covered by the flag.
 */
export const duringComposition = (
  event: Pick<React.KeyboardEvent, 'nativeEvent' | 'key'>,
  composing: React.RefObject<boolean>,
): boolean => event.nativeEvent.isComposing || event.key === 'Process' || composing.current;
