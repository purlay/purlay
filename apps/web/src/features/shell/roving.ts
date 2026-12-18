/**
 * One Tab stop for the sidebar's list (left menu v1 §3), however long it is: a roving tabindex over its items, kept on the DOM so
 * a row added by a list that loads late takes part without a word from it. Tab enters on the item last focused, else the current
 * place, else the first; Tab again leaves the list. Inside, ↑ ↓ walk in reading order and stop at the ends, Home and End jump,
 * → unfolds a folded section and ← folds an open one. Enter and Space are the items' own (links and buttons). No type-ahead:
 * single letters are the product's keys.
 *
 * An item is an element with `data-rove`; the current place carries `data-rove-current`; a fold head is a button with
 * `data-fold` and `aria-expanded`. Items inside a `hidden` element are not walked.
 */
import { useCallback, useLayoutEffect, useRef } from 'react';
import { isWalkKey, walk } from '../../modules/navigation';

const ITEM = '[data-rove]';

/** The items of the list a keyboard can reach now, in reading order. */
const itemsOf = (list: HTMLElement): HTMLElement[] =>
  [...list.querySelectorAll<HTMLElement>(ITEM)].filter((item) => item.closest('[hidden]') === null);

/** The item a Tab into the list lands on: the one last focused, else the current place, else the first. */
const entryOf = (items: readonly HTMLElement[], last: string | null): HTMLElement | undefined =>
  items.find((item) => last !== null && item.dataset['rove'] === last) ??
  items.find((item) => item.dataset['roveCurrent'] !== undefined) ??
  items[0];

/** Gives the one Tab stop to `entry` and takes it from every other item. */
const giveStop = (items: readonly HTMLElement[], entry: HTMLElement | undefined): void => {
  for (const item of items) item.tabIndex = item === entry ? 0 : -1;
};

/** Whether the key folds or unfolds this fold head: → on a folded one, ← on an open one. */
const foldsBy = (item: HTMLElement, key: string): boolean => {
  if (item.dataset['fold'] === undefined) return false;
  const expanded = item.getAttribute('aria-expanded');
  return (
    (key === 'ArrowRight' && expanded === 'false') || (key === 'ArrowLeft' && expanded === 'true')
  );
};

export interface Roving<E extends HTMLElement> {
  readonly ref: React.RefObject<E | null>;
  readonly onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => void;
  readonly onFocus: (event: React.FocusEvent<HTMLElement>) => void;
}

/**
 * The list's roving tabindex. The stop is put right after every draw, so a row that arrives, leaves or becomes current never
 * leaves the list with no stop or with two.
 */
export const useRoving = <E extends HTMLElement = HTMLDivElement>(): Roving<E> => {
  const ref = useRef<E | null>(null);
  const last = useRef<string | null>(null);

  useLayoutEffect(() => {
    const list = ref.current;
    if (list === null) return;
    const items = itemsOf(list);
    // While focus is inside, the focused item keeps the stop; otherwise the entry rule picks it.
    const focused = items.find((item) => item === document.activeElement);
    giveStop(items, focused ?? entryOf(items, last.current));
  });

  const onFocus = useCallback((event: React.FocusEvent<HTMLElement>): void => {
    const list = ref.current;
    if (list === null || !(event.target instanceof HTMLElement)) return;
    const item = event.target.closest<HTMLElement>(ITEM);
    if (item === null || !list.contains(item)) return;
    last.current = item.dataset['rove'] ?? null;
    giveStop(itemsOf(list), item);
  }, []);

  const onKeyDown = useCallback((event: React.KeyboardEvent<HTMLElement>): void => {
    const list = ref.current;
    if (list === null || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
    if (!(event.target instanceof HTMLElement)) return;
    const item = event.target.closest<HTMLElement>(ITEM);
    if (item === null || !list.contains(item)) return;
    if (isWalkKey(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      const items = itemsOf(list);
      items[walk(event.key, items.indexOf(item), items.length)]?.focus();
      return;
    }
    if (!foldsBy(item, event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    item.click();
  }, []);

  return { ref, onKeyDown, onFocus };
};
