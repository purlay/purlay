/**
 * Whether a text holds a word a workspace forbids (D-480).
 *
 * A word is found whole, whatever its case, and through the disguises people use: letters of another alphabet that look the
 * same, styled and decorated letters, invisible characters, digits and signs for letters, a letter held down, the letters
 * spelled out one by one, and Markdown's marks inside it. Turkish is read as Turkish: `i` and `ı`, and `ç ğ ö ş ü` and
 * their plain letters, are different letters, `İ` is `i`, and only a bare capital `I` may be either, because on a keyboard
 * without Turkish letters it is.
 *
 * Every word of the text is brought to a coarse key and looked up, and only what the key finds is compared letter by letter:
 * the cost is the text's length, not the text's times the list's.
 */
import { AppError } from './errors';

/** Letters that look like a Latin one, in lower case. */
const TWINS: Readonly<Record<string, string>> = {
  // Cyrillic
  а: 'a',
  в: 'b',
  с: 'c',
  ԁ: 'd',
  е: 'e',
  ё: 'e',
  һ: 'h',
  н: 'h',
  і: 'i',
  ї: 'i',
  ј: 'j',
  к: 'k',
  ӏ: 'l',
  м: 'm',
  п: 'n',
  о: 'o',
  р: 'p',
  ԛ: 'q',
  г: 'r',
  ѕ: 's',
  т: 't',
  у: 'y',
  ѵ: 'v',
  ԝ: 'w',
  х: 'x',
  // Greek
  α: 'a',
  β: 'b',
  ϲ: 'c',
  ε: 'e',
  η: 'n',
  ι: 'i',
  κ: 'k',
  ν: 'v',
  ο: 'o',
  ρ: 'p',
  τ: 't',
  υ: 'u',
  χ: 'x',
  ω: 'w',
};

/** What is written for a letter, by the sign. A capital `I`, kept as it is by `fold`, is `i` or `ı`. */
const SIGNS: Readonly<Record<string, string>> = {
  '0': 'o',
  '1': 'iıl',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '8': 'b',
  '9': 'g',
  '@': 'a',
  $: 's',
  '!': 'iı',
  I: 'iı',
};

/** The Turkish letters that have a plain one beside them, as their plain letter and the mark `normalize` parts it from. */
const TURKISH = /c\u0327|g\u0306|o\u0308|s[\u0327\u0326]|u\u0308/gu;

/** One case, one alphabet, no decoration and nothing invisible; a bare capital `I` stays, since it is two letters. */
const fold = (text: string): string =>
  text
    .normalize('NFKC')
    .replaceAll(/\p{Default_Ignorable_Code_Point}/gu, '')
    .split('I')
    .map((part) =>
      part
        .toLowerCase()
        .normalize('NFD')
        .replaceAll(TURKISH, (letter) => letter.replace('\u0326', '\u0327').normalize('NFC'))
        .replaceAll(/\p{M}/gu, '')
        .replaceAll(/[\u0370-\u052f]/gu, (letter) => TWINS[letter] ?? letter),
    )
    .join('I');

/** The text's words with the signs that may stand for letters; punctuation, spaces and everything else part them. */
const RUNS = /[\p{L}\p{N}@$!]+/gu;

/** One key for every spelling that may be the same word: each letter once, each sign as the first letter it may be. */
const keyOf = (letters: readonly string[]): string => {
  let key = '';
  let last = '';
  for (const letter of letters) {
    const plain = letter === 'ı' || letter === 'l' ? 'i' : (SIGNS[letter]?.[0] ?? letter);
    if (plain !== last) key += plain;
    last = plain;
  }
  return key;
};

/** The same letter written once or more: its length, for a letter that is double and one that is held down to differ. */
interface Stretch {
  readonly letter: string;
  readonly length: number;
}

const HELD_DOWN = 3;

const stretchesOf = (word: string): readonly Stretch[] => {
  const stretches: Stretch[] = [];
  for (const letter of word) {
    const last = stretches.at(-1);
    if (last?.letter === letter)
      stretches[stretches.length - 1] = { letter, length: last.length + 1 };
    else stretches.push({ letter, length: 1 });
  }
  return stretches;
};

