/** Focus in the views bar (`view-bar.tsx`): a control brought whole into sight, and a tab given it once it is drawn anew. */
import { focusStays, isNowhere, personGoneOn } from '../../../ui/focus-home';

/**
 * Focuses a control of the bar, scrolled by the strip's padding (`view-strip`), which a focus's own scroll ignores: on a phone it
 * stops clear of the strip's faded edge.
 */
export const focusInStrip = (control: HTMLElement | null | undefined): void => {
  control?.focus({ preventScroll: true });
  control?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
};

/**
 * Gives a tab the focus in the next frame: chosen or renamed it is drawn as another element, and Safari gives a pressed link
 * none. A page slow to paint is long in drawing that frame (over half a second in WebKit, #2737), so a person who has gone on by
 * then keeps the focus where they are. On the page's body it is nobody's, and the tab's whatever was pressed.
 */
export const focusTabOnceDrawn = (
  bar: { readonly current: HTMLElement | null },
  id: string,
): void => {
  const stays = focusStays();
  const goneOn = personGoneOn();
  window.requestAnimationFrame(() => {
    const inBar = bar.current?.contains(document.activeElement) === true;
    const isLeftHere = isNowhere() || (!goneOn() && (stays() || inBar));
    if (!isLeftHere) return;
    focusInStrip(bar.current?.querySelector<HTMLElement>(`[data-tab="${CSS.escape(id)}"]`));
  });
};
