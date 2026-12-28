/**
 * A channel's name as this client writes it: lowercase letters, numbers and hyphens, starting with a letter or a number, at
 * most `CHANNEL_NAME_MAX` (D-123). People type names the way they say them — "Genel Sohbet", "Çalışma İzleri" — so the field
 * turns what is typed into that form as it is typed, rather than refusing it after the fact.
 *
 * The letters are the Latin alphabet's and the six Turkish adds to it (ç ğ ı ö ş ü). Another accented letter loses its mark
 * (é→e), and anything else that is not a letter or a number becomes one hyphen: a letter of another script that looks like
 * a Latin one (а, о) could pass for it in a list.
 *
 * **A capital I** is ı's in Turkish and i's in every other language, and a name does not say which it is in. Its word does,
 * when it holds a letter only Turkish has (ç ğ ı İ ö ş ü): there I is ı, `ÇALIŞMA` is `çalışma`; in any other word it is i,
 * `API` is `api`. A word ends at anything that is not a letter. `ISPARTA` cannot be known without a dictionary and is
 * `isparta`: who means ı types it.
 *
 * The letter that settles a word may be typed after the I (`DIŞ`), so a draft keeps which i was typed as a capital.
 */
import { CHANNEL_NAME_MAX } from '@purlay/types';

const LOWERCASE = 'a-zçğıöşü';
/** What a name is made of besides the hyphen: the one list, for the check and for what a letter is turned into. */
const LETTERS = `0-9${LOWERCASE}`;
/** The two capitals a draft keeps: what an I becomes waits for its word, and an İ says that the word is Turkish. */
const CAPITAL_IS = 'Iİ';

/**
 * The spelling this client gives a channel, once: what the field checks before it sends. Stricter than
 * the contract, whose `name` format refuses only what cannot be shown safely; the server takes either.
 */
export const CHANNEL_NAME = new RegExp(`^[${LETTERS}][${LETTERS}-]*$`, 'u');

const LETTER = new RegExp(`^[${LETTERS}]$`, 'u');
const NOT_IN_A_DRAFT = new RegExp(`[^${LETTERS}${CAPITAL_IS}]`, 'gu');
const SEPARATORS = new RegExp(`[^${LETTERS}${CAPITAL_IS}]+`, 'gu');
const WORD = new RegExp(`[${LOWERCASE}${CAPITAL_IS}]+`, 'gu');
const ONLY_TURKISH = /[çğıİöşü]/u;

/** A name being typed. The two strings are of one length, letter for letter. */
export interface NameDraft {
  /** The name, as the field shows it. */
  readonly name: string;
  /** The same letters, with I and İ where those were typed. */
  readonly typed: string;
}

/** A letter in lowercase, without its marks unless it is one a name keeps. */
const plain = (letter: string): string => {
  const lower = letter.toLowerCase();
  return LETTER.test(lower) ? lower : lower.normalize('NFD').replace(/\p{M}/gu, '');
};

/** Composed first (NFC), so that a letter and its mark sent apart are the one letter they show. */
const inLetters = (text: string): string =>
  text.normalize('NFC').replace(NOT_IN_A_DRAFT, plain).replace(SEPARATORS, '-');

const fromItsFirstLetter = (text: string): string => inLetters(text).replace(/^-+/, '');

const named = (typed: string): NameDraft => ({
  typed,
  name: typed
    .replace(WORD, (word) => word.replaceAll('I', ONLY_TURKISH.test(word) ? 'ı' : 'i'))
    .replaceAll('İ', 'i'),
});

/** A name that is there already, before anything is typed into it: whatever it holds is kept until then. */
export const draftOf = (name: string): NameDraft => ({ name, typed: name });

const sharedStart = (a: string, b: string, most: number): number => {
  let length = 0;
  while (length < most && a[length] === b[length]) length += 1;
  return length;
};

const sharedEnd = (a: string, b: string): number => {
  const most = Math.min(a.length, b.length);
  let length = 0;
  while (length < most && a.at(-1 - length) === b.at(-1 - length)) length += 1;
  return length;
};

/** What the field holds after a key, a paste or a composition, before it is put into the name's form. */
export interface FieldEdit {
  readonly value: string;
  readonly caret: number;
  /** How many characters before the caret are new, when the browser says; else they are found by comparing. */
  readonly inserted?: number;
}

/**
 * The draft after an edit, and where its caret goes. Every letter outside the edit keeps what it was typed as. What does not
 * fit is left out of what was put in, never off the end of the name, and is counted in the name's own letters.
 */
export const editDraft = (
  before: NameDraft,
  { value, caret, inserted }: FieldEdit,
): { readonly draft: NameDraft; readonly caret: number } => {
  const after = before.name.endsWith(value.slice(caret))
    ? value.length - caret
    : sharedEnd(before.name, value);
  const end = value.length - after;
  const start = sharedStart(
    before.name,
    value,
    Math.min(before.name.length - after, end - (inserted ?? 0)),
  );
  const head = before.typed.slice(0, start);
  const tail = before.typed.slice(before.typed.length - after);
  let put = value.slice(start, end);
  const tooLong = fromItsFirstLetter(head + put + tail).length - CHANNEL_NAME_MAX;
  if (tooLong > 0) {
    const letters = inLetters(put);
    put = letters.slice(0, Math.max(0, letters.length - tooLong));
  }
  const draft = named(fromItsFirstLetter(head + put + tail).slice(0, CHANNEL_NAME_MAX));
  return {
    draft,
    caret: Math.min(fromItsFirstLetter(head + put).length, draft.name.length),
  };
};

/**
 * A whole text as a name. A trailing hyphen is kept, or the separator a person has just typed
 * would vanish before the next word; `finishedChannelName` takes it off when the name is sent.
 */
export const toChannelName = (text: string): string =>
  editDraft(draftOf(''), { value: text, caret: text.length }).draft.name;

/** The name to send: the typed form, without a hyphen left at its end. */
export const finishedChannelName = (typed: string): string =>
  toChannelName(typed).replace(/-+$/, '');
