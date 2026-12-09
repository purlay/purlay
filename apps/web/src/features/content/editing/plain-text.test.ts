/**
 * A text written plain, taken into the formatted editor (D-384): written by the editor's own writer from a document of its
 * literal lines, and only where that is exact — read back, it shows every character and line as written, and writing it
 * again changes nothing. Where it cannot be exact, there is no conversion: the text stays plain.
 */
import { describe, expect, test } from 'bun:test';
import { readRichDocument, writeRichDocument } from './rich-document';
import { editorWritesAsIs, plainAsMarkdown, plainTextOf } from './plain-text';

const SAMPLES = [
  'Plain words.',
  'Line one\nLine two',
  'Para one\n\nPara two',
  '- item a\n- item b',
  '* star item',
  '+ plus item',
  '1. first\n2. second',
  '1) x',
  '2026. was a year',
  '# Heading',
  '###### h6',
  '#hashtag',
  '> quoted',
  'Use *emphasis* here',
  'Call __init__ then f(*args, **kwargs).',
  'Run `bun test` now',
  'See https://example.com/a_b now',
  'A <b>tag</b> & <script>x</script>',
  'Tabs\tand  double  spaces',
  '~~struck~~ and ~x~',
  '| a | b |\n|---|---|\n| 1 | 2 |',
  '---',
  'a\n---',
  '- [ ] task',
  '\\escaped \\* star',
  'C:\\temp',
  '[x][r]\n\n[r]: https://example.com',
  'A note[^1]\n\n[^1]: the note',
  '[x](javascript:alert(1))',
  'Price 5 * 3 * 2',
  '@someone hello',
  'Türkçe: çğıöşü İI',
  'Trailing spaces  \nnext',
  'ends with spaces  ',
  'a\r\nb',
  '&amp; &lt;b&gt; &#42;',
];

describe('a plain text taken into the editor', () => {
  for (const text of SAMPLES) {
    test(`is exact, or stays plain: ${JSON.stringify(text)}`, () => {
      const markdown = plainAsMarkdown(text);
      if (markdown === null) return;
      const read = readRichDocument(markdown);
      // Read back, it shows what was written, character for character and line for line.
      expect(plainTextOf(read)).toBe(text);
      // Written again by the editor, it does not change: opening it and leaving it saves nothing new.
      expect(writeRichDocument(read).text).toBe(markdown);
    });
  }

  test('ordinary text converts: words, lines, paragraphs, marks that would be Markdown', () => {
    for (const text of [
      'Plain words.',
      'Line one\nLine two',
      'Para one\n\nPara two',
      'Call __init__ then f(*args, **kwargs).',
      '# Heading',
      '- item a\n- item b',
    ])
      expect(plainAsMarkdown(text)).not.toBeNull();
  });

  test('what the editor cannot hold exactly stays plain: a leading space, an indent, blank-line runs, a final line break', () => {
    for (const text of [' leading space', '    indented', 'a\n\n\nb', 'ends\n'])
      expect(plainAsMarkdown(text)).toBeNull();
  });

  test('nothing written is no text', () => {
    expect(plainAsMarkdown('')).toBe('');
  });
});

describe('a Markdown text the editor writes back as it is', () => {
  test('is held by the editor: what it wrote, and plain words', () => {
    for (const text of [
      '',
      'Üç **teklif** topla',
      '- Elektrik\n- Boya',
      '1. bir\n2. iki',
      '> alıntı',
    ]) {
      expect(editorWritesAsIs(text)).toBe(true);
    }
  });

  test('is not, where one keystroke would rewrite it: other marks, levels and list forms', () => {
    for (const text of [
      '###### h6\n1) x\n~x~\nCall __init__ ok',
      '* a',
      '*x*',
      '__init__',
      'a\n\n\n\nb',
    ]) {
      expect(editorWritesAsIs(text)).toBe(false);
    }
  });

  test('is decided by the text alone, however long: no timer is in it', () => {
    const long = '__iş__ '.repeat(1_400).trimEnd();
    expect(editorWritesAsIs(long)).toBe(false);
    expect(editorWritesAsIs('Üç teklif topla, **cuma** günü. '.repeat(50).trimEnd())).toBe(true);
  });
});
