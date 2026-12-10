/**
 * A message's markdown, read once into the tree the product renders (D-101, `ARCHITECTURE.md` §8.1).
 *
 * One engine on both sides — micromark, through `mdast-util-from-markdown`, the core `remark-parse`
 * wraps — so the server's metadata and the client's rendering come from the same reading of the
 * same characters. What the product does not render is not parsed at all (`engine.ts`): a construct
 * that is never recognised cannot be rendered wrongly.
 */
import type { Nodes, PhrasingContent, Root, RootContent } from 'mdast';
import { blockTreeOf, codeRangesOf, syntaxTreeOf } from './engine';
import { SafeHref } from './href';
import { itemReferenceIdOf, labelOfInlines } from './item-references';
import { literalWebLinks } from './literal-web-links';
import {
  MARKDOWN_DELIMITERS_MAX,
  MARKDOWN_RUN_MAX,
  measureOutside,
  nestsTooDeep,
  type ProseMeasure,
} from './scan';
import type { Align, Block, Inline, ListItem, MessageTree, TableRow } from './tree';

/** Nesting, on the tree, beyond which a body is shown as typed: what the line scan cannot see, like emphasis inside emphasis. */
export const MARKDOWN_DEPTH_MAX = 100;

/** The engine's two readings, as arguments, so a failure inside the bounds can be injected and seen. */
export interface Engine {
  readonly blocks: (text: string) => Root;
  readonly full: (text: string) => Root;
}

const ENGINE: Engine = { blocks: blockTreeOf, full: syntaxTreeOf };

export type Reading =
  | { readonly tree: MessageTree }
  | { readonly tree: null; readonly reason: 'nesting' | 'delimiters' | 'run' | 'depth' }
  /** The engine threw inside the bounds: a gap in them, carried with its cause to be logged (D-101). */
  | { readonly tree: null; readonly reason: 'engine'; readonly error: unknown };

/** Thrown out of the narrowing when the tree is deeper than `MARKDOWN_DEPTH_MAX`; never escapes `readMarkdown`. */
class TooDeep extends Error {
  public constructor() {
    super(`the tree is deeper than ${String(MARKDOWN_DEPTH_MAX)}`);
  }
}

/** Adjacent text runs, joined: a link that became its label must not leave the sentence in pieces. */
const joined = (nodes: readonly Inline[]): Inline[] => {
  const out: Inline[] = [];
  for (const node of nodes) {
    const last = out.at(-1);
    if (node.type === 'text' && last?.type === 'text' && node.unlinked === last.unlinked) {
      out[out.length - 1] = { ...last, value: last.value + node.value };
    } else out.push(node);
  }
  return out;
};

/** What a node the tree has no kind for is shown as: the characters it was written with. */
const sourceOf = (node: Nodes, text: string): string => {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;
  // The engine always records offsets; a node without them is a defect to see, not text to drop.
  if (start === undefined || end === undefined)
    throw new Error(`a ${node.type} node has no position`);
  return text.slice(start, end);
};

/**
 * The engine's tree, copied into the kinds the product draws. Exported so the second layer of the
 * sanitiser can be tested on nodes the engine is configured never to produce.
 */
