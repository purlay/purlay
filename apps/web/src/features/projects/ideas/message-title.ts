/**
 * The title an idea made from a chat message takes (D-450 §11.5, spec U11): the message's first sentence, as its reader sees it,
 * a rule and not a summary (no AI). It is read from the excerpt every list draws (`excerptOf`, the feed's own tree), so a code
 * span is its words, a link its label and emphasis its letters, never the marks that were typed. What a title may not hold is
 * left out, and a sentence longer than a title ends in an ellipsis inside the limit, counted in characters as the server counts.
 */
import { excerptOf } from '@purlay/markdown';
import { FORBIDDEN_IN_NAME, IDEA_TITLE_MAX } from '@purlay/types';

/** A sentence ends at . ! ? or … followed by a space or the end: "v0.15.0" and "a.b" go on. */
const FIRST_SENTENCE = /^.*?[.!?…](?=\s|$)/u;

/** What a title may not hold, every one of them (`format: 'name'`): controls, line and paragraph separators, bidi overrides. */
const FORBIDDEN = new RegExp(FORBIDDEN_IN_NAME.source, 'gu');

/** Something a person can see: neither white space nor an invisible format character. */
const VISIBLE = /[^\s\p{Cf}]/u;

const ELLIPSIS = '…';

/** The first `limit` characters, by code point: a character is never cut in half. */
const cut = (text: string, limit: number): string => {
  const points = Array.from(text);
  if (points.length <= limit) return text;
  return `${points
    .slice(0, limit - 1)
    .join('')
    .trimEnd()}${ELLIPSIS}`;
};

/** The title, or `''` when the message has no words to give one (an attachment alone): no idea is offered then. */
export const ideaTitleOfMessage = (content: string): string => {
  const plain = excerptOf(content).replace(FORBIDDEN, '').trim();
  if (!VISIBLE.test(plain)) return '';
  const sentence = FIRST_SENTENCE.exec(plain)?.[0] ?? plain;
  return cut(sentence.trim(), IDEA_TITLE_MAX);
};
