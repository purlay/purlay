/**
 * A text written plain, as the formatted editor's Markdown (D-384): an item's description stored before the editor, or kept
 * plain since, opens in the editor as its literal words. The Markdown is written by the editor's own writer from a document
 * of the text's paragraphs (a blank line between them) and lines (a line break within one), so every character that would
 * otherwise be read as Markdown is escaped the way the editor escapes it.
 *
 * The conversion is used only where it is exact: read back, the Markdown shows the text character for character and line
 * for line, and writing it again changes nothing. Where it is not (a leading space, an indent, a run of blank lines, a final
 * line break, which Markdown cannot say as written), there is none, and the text stays plain.
 */
import type { Node as RichNode } from 'prosemirror-model';
import { readRichDocument, richSchema, writeRichDocument } from './rich-document';

/** The words a document shows, as plain text: its blocks a blank line apart, a line break within one as a line. */
export const plainTextOf = (doc: RichNode): string => {
  const blocks: string[] = [];
  doc.forEach((block) => {
    let words = '';
    block.descendants((child) => {
      if (child.isText) words += child.text ?? '';
      else if (child.type === richSchema.nodes.hard_break) words += '\n';
      return true;
    });
    blocks.push(words);
  });
  return blocks.join('\n\n');
};

/** A document of the text's literal paragraphs and lines, with no Markdown read in it. */
const literalDocument = (text: string): RichNode =>
  richSchema.node(
    'doc',
    null,
    text.split('\n\n').map((paragraph) =>
      richSchema.node(
        'paragraph',
        null,
        paragraph
          .split('\n')
          .flatMap((line, index) => [
            ...(index === 0 ? [] : [richSchema.node('hard_break')]),
            ...(line === '' ? [] : [richSchema.text(line)]),
          ]),
      ),
    ),
  );

/**
 * What Markdown cannot say as written, whatever the escaping: a line that begins with a space or a tab, a run of blank
 * lines, a text that begins or ends with a line break.
 */
const UNSAYABLE = /(^|\n)[ \t]|\n{3,}|^\n|\n$/;

/** The text as the editor's Markdown, where that is exact; `null` where the text must stay plain. */
export const plainAsMarkdown = (text: string): string | null => {
  if (text === '') return '';
  if (UNSAYABLE.test(text)) return null;
  const markdown = writeRichDocument(literalDocument(text)).text;
  const read = readRichDocument(markdown);
  return plainTextOf(read) === text && writeRichDocument(read).text === markdown ? markdown : null;
};

/**
 * Whether the editor writes a Markdown text back exactly as it is (D-384): only then does it open in the editor, where a
 * keystroke saves the editor's writing of the whole text. Any other Markdown opens as itself, so nothing is rewritten unasked.
 * The text alone decides, however long, with no time limit in it.
 */
export const editorWritesAsIs = (markdown: string): boolean =>
  writeRichDocument(readRichDocument(markdown)).text === markdown;
