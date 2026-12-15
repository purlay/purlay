/**
 * A shadow utility draws beside a ring, never over it (#1805, D-419).
 *
 * Tailwind's `ring-*` and `inset-ring-*` are box shadows. A token shadow utility that wrote `box-shadow` whole erased them
 * whenever it came later in the stylesheet, so a Board card's hairline and its chosen and refused rings were never drawn.
 * Built by the real Tailwind from the real generated theme: each shadow utility must set `--tw-shadow` and write every layer a
 * ring utility writes, each of Tailwind's own with a transparent fallback, so a page with no Tailwind ring or shadow utility
 * (whose `@property` gives those layers their start) still draws the shadow.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compile } from 'tailwindcss';
import { shadowTokens } from './generated/names';
import { resolveStylesheet } from './vocabulary';

const directory = mkdtempSync(join(tmpdir(), 'tokens-shadow-layers-'));
afterAll(() => {
  rmSync(directory, { recursive: true, force: true });
});

const entry = join(directory, 'entry.css');
writeFileSync(
  entry,
  `@layer theme, base, components, utilities;
@import '@purlay/tokens/tokens.css' layer(theme);
@import '@purlay/tokens/theme.css';
@import 'tailwindcss/utilities.css' layer(utilities);
`,
);

const built = async (classes: readonly string[]): Promise<string> => {
  const compiler = await compile(readFileSync(entry, 'utf8'), {
    base: directory,
    loadStylesheet: (id) => {
      const path = resolveStylesheet(id);
      return Promise.resolve({
        path,
        base: path.slice(0, path.lastIndexOf('/')),
        content: readFileSync(path, 'utf8'),
      });
    },
  });
  return compiler.build([...classes]);
};

/** The declarations of one class's rule, by property. */
const ruleOf = (css: string, className: string): ReadonlyMap<string, string> => {
  const body = new RegExp(`\\.${className} \\{([^}]*)\\}`).exec(css)?.[1];
  if (body === undefined) throw new Error(`.${className} was not built`);
  return new Map(
    body
      .split(';')
      .map((declaration) => declaration.trim())
      .filter((declaration) => declaration !== '')
      .map((declaration) => {
        const colon = declaration.indexOf(':');
        return [declaration.slice(0, colon).trim(), declaration.slice(colon + 1).trim()];
      }),
  );
};

const TAILWIND_LAYERS = [
  '--tw-inset-shadow',
  '--tw-inset-ring-shadow',
  '--tw-ring-offset-shadow',
  '--tw-ring-shadow',
] as const;

const utilityOf = (token: string): string => `shadow-${token.replace(/^shadow-/, '')}`;

describe('a token shadow keeps the rings on its element', () => {
  test.each([...shadowTokens])(
    '%s sets the shadow layer and writes the ring layers',
    async (token) => {
      const utility = utilityOf(token);
      const css = await built([utility, 'ring-1', 'inset-ring']);
      const rule = ruleOf(css, utility);
      expect(rule.get('--tw-shadow')).toBe(`var(--${token})`);
      expect(rule.get('box-shadow')).toBe(
        [...TAILWIND_LAYERS.map((layer) => `var(${layer}, 0 0 #0000)`), 'var(--tw-shadow)'].join(
          ', ',
        ),
      );
    },
  );

  test('a ring utility draws the token shadow under its own ring, whichever rule comes later', async () => {
    const css = await built(['shadow-work-card', 'ring-1', 'ring-edge-container']);
    const ring = ruleOf(css, 'ring-1').get('box-shadow') ?? '';
    expect(ring).toContain('var(--tw-ring-shadow)');
    expect(ring.endsWith('var(--tw-shadow)')).toBe(true);
  });

  test('alone, with no Tailwind ring or shadow to register the layers, the shadow is still drawn', async () => {
    const css = await built(['shadow-work-card']);
    expect(css).not.toContain('@property --tw-ring-shadow');
    const layers = ruleOf(css, 'shadow-work-card').get('box-shadow') ?? '';
    for (const layer of TAILWIND_LAYERS) expect(layers).toContain(`var(${layer}, 0 0 #0000)`);
  });
});
