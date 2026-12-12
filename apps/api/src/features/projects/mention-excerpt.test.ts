import { describe, expect, test } from 'bun:test';
import { itemReferenceMarkdown } from '@purlay/markdown';
import { ITEM_MENTION_EXCERPT_MAX } from '@purlay/types';
import { mentionExcerpt } from './mention-excerpt';

const TARGET = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const PERSON = '33333333-3333-4333-8333-333333333333';
const target = itemReferenceMarkdown(TARGET, 'WEB-12');
const other = itemReferenceMarkdown(OTHER, 'WEB-7');
const length = (text: string): number => Array.from(text).length;

describe('the one line a "Mentioned in" row shows of the words that refer to an item', () => {
  test('a reference reads as the label its author typed, never as an address or a title', () => {
    const line = mentionExcerpt({
      body: `bkz. ${target} ve ${other}`,
      format: 'plain',
      targetId: TARGET,
      names: new Map(),
    });
    expect(line).toBe('bkz. WEB-12 ve WEB-7');
    expect(line).not.toContain('purlay:item');
  });

  test('a Markdown description is read as plain words on one line', () => {
    const line = mentionExcerpt({
      body: `# Başlık\n\n**Kalın** metin, ${target}\n\n- madde`,
      format: 'markdown',
      targetId: TARGET,
      names: new Map(),
    });
    expect(line).toBe('Başlık Kalın metin, WEB-12 madde');
  });

  test('a person mentioned is their name, and an unknown one is the bare mark', () => {
    const body = `<@${PERSON}> bak ${target} <@${OTHER}>`;
    expect(
      mentionExcerpt({
        body,
        format: 'plain',
        targetId: TARGET,
        names: new Map([[PERSON, 'Çağla Öz']]),
      }),
    ).toBe('@Çağla Öz bak WEB-12 @');
  });

  test('a long text is cut around the reference, on whole characters, with an ellipsis where it was cut', () => {
    const before = 'ğ'.repeat(400);
    const after = '😀'.repeat(400);
    const line = mentionExcerpt({
      body: `${before} ${target} ${after}`,
      format: 'plain',
      targetId: TARGET,
      names: new Map(),
    });
    expect(line).toContain('WEB-12');
    expect(line.startsWith('…')).toBe(true);
    expect(line.endsWith('…')).toBe(true);
    expect(length(line)).toBeLessThanOrEqual(ITEM_MENTION_EXCERPT_MAX + 2);
    expect(line).not.toMatch(
      /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u,
    );
  });

  test('a short text is whole, and a reference at the very start is not preceded by an ellipsis', () => {
    const line = mentionExcerpt({
      body: `${target} ${'a'.repeat(500)}`,
      format: 'plain',
      targetId: TARGET,
      names: new Map(),
    });
    expect(line.startsWith('WEB-12')).toBe(true);
    expect(line.endsWith('…')).toBe(true);
  });

  test('direction marks and zero-width characters are dropped, and line breaks are spaces', () => {
    const line = mentionExcerpt({
      body: `a‮b​ c\r\nd ${target}`,
      format: 'plain',
      targetId: TARGET,
      names: new Map(),
    });
    expect(line).toBe('ab c d WEB-12');
  });
});
