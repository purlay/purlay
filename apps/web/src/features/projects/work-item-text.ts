/**
 * What is wrong with a work item's title or details, judged before they are sent, so the screen can say the
 * reason beside the field instead of letting the server refuse or a `maxLength` cut the text short.
 *
 * The rules are the contract's (`name` and `plain-text` in `@purlay/types` formats, the length limits of
 * `projects.ts`): each case the server refuses gets its own reason here, and anything else the contract
 * refuses falls to one that says a character cannot be saved. `work-item-text.test.ts` holds the two together.
 */
import { FORBIDDEN_IN_NAME, WORK_ITEM_BODY_MAX, WORK_ITEM_TITLE_MAX } from '@purlay/types';

export type TitleProblem =
  | 'lineBreak'
  | 'tab'
  | 'direction'
  | 'control'
  | 'unsaveable'
  | 'empty'
  | 'blank'
  | 'invisible'
  | 'tooLong';

/** Line feed, carriage return, the next-line control and the line and paragraph separators. */
const LINE_BREAK = /[\n\r\u0085\u2028\u2029]/;
/** The bidirectional embeddings, overrides and isolates; the plain direction marks U+200E/200F are allowed. */
const DIRECTION = /[\u202A-\u202E\u2066-\u2069]/;
const CONTROL = /[\u0000-\u001F\u007F-\u009F]/;
/** The contract's test for a name a person can see (`formats.ts`): not only white space and format characters. */
const VISIBLE = /[^\s\p{Cf}]/u;
const FORMAT_CHARACTER = /\p{Cf}/u;

/** A text's length as the contract and the database count it: in code points, so an emoji is one character. */
export const characters = (text: string): number => Array.from(text).length;

/** Why the title the screen would send (the typed one, trimmed) is refused; null when it is not. */
export const titleProblem = (typed: string): TitleProblem | null => {
  const title = typed.trim();
  if (LINE_BREAK.test(title)) return 'lineBreak';
  if (title.includes('\t')) return 'tab';
  if (DIRECTION.test(title)) return 'direction';
  if (CONTROL.test(title)) return 'control';
  if (FORBIDDEN_IN_NAME.test(title)) return 'unsaveable';
  // Trimming takes every space away, so a title of only spaces is the one typed that leaves nothing.
  if (title === '') return typed === '' ? 'empty' : 'blank';
  if (!VISIBLE.test(title)) return FORMAT_CHARACTER.test(title) ? 'invisible' : 'blank';
  if (characters(title) > WORK_ITEM_TITLE_MAX) return 'tooLong';
  return null;
};

/**
 * The problems a title has before the person tries to send it: what they pasted is wrong as it stands.
 * A title with nothing to see yet is only wrong once they try, or a first keystroke would be scolded.
 */
export const SAID_WHILE_TYPING: ReadonlySet<TitleProblem> = new Set<TitleProblem>([
  'lineBreak',
  'tab',
  'direction',
  'control',
  'unsaveable',
  'tooLong',
]);

/** Why the details are refused before they are sent; what the database cannot store is the server's to say. */
export const bodyProblem = (body: string): 'tooLong' | null =>
  characters(body) > WORK_ITEM_BODY_MAX ? 'tooLong' : null;
