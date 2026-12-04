/**
 * One Tab stop per sidebar level (left menu v1 §3), however long its lists: a roving tabindex over the level's items, kept on the
 * DOM so a row added by a list that loads late takes part without a word from it. Tab enters on the item last focused, else the
 * current place, else the first; Tab again leaves the level. Inside, ↑ ↓ walk in reading order and stop at the ends, Home and End
 * jump, → opens what a row opens or unfolds a folded section, ← folds an open one or goes back from a context level. Enter and
 * Space are the items' own (links and buttons). No type-ahead: single letters are the product's keys.
 *
 * An item is an element with `data-rove`; the current place carries `data-rove-current`; a row that opens a level carries
 * `data-opens`; a fold head is a button with `data-fold` and `aria-expanded`. Items inside a `hidden` element are not walked.
 */
import { useCallback, useLayoutEffect, useRef } from 'react';
import { isWalkKey, walk } from '../../modules/navigation';

const ITEM = '[data-rove]';

/** The items of a level a keyboard can reach now, in reading order. */
const itemsOf = (level: HTMLElement): HTMLElement[] =>
  [...level.querySelectorAll<HTMLElement>(ITEM)].filter(
    (item) => item.closest('[hidden]') === null || item.closest('[hidden]') === level,
  );

/** The item a Tab into the level lands on: the one last focused, else the current place, else the first. */
const entryOf = (items: readonly HTMLElement[], last: string | null): HTMLElement | undefined =>
  items.find((item) => last !== null && item.dataset['rove'] === last) ??
  items.find((item) => item.dataset['roveCurrent'] !== undefined) ??
  items[0];

/** Gives the one Tab stop to `entry` and takes it from every other item. */
const giveStop = (items: readonly HTMLElement[], entry: HTMLElement | undefined): void => {
  for (const item of items) item.tabIndex = item === entry ? 0 : -1;
};

export interface Roving {
  readonly ref: React.RefObject<HTMLDivElement | null>;
  readonly onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => void;
  readonly onFocus: (event: React.FocusEvent<HTMLElement>) => void;
}

/**
 * The roving tabindex of one level. `onBack` is ← at a context level (null at the root). The stop is put right after every draw,
 * so a row that arrives, leaves or becomes current never leaves the level with no stop or with two.
 */
export const useRoving = (onBack: (() => void) | null): Roving => {
  const ref = useRef<HTMLDivElement | null>(null);
  const last = useRef<string | null>(null);

  useLayoutEffect(() => {
    const level = ref.current;
    if (level === null) return;
    const items = itemsOf(level);
    // While focus is inside, the focused item keeps the stop; otherwise the entry rule picks it.
    const focused = items.find((item) => item === document.activeElement);
    giveStop(items, focused ?? entryOf(items, last.current));
  });

  const onFocus = useCallback((event: React.FocusEvent<HTMLElement>): void => {
    const level = ref.current;
    if (level === null || !(event.target instanceof HTMLElement)) return;
    const item = event.target.closest<HTMLElement>(ITEM);
    if (item === null || !level.contains(item)) return;
    last.current = item.dataset['rove'] ?? null;
    giveStop(itemsOf(level), item);
  }, []);

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLElement>): void => {
      const level = ref.current;
      if (level === null || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey)
        return;
      if (!(event.target instanceof HTMLElement)) return;
      const item = event.target.closest<HTMLElement>(ITEM);
      if (item === null || !level.contains(item)) return;
      const items = itemsOf(level);
      if (isWalkKey(event.key)) {
        event.preventDefault();
        event.stopPropagation();
        items[walk(event.key, items.indexOf(item), items.length)]?.focus();
        return;
      }
      const expanded = item.getAttribute('aria-expanded');
      if (event.key === 'ArrowRight') {
        if (
          item.dataset['opens'] !== undefined ||
          (item.dataset['fold'] !== undefined && expanded === 'false')
        ) {
          event.preventDefault();
          event.stopPropagation();
          item.click();
        }
        return;
      }
      if (event.key === 'ArrowLeft') {
        if (expanded === 'true' && item.dataset['fold'] !== undefined) {
          event.preventDefault();
          event.stopPropagation();
          item.click();
          return;
        }
        if (onBack !== null) {
          event.preventDefault();
          event.stopPropagation();
          onBack();
        }
      }
    },
    [onBack],
  );

  return { ref, onKeyDown, onFocus };
};
