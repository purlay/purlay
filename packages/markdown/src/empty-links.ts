/**
 * The formatted editor keeps an address it was not asked to link inside a link with no destination, `[words]()`. This
 * product draws the words; standard Markdown draws a link to nowhere. For a copy that leaves the product, each such
 * wrapper becomes its words again (#3048).
 */
import type { Nodes } from 'mdast';
import { blockTreeOf, codeRangesOf, syntaxTreeOf } from './engine';
import { MARKDOWN_DELIMITERS_MAX, MARKDOWN_RUN_MAX, measureOutside, nestsTooDeep } from './scan';

interface Span {
  readonly start: number;
  readonly end: number;
  readonly words: string;
}

/** The wrapper's words are prose, where the address is read by the next program: an escape there would be part of it. */
const ADDRESS = /(?:https?:\/\/|www\.)\S+/giu;
const ESCAPE = /\\([!-/:-@[-`{-~])/gu;
const asTyped = (words: string): string =>
  words.replace(ADDRESS, (address) => address.replace(ESCAPE, '$1'));

const wrappersOf = (part: string, offset: number): Span[] => {
  const found: Span[] = [];
  const walk = (node: Nodes): void => {
    if (node.type !== 'link' || node.url !== '') {
      if ('children' in node) node.children.forEach(walk);
      return;
    }
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (start === undefined || end === undefined) return;
    const source = part.slice(start, end);
    found.push({
      start: offset + start,
      end: offset + end,
      words: asTyped(source.slice(1, source.lastIndexOf(']('))),
    });
  };
  walk(syntaxTreeOf(part));
  return found;
};

/** `markdown` with every link that goes nowhere turned into its words; code, and a text too deep to read, as they are. */
export const unwrapEmptyLinks = (markdown: string): string => {
  if (!markdown.includes('](') || nestsTooDeep(markdown)) return markdown;
  const spans: Span[] = [];
  // Block by block, so a long description does not share one inline budget (as `readMarkdownDocument`).
  for (const block of blockTreeOf(markdown).children) {
    const { offset, column } = block.position?.start ?? {};
    const end = block.position?.end.offset;
    if (offset === undefined || column === undefined || end === undefined) continue;
    const from = offset - (column - 1);
    const part = markdown.slice(from, end);
    const cost = measureOutside(part, codeRangesOf(blockTreeOf(part)));
    if (cost.delimiters > MARKDOWN_DELIMITERS_MAX || cost.longestRun > MARKDOWN_RUN_MAX) continue;
    spans.push(...wrappersOf(part, from));
  }
  let out = '';
  let from = 0;
  for (const span of spans) {
    out += markdown.slice(from, span.start) + span.words;
    from = span.end;
  }
  return out + markdown.slice(from);
};
