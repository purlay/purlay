/**
 * The full title of a row that cuts it off with an ellipsis, said in one tip for a whole list. A list of hundreds of rows
 * (the No dates tray's) cannot afford a tooltip each: Radix's root, state and trigger per row made the Calendar's month change
 * twice as slow at 4× CPU. Here a row only hands over its events; the one tip is drawn when a clipped row is hovered or
 * focused by the keyboard, and not at all for a title that fits. The row's name is already its whole title, so a screen
 * reader hears nothing new.
 */
import { lengthPx } from '@purlay/tokens';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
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

/** The row the tip belongs to, as the page's box saw it, and the words. */
interface Tip {
  readonly text: string;
  readonly row: { readonly left: number; readonly top: number; readonly bottom: number };
}

/** The room kept from the window's edge and from the row, the collision padding Radix's tips had. */
const ROOM = lengthPx['space-2'];

/** The tip, put under its row where it fits: kept inside the window's width, and above the row when there is no room below. */
const TipView = ({ tip }: { readonly tip: Tip }): React.JSX.Element => {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = box.current;
    if (element === null) return;
    const { offsetWidth: width, offsetHeight: height } = element;
    const left = Math.max(ROOM, Math.min(tip.row.left, window.innerWidth - width - ROOM));
    const below = tip.row.bottom + ROOM;
    const top = below + height > window.innerHeight - ROOM ? tip.row.top - ROOM - height : below;
    element.style.left = `${String(left)}px`;
    element.style.top = `${String(Math.max(ROOM, top))}px`;
  }, [tip]);
  // No `aria-describedby` on the row: its name already is the whole title, so it would be read twice.
  return (
    <div ref={box} role="tooltip" className={cn(slipClasses, 'pointer-events-none fixed')}>
      {tip.text}
    </div>
  );
};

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
      setOpen({ text, row: { left: box.left, top: box.top, bottom: box.bottom } });
    };
    if (delay === 0) show();
    else timer.current = setTimeout(show, delay);
  }, []);
  // The frame after the keyboard's focus, when the scroll that brought the row into view has been heard.
  const settled = useRef(0);
  const leave = useCallback((): void => {
    cancelAnimationFrame(settled.current);
    close();
  }, [close]);
  useEffect(() => leave, [leave]);
  // A key, a press or a scroll takes the tip away, as Radix's would.
  useEffect(() => {
    if (open === null) return;
    const away = (): void => {
      close();
    };
    // Escape closes the tip alone: caught before the layer under it (a day's list) hears it, so a second one closes that.
    const escape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      close();
    };
    document.addEventListener('keydown', escape, true);
    document.addEventListener('pointerdown', away);
    document.addEventListener('scroll', away, true);
    return (): void => {
      document.removeEventListener('keydown', escape, true);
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
      // Only the keyboard's focus: a press focuses the row too, and the pointer's own path says it. The focused control is
      // the row itself, or the one inside it.
      onFocus: (event: React.FocusEvent<HTMLElement>): void => {
        if (!event.target.matches(':focus-visible')) return;
        const row = event.currentTarget;
        arm(row, title, 0);
        // Said again after that frame: the scroll into view took the tip away, or left it where the row was.
        settled.current = requestAnimationFrame(() => {
          if (row.contains(document.activeElement)) arm(row, title, 0);
        });
      },
      onBlur: leave,
    }),
    [arm, close, leave],
  );
  const tip = open === null ? null : createPortal(<TipView tip={open} />, document.body);
  return { rowEvents, tip };
};
