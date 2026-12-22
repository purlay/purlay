/**
 * The card becoming the workspace (`UX.md` §9): one view transition, in which the card's server side grows into the rail and the
 * sidebar and the rest crosses (`index.css`, under `data-handoff`). The mark is this motion's own, never the work views'
 * `data-morph`, so neither changes the other, and it is on the page only while the motion runs.
 *
 * The page goes on whatever happens to the motion: without the browser's support, beside another transition, or where the
 * workspace's frame is not drawn in time, it simply changes.
 */
import { flushSync } from 'react-dom';
import { momentPlaying } from '../../ui/moment';

const FRAME = '[data-shell="frame"]';
/** The page is still while the browser waits for its new picture, so a frame that is late is not waited for longer than this. */
const FRAME_WAIT_MS = 400;

interface HandOffTransition {
  readonly ready: Promise<unknown>;
  readonly finished: Promise<unknown>;
  readonly skipTransition: () => void;
}

/** Answers whether the workspace's frame is drawn, watching for it a moment. A timer, not a frame: none runs while the page is held. */
const frameDrawn = (): Promise<boolean> => {
  if (document.querySelector(FRAME) !== null) return Promise.resolve(true);
  return new Promise((resolve) => {
    const settle = (drawn: boolean): void => {
      watcher.disconnect();
      clearTimeout(timer);
      resolve(drawn);
    };
    const watcher = new MutationObserver(() => {
      if (document.querySelector(FRAME) !== null) settle(true);
    });
    const timer = setTimeout(() => {
      settle(false);
    }, FRAME_WAIT_MS);
    watcher.observe(document.body, { childList: true, subtree: true });
  });
};

export const handOff = (go: () => void): void => {
  const root = document.documentElement;
  const viewing = document as Document & {
    startViewTransition?: (this: Document, change: () => Promise<void>) => HandOffTransition;
  };
  // Under the moment of signing in the page changes plainly: its ground covers this motion whole, and a view transition holds
  // every frame until the workspace is drawn, the moment's too.
  if (
    momentPlaying() ||
    typeof viewing.startViewTransition !== 'function' ||
    root.dataset['morph'] !== undefined
  ) {
    go();
    return;
  }
  root.dataset['handoff'] = '';
  const transition = viewing.startViewTransition(async () => {
    flushSync(go);
    if (!(await frameDrawn())) transition.skipTransition();
  });
  const over = (): void => {
    delete root.dataset['handoff'];
  };
  // A skipped transition refuses `ready`, and one the browser gives up on refuses both: the page has changed either way.
  transition.ready.catch(() => undefined);
  transition.finished.then(over, over);
};
