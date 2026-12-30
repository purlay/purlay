/**
 * A text pasted where one title goes, read as a list (D-535): a title for each line that holds something, without the mark a list
 * puts in front of it. An indent is no level: every line is an item beside the others. Pure; the add lines ask before any is made.
 */
import { WORK_ITEMS_MADE_PER_REQUEST_MAX } from '@purlay/types';
import { titleProblem } from './work-item-text';

/** Whatever ends a line where the text comes from: Windows', a text editor's, a cell's or a paragraph's soft break. */
const LINE_END = /\r\n|[\n\r\v\f\u0085\u2028\u2029]/u;
/** A bullet with its space, or alone on its line. */
const BULLET = /^[-*+•‣◦▪●○–—](?:\s+|$)/u;
/** A box to tick, Markdown's or a drawn one. */
const BOX = /^(?:\[[ xX]?\](?:\s+|$)|[☐☑☒]\s*)/u;
const NUMBER = /^(\d{1,3})[.)](?:\s+|$)/u;

/** What a paste of several lines is, by how many hold a title. */
export type PastedList =
  /** Each may be a title: there is only a yes to wait for. */
  | { readonly kind: 'titles'; readonly count: number; readonly titles: readonly string[] }
  /** More than one request makes. */
  | { readonly kind: 'tooMany'; readonly count: number }
  /** One of them may not be a title: the first, by its line in the text, counted from one. */
  | {
      readonly kind: 'refused';
      readonly count: number;
      readonly line: number;
      readonly title: string;
    };

interface Line {
  /** Where it stands in the text, counted from one, the empty ones too. */
  readonly at: number;
  readonly text: string;
}

const without = (mark: RegExp, line: Line): Line => ({
  ...line,
  text: line.text.replace(mark, '').trim(),
});

const numberOf = ({ text }: Line): number | null => {
  const found = NUMBER.exec(text)?.[1];
  return found === undefined ? null : Number(found);
};

/**
 * Whether the numbers in front count the lines: each is one, or follows one that was there. "3. kat boyası" is Turkish for the third
 * floor's painting, and keeps its number.
 */
const isCounted = (lines: readonly Line[]): boolean => {
  const seen = new Set([0]);
  return lines.every((line) => {
    const number = numberOf(line);
    if (number === null) return true;
    seen.add(number);
    return seen.has(number - 1);
  });
};

/** The list a text is; `null` for a text of one line, which is a title. */
export const pastedListOf = (text: string): PastedList | null => {
  const filled = text
    .split(LINE_END)
    .map((line, at): Line => ({ at: at + 1, text: line.trim() }))
    .filter((line) => line.text !== '');
  if (filled.length < 2) return null;
  const plain = filled.map((line) => without(BULLET, line));
  const counted = isCounted(plain) ? plain.map((line) => without(NUMBER, line)) : plain;
  const lines = counted.map((line) => without(BOX, line)).filter((line) => line.text !== '');
  const count = lines.length;
  if (count === 0) return null;
  if (count > WORK_ITEMS_MADE_PER_REQUEST_MAX) return { kind: 'tooMany', count };
  const wrong = lines.find((line) => titleProblem(line.text) !== null);
  if (wrong !== undefined) return { kind: 'refused', count, line: wrong.at, title: wrong.text };
  return { kind: 'titles', count, titles: lines.map((line) => line.text) };
};