export const narrowTree = (root: Root, text: string, chat = false): MessageTree => {
  const guard = (depth: number): void => {
    if (depth > MARKDOWN_DEPTH_MAX) throw new TooDeep();
  };

  const inlines = (nodes: readonly PhrasingContent[], depth: number): Inline[] => {
    guard(depth);
    const out: Inline[] = [];
    for (const node of nodes) {
      switch (node.type) {
        case 'text':
          out.push({ type: 'text', value: node.value });
          break;
        case 'inlineCode':
          out.push({ type: 'inlineCode', value: node.value });
          break;
        case 'break':
          out.push({ type: 'break' });
          break;
        case 'emphasis':
        case 'strong':
        case 'delete':
          out.push({ type: node.type, children: inlines(node.children, depth + 1) });
          break;
        case 'link': {
          const children = inlines(node.children, depth + 1);
          const referenced = itemReferenceIdOf(node.url);
          if (referenced !== null) {
            out.push({
              type: 'itemReference',
              id: referenced,
              label: labelOfInlines(children).replace(/\s+/gu, ' ').trim(),
            });
            break;
          }
          const url = SafeHref.of(node.url);
          // The formatted chat editor used an empty destination to preserve literal prose.
          // Recover only visible web addresses in those labels when displaying stored messages.
          if (
            node.url === '' &&
            node.title === 'no-autolink' &&
            children[0]?.type === 'text' &&
            children.length === 1
          ) {
            out.push({ ...children[0], unlinked: true });
          } else if (
            chat &&
            node.url === '' &&
            children.length === 1 &&
            children[0]?.type === 'text'
          ) {
            const label = children[0].value;
            let from = 0;
            for (const link of literalWebLinks(label)) {
              if (link.start > from)
                out.push({ type: 'text', value: label.slice(from, link.start) });
              out.push({
                type: 'link',
                url: link.href,
                children: [{ type: 'text', value: label.slice(link.start, link.end) }],
              });
              from = link.end;
            }
            if (from < label.length) out.push({ type: 'text', value: label.slice(from) });
          } else if (url === null) out.push(...children);
          else out.push({ type: 'link', url, children });
          break;
        }
        // Never recognised (`DISABLED`, and no footnotes): shown as the characters that were typed.
        case 'html':
        case 'image':
        case 'imageReference':
        case 'linkReference':
        case 'footnoteReference':
          out.push({ type: 'text', value: sourceOf(node, text) });
      }
    }
    return joined(out);
  };

  const blocks = (nodes: readonly RootContent[], depth: number): Block[] => {
    guard(depth);
    const out: Block[] = [];
    for (const node of nodes) {
      switch (node.type) {
        case 'paragraph':
          out.push({ type: 'paragraph', children: inlines(node.children, depth + 1) });
          break;
        case 'heading':
          out.push({
            type: 'heading',
            level: node.depth <= 1 ? 1 : node.depth === 2 ? 2 : 3,
            children: inlines(node.children, depth + 1),
          });
          break;
        case 'code':
          out.push({ type: 'code', lang: node.lang ?? null, value: node.value });
          break;
        case 'blockquote':
          out.push({ type: 'blockquote', children: blocks(node.children, depth + 1) });
          break;
        case 'thematicBreak':
          out.push({ type: 'thematicBreak' });
          break;
        case 'list': {
          const children = node.children.map((item): ListItem => ({
            type: 'listItem',
            checked: item.checked ?? null,
            children: blocks(item.children, depth + 2),
          }));
          out.push(
            node.ordered === true
              ? { type: 'list', ordered: true, start: node.start ?? 1, children }
              : { type: 'list', ordered: false, children },
          );
          break;
        }
        case 'table': {
          const children = node.children.map((row): TableRow => ({
            type: 'tableRow',
            children: row.children.map((cell) => ({
              type: 'tableCell',
              children: inlines(cell.children, depth + 3),
            })),
          }));
          const align: Align[] = (node.align ?? []).map((value) => value ?? null);
          out.push({ type: 'table', align, children });
          break;
        }
        // Never recognised at this level (`DISABLED`, no footnotes, no front matter), or only
        // inside a parent handled above: shown as the characters that were typed.
        case 'html':
        case 'definition':
        case 'footnoteDefinition':
        case 'yaml':
        case 'listItem':
        case 'tableRow':
        case 'tableCell':
        case 'text':
        case 'inlineCode':
        case 'break':
        case 'emphasis':
        case 'strong':
        case 'delete':
        case 'link':
        case 'image':
        case 'imageReference':
        case 'linkReference':
        case 'footnoteReference':
          out.push({
            type: 'paragraph',
            children: [{ type: 'text', value: sourceOf(node, text) }],
          });
      }
    }
    return out;
  };

  return { type: 'root', children: blocks(root.children, 1) };
};

