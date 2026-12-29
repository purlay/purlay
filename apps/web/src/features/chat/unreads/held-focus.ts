/**
 * The focus of a button that takes away what holds it, or is busy while it finds out: Retry (#2560) and Mark read (#2715).
 */
import { useCallback, useLayoutEffect, useRef } from 'react';
import { isNowhere } from '../../../ui/focus-home';

const FOCUSABLE = 'a[href], button:not(:disabled)';

/** What held the button that had the focus, and where that stood: read while it was all still drawn. */
interface Held {
  readonly holder: Element;
  readonly list: Element;
  readonly main: Element | null;
}

/** To what stands where `holder` stood, else to what is last in the list, else to the page's name. */
const handOn = ({ holder, list, main }: Held, place: number): void => {
  if (holder.isConnected || !isNowhere()) return;
  const successor = list.isConnected
    ? (list.children[place] ?? list.lastElementChild)?.querySelector<HTMLElement>(FOCUSABLE)
    : main?.querySelector<HTMLElement>('h1');
  successor?.focus({ preventScroll: true });
  // The one before, taking over from the last, may stand above what is in view.
  if (list.isConnected && place >= list.children.length)
    successor?.scrollIntoView({ block: 'nearest' });
};

/**
 * Keeps the focus its button was pressed with. A busy button cannot hold it, and one may be drawn anew once the answer is
 * in: it is given back then. Where the answer took away what holds it (a row, a card: the nearest one by `holds`), it goes
 * on to what stands in that place. Focus the person moved meanwhile is not taken back.
 *
 * Called by whoever is drawn for as long as that holder is. The returned props are the button's.
 */
export const useHeldFocus = (
  holds: string,
  busy: boolean,
): {
  readonly ref: (button: HTMLButtonElement | null) => void;
  readonly onFocus: (event: React.FocusEvent<HTMLButtonElement>) => void;
  readonly onBlur: (event: React.FocusEvent<HTMLButtonElement>) => void;
} => {
  const drawn = useRef<HTMLButtonElement | null>(null);
  const held = useRef<Held | null>(null);
  const giveBack = useCallback((): void => {
    const button = drawn.current;
    if (held.current !== null && button !== null && !button.disabled && isNowhere())
      button.focus({ preventScroll: true });
  }, []);
  useLayoutEffect(() => {
    if (!busy) giveBack();
  }, [busy, giveBack]);
  useLayoutEffect(
    () => (): void => {
      const last = held.current;
      if (last === null) return;
      const place = [...last.list.children].indexOf(last.holder);
      // Once what replaces it is drawn.
      queueMicrotask(() => {
        handOn(last, place);
      });
    },
    [],
  );
  return {
    ref: useCallback(
      (button: HTMLButtonElement | null): void => {
        drawn.current = button;
        giveBack();
      },
      [giveBack],
    ),
    onFocus: ({ currentTarget }): void => {
      const holder = currentTarget.closest(holds);
      const list = holder?.parentElement;
      held.current =
        holder == null || list == null ? null : { holder, list, main: holder.closest('main') };
    },
    onBlur: ({ currentTarget }): void => {
      // Turned busy it loses the focus by itself; that is not the person leaving it.
      if (!currentTarget.disabled) held.current = null;
    },
  };
};
