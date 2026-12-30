/**
 * A message's menu opened on the row itself, by the keyboard's own keys (Shift+F10, ContextMenu): under the row, which is brought
 * into view first. Only from the row and its bar: a link in the message keeps the browser's menu.
 */
import { useState } from 'react';
import { boxInView, isMenuKey, type MenuAnchor } from '../../../ui/menu';
import { ROW } from './active-row';

/** Where it opens, null while it closes, and the row focus goes back to. */
export interface RowMenuAt {
  readonly anchor: MenuAnchor | null;
  readonly row: HTMLElement;
}

interface RowMenu {
  readonly menuAt: RowMenuAt | null;
  readonly onMenuAt: (at: RowMenuAt | null) => void;
  readonly onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => void;
}

const BAR = '[data-hover-controls]';

export const useRowMenu = (hasMenu: boolean): RowMenu => {
  const [menuAt, setMenuAt] = useState<RowMenuAt | null>(null);
  return {
    menuAt,
    onMenuAt: setMenuAt,
    onKeyDown: (event): void => {
      if (!hasMenu || !isMenuKey(event) || !(event.target instanceof Element)) return;
      const row = event.currentTarget;
      if (event.target !== row && event.target.closest(BAR)?.closest(ROW) !== row) return;
      event.preventDefault();
      setMenuAt({ anchor: boxInView(row), row });
    },
  };
};
