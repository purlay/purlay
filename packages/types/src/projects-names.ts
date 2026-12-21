/**
 * The one folding of a project's names (D-431, D-439, D-457): how a saved view's, a label's and a field's or an option's name is
 * kept and compared. A module of its own, importing nothing, so the rules of a template (`projects.ts`) read the same folding
 * the API writes with, without a cycle through the saved views that import `projects.ts`.
 */

/** A space or an invisible format character (a zero-width space, a soft hyphen, a joiner, a byte order mark): one character. */
const NAME_EDGE = /^[\s\p{Cf}]$/u;

/**
 * A saved view's name as it is kept: its edges trimmed of space and of the invisible format characters a name may hold
 * inside, so "List" with a trailing zero-width space is kept as "List". What is inside stays as written, an emoji's joiner too.
 * Walked from each end by code point rather than matched by `[…]+$`, which retries from every space of an inner run and so
 * takes time in the square of a name's length before the length is checked.
 */
export const savedViewName = (name: string): string => {
  let start = 0;
  while (start < name.length) {
    const character = String.fromCodePoint(name.codePointAt(start) ?? 0);
    if (!NAME_EDGE.test(character)) break;
    start += character.length;
  }
  let end = name.length;
  while (end > start) {
    // The character that ends at `end`: a surrogate pair's two code units, or one.
    const width =
      end - 2 >= start && name.codePointAt(end - 2) !== name.charCodeAt(end - 2) ? 2 : 1;
    if (!NAME_EDGE.test(name.slice(end - width, end))) break;
    end -= width;
  }
  return name.slice(start, end);
};

/**
 * The one folding names are compared by, the same in every language, so the database's unique index and the API agree and
 * "Istanbul" never meets "istanbul" as a 500: the invisible format characters dropped wherever they are (so "Ek\u200Bip" is
 * "Ekip" and "List\u200B" a standard view's name), the edges trimmed and inner runs of space made one, the Turkish dotted and
 * dotless i and the capital I made `i` after NFKC (so a decomposed İ is caught too) and before lower case, which a locale's own
 * folding would do differently.
 */
export const savedViewNameKey = (name: string): string =>
  name
    .replace(/\p{Cf}/gu, '')
    .trim()
    .replace(/\s+/gu, ' ')
    .normalize('NFKC')
    .replace(/[İIı]/gu, 'i')
    .toLowerCase();
