/**
 * What an offered description shows of its text (`use-description-toasts.ts`): how it begins, or, where another offer of the item
 * begins with the same words, from the word where the two part, marked as cut at its start (#2590). By code points, so that no
 * letter outside the basic plane is halved.
 */
import { excerptOf } from '@purlay/markdown';
import type { DescriptionText } from './description-editor';

/** How much of an offered text its toast shows: some three lines at 390. */
const OFFER_WORDS_MAX = 60;

interface Words {
  /** Without the marks of its writing, as it is shown. */
  readonly shown: string;
  /** With them, on one line. */
  readonly written: string;
}

const wordsOf = ({ text, format }: DescriptionText): Words => {
  const written = text.replace(/\s+/gu, ' ').trim();
  // A text of marks alone (a divider, an empty heading) has no words, and is not empty: it is shown as written.
  return { shown: (format === 'markdown' ? excerptOf(text) : '') || written, written };
};

/** At most `OFFER_WORDS_MAX` signs: ending at a word, or within one longer than all there is room for. */
const cut = (words: string): string => {
  const signs = Array.from(words);
  if (signs.length <= OFFER_WORDS_MAX) return words;
  const room = signs.slice(0, OFFER_WORDS_MAX + 1).join('');
  const end = room.lastIndexOf(' ');
  const kept = end > 0 ? room.slice(0, end) : signs.slice(0, OFFER_WORDS_MAX).join('');
  return `${kept.replace(/[\s.,;:]+$/u, '')}…`;
};

/** How many signs two texts share at their start. */
const shared = (one: readonly string[], other: readonly string[]): number => {
  const at = one.findIndex((sign, index) => sign !== other[index]);
  return at === -1 ? one.length : at;
};

/**
 * The words of `text` among the item's offered `texts`, itself included. A text that another only goes on from shows its last
 * word; two that differ in their marks alone are compared as written.
 */
export const offerWordsOf = (text: DescriptionText, texts: readonly DescriptionText[]): string => {
  const mine = wordsOf(text);
  const beginning = cut(mine.shown);
  let parted: Parting | null = null;
  for (const each of texts) {
    const other = wordsOf(each);
    if (cut(other.shown) !== beginning) continue;
    const by: keyof Words = other.shown === mine.shown ? 'written' : 'shown';
    // The same text throughout, or this one itself: nothing to tell apart.
    if (other[by] === mine[by]) continue;
    const signs = Array.from(mine[by]);
    const theirs = Array.from(other[by]);
    const at = shared(signs, theirs);
    if (parted === null || at > parted.at) parted = { signs, at, goesOn: at === theirs.length };
  }
  if (parted === null) return beginning;
  const start = startOf(parted);
  return start === 0 ? beginning : `…${cut(parted.signs.slice(start).join(''))}`;
};

/** Where a text parts from its nearest neighbour; `goesOn`, when the other has ended there. */
interface Parting {
  readonly signs: readonly string[];
  readonly at: number;
  readonly goesOn: boolean;
}

/** The start of the word the two part in; after a text that ended with a whole word, the next one. */
const startOf = ({ signs, at, goesOn }: Parting): number =>
  goesOn && signs[at] === ' ' ? at + 1 : signs.lastIndexOf(' ', Math.min(at, signs.length) - 1) + 1;