const standsFor = (written: string, letter: string): boolean =>
  written === letter ||
  (SIGNS[written]?.includes(letter) ?? false) ||
  (letter === 'I' && (written === 'i' || written === 'ı' || written === '1' || written === '!'));

const isDigit = (letter: string): boolean => /\p{N}/u.test(letter);

/** One word of the list as a run of the text is held against it. */
interface Wanted {
  readonly key: string;
  readonly stretches: readonly Stretch[];
  readonly holdsDigit: boolean;
}

/** One way a run of the text may be read, letter by letter, with its key: made once, whatever it is held against. */
interface Reading {
  readonly key: string;
  readonly letters: readonly string[];
}

/** Whether a run of the text is this word: letter by letter, each at its length or held down, and not mostly digits. */
const isWord = (
  { key, letters }: Reading,
  { key: wanted, stretches, holdsDigit }: Wanted,
): boolean => {
  if (key !== wanted) return false;
  let at = 0;
  for (const [index, { letter, length }] of stretches.entries()) {
    const next = stretches[index + 1]?.letter;
    let written = 0;
    while (at < letters.length && standsFor(letters[at] ?? '', letter)) {
      // `1l` is an i and an l, not an i held down: what the word goes on with is not taken for more of this.
      if (written >= length && next !== undefined && letters[at] !== letters[at - 1]) break;
      at += 1;
      written += 1;
    }
    if (written !== length && written < HELD_DOWN) return false;
    if (written < length) return false;
  }
  if (at !== letters.length) return false;
  return holdsDigit || letters.filter(isDigit).length * 2 <= letters.length;
};

/** A forbidden word as it is looked for: the runs it is made of, more than one for a phrase. */
interface Entry {
  readonly word: string;
  readonly runs: readonly Wanted[];
}

/** A place in the text where a word may be, as each of the ways it may be read, letter by letter. */
interface Place {
  readonly readings: readonly Reading[];
}

/** The run without these signs at its ends: by hand, since a pattern for the last ones tries again at each of them. */
const without = (run: string, before: string, after: string): string => {
  let from = 0;
  let to = run.length;
  while (from < to && before.includes(run[from] ?? '')) from += 1;
  while (to > from && after.includes(run[to - 1] ?? '')) to -= 1;
  return run.slice(from, to);
};

/** `$h!t!` is read whole, without the signs at its ends, and in the parts its signs make: `me@shit` is two words too. */
const readingsOf = (run: string): readonly string[] => {
  const whole = without(run, '', '!');
  if (!/[@$!]/u.test(whole)) return [whole];
  return [...new Set([whole, without(whole, '@$!', '@$!'), ...whole.split(/[@$!]+/u)])].filter(
    (reading) => reading !== '',
  );
};

const placeOf = (readings: readonly string[]): Place => ({
  readings: readings.map((reading) => {
    const letters = Array.from(reading);
    return { key: keyOf(letters), letters };
  }),
});

const placesOf = (text: string): readonly Place[] =>
  (text.match(RUNS) ?? []).map((run) => placeOf(readingsOf(run)));

const LETTER = /[\p{L}\p{N}]/u;
const LETTER_OR_SIGN = /[\p{L}\p{N}@$!]/u;
const BETWEEN = /[\s.\-_*/|,]/u;

/**
 * Letters spelled out with the one sign between every two of them, three or more: `s h i t`, `s.h.i.t`. One that a longer
 * word follows after the same sign is not: `a b c def`. Each letter of the text is passed once.
 */
const spelledOutOf = (text: string): readonly Place[] => {
  const letters = Array.from(text);
  const isLetter = (at: number): boolean => LETTER.test(letters[at] ?? ' ');
  const alone = (at: number): boolean =>
    LETTER_OR_SIGN.test(letters[at] ?? ' ') && !isLetter(at - 1) && !isLetter(at + 1);
  const places: Place[] = [];
  let at = 0;
  while (at < letters.length) {
    const between = letters[at + 1] ?? '';
    if (!alone(at) || !BETWEEN.test(between)) {
      at += 1;
      continue;
    }
    let last = at;
    while (letters[last + 1] === between && alone(last + 2)) last += 2;
    const goesOn = letters[last + 1] === between && isLetter(last + 2);
    if (last - at >= 4 && !goesOn) {
      places.push(
        placeOf([
          letters
            .slice(at, last + 1)
            .filter((_, offset) => offset % 2 === 0)
            .join(''),
        ]),
      );
    }
    at = last + 1;
  }
  return places;
};

