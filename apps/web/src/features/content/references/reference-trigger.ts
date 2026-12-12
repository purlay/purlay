/**
 * What opens the item picker (D-393), read from the words before the caret and pure, so chat's composer, its Markdown field
 * and an item's description read it alike:
 *
 * - **`#`** at the start or after a space, and the words up to the caret (`#chec`). A `#` and a space is no search: in the
 *   formatted editor it is a heading.
 * - **A key's start**, in capitals (`WEB-`, `WEB-12`): the way a person names an item aloud; a lower-case word is a word.
 * - **`/item`** and its words at the start of a message, the chat command.
 *
 * Only at the end of a word (a caret inside one is moving through it), never in an open code span, and never for words
 * longer than a search may be. It converts nothing: a picker opens, and only a choice in it makes a reference.
 */
import { ITEM_REFERENCE_QUERY_MAX } from '@purlay/types';

export type ReferenceTriggerKind = 'hash' | 'key' | 'command';

export interface ReferenceTrigger {
  readonly kind: ReferenceTriggerKind;
  /** Where in `before` the trigger starts: what a choice replaces, from here to the caret. */
  readonly start: number;
  /** The words to search: after the `#` or `/item `, or the key's start itself. */
  readonly query: string;
}

export interface TriggerText {
  /** The words of the line or paragraph before the caret. */
  readonly before: string;
  /** The words after the caret, on the same line. */
  readonly after: string;
  /** Whether `before` starts the message: `/item` is read only there. */
  readonly atMessageStart: boolean;
}

const HASH = /(?:^|\s)#([^\s#]*)$/u;
const KEY = /(?:^|\s)([A-Z][A-Z0-9]{1,9}-[0-9]{0,9})$/;
const COMMAND = /^\/item(?:[ \t]+(\S*))?$/iu;
/** A caret before one of these is inside a word, not at its end. */
const WORD_GOES_ON = /^\S/u;

/** Whether a code span is open before the caret: an odd number of backticks on its line. */
const inCodeSpan = (before: string): boolean => {
  const line = before.slice(before.lastIndexOf('\n') + 1);
  return (line.match(/`/g)?.length ?? 0) % 2 === 1;
};

export const referenceTrigger = ({
  before,
  after,
  atMessageStart,
}: TriggerText): ReferenceTrigger | null => {
  if (WORD_GOES_ON.test(after) || inCodeSpan(before)) return null;
  const found = ((): ReferenceTrigger | null => {
    const command = atMessageStart ? COMMAND.exec(before) : null;
    if (command !== null) return { kind: 'command', start: 0, query: command[1] ?? '' };
    const hash = HASH.exec(before);
    if (hash !== null) {
      const query = hash[1] ?? '';
      return { kind: 'hash', start: before.length - query.length - 1, query };
    }
    const key = KEY.exec(before);
    if (key !== null) {
      const query = key[1] ?? '';
      return { kind: 'key', start: before.length - query.length, query };
    }
    return null;
  })();
  return found === null || found.query.length > ITEM_REFERENCE_QUERY_MAX ? null : found;
};
