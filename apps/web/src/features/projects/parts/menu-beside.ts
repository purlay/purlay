/**
 * Where a menu too long for the room above and below what it opens from goes (D-529): beside it, moved up or down as far as it
 * must be to be seen whole, as a Mac's and Windows' own menus do. Radix keeps a menu above or below its button and cuts it to
 * that side's room, so one opened at the middle of a window scrolled with half of the window free.
 */
import { lengthPx } from '@purlay/tokens';
import { useLayoutEffect, useState, type RefObject } from 'react';

/** How far a menu opens from its button, and how far it stays from the window's edge. */
export const MENU_GAP_PX = lengthPx['space-1'];
export const MENU_EDGE_PX = lengthPx['space-2'];

/** How far a menu opens from its button's edges. */
export interface MenuOffsets {
  readonly side: number;
  readonly align: number;
}

/** How far a menu keeps from the window's sides to stay between those of `element`; the window's own edge alone without one. */
export const edgesWithin = (
  element: Element | null,
): number | Readonly<Record<'top' | 'right' | 'bottom' | 'left', number>> => {
  if (element === null) return MENU_EDGE_PX;
  const { left, right } = element.getBoundingClientRect();
  return {
    top: MENU_EDGE_PX,
    bottom: MENU_EDGE_PX,
    left: Math.max(MENU_EDGE_PX, left),
    right: Math.max(MENU_EDGE_PX, window.innerWidth - right),
  };
};

/** What a menu opens from, in the window's coordinates. */
interface Opener {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

interface Size {
  readonly width: number;
  readonly height: number;
}

export interface MenuBeside {
  readonly side: 'left' | 'right';
  readonly sideOffset: number;
}

/**
 * The side of `opener` a menu goes to, or null where it stays above or below: it fits there, or there is no room beside. An
 * opener at least as wide as the menu with no room after it (a List's whole row, asked by the keyboard) has the menu over its
 * start, not away over what stands before it. A button is narrower, so it never has the menu over itself, where the press that
 * opened it would end on an entry and choose it.
 */
export const menuBeside = (
  opener: Opener,
  menu: Size,
  view: Size,
  align: 'start' | 'center' | 'end',
): MenuBeside | null => {
  const taken = MENU_GAP_PX + MENU_EDGE_PX;
  if (menu.height <= Math.max(opener.top, view.height - opener.bottom) - taken) return null;
  const fits = {
    left: opener.left - taken >= menu.width,
    right: view.width - opener.right - taken >= menu.width,
  };
  const [first, other] =
    align === 'end' ? (['left', 'right'] as const) : (['right', 'left'] as const);
  if (fits[first]) return { side: first, sideOffset: MENU_GAP_PX };
  const width = opener.right - opener.left;
  if (width >= menu.width) return { side: 'right', sideOffset: -width };
  return fits[other] ? { side: other, sideOffset: MENU_GAP_PX } : null;
};

/** `menuBeside` for the card as it is first drawn, before it is seen: a menu that fits is drawn once, as every other is. */
export const useMenuBeside = (
  card: RefObject<HTMLElement | null>,
  align: 'start' | 'center' | 'end',
  asked: boolean,
): MenuBeside | null => {
  const [beside, setBeside] = useState<MenuBeside | null>(null);
  useLayoutEffect(() => {
    const menu = card.current;
    if (!asked || menu === null) return;
    // Radix names a menu by the button it opens from.
    const opener = document.getElementById(menu.getAttribute('aria-labelledby') ?? '');
    if (opener === null) return;
    // Its laid-out size: its arrival scales what a rectangle would say.
    const size = { width: menu.offsetWidth, height: menu.offsetHeight };
    const view = {
      width: document.documentElement.clientWidth,
      height: document.documentElement.clientHeight,
    };
    setBeside(menuBeside(opener.getBoundingClientRect(), size, view, align));
  }, [card, align, asked]);
  return beside;
};
