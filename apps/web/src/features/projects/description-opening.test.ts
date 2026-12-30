/** What the editor opens with where a description was begun before its code came (D-384): every word as it was typed. */
import { describe, expect, test } from 'bun:test';
import { editorWritesAsIs, plainAsMarkdown } from '../content/editing/plain-text';
import { heldPlain, openingOf } from './description-opening';

const READING = { editorWritesAsIs, plainAsMarkdown };
const LIMIT = 100;
const markdown = (before: string | null, text: string): ReturnType<typeof openingOf> =>
  openingOf(READING, { text, format: 'markdown' }, before, LIMIT);
const plain = (text: string, limit = LIMIT): ReturnType<typeof openingOf> =>
  openingOf(READING, { text, format: 'plain' }, text, limit);

describe('Markdown begun in the field for it', () => {
  test('what Markdown says as typed opens as it is: a list begun is a list', () => {
    expect(markdown('', '- süt')).toEqual({ text: '- süt', added: null });
    expect(markdown('önce **kalın**', 'önce iğne **kalın**')).toEqual({
      text: 'önce iğne **kalın**',
      added: null,
    });
  });

  test('a last blank, which Markdown has not, is put in as typed, and the marks before it are still marks', () => {
    expect(markdown('', '**kalın** ')).toEqual({ text: '**kalın**', added: { at: 9, words: ' ' } });
  });

  test('words Markdown would read otherwise are put in where they were typed', () => {
    expect(markdown('önce sonra', 'önce 1 < 2 sonra')).toEqual({
      text: 'önce sonra',
      added: { at: 5, words: '1 < 2 ' },
    });
    expect(markdown('', 'a * b')).toEqual({ text: '', added: { at: 0, words: 'a * b' } });
  });

  test('a text changed otherwise, which the editor would write anew, stays in its field', () => {
    expect(markdown('önce **kalın**', 'önce **kalın')).toBeNull();
    expect(markdown('önce **kalın** iğne', 'son * **kalın** iğne *')).toBeNull();
  });

  test('untouched, or written by nobody there, it opens as it is', () => {
    expect(markdown('a * b', 'a * b')).toEqual({ text: 'a * b', added: null });
    expect(markdown(null, 'a * b')).toEqual({ text: 'a * b', added: null });
  });
});

describe('plain words begun in their field', () => {
  test('open as the literal words', () => {
    expect(plain('*yıldız* 1')).toEqual({ text: '\\*yıldız\\* 1', added: null });
  });

  test('stay in it where Markdown cannot say them, or only over the limit', () => {
    expect(plain('bir\n')).toBeNull();
    expect(plain('***', 3)).toBeNull();
    expect(heldPlain(READING, 'abc', 3)).toBe('abc');
  });
});
