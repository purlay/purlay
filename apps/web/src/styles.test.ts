/**
 * The interface speaks the token vocabulary, and only that.
 *
 * That every class the code writes builds to a token, not to nothing and not to a raw value, is the design gate's
 * (`provenance.test.ts`, D-401), which reads the classes through every name and file they pass; the edge grammar
 * (D-188) is its measured report. What is left here:
 *
 * 1. the accent is a fill, never a text colour;
 * 2. the one stylesheet holds no literal colour, length or duration — it reads tokens like everything else;
 * 3. the page starts in the theme the tokens call the default.
 */
import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { __unstable__loadDesignSystem } from 'tailwindcss';
import { defaultTheme } from '@purlay/tokens';
import { contrastRatio } from '@purlay/tokens/contrast';
import { checkVocabulary, rawValueIn, resolveStylesheet } from '@purlay/tokens/vocabulary';

const root = new URL('.', import.meta.url).pathname;
const files = (extension: RegExp): readonly string[] =>
  readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && extension.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name));

/** Source the user can see: not tests, and not the test harness. */
const application = files(/\.tsx?$/).filter(
  (path) => !/\.test\.tsx?$/.test(path) && !relative(root, path).startsWith('testing/'),
);

/** The Overview dashboard's stylesheet, loaded with the Overview's code. */
const DASHBOARD_STYLESHEET = 'features/projects/dashboard/dashboard.css';

describe('the accent', () => {
  // `accent` is a fill: dark navy in both themes, so the words a dark page needs
  // are `accent-text` (D-110). A bare `text-accent` would draw navy on near-black,
  // and the way to make that impossible is for the class not to exist.
  test('is a fill, never a text colour', async () => {
    const problems = await checkVocabulary({
      entry: join(root, 'index.css'),
      resolve: resolveStylesheet,
      classes: [{ file: 'probe.tsx', line: 1, candidate: 'text-accent' }],
    });
    expect(problems).toHaveLength(1);
  });
});

