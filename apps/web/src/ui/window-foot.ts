/**
 * What stands at the window's foot, said in one place (#2433): a bar over a page (the List's bar for chosen items, an idea
 * panel's foot), a phone's sheet, and the shell's toasts. A toast stands above them, so it never lies over their controls.
 *
 * An element says it stands there with its `ref` (`ref={barAtFoot}`) for as long as it is drawn. How far its top is above the
 * foot is measured here, and measured again as it, the box it is placed in or the window changes: a bar is not always at the
 * foot (over a long List's totals, D-445; higher in a short List, D-449), and it grows as a form opens in it.
 */
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';

/** A sheet is one on a phone alone; at a desk the same dialog stands in the window's middle. */
type Layer = 'bar' | 'sheet' | 'toasts';

const standing = createStore<
  ReadonlyMap<Element, { readonly layer: Layer; readonly top: number }>
>()(() => new Map());

/**
 * How far the element's top is above the window's foot, in px, by the window that `fixed` is placed in: `innerHeight` may be less
 * while a phone's keyboard is open, and the bar and the toasts do not move for that. 0 where nothing is laid out (a test's document). By its place in
 * its box, not its drawn box: it rises in from a little lower as it shows.
 */
const topAboveFoot = (element: HTMLElement): number => {
  const height = document.documentElement.clientHeight;
  const box = element.offsetParent;
  if (box instanceof Element) return height - box.getBoundingClientRect().top - element.offsetTop;
  // Fixed, it has no such box: it is placed in the window itself.
  return getComputedStyle(element).position === 'fixed' ? height - element.offsetTop : 0;
};

const standsAtFoot =
  (layer: Layer) =>
  (element: HTMLElement | null): (() => void) | undefined => {
    if (element === null) return undefined;
    const read = (): void => {
      // Read each time, as a window made narrower or wider turns a bar into a sheet or back; what is already observed is not
      // observed twice.
      const box = element.offsetParent;
      if (box instanceof Element) observer?.observe(box);
      const top = Math.max(0, Math.round(topAboveFoot(element)));
      if (standing.getState().get(element)?.top === top) return;
      standing.setState((was) => new Map(was).set(element, { layer, top }), true);
    };
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(read);
    observer?.observe(element);
    read();
    window.addEventListener('resize', read);
    return (): void => {
      observer?.disconnect();
      window.removeEventListener('resize', read);
      standing.setState((was) => new Map([...was].filter(([each]) => each !== element)), true);
    };
  };

/** The `ref` of a bar or a panel's foot with controls in it. */
export const barAtFoot = standsAtFoot('bar');
/** The `ref` of a dialog that is a sheet along a phone's foot. */
export const sheetAtFoot = standsAtFoot('sheet');
/** The `ref` of the shell's toasts, for another stack to stand above them. */
export const toastsAtFoot = standsAtFoot('toasts');

/** Where a stack of toasts stands: 8 over the highest of these layers, or at `rest` while none is there. */
export const useAboveFoot = (layers: readonly Layer[], rest: string): string => {
  const top = useStore(standing, (state) =>
    Math.max(
      0,
      ...[...state.values()].filter(({ layer }) => layers.includes(layer)).map((each) => each.top),
    ),
  );
  return top === 0 ? rest : `calc(var(--space-2) + ${String(top)}px)`;
};
