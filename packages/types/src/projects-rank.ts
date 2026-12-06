/**
 * Manual order (D-366 design §6.28, decision 18): an item of a project has a rank among its siblings, a fractional key of base-62
 * digits compared byte by byte (`work_items.rank COLLATE "C"`). A move writes one row, the moved one, with a key between its new
 * neighbours'; a key grows only when its neighbours' are adjacent, and at `RANK_LENGTH_MAX` the sibling set is given evenly spaced
 * keys again (`rankSpread`). Pure, so the server and the web's optimistic row draw the same key, and the migration's backfill is
 * held to `rankSpread` by a test (`projects-migration.integration.test.ts`).
 *
 * A key never ends on the zero digit: then there is always a key between it and the next, however close.
 */

/** The digits in byte order: `0`–`9`, then `A`–`Z`, then `a`–`z`, so a string's order is its bytes' order. */
const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const BASE = DIGITS.length;

/** The longest key; a move that would need a longer one renumbers its set first. */
export const RANK_LENGTH_MAX = 48;

/** The shape of a key, which the database checks as well (`work_items_rank_shape`). */
export const RANK_PATTERN = /^[0-9A-Za-z]{1,48}$/;

export const isRank = (key: string): boolean => RANK_PATTERN.test(key);

/** Whether a key is within the length bound; one that is not means its set is renumbered first. */
export const rankFits = (key: string): boolean => key.length <= RANK_LENGTH_MAX;

/**
 * The digits a key made last steps by: a make after a key of four digits or fewer adds one to its fourth digit, so a set made one
 * item after another holds some fourteen million keys of four digits, never a key that grows with the count.
 */
const STEP_DIGITS = 4;

const digitAt = (key: string, at: number): number => DIGITS.indexOf(key.charAt(at));

const digit = (value: number): string => DIGITS.charAt(value);

const withoutTrailingZeros = (key: string): string => key.replace(/0+$/, '');

/**
 * A key strictly between `low` (`''`: the bottom) and `high` (`null`: the top). Their common prefix is kept; after it, the middle
 * digit when there is room for one, else the high key's first digit when it is longer, else the low key's digit and a key after the
 * rest of it.
 */
const midpoint = (low: string, high: string | null): string => {
  if (high !== null) {
    let common = 0;
    while ((low.charAt(common) || '0') === high.charAt(common)) common++;
    if (common > 0) return high.slice(0, common) + midpoint(low.slice(common), high.slice(common));
  }
  const lowDigit = low.length > 0 ? digitAt(low, 0) : 0;
  const highDigit = high === null ? BASE : digitAt(high, 0);
  if (highDigit - lowDigit > 1) return digit(Math.round((lowDigit + highDigit) / 2));
  if (high !== null && high.length > 1) return high.slice(0, 1);
  return digit(lowDigit) + midpoint(low.slice(1), null);
};

/** A key between two siblings' keys: `null` before is the first place, `null` after the last. */
export const rankBetween = (before: string | null, after: string | null): string => {
  if (before !== null && after !== null && before >= after)
    throw new RangeError(`No key between ${before} and ${after}: they are not in order.`);
  return midpoint(before ?? '', after);
};

/** A key after the last of a set (`null`: the set is empty), at most four digits long, whatever the last key's length. */
export const rankAfter = (last: string | null): string => {
  if (last === null) return midpoint('', null);
  const head = last.slice(0, STEP_DIGITS).padEnd(STEP_DIGITS, '0');
  const digits = Array.from({ length: STEP_DIGITS }, (_, at) => digitAt(head, at));
  for (let at = STEP_DIGITS - 1; at >= 0; at--) {
    const value = digits[at] ?? 0;
    if (value < BASE - 1) {
      const stepped = [...digits.slice(0, at), value + 1].map(digit).join('');
      return withoutTrailingZeros(stepped);
    }
  }
  // Its first four digits are all the largest: one step up at its first digit that is not, the rest dropped; a key of the
  // largest digits only is followed by one a digit longer. Growth is one digit per some sixty makes, and the set is renumbered
  // at the bound like any other (`rank.ts`).
  for (let at = STEP_DIGITS; at < last.length; at++) {
    const value = digitAt(last, at);
    if (value < BASE - 1) return last.slice(0, at) + digit(value + 1);
  }
  return `${last}1`;
};

/**
 * `count` keys in order, evenly spaced at one width, with room for a key between any two of the same width: what the migration's
 * backfill gives each sibling set in the order it was made, and what a renumber gives a set at the length bound.
 */
export const rankSpread = (count: number): string[] => {
  if (count <= 0) return [];
  // The narrowest width that leaves a gap of at least a whole digit's worth between neighbours.
  let width = 1;
  while (BASE ** width < BASE * (count + 1)) width++;
  const span = BASE ** width;
  return Array.from({ length: count }, (_, at) => {
    let value = Math.floor(((at + 1) * span) / (count + 1));
    let key = '';
    for (let place = 0; place < width; place++) {
      key = digit(value % BASE) + key;
      value = Math.floor(value / BASE);
    }
    return withoutTrailingZeros(key);
  });
};
