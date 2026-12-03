/**
 * The module's one layer of single keys (design §6.34, G1.3): I assigns the item to me, D opens its due date, C makes an item, a
 * number 1–9 sets the status by the order its menus show, J and K go to the next and the previous item while the panel is open.
 * T is kept for the timer (G3) and binds nothing yet.
 *
 * The target is the focused List row or Board card, or the open panel; C needs none. No key fires while a field, a menu, a list
 * box or a dialog has the focus — the item panel excepted, which on a phone is a dialog of its own — nor with a modifier (Cmd+C
 * is a copy, Ctrl+D a bookmark), during an IME composition, for a key somebody already handled, or for a key held down. None is a
 * key chat binds on a message (T, R, ↑, ↓ are chat's there; `global-keys.tsx` claims only chords with a modifier).
 *
 * Pure: which key it is and where; the screen does the rest (`project-screen.tsx`), the views the number keys of their own rows
 * and cards (`tree-view.tsx`, `board-view.tsx`).
 */

/** What a key asks for. */
export type ItemKey =
  | { readonly kind: 'assign-me' }
  | { readonly kind: 'due' }
  | { readonly kind: 'new-item' }
  /** The status at this place in the project's order (0 for the first). */
  | { readonly kind: 'status'; readonly index: number }
  | { readonly kind: 'step'; readonly by: 1 | -1 };

/** Where the focus is: an item's row, its card, the open panel, or elsewhere on a Projects screen. */
export type KeyPlace = 'row' | 'card' | 'panel' | 'screen';

/** The parts of a key's event the layer reads. */
export interface KeyPress {
  readonly key: string;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
  readonly isComposing: boolean;
  readonly defaultPrevented: boolean;
  readonly repeat: boolean;
}

/** A React key event as the layer reads it: its composition is the native event's. */
export const pressOf = (event: React.KeyboardEvent): KeyPress => ({
  key: event.key,
  metaKey: event.metaKey,
  ctrlKey: event.ctrlKey,
  altKey: event.altKey,
  shiftKey: event.shiftKey,
  isComposing: event.nativeEvent.isComposing,
  defaultPrevented: event.defaultPrevented,
  repeat: event.repeat,
});

/** The I key, as a Turkish layout types it too (ı, İ). */
const ASSIGN = new Set(['i', 'ı', 'İ']);

export const itemKeyFrom = (press: KeyPress, place: KeyPlace): ItemKey | null => {
  if (press.metaKey || press.ctrlKey || press.altKey) return null;
  if (press.isComposing || press.defaultPrevented || press.repeat) return null;
  const key = press.key.length === 1 ? press.key.toLocaleLowerCase('en') : press.key;
  if (key === 'c') return { kind: 'new-item' };
  if (place === 'screen') return null;
  if (ASSIGN.has(press.key) || key === 'i') return { kind: 'assign-me' };
  if (key === 'd') return { kind: 'due' };
  if (/^[1-9]$/.test(key) && (place === 'row' || place === 'card'))
    return { kind: 'status', index: Number(key) - 1 };
  if (place === 'panel' && (key === 'j' || key === 'k'))
    return { kind: 'step', by: key === 'j' ? 1 : -1 };
  return null;
};

/** What holds its own keys: a menu, a list box, a dialog that is not the item panel. */
const HOLDERS = '[role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"]';

/** Whether the focus is where a key is typed or belongs to something open over the screen. */
export const typingAt = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  if (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    target.isContentEditable ||
    target.getAttribute('contenteditable') === 'true'
  )
    return true;
  const holder = target.closest(HOLDERS);
  return (
    holder !== null && !(holder instanceof HTMLElement && holder.dataset['itemPanel'] !== undefined)
  );
};
