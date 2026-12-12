/**
 * Keys (design §6.26): a project's short key, made from its name and a person's to change, and an item's key, the project's
 * and the item's number in it (`IZM-14`). Pure: the server and the web make one key of one name, and the migration that gave
 * every older project its key follows the same steps in SQL (`projects/0011`), held to the same table of names by a test.
 *
 * A key is ASCII capitals and digits, a letter first, two to ten long: it is read aloud, typed in a find and written in an
 * address, where a Turkish İ and an I would be two keys a person cannot tell apart, and a lower-case i becomes a dotted İ in
 * Turkish capitals. So the name's letters lose their accents (ş → s, İ → I, ı → i) and what is no Latin letter or digit is a
 * space between words.
 */

/** The longest key: a column of a list holds it beside the title. */
export const PROJECT_KEY_MAX = 10;
/** A project's key as the contract and the database hold it. */
export const PROJECT_KEY_PATTERN = '^[A-Z][A-Z0-9]{1,9}$';
/** The key of a project whose name has no Latin word: a key is never empty. */
export const PROJECT_KEY_FALLBACK = 'PRJ';
/** An item's key: the project's, a hyphen, and the item's number, which is never 0 and has no leading zero. */
export const WORK_ITEM_KEY_PATTERN = '^[A-Z][A-Z0-9]{1,9}-[1-9][0-9]{0,8}$';

const KEY = new RegExp(PROJECT_KEY_PATTERN);
/** The start of an item's key: the project's, a hyphen, and none or the first digits of a number (`WEB-1` for WEB-12). */
const ITEM_KEY_START = /^([A-Z][A-Z0-9]{1,9})-((?:[1-9][0-9]{0,8})?)$/;
/** The most digits an item's number has (`WORK_ITEM_KEY_PATTERN`). */
const ITEM_NUMBER_DIGITS = 9;
const ITEM_KEY = new RegExp(WORK_ITEM_KEY_PATTERN);
/** How many words' first letters a key of several words takes, and how many letters of one word. */
const KEY_LETTERS = 3;

export const isProjectKey = (text: string): boolean => KEY.test(text);

/** Only `a`–`z` are raised, so no language's rule (the Turkish i → İ) is applied. */
const asciiUpper = (text: string): string =>
  text.replace(/[a-z]/g, (letter) => String.fromCharCode(letter.charCodeAt(0) - 32));

/**
 * The key a name suggests: its words' first letters, three at most, when it has two words or more that start with a letter;
 * else the first three letters of its one word; else `PROJECT_KEY_FALLBACK`. Words that start with a digit are skipped ("2026
 * bütçesi" is `BUT`), so a key starts with a letter.
 */
export const projectKeyFrom = (name: string): string => {
  const plain = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i')
    .replace(/ß/g, 'ss');
  const words = asciiUpper(plain)
    .split(/[^A-Za-z0-9]+/)
    .filter((word) => /^[A-Z]/.test(word));
  const [only] = words;
  const key =
    words.length > 1
      ? words
          .slice(0, KEY_LETTERS)
          .map((word) => word.charAt(0))
          .join('')
      : (only?.slice(0, KEY_LETTERS) ?? '');
  return isProjectKey(key) ? key : PROJECT_KEY_FALLBACK;
};

/**
 * `base`, or when another project of the workspace holds it, `base` with the smallest number from 2 that none holds, the base
 * shortened so that the key stays `PROJECT_KEY_MAX` long.
 */
export const uniqueProjectKey = (base: string, taken: ReadonlySet<string>): string => {
  if (!taken.has(base)) return base;
  for (let suffix = 2; ; suffix += 1) {
    const digits = String(suffix);
    const key = base.slice(0, PROJECT_KEY_MAX - digits.length) + digits;
    if (!taken.has(key)) return key;
  }
};

/** An item's key (`IZM-14`); none for an item drawn in no project, whose project has no key. */
export const itemKeyOf = (projectKey: string, itemNumber: number): string =>
  projectKey === '' ? '' : `${projectKey}-${String(itemNumber)}`;

/** An item's key read from what a person typed: its edges trimmed and `a`–`z` raised; `null` for anything else. */
export const parseItemKey = (
  text: string,
): { readonly projectKey: string; readonly number: number } | null => {
  const key = asciiUpper(text.trim());
  if (!ITEM_KEY.test(key)) return null;
  const at = key.lastIndexOf('-');
  return { projectKey: key.slice(0, at), number: Number(key.slice(at + 1)) };
};

/** The start of an item's key a person typed, `WEB-1` or `WEB-`: its edges trimmed and `a`–`z` raised; `null` for anything else. */
export const parseItemKeyStart = (
  text: string,
): { readonly projectKey: string; readonly digits: string } | null => {
  const match = ITEM_KEY_START.exec(asciiUpper(text.trim()));
  if (match === null) return null;
  return { projectKey: match[1] ?? '', digits: match[2] ?? '' };
};

/**
 * The item numbers whose digits start with `digits`, as inclusive ranges, smallest first: `12` is 12, 120–129, 1200–1299 and
 * so on to nine digits, so a search reads them by the `(project_id, number)` index instead of as text. No digits is every number.
 */
export const itemNumberRangesFrom = (digits: string): readonly (readonly [number, number])[] => {
  if (digits === '') return [[1, 10 ** ITEM_NUMBER_DIGITS - 1]];
  const start = Number(digits);
  return Array.from({ length: ITEM_NUMBER_DIGITS - digits.length + 1 }, (_, extra) => {
    const scale = 10 ** extra;
    return [start * scale, (start + 1) * scale - 1] as const;
  });
};
