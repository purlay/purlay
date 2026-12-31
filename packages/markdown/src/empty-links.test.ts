/** What the formatted editor keeps a bare address in, taken off again for a reader that is not this product (#3048). */
import { describe, expect, test } from 'bun:test';
import { unwrapEmptyLinks } from './empty-links';

describe('a paragraph kept from being linked, copied out', () => {
  test('is its words again', () => {
    expect(unwrapEmptyLinks('[Belge https://example.com/a burada]()')).toBe(
      'Belge https://example.com/a burada',
    );
    expect(unwrapEmptyLinks('[www.example.com]() ve [a@example.com]()')).toBe(
      'www.example.com ve a@example.com',
    );
  });

  test('keeps the marks and the brackets inside the words', () => {
    expect(unwrapEmptyLinks('[**kalın** \\[1\\] *eğik* https://example.com/a]()')).toBe(
      '**kalın** \\[1\\] *eğik* https://example.com/a',
    );
    expect(unwrapEmptyLinks('[\\[ek\\] www.example.com]()')).toBe('\\[ek\\] www.example.com');
  });

  test('gives an address back without the escapes the wrapper let it carry', () => {
    expect(unwrapEmptyLinks('[see https://example.com/\\_next/a\\~b]()')).toBe(
      'see https://example.com/_next/a~b',
    );
  });

  test('is found in lists, quotes, tables and headings, each in its place', () => {
    const stored = [
      '## [www.a.com]()',
      '',
      '- [x@a.com]()',
      '',
      '> [bir www.b.com',
      '> iki]()',
      '',
      '| [www.c.com]() |',
      '| --- |',
    ].join('\n');
    expect(unwrapEmptyLinks(stored)).toBe(
      [
        '## www.a.com',
        '',
        '- x@a.com',
        '',
        '> bir www.b.com',
        '> iki',
        '',
        '| www.c.com |',
        '| --- |',
      ].join('\n'),
    );
  });

  test('takes off the mark of a line the editor keeps empty, and an address a person unlinked', () => {
    expect(unwrapEmptyLinks('[]()  \nbir')).toBe('  \nbir');
    expect(unwrapEmptyLinks('[www.a.com](<> "no-autolink")')).toBe('www.a.com');
  });

  test('leaves what a person typed in code, and every link that goes somewhere', () => {
    for (const kept of [
      '`[a]()`',
      '```\n[a]()\n```',
      '~~~\n[a]()\n~~~',
      '\\[a\\]\\(\\)',
      '[a](<https://example.com>) [](<https://example.com>)',
      'https://example.com/\\_a',
    ])
      expect(unwrapEmptyLinks(kept)).toBe(kept);
  });

  test('leaves a text too deep to read as it is', () => {
    const deep = `${'> '.repeat(200)}[www.a.com]()`;
    expect(unwrapEmptyLinks(deep)).toBe(deep);
  });
});
