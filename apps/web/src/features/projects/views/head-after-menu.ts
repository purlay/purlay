/** What a column's menu leaves the focus on once it has gone, and what begins there (D-440). */
import { useRef } from 'react';
import type { ItemContextMenu } from '../parts/item-context-menu';
import { ITEM_COLUMN } from './list-columns';

/** Where the focus goes once the menu has gone, and what begins there. */
interface AfterMenu {
  readonly key: string;
  readonly then?: (head: HTMLElement) => void;
}

interface HeadAfterMenu {
  readonly afterMenu: React.RefObject<AfterMenu | null>;
  readonly closeOnHead: (
    event: Event,
    opened: { readonly n: number; readonly subject: string },
    headOf: (key: string) => HTMLElement | null,
  ) => void;
}

export const useHeadAfterMenu = (menu: Pick<ItemContextMenu<string>, 'closed'>): HeadAfterMenu => {
  // What a choice asks for; none goes back to the head the menu was opened for.
  const afterMenu = useRef<AfterMenu | null>(null);
  const closeOnHead = (
    event: Event,
    opened: { readonly n: number; readonly subject: string },
    headOf: (key: string) => HTMLElement | null,
  ): void => {
    const after: AfterMenu = afterMenu.current ?? { key: opened.subject };
    afterMenu.current = null;
    // The person has gone elsewhere (`useClosing`): no head takes them back.
    if (event.defaultPrevented) return;
    event.preventDefault();
    menu.closed(opened.n, () => {
      const head = headOf(after.key) ?? headOf(ITEM_COLUMN);
      head?.focus();
      if (head !== null) after.then?.(head);
    });
  };
  return { afterMenu, closeOnHead };
};
