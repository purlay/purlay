import { describe, expect, test } from 'bun:test';
import { literalWebLinks } from './literal-web-links';
import { MARKDOWN_RUN_MAX } from './scan';

describe('literal web addresses in chat', () => {
  test('keeps exact offsets for repeated addresses, balanced parentheses and query strings', () => {
    const text =
      '🧭 a@b.com www.example.org (https://example.com/a_(b)), then https://example.com/a_(b) or http://example.org/?a=1&b=2.';
    const links = literalWebLinks(text);
    expect(links.map(({ start, end }) => text.slice(start, end))).toEqual([
      'https://example.com/a_(b)',
      'https://example.com/a_(b)',
      'http://example.org/?a=1&b=2',
    ]);
    expect(links.map(({ href }) => href.href)).toEqual(
      links.map(({ start, end }) => text.slice(start, end)),
    );
  });
  test('leaves incomplete addresses, other schemes and over-limit runs alone', () => {
    for (const text of [
      'https://',
      'javascript:alert(1)',
      'only text',
      'https://' + 'a'.repeat(MARKDOWN_RUN_MAX + 1),
    ])
      expect(literalWebLinks(text)).toEqual([]);
  });
});
