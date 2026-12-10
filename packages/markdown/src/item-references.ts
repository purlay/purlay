/**
 * A reference to a work item, in any text a person writes about work (D-388): a chat message, an item's description, an item's
 * comment. It is written as a Markdown link, `[WEB-12](purlay:item/<id>)`:
 *
 * - **The id, never the title.** A body travels to every reader of it (the feed, push, mail, search, versions, exports), so it
 *   carries only what its author typed and the item's id; the key, title and status a chip shows are read live, for the one
 *   reader, from what that reader may see.
 * - **A link degrades to its label.** Wherever the chip is not drawn (an excerpt, a notification, an older client, an export), the
 *   address is one `SafeHref` refuses, so the reader sees the label the author typed, the item's key, and nothing more.
 * - **Exactly one spelling.** The address is `purlay:item/` and a lower-case UUID, nothing after it; anything else is an ordinary
 *   link to an address nobody may open, which is its label's text. Code, fences and an escaped bracket are never a reference,
 *   because the engine never reads a link there.
 *
 * Comments are plain text, so they are searched with `itemReferencesInPlain`: the same spelling, a label of at most
 * `ITEM_REFERENCE_LABEL_MAX` characters without brackets, a backslash or a line break, in linear time.
 */
import type { Block, Inline, MessageTree } from './tree';

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const PREFIX = 'purlay:item/';
const ADDRESS = new RegExp(`^${PREFIX}(${UUID})$`);

/** The longest label a plain-text reference is found with: a key is at most a dozen characters. */
export const ITEM_REFERENCE_LABEL_MAX = 200;

/** No bracket, backslash or line break in a label, so the pattern has nothing to backtrack over. */
const IN_PLAIN = new RegExp(
  String.raw`\[([^\[\]\\\r\n]{1,${String(ITEM_REFERENCE_LABEL_MAX)}})\]\(${PREFIX}(${UUID})\)`,
  'g',
);

/** The address a reference to the item `id` is written with. */
export const itemReferenceUrl = (id: string): string => `${PREFIX}${id}`;

/** The item's id, if a link's address is a reference to one, else `null`. */
export const itemReferenceIdOf = (url: string): string | null => ADDRESS.exec(url)?.[1] ?? null;

/** A reference written out: the label with every character Markdown would read as a mark escaped, and the address. */
export const itemReferenceMarkdown = (id: string, label: string): string =>
  `[${label.replace(/[\\[\]*_`~<>]/g, (character) => `\\${character}`)}](${itemReferenceUrl(id)})`;

/** What a reference's label reads as, in one line: the characters of its text and code, without the marks. */
export const labelOfInlines = (nodes: readonly Inline[]): string =>
  nodes
    .map((node): string => {
      switch (node.type) {
        case 'text':
        case 'inlineCode':
          return node.value;
        case 'itemReference':
          return node.label;
        case 'emphasis':
        case 'strong':
        case 'delete':
        case 'link':
          return labelOfInlines(node.children);
        case 'break':
          return ' ';
      }
    })
    .join('');

const pushOnce = (found: string[], seen: Set<string>, id: string): void => {
  if (seen.has(id)) return;
  seen.add(id);
  found.push(id);
};

/** The items a read body refers to, each once, in reading order. A body read as typed (no tree) refers to none. */
export const itemReferencesOf = (tree: MessageTree | null): readonly string[] => {
  if (tree === null) return [];
  const found: string[] = [];
  const seen = new Set<string>();
  const inline = (nodes: readonly Inline[]): void => {
    for (const node of nodes) {
      if (node.type === 'itemReference') pushOnce(found, seen, node.id);
      else if ('children' in node) inline(node.children);
    }
  };
  const blocks = (nodes: readonly Block[]): void => {
    for (const node of nodes) {
      switch (node.type) {
        case 'paragraph':
        case 'heading':
          inline(node.children);
          break;
        case 'blockquote':
          blocks(node.children);
          break;
        case 'list':
          for (const item of node.children) blocks(item.children);
          break;
        case 'table':
          for (const row of node.children) for (const cell of row.children) inline(cell.children);
          break;
        case 'code':
        case 'thematicBreak':
          break;
      }
    }
  };
  blocks(tree.children);
  return found;
};

/** The items a plain text (a comment) refers to, each once, in the order first written. */
export const itemReferencesInPlain = (text: string): readonly string[] => {
  const found: string[] = [];
  const seen = new Set<string>();
  for (const match of text.matchAll(IN_PLAIN)) {
    const id = match[2];
    if (id !== undefined) pushOnce(found, seen, id);
  }
  return found;
};

/** Each place of a plain text that is a reference: where it is, its label and the item's id. */
export interface PlainItemReference {
  readonly start: number;
  readonly end: number;
  readonly label: string;
  readonly id: string;
}

/** Every reference of a plain text, in order, for a client that draws a comment with its chips. */
export const plainItemReferences = (text: string): readonly PlainItemReference[] =>
  [...text.matchAll(IN_PLAIN)].flatMap((match) => {
    const [whole, label, id] = match;
    return label === undefined || id === undefined
      ? []
      : [{ start: match.index, end: match.index + whole.length, label, id }];
  });
