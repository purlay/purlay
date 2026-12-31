/**
 * The module's one layer of single keys (design §6.34, G1.3): I assigns the item to me, D opens its due date, C makes an item, a
 * number 1–9 sets the status by the order its menus show, J and K go to the next and the previous item while the panel is open.
 * W, P, A, L and G open one of its fields to be changed (D-531). M picks up a card of a Board cut across, for the arrows to carry
 * (D-542), as in My work it moves a row. T is kept for the timer (G3) and binds nothing yet. In Fikirler the keys follow the place (D-452, `ideaKeyFrom`): C captures
 * an idea there, and a digit on an idea's row or in its open panel is a step of its score.
 *
 * The target is the focused List row or Board card, or the open panel; C needs none. No key fires while a field, a menu, a list
 * box or a dialog has the focus — the item panel excepted, which on a phone is a dialog of its own — nor with a modifier (Cmd+C
 * is a copy, Ctrl+D a bookmark), during an IME composition, for a key somebody already handled, or for a key held down. None is a
 * key chat binds on a message (T, R, ↑, ↓ are chat's there; `global-keys.tsx` claims only chords with a modifier).
 *
 * Pure: which key it is and where; the screen does the rest (`project-screen.tsx`), the views the number keys of their own rows
 * and cards (`list-row-keys.ts`, `use-card-events.ts`).
 */

/** The fields of an item that a letter opens to be changed. */
export type ItemField = 'status' | 'priority' | 'assignee' | 'labels' | 'estimate';

/** Each field's letter (D-531): its own first one where no other key has it, in English and in Turkish the same. */
export const FIELD_KEYS = {
  status: 'W',
  priority: 'P',
  assignee: 'A',
  labels: 'L',
  estimate: 'G',
} as const satisfies Readonly<Record<ItemField, string>>;

/** What a key asks for. */
export type ItemKey =
  | { readonly kind: 'assign-me' }
  | { readonly kind: 'due' }
  | { readonly kind: 'field'; readonly field: ItemField }
  | { readonly kind: 'new-item' }
  /** The status at this place in the project's order (0 for the first). */
  | { readonly kind: 'status'; readonly index: number }
  /** A card picked up, on a Board cut across (D-542). */
  | { readonly kind: 'carry' }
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

/**
 * Whether a single key may act: the person's setting (D-453), read through `useSingleKeys().allowed`. Every key this layer
 * binds is a letter or a digit, so with single keys off none of them asks for anything.
 */
export type SingleKeyGate = (key: string) => boolean;

/** The letters that need an item. */
const LETTERS: Readonly<Record<string, ItemKey>> = {
  i: { kind: 'assign-me' },
  d: { kind: 'due' },
  ...Object.fromEntries(
    (Object.keys(FIELD_KEYS) as ItemField[]).map((field) => [
      FIELD_KEYS[field].toLowerCase(),
      { kind: 'field', field },
    ]),
  ),
};

/** The letters of one place alone. */
const PLACE_LETTERS: Partial<Readonly<Record<KeyPlace, Readonly<Record<string, ItemKey>>>>> = {
  card: { m: { kind: 'carry' } },
  panel: { j: { kind: 'step', by: 1 }, k: { kind: 'step', by: -1 } },
};

export const itemKeyFrom = (
  press: KeyPress,
  place: KeyPlace,
  allowed: SingleKeyGate,
): ItemKey | null => {
  if (press.metaKey || press.ctrlKey || press.altKey) return null;
  if (press.isComposing || press.defaultPrevented || press.repeat) return null;
  if (!allowed(press.key)) return null;
  const key = press.key.length === 1 ? press.key.toLocaleLowerCase('en') : press.key;
  if (key === 'c') return { kind: 'new-item' };
  if (place === 'screen') return null;
  const letter = LETTERS[ASSIGN.has(press.key) ? 'i' : key];
  if (letter !== undefined) return letter;
  if (/^[1-9]$/.test(key) && (place === 'row' || place === 'card'))
    return { kind: 'status', index: Number(key) - 1 };
  return PLACE_LETTERS[place]?.[key] ?? null;
};

/**
 * What a key asks for in Fikirler (D-452): C captures an idea, a digit on an idea's row sets a step of its score (1–3 Impact,
 * 4–6 Effort, 7–9 Confidence), J and K step the open panel through the list, and Y, S and H decide in the panel (Yap, Sonra,
 * Hayır). On the review session's card the digits, Y, S and H do the same, J skips and K goes back; C does nothing there. The
 * same gate as the module's other keys: no modifier, no composition, nothing handled already, no key held down.
 */
export type IdeaKey =
  | { readonly kind: 'capture' }
  | { readonly kind: 'score'; readonly digit: string }
  | { readonly kind: 'step'; readonly by: 1 | -1 }
  | { readonly kind: 'decide'; readonly value: 'do' | 'later' | 'no' };

/** Where the focus is in Fikirler: an idea's row, the open panel, the review session's card, or elsewhere on the screen. */
export type IdeaKeyPlace = 'row' | 'panel' | 'review' | 'screen';

const DECIDE_KEYS: Readonly<Record<string, 'do' | 'later' | 'no'>> = {
  y: 'do',
  s: 'later',
  h: 'no',
};

export const ideaKeyFrom = (
  press: KeyPress,
  place: IdeaKeyPlace,
  allowed: SingleKeyGate,
): IdeaKey | null => {
  if (press.metaKey || press.ctrlKey || press.altKey) return null;
  if (press.isComposing || press.defaultPrevented || press.repeat) return null;
  if (!allowed(press.key)) return null;
  const key = press.key.length === 1 ? press.key.toLocaleLowerCase('en') : press.key;
  // The review session covers the screen: nothing is captured from under it.
  if (key === 'c') return place === 'review' ? null : { kind: 'capture' };
  if (place !== 'screen' && /^[1-9]$/.test(key)) return { kind: 'score', digit: key };
  if (place !== 'panel' && place !== 'review') return null;
  if (key === 'j' || key === 'k') return { kind: 'step', by: key === 'j' ? 1 : -1 };
  const value = DECIDE_KEYS[key];
  return value === undefined ? null : { kind: 'decide', value };
};

/** What holds its own keys: a menu, a list box, a dialog that is not a Projects panel (an item's, an idea's). */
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
  return holder !== null && !(holder instanceof HTMLElement && isProjectsPanel(holder));
};

/**
 * A Projects panel is a dialog only while it covers the phone's screen: its keys are still the screen's. The review session is a
 * dialog over the whole page whose card takes its own keys (D-452).
 */
const isProjectsPanel = (holder: HTMLElement): boolean =>
  holder.dataset['itemPanel'] !== undefined ||
  holder.dataset['ideaPanel'] !== undefined ||
  holder.dataset['ideaReview'] !== undefined;