const inlineLimit = (prose: ProseMeasure): 'delimiters' | 'run' | null => {
  if (prose.delimiters > MARKDOWN_DELIMITERS_MAX) return 'delimiters';
  if (prose.longestRun > MARKDOWN_RUN_MAX) return 'run';
  return null;
};

/**
 * A body's tree, or why it is shown as typed. The engine's own failures are caught and returned;
 * a defect in this package's code is not, and throws.
 */
const read = (text: string, engine: Engine, document: boolean, chat = false): Reading => {
  if (nestsTooDeep(text)) return { tree: null, reason: 'nesting' };
  let blocks: Root;
  try {
    blocks = engine.blocks(text);
  } catch (error) {
    return { tree: null, reason: 'engine', error };
  }
  const limit = inlineLimit(measureOutside(text, codeRangesOf(blocks)));
  if (limit !== null) {
    // Document sections can share a view without sharing an inline parsing budget. Split only
    // between complete blocks so lists, tables, quotes and fenced code stay together.
    const middle = blocks.children[Math.floor(blocks.children.length / 2)];
    const start = middle?.position?.start;
    if (!document || blocks.children.length < 2 || start?.offset === undefined)
      return { tree: null, reason: limit };
    // Keep leading indentation with the block it belongs to.
    const split = start.offset - (start.column - 1);
    const children: Block[] = [];
    for (const part of [text.slice(0, split), text.slice(split)]) {
      const reading = read(part, engine, true);
      if (reading.tree !== null) {
        for (const block of reading.tree.children) children.push(block);
      } else if (reading.reason === 'engine') return reading;
      else children.push({ type: 'paragraph', children: [{ type: 'text', value: part }] });
    }
    return { tree: { type: 'root', children } };
  }
  let root: Root;
  try {
    root = engine.full(text);
  } catch (error) {
    return { tree: null, reason: 'engine', error };
  }
  try {
    return { tree: narrowTree(root, text, chat) };
  } catch (error) {
    if (error instanceof TooDeep) return { tree: null, reason: 'depth' };
    throw error;
  }
};

export const readMarkdown = (text: string, engine: Engine = ENGINE): Reading =>
  read(text, engine, false);

/** A displayed chat message, including literal web addresses stored by older formatted editors. */
export const readChatMarkdown = (text: string, engine: Engine = ENGINE): Reading =>
  read(text, engine, false, true);

/** Read a Markdown preview with the same inline limits applied to independent blocks. */
export const readMarkdownDocument = (text: string): Reading => read(text, ENGINE, true);

/** A body's tree, or null when it is shown as typed. */
export const parseMarkdown = (text: string): MessageTree | null => readMarkdown(text).tree;

/**
 * The body with every fenced block the engine reads blanked to spaces, line breaks kept, so a
 * mention is looked for where the reader sees prose (D-12, D-101). The mention parser has rules for
 * code of its own, and they missed a `~~~` fence; asking the engine where code is closes that, and
 * any other case its rules and the renderer's would disagree on. A body whose block reading the
 * bounds forbid, or that the engine fails on, is returned as it is: the mention parser's own rules
 * still apply, and `readMarkdown` reports the failure.
 */
export const withoutFencedCode = (text: string, engine: Engine = ENGINE): string => {
  if (nestsTooDeep(text)) return text;
  let blocks: Root;
  try {
    blocks = engine.blocks(text);
  } catch {
    // Reported by `readMarkdown` on the same body, which the server runs beside this.
    return text;
  }
  let out = '';
  let from = 0;
  for (const range of codeRangesOf(blocks)) {
    out +=
      text.slice(from, range.start) + text.slice(range.start, range.end).replace(/[^\r\n]/g, ' ');
    from = range.end;
  }
  return out + text.slice(from);
};