describe('the stylesheet', () => {
  // Comments explain the rules; they are not rules, and quote what they forbid.
  const withoutComments = (path: string): string =>
    readFileSync(join(root, path), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const css = withoutComments('index.css');

  test('is the one place to look, beside the Overview dashboard’s own, which only the Overview loads', () => {
    expect(
      files(/\.css$/)
        .map((path) => relative(root, path))
        .toSorted(),
    ).toEqual([DASHBOARD_STYLESHEET, 'index.css']);
  });

  test('draws the hover of a bordered, white (secondary-looking) control with the secondary hover fill, and a ghost’s with the ghost one (D-400)', () => {
    const dashboard = withoutComments(DASHBOARD_STYLESHEET);
    expect(css).toMatch(/\[data-d~='opt'\]:hover \{[^}]*var\(--button-secondary-hover\)/);
    expect(dashboard).toMatch(/\[data-d~='dchip'\]:hover \{[^}]*var\(--button-secondary-hover\)/);
    expect(css).toMatch(/&:hover \{\s*background: var\(--button-hover\)/);
  });

  test('imports Tailwind in pieces, never its default theme', () => {
    const imports = [...css.matchAll(/@import\s+'([^']+)'/g)].map((match) => match[1]);
    expect(imports).toEqual([
      'tailwindcss/preflight.css',
      '@purlay/tokens/tokens.css',
      '@purlay/tokens/theme.css',
      'tailwindcss/utilities.css',
    ]);
    expect(css).not.toMatch(/@import\s+['"]tailwindcss['"]/);
    expect(css).not.toContain('tailwindcss/theme');
  });

  test('holds no literal colour, length or duration, nor does the dashboard’s', () => {
    const declarations = [css, withoutComments(DASHBOARD_STYLESHEET)].flatMap((text) => [
      ...text.matchAll(/^\s*([a-z-]+)\s*:\s*([^;{}]+);/gm),
    ]);
    expect(declarations.length).toBeGreaterThan(0);
    for (const [, property = '', value = ''] of declarations) {
      expect([property, rawValueIn(property, value.trim())]).toEqual([property, undefined]);
    }
  });
});

describe('the List’s hover well (D-458)', () => {
  const css = readFileSync(join(root, 'index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const tokens = readFileSync(resolveStylesheet('@purlay/tokens/tokens.css'), 'utf8');
  const AT_REST = /\[data-edits\]:hover:not\(\[data-editing\]\)::after \{[^}]*\}/;
  const LIGHT_TINT = new RegExp(
    String.raw`:root\[data-theme='light'\]\s+\.work-type\s+\[role='row'\]:not\(\[aria-selected='true'\], \[aria-current='true'\]\)\s+` +
      AT_REST.source,
  );
  /** The 4.5:1 floor of text (WCAG 1.4.3): an empty cell's hint is text. */
  const TEXT = 4.5;

  const tokenIn = (theme: string, name: string): string => {
    const block = tokens.split(`[data-theme='${theme}'] {`)[1]?.split('\n}')[0] ?? '';
    const value = new RegExp(String.raw`^\s*--${name}: ([^;]+);`, 'm').exec(block)?.[1];
    if (value === undefined) throw new Error(`no --${name} in the ${theme} theme`);
    return value;
  };
  const channels = (hex: string): number[] =>
    [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16));
  /** The translucent `rgba(r, g, b, a)` laid over an opaque `#rrggbb`, as the browser paints it. */
  const over = (tint: string, ground: string): string => {
    const [r = 0, g = 0, b = 0, alpha = 0] = [...tint.matchAll(/[\d.]+/g)].map((found) =>
      Number(found[0]),
    );
    const mixed = channels(ground).map((channel, index) =>
      Math.round([r, g, b][index]! * alpha + channel * (1 - alpha)),
    );
    return `#${mixed.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
  };

  test('is the table’s surface at rest, in forced colours a line, and under the pointer in light the hover tint', () => {
    expect(AT_REST.exec(css)?.[0]).toContain('background-color: var(--table-surface)');
    expect(LIGHT_TINT.exec(css)?.[0]).toContain('background-color: var(--tint-hover)');
  });

  test('is not the tint on a chosen row or the open one, nor in dark: they keep the surface', () => {
    const rules = [...css.matchAll(/[^{}]*\[data-edits\][^{}]*\{[^}]*\}/g)].map((rule) => rule[0]);
    const tinted = rules.filter((rule) => rule.includes('var(--tint-hover)'));
    expect(tinted).toHaveLength(1);
    expect(tinted[0]).toContain(":root[data-theme='light']");
    expect(tinted[0]).toContain("[aria-selected='true']");
    expect(tinted[0]).toContain("[aria-current='true']");
  });

  test('keeps an empty cell’s hint over 4.5:1 on the tint over the hovered row in light, and on the surface in both themes', () => {
    const hint = tokenIn('light', 'ink-tertiary');
    const tinted = over(tokenIn('light', 'tint-hover'), tokenIn('light', 'table-hover'));
    expect(tinted).toBe('#e1e3e7');
    expect(contrastRatio(hint, tinted)).toBeGreaterThanOrEqual(TEXT);
    for (const theme of ['light', 'dark']) {
      expect(
        contrastRatio(tokenIn(theme, 'ink-tertiary'), tokenIn(theme, 'table-surface')),
      ).toBeGreaterThanOrEqual(TEXT);
    }
  });

  test('is why a chosen row keeps the surface: the tint there would take the hint under 4.5:1', () => {
    const tinted = over(tokenIn('light', 'tint-hover'), tokenIn('light', 'table-selected-hover'));
    expect(contrastRatio(tokenIn('light', 'ink-tertiary'), tinted)).toBeLessThan(TEXT);
  });
});

describe('the coarse-pointer variant (D-440)', () => {
  // A comma in the one-line form of `@custom-variant` splits it: the second query was written out as a selector, which the
  // build drops, so a pointer that is coarse and can hover got none of the `coarse:` styles (#2245).
  const built = async (classes: string[]): Promise<readonly (string | null)[]> => {
    const entry = join(root, 'index.css');
    const design = await __unstable__loadDesignSystem(readFileSync(entry, 'utf8'), {
      base: root,
      loadStylesheet: (id) => {
        const path = resolveStylesheet(id);
        return Promise.resolve({ path, base: dirname(path), content: readFileSync(path, 'utf8') });
      },
    });
    return design.candidatesToCss(classes);
  };

  test('holds for a pointer that cannot hover and for a coarse one', async () => {
    const [css] = await built(['coarse:opacity-100']);
    expect(css).toContain('@media (hover: none), (pointer: coarse)');
    expect(css).not.toMatch(/^\s*\(pointer: coarse\)\s*\{/m);
  });

  // A hover's or a focus's selector weighs more than the variant's, which is a media query alone: where a coarse pointer can
  // hover, their narrower padding would put an end-aligned head's words under its chevron. No browser CI runs has such a
  // pointer, so what is built is read: the coarse room is important, and Width…'s, wider, is important and weighs more.
  test('keeps an end-aligned column head’s room for its chevron over a hover’s and a focus’s', async () => {
    const source = readFileSync(join(root, 'features/projects/views/column-head.tsx'), 'utf8');
    const classes = /const YIELDS =[\s\S]*?'(hover:[^'\n]+)';/.exec(source)?.[1]?.split(' ') ?? [];
    const css = await built(classes);
    const important = classes.filter((_, index) => css[index]?.includes('!important') === true);
    expect(important.toSorted()).toEqual([
      'coarse:pl-10!',
      'data-[width-mode]:pl-12!',
      'group-data-[width-mode]/head:pl-12!',
    ]);
    expect(css[classes.indexOf('data-[width-mode]:pl-12!')]).toContain('[data-width-mode] {');
  });
});

describe('the page', () => {
  test('starts in the theme the tokens call the default', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    expect(html).toContain(`data-theme="${defaultTheme}"`);
  });
});

describe('a field’s boundary (D-400)', () => {
  // A field's soft sides (`field-edge`, 1.6 to 2.4:1) are not its 3:1 boundary: its bottom edge is (WCAG 1.4.11). So every class
  // string that draws a field's soft edge draws the bottom edge with it, and every stylesheet rule does the same.
  const strings = application.flatMap((path) =>
    [...readFileSync(path, 'utf8').matchAll(/(['"`])((?:(?!\1).)*?)\1/gs)].map((found) => ({
      path: relative(root, path),
      text: found[2] ?? '',
    })),
  );
  const soft = /(^|\s)border-field-edge(\s|$)/;

  test('a class string with a field’s soft edge also draws its 3:1 bottom', () => {
    const drawn = strings.filter((one) => soft.test(one.text));
    expect(drawn.length).toBeGreaterThan(10);
    expect(
      drawn
        .filter((one) => !one.text.includes('border-b-field-edge-bottom'))
        .map((one) => one.path),
    ).toEqual([]);
  });

  test('a stylesheet rule with a field’s soft edge also draws its 3:1 bottom', () => {
    const rules = files(/\.css$/).flatMap((path) =>
      [...readFileSync(path, 'utf8').matchAll(/\{[^{}]*\}/g)].map((found) => ({
        path: relative(root, path),
        body: found[0],
      })),
    );
    const drawn = rules.filter((rule) => rule.body.includes('solid var(--field-edge)'));
    expect(drawn.length).toBeGreaterThan(0);
    expect(
      drawn
        .filter((rule) => !rule.body.includes('var(--field-edge-bottom)'))
        .map((rule) => rule.path),
    ).toEqual([]);
  });
});

describe('a structural selector', () => {
  // `x:last-child > *` makes the browser keep an invalidation set for every element whose last child can change: a menu
  // or a toast put into the body then restyles the whole page (~2,000 elements, 14 ms at 4× CPU, measured on the List).
  // Naming the subject (`:is(td,th)`) keeps the restyle to the elements it names.
  const universalAfterStructural = /(?:child|of-type)(?:\([^)]*\))?(?:>|\s+|_)\*/;

  test('never ends on a universal subject, in a class string or the stylesheets', () => {
    const classes = application.filter((path) =>
      [...readFileSync(path, 'utf8').matchAll(/\[&[^\]\s'"`]*\]/g)].some((found) =>
        universalAfterStructural.test(found[0]),
      ),
    );
    const sheets = files(/\.css$/).filter((path) =>
      universalAfterStructural.test(readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')),
    );
    expect([...classes, ...sheets].map((path) => relative(root, path))).toEqual([]);
  });
});
