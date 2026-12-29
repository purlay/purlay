/**
 * What stands at the window's foot, said in one place (#2433): a bar over a page (the List's bar for chosen items, an idea
 * panel's foot), a phone's sheet, and the shell's toasts. A toast stands above them, so it never lies over their controls.
 *
 * An element says it stands there with its `ref` (`ref={barAtFoot}`) for as long as it is drawn. How far its top is above the
 * foot is measured here, and measured again as it, the box it is placed in or the window changes, and for a bar as anything is
 * scrolled: a bar is not always at the foot (over a long List's totals, D-445; higher in a short List, D-449; further down a
 * screen that scrolls, D-492), and it grows as a form opens in it.
 */
import { lengthPx } from '@purlay/tokens';
import { useSyncExternalStore } from 'react';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import { pointerDrives } from './input-modality';

/**
 * A sheet is one on a phone alone; on a wider window the same dialog stands in the middle, and is no higher than a cover: a dialog
 * that has no foot of its own to stand over. A composer, or what stands in its place, is under a toast on a narrow window alone: at
 * a desk the toasts keep to the corner, or the middle, as they were.
 */
type Layer = 'bar' | 'composer' | 'sheet' | 'cover' | 'toasts';

const standing = createStore<
  ReadonlyMap<HTMLElement, { readonly layer: Layer; readonly top: number }>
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

/**
 * What a tall sheet must leave over itself for toasts to stand there: one of each kind, a name of two lines in them, and the
 * room between them. With less, they would lie over the sheet's head and the field being written in.
 */
const TOASTS_ROOM_PX = 5 * lengthPx['space-12'];
/** Between a toast and what it stands over. */
const CLEAR_PX = lengthPx['space-2'];
/** On the row of buttons at a sheet's end: `{...SHEET_BUTTONS}`. */
export const SHEET_BUTTONS = { 'data-sheet-buttons': '' } as const;
/** On each toast, of either kind: `{...aToast(id)}`. */
export const aToast = (id: number): { readonly 'data-toast': number } => ({ 'data-toast': id });

const buttonsOf = (sheet: Element): HTMLElement | null =>
  sheet.querySelector<HTMLElement>('[data-sheet-buttons]');

/** Not in the window's middle, as at a desk. */
const alongFoot = (sheet: HTMLElement): boolean => topAboveFoot(sheet) - sheet.offsetHeight < 1;

/**
 * Where toasts stand for a sheet: over it, or, where it leaves them no room, over its row of buttons, wherever its scrolling has
 * brought that row; a row still under the window's foot is 0.
 */
const topOfSheet = (sheet: HTMLElement): number => {
  const top = topAboveFoot(sheet);
  if (!alongFoot(sheet)) return 0;
  const buttons = buttonsOf(sheet);
  if (buttons === null || document.documentElement.clientHeight - top >= TOASTS_ROOM_PX) return top;
  // Both boxes are drawn a hair smaller while the sheet settles in, by the same share.
  const drawn = sheet.getBoundingClientRect();
  const share = drawn.height === 0 ? 1 : sheet.offsetHeight / drawn.height;
  return top - sheet.offsetHeight + (drawn.bottom - buttons.getBoundingClientRect().top) * share;
};

/** What is written in or chosen: the caret's line in a text of many lines, else the control. */
const focusedBox = (focused: HTMLElement): DOMRect => {
  const selection = focused.isContentEditable ? document.getSelection() : null;
  const caret =
    selection === null || selection.rangeCount === 0
      ? undefined
      : selection.getRangeAt(0).getBoundingClientRect();
  return caret === undefined || caret.height === 0 ? focused.getBoundingClientRect() : caret;
};

/**
 * Slides a sheet so that what has the focus in it is not under a toast. Its last fields have nothing under them to slide by, so
 * the row of buttons is moved off by as much as is missing, until the toasts have gone.
 */
const keepFocusClear = (): void => {
  const focused = document.activeElement;
  const toasts = [...document.querySelectorAll<HTMLElement>('[data-toast]')];
  for (const [sheet, { layer }] of standing.getState()) {
    const buttons = layer === 'sheet' ? buttonsOf(sheet) : null;
    if (buttons === null) continue;
    if (toasts.length === 0) buttons.style.removeProperty('margin-top');
    if (
      toasts.length === 0 ||
      !alongFoot(sheet) ||
      !(focused instanceof HTMLElement) ||
      !sheet.contains(focused) ||
      buttons.contains(focused)
    )
      continue;
    const height = document.documentElement.clientHeight;
    const highest = height - Math.max(...toasts.map(topAboveFoot));
    const lowest = Math.max(
      ...toasts.map((toast) => height - topAboveFoot(toast) + toast.offsetHeight),
    );
    const field = focusedBox(focused);
    const top = sheet.getBoundingClientRect().top;
    // Toasts over the whole sheet cover nothing of it; in it, what is lower than they are is behind its buttons.
    if (field.bottom <= highest || lowest <= top) continue;
    // One taller than the room over the toasts keeps its start in view.
    const by = Math.min(field.bottom + CLEAR_PX - highest, Math.max(0, field.top - top - CLEAR_PX));
    const missing = by - (sheet.scrollHeight - sheet.clientHeight - sheet.scrollTop);
    if (missing > 0) {
      const margin = Number.parseFloat(getComputedStyle(buttons).marginTop) || 0;
      buttons.style.marginTop = `${String(Math.ceil(margin + missing))}px`;
    }
    sheet.scrollTop += by;
  }
};

