/**
 * What the formatted editor opens with when a description was written in before the editor's code had come (D-384): the words
 * went into a field for the text itself, and here they become what the same keys would have left in the editor.
 */
import type { RichInput } from '../content/editing/rich-editor';
import type {
  editorWritesAsIs as EditorWritesAsIs,
  plainAsMarkdown as PlainAsMarkdown,
} from '../content/editing/plain-text';
import type { DescriptionText } from './description-editor';
import { characters } from './work-item-text';

interface Reading {
  readonly editorWritesAsIs: typeof EditorWritesAsIs;
  readonly plainAsMarkdown: typeof PlainAsMarkdown;
}

export interface Opening {
  /** The Markdown the editor is made with. */
  readonly text: string;
  /** Words put into it as they were typed, which Markdown would read otherwise or not hold: at `at` of `text`. */
  readonly added: { readonly at: number; readonly words: string } | null;
}

/** A plain text as the editor's Markdown, where it can be held exactly and within the limit. */
export const heldPlain = (reading: Reading, text: string, maxLength: number): string | null => {
  const converted = reading.plainAsMarkdown(text);
  return converted === null || characters(converted) > maxLength ? null : converted;
};

/** The words by which `text` is longer than `before`, where it is `before` with one piece put in. */
const pieceAdded = (before: string, text: string): Opening['added'] => {
  const longer = text.length - before.length;
  if (longer <= 0) return null;
  let at = 0;
  while (at < before.length && before[at] === text[at]) at += 1;
  return before.slice(at) === text.slice(at + longer)
    ? { at, words: text.slice(at, at + longer) }
    : null;
};

/**
 * How the editor opens on what is written now; `null` while it cannot hold it, and the field for the text stays.
 *
 * `before` is the text the person began to write in, before the editor's code came; `null` where nobody writes in the field.
 */
export const openingOf = (
  reading: Reading,
  written: DescriptionText,
  before: string | null,
  maxLength: number,
): Opening | null => {
  const { text, format } = written;
  if (format === 'plain') {
    const converted = heldPlain(reading, text, maxLength);
    return converted === null ? null : { text: converted, added: null };
  }
  if (before === null || text === before || reading.editorWritesAsIs(text))
    return { text, added: null };
  // Markdown has no blank at its end: the text without it, and the blank typed.
  const words = text.trimEnd();
  if (reading.editorWritesAsIs(words))
    return { text: words, added: { at: words.length, words: text.slice(words.length) } };
  const added = pieceAdded(before, text);
  return added === null ? null : { text: before, added };
};

/** Where the `caret` of a plain text is in its Markdown, which has the same characters in order and escapes between them. */
const caretInMarkdown = (plain: string, caret: number, markdown: string): number => {
  let at = 0;
  for (const character of plain.slice(0, caret)) at = markdown.indexOf(character, at) + 1;
  return at;
};

/** Gives the field's caret, and the words Markdown could not hold, on to the editor just made with `opening`. */
export const carryInto = (
  editor: RichInput,
  opening: Opening,
  field: { readonly value: string; readonly selectionStart: number; readonly selectionEnd: number },
  format: DescriptionText['format'],
): void => {
  const { text, added } = opening;
  const { value, selectionStart, selectionEnd } = field;
  if (added !== null) {
    editor.setSelectionRange(added.at, added.at);
    editor.insertText(added.words);
    if (selectionStart === added.at + added.words.length) return;
  }
  const inEditor = (caret: number): number =>
    format === 'plain' ? caretInMarkdown(value, caret, text) : caret;
  editor.setSelectionRange(inEditor(selectionStart), inEditor(selectionEnd));
};
