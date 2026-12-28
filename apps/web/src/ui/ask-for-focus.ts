/**
 * How what comes late asks for the focus: a page, a panel or a field that takes it as it arrives, not because of a press on it.
 *
 * **Nothing behind an open window, menu or drawer takes the focus** (#2623). The window took it back at once, and selected the
 * text of its field as it did: the next letter replaced all that was typed. What asks from behind one waits, and has the focus
 * when the window closes with nobody to give it back to (`focusHome`).
 */

/** What Radix draws over the page while it is open. A Projects panel, which covers the page on a phone, places the focus itself. */
const OPEN_LAYERS = ['dialog', 'alertdialog', 'menu']
  .map((role) => `[role="${role}"][data-state="open"]`)
  .join(', ');

/** Each layer is drawn at the page's end as it opens: what comes after `target` lies over it, what comes before is under it. */
const layersOver = (target: Element): readonly Element[] =>
  [...document.querySelectorAll(OPEN_LAYERS)].filter(
    (layer) =>
      (target.compareDocumentPosition(layer) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0 &&
      !target.contains(layer),
  );

interface Asked {
  readonly target: Element;
  readonly take: () => void;
  readonly address: string;
  /** What was open over it as it asked. */
  readonly layers: readonly Element[];
}

/** Who asked from behind a layer, in the order they asked: each decides as it would have then (`takeFocus` leaves a field its focus). */
let waiting: readonly Asked[] = [];

/** Still on the page, and the page still the one it asked on. */
const isStillHere = ({ target, address }: Asked): boolean =>
  target.isConnected && address === window.location.pathname;

/** Runs `take`, which gives `target` or something in it the focus: now, or from behind an open layer once that has closed. */
export const askForFocus = (target: Element | null, take: () => void): void => {
  if (target === null) return;
  const layers = layersOver(target);
  if (layers.length === 0) take();
  else
    waiting = [
      ...waiting.filter(isStillHere),
      { target, take, address: window.location.pathname, layers },
    ];
};

/** The focus for `target`, which has just come: a panel's title, a row an address names. */
export const focusOnArrival = (
  target: HTMLElement | null | undefined,
  options?: FocusOptions,
): void => {
  askForFocus(target ?? null, () => target?.focus(options));
};

/** As a window closes that has nobody to give the focus back to: those who waited have it, if they are still on this page. */
export const giveToWaiting = (): void => {
  const asked = waiting.filter(isStillHere);
  waiting = [];
  for (const { target, take } of asked) askForFocus(target, take);
};

/**
 * As a window gives the focus back, and as another opens: who waits for a layer that has closed waits no longer. A menu gives the
 * focus back without a word to us, and the next window would give it to one who asked behind that menu. Who asked behind a layer
 * still open under it (a phone's sidebar) waits on.
 */
export const forgetWaiting = (): void => {
  waiting = waiting.filter(
    (asked) =>
      isStillHere(asked) &&
      asked.layers.some((layer) => layer.matches(OPEN_LAYERS) && layer.isConnected),
  );
};
