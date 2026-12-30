/**
 * Where a result's words were found (#664). A row shows a message's excerpt (#651), which a long
 * message cuts off after two lines — often before the words that found it. So the excerpt starts a
 * little before the first match, at a word, said with an ellipsis, and every match in it is marked —
 * the first one where it starts, the rest by `marksIn`, so a word said three times is seen three times.
 *
 * Compared as every list is (`searchFold`): no case, no marks, I ı İ i one letter, anywhere (D-105 §1), so
 * "şifre" is marked for "sifre" as for "ŞİFRE". The server
 * matched the message as typed and this marks the excerpt a reader sees, so words that were found in
 * the markdown and not in the words (`` `api` ``) mark nothing, and the excerpt is shown from its start.
 */

import { foundIn } from '@purlay/types';

/** How much of what comes before a match is kept, so it is read in its place. */
const LEAD = 40;

export interface MarkedExcerpt {
  readonly before: string;
  readonly match: string;
  readonly after: string;
}

export interface Part {
  readonly text: string;
  readonly marked: boolean;
}

/** A stretch of text cut where the words are, each piece marked or not; the whole text, unmarked, when they are not in it. */
export const marksIn = (text: string, words: string): readonly Part[] => {
  const parts: Part[] = [];
  let from = 0;
  for (const { start, end } of foundIn(text, words.trim())) {
    if (start > from) parts.push({ text: text.slice(from, start), marked: false });
    parts.push({ text: text.slice(start, end), marked: true });
    from = end;
  }
  if (from < text.length) parts.push({ text: text.slice(from), marked: false });
  return parts;
};

export const markedExcerpt = (text: string, words: string): MarkedExcerpt | null => {
  const [found] = foundIn(text, words.trim());
  if (found === undefined) return null;
  const at = found.start;
  const match = text.slice(at, found.end);
  const after = text.slice(found.end);
  if (at <= LEAD) return { before: text.slice(0, at), match, after };
  // Start at the first word that begins inside the lead, never in the middle of one.
  const from = text.indexOf(' ', at - LEAD);
  const start = from === -1 || from >= at ? at : from + 1;
  return { before: `…${text.slice(start, at)}`, match, after };
};
