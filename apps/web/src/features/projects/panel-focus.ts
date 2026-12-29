/** Where the focus is as the item panel (`item-panel.tsx`) arrives, and where it goes once the panel has closed. */
import { flushSync } from 'react-dom';
import type { SnapshotItem } from '@purlay/types';
import { personGoneOn } from '../../ui/focus-home';
import { CELL_EDITOR, DRAFT_ROW } from '../../ui/grid-focus';
import { focusFell } from './item-fields';
import type { WorkActions } from './views/project-views';

/** Where focus goes when the item's own row is not on screen to take it: the view's tab stop, a row or a card. */
const VIEW_TAB_STOP =
  '[data-screen="project"] [role="row"][tabindex="0"], [data-screen="project"] [data-board-column] [tabindex="0"]';

/**
 * The focus is where the List is being typed in: a cell's editor (`cell-editor.tsx`) or its add line (`tree-add-item.tsx`, whose
 * form is marked `data-draft-row`). Both save what they hold when the focus leaves them.
 */
export const typingInList = (): boolean =>
  (document.activeElement?.closest(`[${CELL_EDITOR}], [${DRAFT_ROW}]`) ?? null) !== null;

/**
 * The siblings that may take the focus of an item that leaves the project: the next, which takes its place, then the one
 * before. In the order they were made, as the List draws them by default.
 */
export const takingItsPlace = (
  items: readonly SnapshotItem[],
  item: SnapshotItem,
): readonly string[] => {
  const siblings = items
    .filter((each) => each.parentId === item.parentId)
    .toSorted((a, b) => a.number - b.number);
  const at = siblings.findIndex((each) => each.id === item.id);
  return [siblings[at + 1], siblings[at - 1]].flatMap((each) =>
    each === undefined ? [] : [each.id],
  );
};

/** A view draws, scrolls to and focuses a row a frame after it is asked: each candidate is given that frame to take it. */
const frame = (): Promise<void> =>
  new Promise((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        resolve();
      });
    });
  });

/** The close whose focus is being placed: the last one asked, the page having one panel. */
let lastClose = 0;

/**
 * Makes sure focus is somewhere once the panel is closed: the screen gives it to the item's row; when that row is not on
 * screen (its parent folded) or no longer exists, it goes to the first of `candidates` that is, then to the view's own tab
 * stop. One who has gone on is not steered to another row. Called as the panel closes, while it is still drawn: one opened
 * since (Back) keeps the focus it took, and when that one closes too before this has ended, on a page slow to draw a frame, the
 * focus is that close's to place and this one stops. Whoever asks with no panel closing (an Undo) says `null`: only a focus
 * that fell to the page is then placed, and a panel that is open keeps its own (#2729).
 */
export const focusAfterClosing = async (
  focusItem: WorkActions['focusItem'],
  candidates: readonly string[],
  closing: Element | null = document.querySelector('[data-item-panel]'),
): Promise<void> => {
  lastClose += 1;
  const thisClose = lastClose;
  /** It is this close's to place, and it fell to the page or is still in the panel that is closing: nothing that stays holds it. */
  const focusLost = (): boolean =>
    thisClose === lastClose && (focusFell() || closing?.contains(document.activeElement) === true);
  const goneOn = personGoneOn();
  await frame();
  // Frames come far apart on a slow page: by the next one the person may be on another view, or have pressed something (#2131).
  const address = window.location.href;
  const wasLeft = (): boolean => goneOn() || window.location.href !== address;
  for (const candidate of candidates) {
    if (!focusLost()) return;
    if (wasLeft()) break;
    // Drawn now, not when React next draws: were the two frames to pass before that, this candidate would look absent, the next
    // would be asked too, and the last one asked would keep the focus.
    flushSync(() => {
      focusItem.current?.(candidate);
    });
    await frame();
  }
  // Gone on or not, the focus is not left on the page's body: with nothing else holding it, the view takes it.
  if (focusLost()) document.querySelector<HTMLElement>(VIEW_TAB_STOP)?.focus();
};