/** What a sheet is slid for: the focus, each toast and its height, and the sizes of the window, the sheet and its buttons. */
const reasonsToSlide = (): ReadonlyMap<unknown, unknown> => {
  const reasons = new Map<unknown, unknown>([
    [document, document.activeElement],
    [window, document.documentElement.clientHeight],
  ]);
  for (const toast of document.querySelectorAll<HTMLElement>('[data-toast]'))
    reasons.set(toast, toast.offsetHeight);
  for (const [sheet, { layer }] of standing.getState()) {
    if (layer !== 'sheet') continue;
    reasons.set(sheet, sheet.offsetHeight);
    const buttons = buttonsOf(sheet);
    if (buttons !== null) reasons.set(buttons, buttons.offsetHeight);
  }
  return reasons;
};

/**
 * How many frames one answer takes: the browser scrolls to a field as it is focused, and the toasts follow the sheet's buttons a
 * frame later, over the field again. Short enough (0.1 s) that nobody has begun to scroll by hand.
 */
const SETTLE_FRAMES = 6;
let answered: ReadonlyMap<unknown, unknown> = new Map();
let asked = 0;
let settling = 0;
const settle = (frames: number): void => {
  keepFocusClear();
  if (frames > 1)
    settling = requestAnimationFrame(() => {
      settle(frames - 1);
    });
};

/**
 * `keepFocusClear` once the toasts stand where they were just told to: they are drawn again for it. Each focus and each toast is
 * answered once. While nothing but a place has changed, the sheet was scrolled and the toasts followed its buttons: the person
 * who scrolled is not answered with another scroll, whoever asks; nor is a toast that leaves others behind.
 */
export const keepFocusClearSoon = (): void => {
  cancelAnimationFrame(asked);
  asked = requestAnimationFrame(() => {
    const reasons = reasonsToSlide();
    const isNew = [...reasons].some(([what, value]) => answered.get(what) !== value);
    answered = reasons;
    // With the last toast gone the buttons go back to their place, which `keepFocusClear` sees to.
    if (!isNew && document.querySelector('[data-toast]') !== null) return;
    cancelAnimationFrame(settling);
    settle(SETTLE_FRAMES);
  });
};
/** A focus is always answered, the same field's again too. */
const onFocus = (): void => {
  answered = new Map();
  keepFocusClearSoon();
};

/** Reads each layer's place again. */
const places = new Set<() => void>();

const standsAtFoot =
  (layer: Layer) =>
  (element: HTMLElement | null): (() => void) | undefined => {
    if (element === null) return undefined;
    const place = (): void => {
      // Read each time, as a window made narrower or wider turns a bar into a sheet or back; what is already observed is not
      // observed twice.
      const box = element.offsetParent;
      if (box instanceof Element) observer?.observe(box);
      const top = Math.max(
        0,
        Math.round(layer === 'sheet' ? topOfSheet(element) : topAboveFoot(element)),
      );
      if (standing.getState().get(element)?.top === top) return;
      standing.setState((was) => new Map(was).set(element, { layer, top }), true);
    };
    const read = (): void => {
      // What came over a layer in a low window (a channel's bookmarks) pushes it down with its size unchanged, which nothing
      // tells: all are read as the first toast comes and as the stack grows.
      if (layer === 'toasts') for (const again of places) again();
      place();
      if (layer !== 'bar') keepFocusClearSoon();
    };
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(read);
    observer?.observe(element);
    places.add(place);
    read();
    window.addEventListener('resize', read);
    // A bar stands in a box that a scroll of anything over it moves (#1875): a scroll does not bubble, so it is caught on its way.
    if (layer === 'bar')
      document.addEventListener('scroll', place, { capture: true, passive: true });
    if (layer === 'sheet') {
      const buttons = buttonsOf(element);
      if (buttons !== null) observer?.observe(buttons);
      // The person's own scrolling is not answered with another: only the toasts follow it.
      element.addEventListener('scroll', place, { passive: true });
      element.addEventListener('focusin', onFocus);
    }
    return (): void => {
      document.removeEventListener('scroll', place, { capture: true });
      places.delete(place);
      element.removeEventListener('scroll', place);
      element.removeEventListener('focusin', onFocus);
      observer?.disconnect();
      window.removeEventListener('resize', read);
      standing.setState((was) => new Map([...was].filter(([each]) => each !== element)), true);
      if (layer === 'toasts') keepFocusClearSoon();
    };
  };

/**
 * The `ref` of a dialog's foot that stays in reach while the dialog scrolls under it: the browser scrolls what the keyboard
 * reaches clear of the foot, by as much as the foot is high now, and not under it (WCAG 2.4.11). A focus that was moved without
 * scrolling, as a dialog does when it opens and when Tab goes round, is scrolled to here.
 */
