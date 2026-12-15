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
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { MenuAnchor } from '../../../ui/menu';
import { VisuallyHidden } from '../../../ui/visually-hidden';

/** The key that opens a context menu from the keyboard: the menu key, or Shift+F10. */
export const isMenuKey = (event: Pick<KeyboardEvent, 'key' | 'shiftKey'>): boolean =>
  event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey);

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
  /** A right click on what holds `subject`: the menu opens at the pointer, or not at all where the browser's is wanted. */
  readonly contextMenu: (event: React.MouseEvent<HTMLElement>, subject: S) => boolean;
  /** Shift+F10 or the menu key on a focused item: the menu opens under it. */
  readonly openUnder: (element: Element, subject: S) => void;
  readonly close: () => void;
}

const boxOf = (element: Element): MenuAnchor => {
  const box = element.getBoundingClientRect();
  return { x: box.left, y: box.top, width: box.width, height: box.height };
};

export const useItemContextMenu = <S,>(): ItemContextMenu<S> => {
  const [target, setTarget] = useState<ContextTarget<S> | null>(null);
  const touched = useRef(false);
  const show = (subject: S, box: MenuAnchor): void => {
    setTarget((was) => ({ subject, box, open: true, n: (was?.n ?? 0) + 1 }));
  };
  return {
    target,
    pointerDown: (event): void => {
      touched.current = event.pointerType === 'touch';
    },
    contextMenu: (event, subject): boolean => {
      if (touched.current) return false;
      // React hands a portalled menu's right click to the view that opened it, though it is not inside it on the page.
      if (!(event.target instanceof Element) || !event.currentTarget.contains(event.target))
        return false;
      if (event.target.closest(OWN_MENU) !== null) return false;
      event.preventDefault();
      // A keyboard's `contextmenu` has no point of its own (0, 0): under the item.
      const box =
        event.clientX === 0 && event.clientY === 0
          ? boxOf(event.currentTarget)
          : { x: event.clientX, y: event.clientY, width: 0, height: 0 };
      show(subject, box);
      return true;
    },
    openUnder: (element, subject): void => {
      show(subject, boxOf(element));
    },
    close: (): void => {
      setTarget((was) => (was === null ? null : { ...was, open: false }));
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
