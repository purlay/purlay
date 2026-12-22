/**
 * Single-key shortcuts can be turned off (D-453, WCAG 2.1.4): one personal setting for every module's letters and digits.
 *
 * A single key is one letter or one digit pressed without a modifier — `C`, `I`, `1`…`9`, `J`, `Y`, chat's `T` on a message.
 * Off, it does nothing where it was a shortcut, its key cap is not drawn and no `aria-keyshortcuts` names it. Everything else is
 * never the gate's: a chord with a modifier (⌘K, ⌘/), the arrows, Home and End, Enter, Escape, Space, a key typed in a field,
 * and the keys of a menu while it is open (its own accelerators, active only while it holds the focus).
 *
 * Kept in the browser, per person (D-453 §3 leaves the place to where it is built): it is a choice about the person's hands and
 * tools on the device in front of them, beside the theme and the language (D-41, D-98), and the server keeps no free-form
 * personal setting to put it in. The key is not among those a sign-out forgets (`browser-storage.ts`): it names nothing anybody
 * wrote, and a person who needs it off needs it off after signing in again.
 *
 * Pure: the provider (`single-keys-context.tsx`) holds the setting and hands every layer this gate.
 */

/** One letter of any script (Turkish ı and İ included) or one digit. */
const SINGLE = /^[\p{L}\p{N}]$/u;

/** A single key as the reference prints it: one letter or digit, or a run of them (`1…9`). */
const SINGLE_IN_REFERENCE = /^[\p{L}\p{N}](…[\p{L}\p{N}])?$/u;

export const isSingleKey = (key: string): boolean => SINGLE.test(key);

/** The gate (D-453 §4): whether a key pressed without a modifier may run as a shortcut. */
export const singleKeyAllowed = (key: string, on: boolean): boolean => on || !isSingleKey(key);

/** Whether one of a reference row's alternatives is a single key, which the reference leaves out while they are off. */
export const isSingleKeySequence = (sequence: readonly string[]): boolean =>
  sequence.length === 1 && SINGLE_IN_REFERENCE.test(sequence[0] ?? '');

/** The browser key a person's setting is kept under. */
export const singleKeysKey = (userId: string): string => `purlay.keys.single.${userId}`;

const OFF = 'off';

/** Only an explicit off turns them off: nothing kept, or what cannot be read, is the default, on. */
export const parseSingleKeys = (text: string | null): boolean => text !== OFF;

export const serialiseSingleKeys = (on: boolean): string => (on ? 'on' : OFF);