export const roomOverFoot = (foot: HTMLElement | null): (() => void) | undefined => {
  const dialog = foot?.closest<HTMLElement>('[role="dialog"]') ?? null;
  if (foot === null || dialog === null) return undefined;
  const measure = (): void => {
    const pinned = getComputedStyle(foot).position === 'sticky';
    dialog.style.scrollPaddingBottom = pinned ? `${String(foot.offsetHeight + CLEAR_PX)}px` : '';
  };
  let pressed = false;
  const press = (): void => {
    pressed = true;
  };
  const release = (): void => {
    pressed = false;
  };
  const uncover = (): void => {
    const focused = document.activeElement;
    // What a pointer pressed is not moved from under it: a text field is `:focus-visible` then too.
    if (pressed || pointerDrives()) return;
    if (focused === null || !dialog.contains(focused) || !focused.matches(':focus-visible')) return;
    if (foot.contains(focused) || dialog.style.scrollPaddingBottom === '') return;
    if (focused.getBoundingClientRect().bottom > foot.getBoundingClientRect().top)
      focused.scrollIntoView({ block: 'nearest' });
  };
  const read = (): void => {
    measure();
    uncover();
  };
  measure();
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(read);
  observer?.observe(foot);
  window.addEventListener('resize', read);
  dialog.addEventListener('focusin', uncover);
  document.addEventListener('pointerdown', press, true);
  document.addEventListener('pointerup', release, true);
  document.addEventListener('pointercancel', release, true);
  return (): void => {
    observer?.disconnect();
    window.removeEventListener('resize', read);
    dialog.removeEventListener('focusin', uncover);
    document.removeEventListener('pointerdown', press, true);
    document.removeEventListener('pointerup', release, true);
    document.removeEventListener('pointercancel', release, true);
  };
};

/** The `ref` of a bar or a panel's foot with controls in it. */
export const barAtFoot = standsAtFoot('bar');
/** The `ref` of Chat's composer, and of what a channel has in its place. */
export const composerAtFoot = standsAtFoot('composer');
/** The `ref` of a dialog that is a sheet along a phone's foot. */
export const sheetAtFoot = standsAtFoot('sheet');
/** The `ref` of a dialog that is not a sheet: what it covers is out of reach, so no toast stands over that. */
export const coversFoot = standsAtFoot('cover');
/** The `ref` of the shell's toasts, for another stack to stand above them. */
export const toastsAtFoot = standsAtFoot('toasts');

/** The top of the highest of these layers. For a stack that minds sheets, a bar or a composer under a dialog is not there. */
const useHighest = (layers: readonly Layer[]): number =>
  useStore(standing, (state) => {
    const all = [...state.values()];
    const covered =
      layers.includes('sheet') && all.some(({ layer }) => layer === 'sheet' || layer === 'cover');
    return Math.max(
      0,
      ...all
        .filter(
          ({ layer }) =>
            layers.includes(layer) && !(covered && (layer === 'bar' || layer === 'composer')),
        )
        .map((each) => each.top),
    );
  });

const above = (top: number, rest: string): string =>
  top === 0 ? rest : `calc(var(--space-2) + ${String(top)}px)`;

/** Where a stack of toasts stands: 8 over the highest of these layers, or at `rest` while none is there. */
export const useAboveFoot = (layers: readonly Layer[], rest: string): string =>
  above(useHighest(layers), rest);

/** At most so many of Chat's cards, and so many of Projects' toasts, at once: more cover the page. */
export const TOASTS_MAX = 3;
/** What one toast takes of a narrow window's height, with the gap under it: three lines, as a name wraps beside its button. */
const TOAST_ROOM_PX = 2 * lengthPx['space-12'];
const onResize = (listener: () => void): (() => void) => {
  window.addEventListener('resize', listener);
  return (): void => {
    window.removeEventListener('resize', listener);
  };
};
const windowHeight = (): number => document.documentElement.clientHeight;
/** Whether toasts wait for room; not where nothing is laid out, whose width is 0. */
export const isNarrow = (): boolean => {
  const { clientWidth } = document.documentElement;
  return clientWidth > 0 && clientWidth < lengthPx['size-narrow'];
};

/**
 * A narrow window's place for a stack, and how many toasts fit over it, one at least and `TOASTS_MAX` at most; more wait their
 * turn in the store. A desk has room for all, and its stacks take their oldest away instead.
 */
export const useToastsPlace = (
  layers: readonly Layer[],
  rest: string,
): { readonly foot: string; readonly fits: number } => {
  const top = useHighest(layers);
  const height = useSyncExternalStore(onResize, windowHeight);
  const narrow = useSyncExternalStore(onResize, isNarrow);
  const fits = narrow
    ? Math.min(TOASTS_MAX, Math.max(1, Math.floor((height - top) / TOAST_ROOM_PX)))
    : Infinity;
  return { foot: above(top, rest), fits };
};
