/** An item's words made for elsewhere (D-524): the git branch it is worked on, and the item as Markdown. */
import { describe, expect, test } from 'bun:test';
import { BRANCH_NAME_MAX, branchNameOf, itemMarkdown } from './item-words';

const OTHER = '01938a6e-0000-7000-8000-000000000001';
const addressOf = (itemId: string): string => `https://team.example/i/${itemId}`;

test('a description’s bare address is copied as words, not as a link to nowhere (#3048)', () => {
  expect(
    itemMarkdown(
      { key: 'KMY-7', title: 'Belge', body: '[Belge https://example.com/a burada]()' },
      addressOf,
    ),
  ).toBe('# KMY-7 Belge\n\nBelge https://example.com/a burada');
});

describe('an item’s branch name', () => {
  test('is its key and its title in plain small letters, Turkish ones included', () => {
    expect(branchNameOf('KMY-7', 'Ödeme ekranı IĞDIR’da açılmıyor: çöküş!')).toBe(
      'kmy-7-odeme-ekrani-igdir-da-acilmiyor-cokus',
    );
  });

  test('spells the letters that are no plain one with a mark', () => {
    expect(branchNameOf('KMY-7', 'Straße Łódź Ærø Þór')).toBe('kmy-7-strasse-lodz-aero-thor');
  });

  test('is what git takes, whatever the title holds', () => {
    expect(branchNameOf('KMY-7', '  ../..@{x}~^:?*[\\ .lock/ -- 🚀 ')).toBe('kmy-7-x-lock');
    expect(branchNameOf('KMY-7', 'fix: a/b\tand\nc')).toBe('kmy-7-fix-a-b-and-c');
  });

  test('is the key alone where the title has no Latin letter or digit', () => {
    expect(branchNameOf('KMY-7', '支払い 🚀')).toBe('kmy-7');
  });

  test('is cut at a word, and within a word only where the first one is too long', () => {
    const long = branchNameOf('KMY-7', 'word '.repeat(40));
    expect(long.length).toBeLessThanOrEqual(BRANCH_NAME_MAX);
    expect(long).toMatch(/^kmy-7(-word)+$/);
    const one = branchNameOf('KMY-7', 'a'.repeat(200));
    expect(one).toBe(`kmy-7-${'a'.repeat(BRANCH_NAME_MAX - 'kmy-7-'.length)}`);
  });

  test('keeps a title that fits exactly', () => {
    const words = 'a'.repeat(BRANCH_NAME_MAX - 'kmy-7-'.length);
    expect(branchNameOf('KMY-7', words)).toBe(`kmy-7-${words}`);
  });
});

describe('an item as Markdown', () => {
  test('is its key and title as a heading, then its description as it is written', () => {
    expect(
      itemMarkdown({ key: 'KMY-7', title: 'Release', body: '- [ ] tag\n- [x] notes' }, addressOf),
    ).toBe('# KMY-7 Release\n\n- [ ] tag\n- [x] notes');
  });

  test('is the heading alone with no description, and has no key in no project', () => {
    expect(itemMarkdown({ key: '', title: 'Buy tea', body: '' }, addressOf)).toBe('# Buy tea');
  });

  test('keeps a title’s own characters from being read as marks', () => {
    expect(
      itemMarkdown({ key: 'KMY-7', title: '*Fix* `a_b` [x] <b> \\', body: '' }, addressOf),
    ).toBe('# KMY-7 \\*Fix\\* \\`a\\_b\\` \\[x\\] \\<b\\> \\\\');
  });

  test('gives a reference to an item the address that opens it, and leaves what only looks like one', () => {
    const body = `see [KMY-1](purlay:item/${OTHER}) and [a](purlay:item/nobody) and [b](https://x.example)`;
    expect(itemMarkdown({ key: 'KMY-7', title: 'T', body }, addressOf)).toBe(
      `# KMY-7 T\n\nsee [KMY-1](${addressOf(OTHER)}) and [a](purlay:item/nobody) and [b](https://x.example)`,
    );
  });

  test('leaves an address written as code as it is', () => {
    const body = `\`[KMY-1](purlay:item/${OTHER})\``;
    expect(itemMarkdown({ key: 'KMY-7', title: 'T', body }, addressOf)).toBe(
      `# KMY-7 T\n\n${body}`,
    );
  });
});
