/**
 * The full title of a row that cuts it off with an ellipsis, said in one tip for a whole list. A list of hundreds of rows
 * (the No dates tray's) cannot afford a tooltip each: Radix's root, state and trigger per row made the Calendar's month change
 * twice as slow at 4× CPU. Here a row only hands over its events; the one tip is drawn when a clipped row is hovered or
 * focused by the keyboard, and not at all for a title that fits. The row's name is already its whole title, so a screen
 * reader hears nothing new.
 */
import { lengthPx } from '@purlay/tokens';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from './cn';
import { OPEN_DELAY_MS, slipClasses } from './tooltip';

/** Whether the row, or something inside it, shows words cut off by an ellipsis. */
const clipsWords = (row: HTMLElement): boolean =>
  [row, ...Array.from(row.querySelectorAll<HTMLElement>('*'))].some(
    (element) =>
      element.scrollWidth > element.clientWidth &&
      getComputedStyle(element).textOverflow === 'ellipsis',
  );

interface Tip {
  readonly text: string;
  readonly left: number;
  readonly top: number;
}

export interface ClippedTitleRow {
  readonly onPointerEnter: (event: React.PointerEvent<HTMLElement>) => void;
  readonly onPointerLeave: () => void;
  readonly onFocus: (event: React.FocusEvent<HTMLElement>) => void;
  readonly onBlur: () => void;
}

export const useClippedTitleTip = (): {
  /** The events a row hands over, for its `title`. */
  readonly rowEvents: (title: string) => ClippedTitleRow;
  /** The one tip, to be drawn once beside the list. */
  readonly tip: React.ReactNode;
} => {
  const [open, setOpen] = useState<Tip | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const close = useCallback((): void => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    setOpen(null);
  }, []);
  const arm = useCallback((row: HTMLElement, text: string, delay: number): void => {
    if (timer.current !== null) clearTimeout(timer.current);
    const show = (): void => {
      timer.current = null;
      if (!row.isConnected || !clipsWords(row)) return;
      const box = row.getBoundingClientRect();
      const room = lengthPx['space-2'];
      setOpen({ text, left: Math.max(room, box.left), top: box.bottom + room });
    };
    if (delay === 0) show();
    else timer.current = setTimeout(show, delay);
  }, []);
  useEffect(() => close, [close]);
  // A key, a press or a scroll takes the tip away, as Radix's would.
  useEffect(() => {
    if (open === null) return;
    const away = (event: Event): void => {
      if (event instanceof KeyboardEvent && event.key !== 'Escape') return;
      close();
    };
    document.addEventListener('keydown', away);
    document.addEventListener('pointerdown', away);
    document.addEventListener('scroll', away, true);
    return (): void => {
      document.removeEventListener('keydown', away);
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('scroll', away, true);
    };
  }, [open, close]);
  const rowEvents = useCallback(
    (title: string): ClippedTitleRow => ({
      onPointerEnter: (event: React.PointerEvent<HTMLElement>): void => {
        if (event.pointerType !== 'touch') arm(event.currentTarget, title, OPEN_DELAY_MS);
      },
      onPointerLeave: close,
      // Only the keyboard's focus: a press focuses the row too, and the pointer's own path says it.
      onFocus: (event: React.FocusEvent<HTMLElement>): void => {
        if (event.currentTarget.matches(':focus-visible')) arm(event.currentTarget, title, 0);
      },
      onBlur: close,
    }),
    [arm, close],
  );
  const tip =
    open === null
      ? null
      : createPortal(
          <div
            role="tooltip"
            style={{ left: open.left, top: open.top }}
            className={cn(slipClasses, 'pointer-events-none fixed')}
          >
            {open.text}
          </div>,
          document.body,
        );
  return { rowEvents, tip };
};
