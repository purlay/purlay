/**
 * An item's context menu (D-417): its own menu (`item-menu.tsx`), opened from the item rather than from its ⋯ button — at the
 * pointer on a right click, under the row or card on Shift+F10 or the ContextMenu key. One menu for a whole view, opened for the
 * item asked: a List of 5 000 rows mounts one, not one a row, and a row drawn anew by the window loses nothing.
 *
 * - **The browser's own menu stays where it is the person's**: on a field (a title being renamed, an add line), on a link, and on
 *   a touch screen, where a long press keeps what it does today (on a phone the List chooses the row, D-415; My work and the panel
 *   have their ⋯). A right click inside a menu or a picker the view opened, drawn elsewhere in the page though React hands it to
 *   the view, is not the view's.
 * - **It opens from a box of no appearance** drawn on the page's body, so a transformed ancestor (a windowed row, a moving
 *   column) cannot move it; the menu keeps the window's edge as every menu does.
 * - **The focus goes back to the item** once it has closed (there is no button to give it to), unless what was chosen put it
 *   elsewhere: the panel, a picker.
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { boxInView, boxOf, type MenuAnchor } from '../../../ui/menu';
import { VisuallyHidden } from '../../../ui/visually-hidden';

/** Where a right click is the browser's: a field's own menu (paste, spelling), a link's (open in a new tab). */
const OWN_MENU = 'input, textarea, select, a[href], [contenteditable="true"]';

/** What a view's context menu is open for: its subject, where it opens, and whether it is open now. */
export interface ContextTarget<S> {
  readonly subject: S;
  readonly box: MenuAnchor;
  /** Shut but still drawn while what it opened (a picker beside it) is open. */
  readonly open: boolean;
  /** Which opening it is: a menu opened anew is drawn anew (its key), never carrying the last one's picker. */
  readonly n: number;
}

export interface ItemContextMenu<S> {
  readonly target: ContextTarget<S> | null;
  /** The pointer went down on the item: a touch's long press is not a context menu here. */
  readonly pointerDown: (event: React.PointerEvent<HTMLElement>) => void;
  /**
   * A right click on what holds `subject`: the menu opens at the pointer (or where `placeOf` says), or not at all where the browser's is wanted. A keyboard's
   * right click opens it under `item` (the element the handler is on, unless one listener serves many items).
   */
  readonly contextMenu: (
    event: React.MouseEvent<HTMLElement>,
    subject: S,
    item?: Element,
  ) => boolean;
  /** Shift+F10 or the menu key on a focused item: it is brought into view and the menu opens under it. */
  readonly openUnder: (element: Element, subject: S) => void;
  /** A press on what opens it: the menu opens under it, and nothing moves from under the pointer. */
  readonly openBelow: (element: Element, subject: S) => void;
  /** The menu of opening `n` closed: a later opening (a right click on another item) is left open. */
  readonly close: (n: number) => void;
  /** The item it was for has left the view (`kept-place.ts`): nothing is held for it, so the item back opens no menu by itself. */
  readonly dismiss: () => void;
  /**
   * Runs `focus` once the menu of opening `n` has gone, unless another has opened since: the focus is the new menu's then, and
   * taking it back to the old item would close the new one.
   */
  readonly closed: (n: number, focus: () => void) => void;
}

/** Whether what a menu was opened from is no longer where it was then: moved by a scroll, or gone from the page with its row. */
const hasLeft = (opener: Element, was: MenuAnchor): boolean => {
  if (!opener.isConnected) return true;
  const now = boxOf(opener);
  return Math.abs(now.x - was.x) >= 1 || Math.abs(now.y - was.y) >= 1;
};

/**
 * `placeOf`: the box every opening counts from, for an opener its menu must not cover (a column's head); a right click's menu
 * is then not at the pointer.
 */
