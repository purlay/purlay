/**
 * How words are compared when something is looked for (D-105): the one rule for every list the page filters by itself and for
 * marking what a search found. The database's own copy, for what it searches, is `purlay_fold_bare`
 * (`projects/0015_projects_search_bare.sql`); `search-letters.integration.test.ts` in the API's projects holds the two to the same answers.
 *
 * A person types on a keyboard with or without their language's letters, so "sifre" finds "Şifre" and "ığdır" finds "IĞDIR":
 * no case, I ı İ i one letter, and no marks. The rule names no language, since one workspace writes several.
 */

/** The marks that sit on Latin, Greek and Cyrillic letters. Not every mark: in Hindi and Arabic they are the vowels of a word. */
const MARKS = /[\u0300-\u036f]/gu;
const DOT_ABOVE = /\u0307/gu;

/** The letters as written, whatever their case: "Çağla" and "çağla" are the same, "Cagla" is not. */
export const caseFold = (text: string): string =>
  text.normalize('NFC').toLowerCase().replaceAll('ı', 'i').replace(DOT_ABOVE, '');

/** The letters without their marks as well: "Çağla" and "cagla" are the same. */
export const searchFold = (text: string): string =>
  text.toLowerCase().replaceAll('ı', 'i').normalize('NFD').replace(MARKS, '');

/** A stretch of a text, by its indexes: from `start` up to `end`, which is not in it. */
export interface Stretch {
  readonly start: number;
  readonly end: number;
}

/**
 * Where `text` holds `words`, compared by `searchFold`, back to back and never overlapping. The places are in the text as it is
 * written, whose letters may be longer than what they fold to; a mark written after its letter belongs to it.
 */
export const foundIn = (text: string, words: string): readonly Stretch[] => {
  const fold = (written: string): string => Array.from(written, searchFold).join('');
  const wanted = fold(words);
  if (wanted === '') return [];
  let folded = '';
  /** For each letter of `folded`, where the letter it came from stands in `text`. */
  const from: number[] = [];
  let at = 0;
  for (const letter of text) {
    const plain = searchFold(letter);
    from.push(...new Array<number>(plain.length).fill(at));
    folded += plain;
    at += letter.length;
  }
  const found: Stretch[] = [];
  let place = folded.indexOf(wanted);
  while (place !== -1) {
    let next = place + wanted.length;
    while (next < from.length && from[next] === from[next - 1]) next += 1;
    found.push({ start: from[place] ?? 0, end: from[next] ?? text.length });
    place = folded.indexOf(wanted, next);
  }
  return found;
};
