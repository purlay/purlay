/**
 * The tab's icon is the one picture of the brand the page cannot paint with a token: a browser reads it
 * outside the document, where no custom property reaches. It is the owner's small drawing of the mark, which
 * `scripts/app-icons.ts` writes (D-485); this holds the picture to what a tab strip needs of it, light or dark,
 * and the dot to the token it copies.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

interface Token {
  readonly name: string;
  readonly value: string | Readonly<Record<string, string>>;
}

const tokens = (
  JSON.parse(
    readFileSync(new URL('../../../packages/tokens/tokens.json', import.meta.url), 'utf8'),
  ) as {
    readonly color: { readonly tokens: readonly Token[] };
  }
).color.tokens;
const favicon = readFileSync(new URL('../public/favicon.svg', import.meta.url), 'utf8');
const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

/** Every colour a picture names, lower-cased. */
const coloursOf = (svg: string): Set<string> =>
  new Set((svg.match(/#[0-9a-f]{3,8}\b/gi) ?? []).map((colour) => colour.toLowerCase()));

describe('the favicon', () => {
  test('stands on nothing: the tab strip is its ground', () => {
    expect(favicon).not.toContain('<rect');
    expect(favicon.match(/<path /g)).toHaveLength(3);
  });

  test('gives each shape a colour of its own for a light tab strip and for a dark one', () => {
    const light = [...favicon.matchAll(/<path class="(\w)" fill="(#[0-9a-f]{6})"/g)];
    expect(light).toHaveLength(3);
    const scheme =
      /@media \(prefers-color-scheme:dark\)\{(.*?)\}<\/style>/.exec(favicon)?.[1] ?? '';
    for (const [, name, colour] of light) {
      const dark = new RegExp(`\\.${name ?? ''}\\{fill:(#[0-9a-f]{6})`).exec(scheme)?.[1];
      expect(dark).toBeDefined();
      expect(dark).not.toBe(colour);
    }
  });

  test('stays small, because it comes with every page', () => {
    expect(Buffer.byteLength(favicon)).toBeLessThanOrEqual(2048);
  });

  test('is what the shell links, so no browser asks for a /favicon.ico that is not there', () => {
    expect(index).toContain('<link rel="icon" type="image/svg+xml" href="/favicon.svg" />');
  });
});

/** Every value a token has, in any theme. */
const anyOf = (name: string): string[] => {
  const token = tokens.find((candidate) => candidate.name === name);
  if (token === undefined) throw new Error(`no colour token named ${name}`);
  return typeof token.value === 'string' ? [token.value] : Object.values(token.value);
};

describe('the favicon while something needs the person (D-148)', () => {
  const waiting = readFileSync(new URL('../public/favicon-waiting.svg', import.meta.url), 'utf8');

  test('is the favicon, drawn the same, with a dot at its corner', () => {
    const drawn = favicon.trim().replace(/^<svg[^>]*>|<\/svg>$/g, '');
    expect(waiting).toContain(`<g mask="url(#m)">${drawn}</g>`);
  });

  test('the dot is danger, and the mark is cut away round it so that it stands off', () => {
    const circles = [
      ...waiting.matchAll(/<circle cx="(\d+)" cy="(\d+)" r="(\d+)" fill="(#[0-9a-f]+)"/g),
    ].map(([, x, y, r, fill]) => ({ at: `${x ?? ''} ${y ?? ''}`, r: Number(r), fill }));
    const [clear, dot] = circles;
    expect(circles).toHaveLength(2);
    expect(clear?.at).toBe(dot?.at ?? '');
    expect(clear?.r).toBeGreaterThan(dot?.r ?? Infinity);
    expect(anyOf('danger')).toContain(dot?.fill ?? '');
  });

  test("holds no colour that is not the mark's, danger's or the mask's", () => {
    const allowed = new Set([...coloursOf(favicon), ...anyOf('danger'), '#fff', '#000']);
    for (const colour of coloursOf(waiting)) expect(allowed).toContain(colour);
  });
});