export const useItemContextMenu = <S,>(
  placeOf?: (opener: Element) => MenuAnchor,
): ItemContextMenu<S> => {
  const [target, setTarget] = useState<ContextTarget<S> | null>(null);
  const touched = useRef(false);
  // The latest opening, read by a menu that finishes closing after the next has opened.
  const latest = useRef(0);
  // The opening a scroll closed: the focus is not taken back to its item, which would scroll the page back to it.
  const scrolledShut = useRef(0);
  // The element the latest was opened from, and where it was then.
  const openedFrom = useRef<{ readonly opener: Element; readonly was: MenuAnchor } | null>(null);
  const show = (subject: S, box: MenuAnchor, opener: Element): void => {
    openedFrom.current = { opener, was: boxOf(opener) };
    latest.current += 1;
    const n = latest.current;
    setTarget({ subject, box, open: true, n });
  };
  const underInView = (opener: Element, subject: S): void => {
    const box = boxInView(opener);
    show(subject, placeOf?.(opener) ?? box, opener);
  };
  // The page scrolled under an open menu would leave it beside nothing: it closes, as a desk's menus do. Its own list scrolling
  // is not the page's. Nor is a scroll that leaves the item where it was the menu's: another part of the page, or one made before
  // the menu opened, which a browser tells only at its next frame (#1852).
  const openNow = target?.open === true ? target.n : null;
  useEffect(() => {
    if (openNow === null) return undefined;
    const scrolled = (event: Event): void => {
      if (event.target instanceof Element && event.target.closest('[role="menu"]') !== null) return;
      const from = openedFrom.current;
      if (from !== null && !hasLeft(from.opener, from.was)) return;
      scrolledShut.current = openNow;
      setTarget((was) => (was?.n !== openNow ? was : { ...was, open: false }));
    };
    window.addEventListener('scroll', scrolled, { capture: true, passive: true });
    return (): void => {
      window.removeEventListener('scroll', scrolled, { capture: true });
    };
  }, [openNow]);
  return {
    target,
    pointerDown: (event): void => {
      touched.current = event.pointerType === 'touch';
    },
    contextMenu: (event, subject, item): boolean => {
      if (touched.current) return false;
      // React hands a portalled menu's right click to the view that opened it, though it is not inside it on the page.
      if (!(event.target instanceof Element) || !event.currentTarget.contains(event.target))
        return false;
      if (event.target.closest(OWN_MENU) !== null) return false;
      event.preventDefault();
      // A keyboard's `contextmenu` has no point of its own (0, 0): under the item.
      const opener = item ?? event.currentTarget;
      if (event.clientX === 0 && event.clientY === 0) underInView(opener, subject);
      else
        show(
          subject,
          placeOf?.(opener) ?? { x: event.clientX, y: event.clientY, width: 0, height: 0 },
          opener,
        );
      return true;
    },
    openUnder: (element, subject): void => {
      underInView(element, subject);
    },
    openBelow: (element, subject): void => {
      show(subject, (placeOf ?? boxOf)(element), element);
    },
    close: (n): void => {
      setTarget((was) => (was?.n !== n ? was : { ...was, open: false }));
    },
    dismiss: (): void => {
      setTarget(null);
    },
    closed: (n, focus): void => {
      if (latest.current === n && scrolledShut.current !== n) focus();
    },
  };
};

/**
 * The box a context menu opens from, at `box` on the page's body: what a menu's trigger is for a menu with no button. Its
 * child is the menu's trigger (`ContextTrigger`), which fills it.
 */
export const ContextAnchor = ({
  box,
  children,
}: {
  readonly box: MenuAnchor;
  readonly children: React.ReactNode;
}): React.ReactPortal =>
  createPortal(
    <div
      data-context-anchor=""
      // A grid, so what it holds fills it, a picker's wrapper around the trigger too: the menu opens from the box's edge.
      className="pointer-events-none fixed grid"
      style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
    >
      {children}
    </div>,
    document.body,
  );

/**
 * The trigger of a menu opened from a `ContextAnchor`, an element (Radix gives it the menu's ARIA and ref): nothing to see or
 * press. The menu is labelled by its trigger, so the trigger holds the menu's name, said by a screen reader and seen by nobody.
 */
export const contextTrigger = (label: string): React.JSX.Element => (
  <span aria-hidden="true" className="block size-full">
    <VisuallyHidden>{label}</VisuallyHidden>
  </span>
);
