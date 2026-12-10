/**
 * The grammar of a reference to a work item (D-391): `[KEY-12](purlay:item/<id>)`, read the same by the server that indexes it and
 * the client that draws it as a chip. What is pinned here is where one is a reference and where it is only text.
 */
import { describe, expect, test } from 'bun:test';
import { parseMarkdown } from './parse';
import { excerptOf } from './plain';
import {
  itemReferenceMarkdown,
  itemReferencesInPlain,
  plainItemReferences,
  itemReferencesOf,
  itemReferenceUrl,
} from './item-references';

const A = '01938a6e-0000-7000-8000-000000000001';
const B = '01938a6e-0000-7000-8000-000000000002';
const ref = (id: string, label = 'WEB-12'): string => `[${label}](purlay:item/${id})`;

describe('a reference in Markdown', () => {
  test('is read as its own node, with the id and the label as typed', () => {
    expect(parseMarkdown(`see ${ref(A)} now`)).toEqual({
      type: 'root',
      children: [
        {
          type: 'paragraph',
          children: [
            { type: 'text', value: 'see ' },
            { type: 'itemReference', id: A, label: 'WEB-12' },
            { type: 'text', value: ' now' },
          ],
        },
      ],
    });
  });

  test('is found in emphasis, quotes, lists and tables, each id once and in order', () => {
    const text = [
      `*${ref(B)}* and ${ref(A)}`,
      `> ${ref(A)}`,
      `- ${ref(B, 'again')}`,
      '',
      '| a |',
      '|---|',
      `| ${ref(A)} |`,
    ].join('\n');
    expect(itemReferencesOf(parseMarkdown(text))).toEqual([B, A]);
  });

  test('is not one in code, in a fence, or escaped', () => {
    const text = [`\`${ref(A)}\``, '```', ref(B), '```', `\\${ref(A)}`].join('\n');
    expect(itemReferencesOf(parseMarkdown(text))).toEqual([]);
  });

  test('is not one with an id that is not a lower-case UUID, a path after it, or another scheme', () => {
    for (const url of [
      'purlay:item/not-a-uuid',
      `purlay:item/${A.toUpperCase()}`,
      `purlay:item/${A}/x`,
      `purlay:item/${A}?x=1`,
      `purlay:project/${A}`,
      `https://example.com/purlay:item/${A}`,
    ])
      expect(itemReferencesOf(parseMarkdown(`[WEB-1](${url})`))).toEqual([]);
  });

  test('that is not one keeps its label as text, as any link with an address nobody may open', () => {
    expect(excerptOf(`[WEB-1](purlay:item/nope) done`)).toBe('WEB-1 done');
  });

  test('reads in a one-line excerpt as its label', () => {
    expect(excerptOf(`fixed in ${ref(A)}`)).toBe('fixed in WEB-12');
  });

  test('has no tree when the body has none', () => {
    expect(itemReferencesOf(null)).toEqual([]);
  });
});

describe('a label written with marks', () => {
  test('reads as its words, the marks and a line break gone', () => {
    const tree = parseMarkdown(`[**WEB** _12_ ~~x~~ \`code\` a  \nb](purlay:item/${A})`);
    expect(tree?.children[0]).toEqual({
      type: 'paragraph',
      children: [{ type: 'itemReference', id: A, label: 'WEB 12 x code a b' }],
    });
  });
});

describe('writing one', () => {
  test('is the label with its brackets escaped, and the address', () => {
    expect(itemReferenceMarkdown(A, 'WEB-12')).toBe(ref(A));
    expect(itemReferenceMarkdown(A, 'a [b] c\\')).toBe(`[a \\[b\\] c\\\\](purlay:item/${A})`);
    expect(itemReferenceMarkdown(A, 'A_B*`x`')).toBe(`[A\\_B\\*\\\`x\\\`](purlay:item/${A})`);
    expect(itemReferenceUrl(A)).toBe(`purlay:item/${A}`);
  });

  test('round-trips through the parser, the label as it was written', () => {
    const label = 'a [b] *c* _d_ `e`';
    expect(parseMarkdown(itemReferenceMarkdown(A, label))).toEqual({
      type: 'root',
      children: [{ type: 'paragraph', children: [{ type: 'itemReference', id: A, label }] }],
    });
  });
});

describe('a reference in plain text (an item comment)', () => {
  test('is found by the same spelling, each id once and in order', () => {
    expect(itemReferencesInPlain(`${ref(B)}, ${ref(A)} and ${ref(B)}`)).toEqual([B, A]);
  });

  test('is not found with a bad id, a newline in the label, or a label past its bound', () => {
    expect(itemReferencesInPlain('[WEB-1](purlay:item/nope)')).toEqual([]);
    expect(itemReferencesInPlain(`[WEB\n1](purlay:item/${A})`)).toEqual([]);
    expect(itemReferencesInPlain(ref(A, 'x'.repeat(201)))).toEqual([]);
  });

  test('is told where each is, with its label, for a client that draws the comment', () => {
    const text = `see ${ref(A, 'WEB-1')} and ${ref(B, 'WEB-2')}`;
    expect(plainItemReferences(text)).toEqual([
      { start: 4, end: 4 + ref(A, 'WEB-1').length, label: 'WEB-1', id: A },
      {
        start: text.length - ref(B, 'WEB-2').length,
        end: text.length,
        label: 'WEB-2',
        id: B,
      },
    ]);
    expect(plainItemReferences('nothing here')).toEqual([]);
  });

  test('runs in linear time over a long text of near misses', () => {
    const text = '['.repeat(20_000) + `](purlay:item/${A}`;
    const started = performance.now();
    expect(itemReferencesInPlain(text)).toEqual([]);
    expect(performance.now() - started).toBeLessThan(200);
  });
});
