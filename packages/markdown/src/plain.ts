/**
 * A message as one line a list can show (#651): the search results, the inbox, saved messages, the
 * pins and the open questions draw an excerpt, and an excerpt is what a reader sees — a code span by
 * its contents, a link by its label, emphasis without its marks — never the backticks and asterisks
 * that were typed. It is read from the same tree the feed draws, so the two cannot disagree on what a
 * message says. A list's items are set apart by a dot, which is the excerpt's own: the feed says it with a line.
 */
import { parseMarkdown } from './parse';
import type { Block, Inline, MessageTree } from './tree';

const spell = (nodes: readonly Inline[]): string =>
  nodes
    .map((node): string => {
      switch (node.type) {
        case 'text':
        case 'inlineCode':
          return node.value;
        // A reference reads as the label its author typed (D-391): the item's title is never in the body.
        case 'itemReference':
          return node.label;
        case 'emphasis':
        case 'strong':
        case 'delete':
        case 'link':
          return spell(node.children);
        case 'break':
          return ' ';
      }
    })
    .join('');

/** Between two items of a list, and after its last: on one line nothing else says where one ends (#2352). */
const AFTER_AN_ITEM = ' · ';

type Item = Extract<Block, { type: 'list' }>['children'][number];

const textOf = (block: Block): string => {
  switch (block.type) {
    case 'paragraph':
    case 'heading':
      return spell(block.children);
    case 'code':
      return block.value;
    case 'blockquote':
      return lineOf(block.children);
    case 'list':
      return block.children
        .map(itemText)
        .filter((text) => text.trim() !== '')
        .join(AFTER_AN_ITEM);
    case 'table':
      return block.children
        .flatMap((row) => row.children.map((cell) => spell(cell.children)))
        .join(' ');
    case 'thematicBreak':
      return '';
  }
};

const endsWithAnItem = (block: Block): boolean => {
  if (block.type === 'list') return true;
  const last = block.type === 'blockquote' ? block.children.at(-1) : undefined;
  return last !== undefined && endsWithAnItem(last);
};

/** The blocks that have words, in reading order: a dot after a list, a space after anything else. */
const lineOf = (
  blocks: readonly Block[],
  beforeAList: typeof AFTER_AN_ITEM | ' ' = ' ',
): string => {
  let line = '';
  let afterAnItem = false;
  for (const block of blocks) {
    const text = textOf(block);
    if (text.trim() === '') continue;
    const between = afterAnItem ? AFTER_AN_ITEM : block.type === 'list' ? beforeAList : ' ';
    line += line === '' ? text : between + text;
    afterAnItem = endsWithAnItem(block);
  }
  return line;
};

/** An item's own words and those of a list inside it, whose items are each their own. */
const itemText = (item: Item): string => lineOf(item.children, AFTER_AN_ITEM);

/** One line: every run of white space, line breaks included, is one space. */
const oneLine = (text: string): string => text.replace(/\s+/gu, ' ').trim();

/** The tree's text, in reading order, on one line. */
export const plainText = (tree: MessageTree): string => oneLine(lineOf(tree.children));

/**
 * A message's content as an excerpt. Past the parser's bounds the feed shows a message as typed, and
 * so does its excerpt.
 */
export const excerptOf = (content: string): string => {
  const tree = parseMarkdown(content);
  return tree === null ? oneLine(content) : plainText(tree);
};