/** The words of a phrase right after the one it begins with, which stands at this place. */
const goesOnFrom = (places: readonly Place[], from: number, entry: Entry): boolean =>
  entry.runs.every(
    (wanted, offset) =>
      offset === 0 ||
      (places[from + offset]?.readings ?? []).some((reading) => isWord(reading, wanted)),
  );

const entriesOf = (words: readonly string[]): ReadonlyMap<string, readonly Entry[]> => {
  const byKey = new Map<string, Entry[]>();
  for (const word of words) {
    const found = fold(word).match(RUNS) ?? [];
    const [first] = found;
    if (first === undefined) continue;
    const key = keyOf(Array.from(first));
    const runs = found.map((run) => ({
      key: keyOf(Array.from(run)),
      stretches: stretchesOf(run),
      holdsDigit: Array.from(run).some(isDigit),
    }));
    byKey.set(key, [...(byKey.get(key) ?? []), { word, runs }]);
  }
  return byKey;
};

/** The lists read last, by their words: a workspace's is the same for every message until somebody changes it. */
const LISTS_KEPT = 64;
const lists = new Map<string, ReadonlyMap<string, readonly Entry[]>>();

const listOf = (words: readonly string[]): ReadonlyMap<string, readonly Entry[]> => {
  const key = words.join('\n');
  const kept = lists.get(key);
  if (kept !== undefined) return kept;
  const made = entriesOf(words);
  const [oldest] = lists.keys();
  if (lists.size >= LISTS_KEPT && oldest !== undefined) lists.delete(oldest);
  lists.set(key, made);
  return made;
};

const firstIn = (
  places: readonly Place[],
  entries: ReadonlyMap<string, readonly Entry[]>,
): string | null => {
  // What each spelling begins, found once: a text that says one word a thousand times is held against the list once.
  const begun = new Map<string, readonly Entry[]>();
  const beginningWith = (reading: Reading): readonly Entry[] => {
    const alike = entries.get(reading.key);
    if (alike === undefined) return [];
    const spelling = reading.letters.join('');
    const known = begun.get(spelling);
    if (known !== undefined) return known;
    const found = alike.filter(
      ({ runs: [first] }) => first !== undefined && isWord(reading, first),
    );
    begun.set(spelling, found);
    return found;
  };
  for (const [at, { readings }] of places.entries()) {
    for (const reading of readings) {
      const found = beginningWith(reading).find((entry) => goesOnFrom(places, at, entry));
      if (found !== undefined) return found.word;
    }
  }
  return null;
};

/** The first forbidden word the text holds, as the list spells it; null where it holds none. */
export const forbiddenWordIn = (words: readonly string[], text: string): string | null => {
  if (words.length === 0 || text === '') return null;
  const entries = listOf(words);
  const folded = fold(text);
  // Marks a reader is not shown part a word only in the source: `**s**hit`.
  const unmarked = folded.replaceAll(/[*_~`|\\]/gu, '');
  return (
    firstIn(placesOf(folded), entries) ??
    (unmarked === folded ? null : firstIn(placesOf(unmarked), entries)) ??
    firstIn(spelledOutOf(folded), entries)
  );
};

/** The one form of every spelling that is the same entry of a list; empty for one that holds no letter and no digit. */
export const foldedWord = (word: string): string =>
  (fold(word).match(/[\p{L}\p{N}@$!]+/gu) ?? [])
    .filter((run) => /[\p{L}\p{N}]/u.test(run))
    .join(' ');

/**
 * Refuses a write whose words hold one the workspace forbids: the field and the list's word, for the writer to be told which.
 * Never logged and never on the audit log: what somebody tried to write is theirs.
 */
export const refuseForbiddenWords = (
  words: readonly string[],
  texts: Readonly<Record<string, string | null | undefined>>,
): void => {
  if (words.length === 0) return;
  for (const [field, text] of Object.entries(texts)) {
    const word = forbiddenWordIn(words, text ?? '');
    if (word !== null) {
      throw new AppError({
        code: 'FORBIDDEN_WORD',
        message: 'That holds a word this workspace does not allow.',
        details: { field, word },
      });
    }
  }
};
