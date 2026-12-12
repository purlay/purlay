/**
 * The interface speaks the token vocabulary, and only that.
 *
 * Three claims, each checked against the real application rather than a sample:
 *
 * 1. every class the code writes down exists in the vocabulary and builds to a
 *    token, not to a raw value — so a typo, a palette colour and a bare `z-50`
 *    fail here, not in a user's browser;
 * 2. the one stylesheet holds no literal colour, length or duration — it reads
 *    tokens like everything else;
 * 3. the page starts in the theme the tokens call the default.
 *
 * What lint cannot see (a class that Tailwind builds from a bare number) and what
 * the type checker cannot see (a class that is a typo) are exactly what 1 is for.
 */
import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { defaultTheme } from '@purlay/tokens';
import {
  checkVocabulary,
  classesIn,
  rawValueIn,
  resolveStylesheet,
} from '@purlay/tokens/vocabulary';

const root = new URL('.', import.meta.url).pathname;
const files = (extension: RegExp): readonly string[] =>
  readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && extension.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name));

/** Source the user can see: not tests, and not the test harness. */
const application = files(/\.tsx?$/).filter(
  (path) => !/\.test\.tsx?$/.test(path) && !relative(root, path).startsWith('testing/'),
);

/** The Overview dashboard's stylesheet, loaded with the Overview's code, and the one class it defines. */
const DASHBOARD_STYLESHEET = 'features/projects/dashboard/dashboard.css';
const DASHBOARD_CLASS = 'work-dash';

describe('the application’s classes', () => {
  test('are all in the token vocabulary, and none builds to a raw value', async () => {
    const classes = application.flatMap((path) =>
      classesIn(relative(root, path), readFileSync(path, 'utf8')),
    );
    // A check that found nothing proves nothing (CONTRIBUTING §6.4): the shell
    // alone writes down classes, so an empty list means the extraction broke.
    expect(classes.length).toBeGreaterThan(0);
    const problems = await checkVocabulary({
      entry: join(root, 'index.css'),
      resolve: resolveStylesheet,
      classes: classes.filter((use) => use.candidate !== DASHBOARD_CLASS),
    });
    expect(problems).toEqual([]);
    // The dashboard's class is its own stylesheet's, judged there by the same rule.
    const dashboard = classes.filter((use) => use.candidate === DASHBOARD_CLASS);
    expect(dashboard.length).toBeGreaterThan(0);
    expect(
      await checkVocabulary({
        entry: join(root, DASHBOARD_STYLESHEET),
        resolve: resolveStylesheet,
        classes: dashboard,
      }),
    ).toEqual([]);
  });
});

describe('the edges (D-188)', () => {
  // One grammar for a line: at rest `border-subtle` (a card, a divider) or `border-strong` (a control the
  // line is the only cue for); hover changes the *fill*, never the line; selected is `accent`, a fault is
  // `danger`. A line that darkens on hover in one place and goes blue in another is the inconsistency this
  // refuses, so the few hover edges that exist are named, and a new one has to be added here on purpose.
  const HOVER_EDGES = new Set([
    'hover:border-accent-hover',
    'group-hover:border-nav-hover',
    // The composer's one fine line firms a hair under the pointer: the product's only box you type in.
    'hover:border-composer-hover',
    // The approved Projects design (2026-11-30, spec §1.4.1, §5): a secondary button's soft edge firms under the pointer,
    // with its fill (D-400: of the containers' family); the board's card does the same with its raised shadow.
    'hover:border-button-edge-hover',
    // A Projects field finds its edge a step firmer under the pointer (D-400); chat's fields answer with their fill (D-188).
    'hover:border-field-edge-hover',
    // A field's 3:1 bottom edge holds under the pointer, where its soft sides firm (D-400); the composer's too.
    'hover:border-b-field-edge-bottom',
    'hover:border-edge-strong',
  ]);
  /** An edge colour that depends on hover, on a group's or a peer's hover too, whichever sides it draws. */
  const hoverEdge = (name: string): boolean => /(^|[:-])hover:border-/.test(name);
  /**
   * An edge drawn in the ink colour, with any variant before it. The muted ink is not it: it is the
   * grey of the away ring (D-257), which reads on a surface where the faint border tokens do not.
   */
  const inkEdge = (name: string): boolean => /(^|:)border(-[trblxy])?-ink(?!-muted)/.test(name);
  const classes = application
    .flatMap((path) => classesIn(relative(root, path), readFileSync(path, 'utf8')))
    .map((found) => found.candidate);

  test('the classes were found at all, and so are the hover edges that are named', () => {
    expect(classes.some((name) => name === 'border-hairline')).toBe(true);
    // A filter that matches nothing proves nothing (CONTRIBUTING §6.4): each exemption is really there.
    for (const named of HOVER_EDGES) expect(classes, named).toContain(named);
  });

  test('the filters see what they are for', () => {
    for (const name of [
      'hover:border-ink-muted',
      'group-hover:border-danger',
      'peer-hover:border-accent',
      'hover:border-b-accent',
      'md:hover:border-border-strong',
    ]) {
      expect(hoverEdge(name), name).toBe(true);
    }
    for (const name of ['border-accent', 'hover:bg-surface-200', 'hover:text-ink']) {
      expect(hoverEdge(name), name).toBe(false);
    }
    for (const name of [
      'border-ink',
      'border-b-ink',
      'hover:border-ink',
      'max-narrow:border-t-ink',
    ]) {
      expect(inkEdge(name), name).toBe(true);
    }
    for (const name of ['border-border-strong', 'border-accent', 'border-ink-muted']) {
      expect(inkEdge(name), name).toBe(false);
    }
  });

  test('no edge changes colour on hover except the two that are named', () => {
    expect(classes.filter((name) => hoverEdge(name) && !HOVER_EDGES.has(name))).toEqual([]);
  });

  test('no edge is the ink colour: selected is the accent, not black', () => {
    expect(classes.filter(inkEdge)).toEqual([]);
  });
});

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
