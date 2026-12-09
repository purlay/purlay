/**
 * The chart marks' tip (spec v1.5 §3, design `#tip`): a mark with `data-tip` says what it shows in a dark slip, 60 ms after
 * the pointer reaches it (`data-tip-fast`; 400 ms otherwise) and at once on the keyboard's focus, never on a click's. One tip
 * for the whole dashboard, drawn on the page's top layer so no scrolling box clips it. The mark's own `aria-label` stays its
 * name; the tip is for the eye.
 */
import { lengthPx } from '@purlay/tokens';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const FAST_MS = 60;
const SLOW_MS = 400;
/** The tip's distance from its mark, and from the window's edges. */
const GAP = lengthPx['space-1-5'];
const EDGE = lengthPx['space-2'];

interface Shown {
  readonly text: string;
  readonly mark: DOMRect;
}

const keyboardFocus = (element: Element): boolean => {
  try {
    return element.matches(':focus-visible');
  } catch {
    return false;
  }
};

export const ChartTips = ({
  root,
}: {
  readonly root: React.RefObject<HTMLElement | null>;
}): React.JSX.Element | null => {
  const [shown, setShown] = useState<Shown | null>(null);
  const tip = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    const node = root.current;
    if (node === null) return;
    let timer = 0;
    const markOf = (target: EventTarget | null): HTMLElement | null =>
      target instanceof Element ? target.closest<HTMLElement>('[data-tip]') : null;
    const show = (mark: HTMLElement): void => {
      const text = mark.dataset['tip'];
      if (text === undefined || text === '') return;
      setShown({ text, mark: mark.getBoundingClientRect() });
    };
    const hide = (): void => {
      window.clearTimeout(timer);
      setShown(null);
    };
    const onOver = (event: PointerEvent): void => {
      const mark = markOf(event.target);
      window.clearTimeout(timer);
      if (mark === null) {
        setShown(null);
        return;
      }
      timer = window.setTimeout(
        () => {
          show(mark);
        },
        mark.hasAttribute('data-tip-fast') ? FAST_MS : SLOW_MS,
      );
    };
    const onFocus = (event: FocusEvent): void => {
      const mark = markOf(event.target);
      window.clearTimeout(timer);
      if (mark !== null && keyboardFocus(mark)) show(mark);
      else setShown(null);
    };
    node.addEventListener('pointerover', onOver);
    node.addEventListener('pointerleave', hide);
    node.addEventListener('pointerdown', hide);
    node.addEventListener('focusin', onFocus);
    node.addEventListener('focusout', hide);
    // A scroll moves the mark from under its tip: the tip goes rather than point at nothing.
    window.addEventListener('scroll', hide, true);
    return (): void => {
      window.clearTimeout(timer);
      node.removeEventListener('pointerover', onOver);
      node.removeEventListener('pointerleave', hide);
      node.removeEventListener('pointerdown', hide);
      node.removeEventListener('focusin', onFocus);
      node.removeEventListener('focusout', hide);
      window.removeEventListener('scroll', hide, true);
    };
  }, [root]);

  // Below its mark and centred on it, kept inside the window; above it where the window ends.
  useLayoutEffect(() => {
    const box = tip.current;
    if (shown === null || box === null) {
      setPlace(null);
      return;
    }
    const { width, height } = box.getBoundingClientRect();
    const { mark } = shown;
    const below = mark.bottom + GAP;
    const top = below + height > window.innerHeight - EDGE ? mark.top - height - GAP : below;
    const left = Math.min(
      window.innerWidth - width - EDGE,
      Math.max(EDGE, mark.left + mark.width / 2 - width / 2),
    );
    setPlace({ left, top });
  }, [shown]);

  if (shown === null) return null;
  return createPortal(
    <div
      ref={tip}
      role="tooltip"
      data-on={place === null ? undefined : ''}
      style={place ?? { left: 0, top: 0 }}
      // Unseen until it is placed beside its mark, so it never shows for a frame at the corner.
      className="work-type pointer-events-none invisible fixed z-popover max-w-tip rounded-chip bg-toast-bg px-2 py-1-5 text-fine text-toast-ink data-on:visible"
    >
      {shown.text}
    </div>,
    document.body,
  );
};
