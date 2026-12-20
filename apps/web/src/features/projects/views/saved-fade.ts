/**
 * A List cell whose save the server took fades from the accent's soft fill behind its new value (the table spec §7, D-448).
 * The fade is a CSS animation the attribute starts (`index.css`, over `duration-save-fade`, which is 0ms under reduced
 * motion), so no row is drawn again for it: the List calls this once the change is accepted, off the path that draws the save.
 */

/** The attribute that fades a saved cell (`index.css`). */
const SAVED = 'data-saved';
/** The animation it starts, told apart from one of the cell's own (a pill's) as it ends. */
const SAVED_ANIMATION = 'cell-saved';

/**
 * Fades `cell`, or starts its fade over when a second save is taken while it still fades. The attribute goes when the fade
 * ends, so a row drawn again later does not play it twice.
 */
export const fadeSaved = (cell: Element | null | undefined): void => {
  if (!(cell instanceof HTMLElement)) return;
  if (cell.hasAttribute(SAVED)) {
    cell.removeAttribute(SAVED);
    // Taken away and the layout read once before it is set again, so the browser starts the fade anew rather than keep the
    // one running.
    cell.getBoundingClientRect();
  }
  cell.setAttribute(SAVED, '');
  const ended = (event: AnimationEvent): void => {
    if (event.target !== cell || event.animationName !== SAVED_ANIMATION) return;
    cell.removeEventListener('animationend', ended);
    cell.removeAttribute(SAVED);
  };
  cell.addEventListener('animationend', ended);
};
