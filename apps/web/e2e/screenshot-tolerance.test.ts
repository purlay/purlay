/**
 * A screenshot comparison that cannot see a token step is not a visual test (#1830).
 *
 * `toHaveScreenshot` counts a pixel as different only past its per-pixel colour `threshold`, a YIQ distance Playwright
 * defaults to 0.2. At that default the Board's dark well went from `board-tint-neutral` to `board-well` (D-421) across
 * 30 % of `board.png` and the comparison counted none of it; the count moved into its pill (D-418) was counted, 739
 * pixels, and passed under the suite's share of 1 987. The baseline passed while it showed the Board before both. This
 * holds the projects pictures' tolerance (`screenshot-tolerance.ts`, over the suite's own options in `playwright.config.ts`) to steps the Board draws, through Playwright's own comparator, so loosening it fails
 * here rather than in a stale picture nobody notices.
 */
import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import config from '../playwright.config';
import { STILL, TOKEN_STEP } from './screenshot-tolerance';

interface Screenshot {
  readonly threshold?: number;
  readonly maxDiffPixels?: number;
  readonly maxDiffPixelRatio?: number;
}

interface Png {
  readonly data: Buffer;
}

interface PngModule {
  readonly PNG: {
    new (options: { width: number; height: number }): Png;
    readonly sync: { write: (png: Png) => Buffer };
  };
}

type Comparator = (
  actual: Buffer,
  expected: Buffer,
  options: Screenshot,
) => { readonly errorMessage: string } | null;

// The comparator `toHaveScreenshot` itself runs, from the Playwright the web app's tests resolve: not a copy of its maths.
const WEB = join(import.meta.dir, '..');
const fromWeb = createRequire(join(WEB, 'package.json'));
const fromTest = createRequire(fromWeb.resolve('@playwright/test/package.json'));
const fromPlaywright = createRequire(fromTest.resolve('playwright/package.json'));
const compare = (
  fromPlaywright('playwright-core/lib/coreBundle') as {
    utils: { getComparator: (mimeType: string) => Comparator };
  }
).utils.getComparator('image/png');
const { PNG } = fromPlaywright('playwright-core/lib/utilsBundle') as PngModule;

const suite = (config.expect?.toHaveScreenshot ?? {}) as Screenshot;
const TOLERANCES = [
  ['TOKEN_STEP', { ...suite, ...TOKEN_STEP }],
  ['STILL', { ...suite, ...STILL }],
] as const;

interface Token {
  readonly name: string;
  readonly value: unknown;
}

/** Every token of `tokens.json` with a value per theme, wherever its family keeps it. */
const themed = ((): readonly Token[] => {
  const found: Token[] = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (typeof node !== 'object' || node === null) return;
    if ('name' in node && 'value' in node && typeof node.name === 'string') {
      found.push({ name: node.name, value: node.value });
    }
    Object.values(node).forEach(walk);
  };
  walk(JSON.parse(readFileSync(join(WEB, '../../packages/tokens/tokens.json'), 'utf8')));
  return found;
})();

/** A token's literal colour in a theme; one written as an alias is refused, since this draws it. */
const colour = (name: string, theme: string): string => {
  const value: unknown = themed.find((token) => token.name === name)?.value;
  const written =
    typeof value === 'object' && value !== null
      ? (value as Record<string, unknown>)[theme]
      : undefined;
  if (typeof written !== 'string' || !/^#[0-9a-f]{6}$/i.test(written)) {
    throw new Error(`${name} has no literal ${theme} colour`);
  }
  return written;
};

// The Board's picture: the wide window's `main` (1104 by 900).
const WIDTH = 1104;
const HEIGHT = 900;

/** A picture of one ground, its first `count` pixels (from the top) recoloured to another. */
const picture = (ground: string, recoloured: string, count: number): Buffer => {
  const png = new PNG({ width: WIDTH, height: HEIGHT });
  const rgba = (hex: string): number[] => [
    ...[1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)),
    255,
  ];
  const [below, above] = [rgba(ground), rgba(recoloured)];
  for (let pixel = 0; pixel < WIDTH * HEIGHT; pixel += 1) {
    png.data.set(pixel < count ? above : below, pixel * 4);
  }
  return PNG.sync.write(png);
};

/** Twice the pixels the suite's share lets differ: a surface plainly larger than its tolerance. */
const SURFACE = Math.round(2 * WIDTH * HEIGHT * (suite.maxDiffPixelRatio ?? 0));
/** A mark's worth of pixels: a count, a chevron, a glyph moved. */
const MARK = 100;

const STEPS = [
  // The step that went unseen: the dark well moved a step below the page (D-421, #1820).
  ['the dark Board well, D-418 to D-421', 'board-tint-neutral', 'board-well', 'dark'],
  // The light well on the white page it stands on (D-418), also nearer than 0.2.
  ['the light Board well on its page', 'table-page', 'board-well', 'light'],
] as const;

describe('the projects pictures see a token step', () => {
  test.each(TOLERANCES)('%s: a picture unchanged is the same picture', (_, options) => {
    const well = colour('board-well', 'dark');
    expect(compare(picture(well, well, 0), picture(well, well, 0), options)).toBeNull();
  });

  for (const [name, options] of TOLERANCES) {
    test.each(STEPS)(
      `${name}: %s, recoloured over twice the suite's share, fails`,
      (_, before, after, theme) => {
        const was = colour(before, theme);
        const is = colour(after, theme);
        expect(was).not.toBe(is);
        const verdict = compare(picture(was, is, SURFACE), picture(was, was, SURFACE), options);
        expect(verdict?.errorMessage ?? 'passed').toContain(`${String(SURFACE)} pixels`);
      },
    );
  }

  test.each(STEPS)('STILL: %s, recoloured on a mark alone, fails', (_, before, after, theme) => {
    const was = colour(before, theme);
    const verdict = compare(picture(was, colour(after, theme), MARK), picture(was, was, MARK), {
      ...suite,
      ...STILL,
    });
    expect(verdict?.errorMessage ?? 'passed').toContain(`${String(MARK)} pixels`);
  });

  test('the Board, the List and the New project dialog are still pictures', () => {
    const spec = readFileSync(join(WEB, 'e2e/visual-projects.e2e.ts'), 'utf8');
    for (const name of ['board.png', 'list.png', 'new-project.png']) {
      expect(spec).toContain(`'${name}', STILL`);
    }
  });

  test('no spec sets its own colour threshold', () => {
    const setting = readdirSync(join(WEB, 'e2e'), { recursive: true, encoding: 'utf8' })
      .filter((path) => path.endsWith('.ts'))
      .filter((path) => !path.endsWith('screenshot-tolerance.ts'))
      .filter((path) => /\bthreshold\s*:/.test(readFileSync(join(WEB, 'e2e', path), 'utf8')));
    expect(setting).toEqual([]);
  });
});
