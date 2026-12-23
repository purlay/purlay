/**
 * A browser test that looks at the screen runs in every theme and width, any other in two projects, and the source says
 * which is which (`browser-look.ts`, `apps/web/browser-projects.ts`, D-495).
 */
import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { browserTests, wronglyTagged } from './browser-look';

const E2E = join(import.meta.dir, '../apps/web/e2e');

interface Project {
  readonly name: string;
  readonly colorScheme: string;
  readonly viewport: { readonly width: number };
  readonly takes: 'everything' | 'look';
}
/** What `apps/web` says of its projects, asked in a process of its own: that file is another area's (D-341). */
const ASK = `
const { BROWSER_PROJECTS, LOOK_ONLY } = await import('./browser-projects.ts');
console.log(JSON.stringify({ projects: BROWSER_PROJECTS, only: LOOK_ONLY.source }));`;
const asked = Bun.spawnSync(['bun', '--no-env-file', '-e', ASK], {
  cwd: join(import.meta.dir, '../apps/web'),
});
if (asked.exitCode !== 0) throw new Error(asked.stderr.toString());
const said = JSON.parse(asked.stdout.toString()) as {
  readonly projects: readonly Project[];
  readonly only: string;
};
const BROWSER_PROJECTS = said.projects;
const LOOK_ONLY = new RegExp(said.only);
const EVERYTHING = BROWSER_PROJECTS.filter(({ takes }) => takes === 'everything');
const LOOK = { tag: '@look', in: LOOK_ONLY };
const NAMES = EVERYTHING.map(({ name }) => name);

const suite = (): Map<string, string> =>
  new Map(
    readdirSync(E2E)
      .filter((name) => name.endsWith('.ts'))
      .map((name) => [name, readFileSync(join(E2E, name), 'utf8')]),
  );

describe('the browser tests', () => {
  test('each run where their class says: what looks is tagged, what is tagged looks, and none runs nowhere', () => {
    const tests = browserTests(suite());
    expect(tests.length).toBeGreaterThan(500);
    expect(wronglyTagged(tests, LOOK, NAMES)).toEqual([]);
  });
});

describe('the projects', () => {
  test('that take everything hold both themes and both widths between them', () => {
    const themes = new Set(BROWSER_PROJECTS.map(({ colorScheme }) => colorScheme));
    const widths = new Set(BROWSER_PROJECTS.map(({ viewport }) => viewport.width));
    expect(new Set(EVERYTHING.map(({ colorScheme }) => colorScheme))).toEqual(themes);
    expect(new Set(EVERYTHING.map(({ viewport }) => viewport.width))).toEqual(widths);
  });

  test('that take only what looks pick it by the tag, never by a title that holds its letters', () => {
    expect(LOOK_ONLY.test('chromium-light a.e2e.ts a card @look')).toBe(true);
    expect(LOOK_ONLY.test('chromium-light a.e2e.ts a card @look @slow')).toBe(true);
    expect(LOOK_ONLY.test('chromium-light a.e2e.ts @lookout is named')).toBe(false);
  });
});

describe('the rule', () => {
  const found = (body: string, helpers: Record<string, string> = {}): string[] =>
    wronglyTagged(
      browserTests(new Map([['a.e2e.ts', body], ...Object.entries(helpers)])),
      LOOK,
      NAMES,
    );

  test.each([
    ['a screenshot', "test('t', async ({ page }) => { await expect(page).toHaveScreenshot(); });"],
    ['axe', "test('t', async ({ expectNoAxe }) => { await expectNoAxe(); });"],
    [
      'a computed style',
      "test('t', async ({ page }) => { await page.evaluate(() => getComputedStyle(document.body).color); });",
    ],
    [
      'a computed style',
      "test('t', async ({ page }) => { await expect(page.locator('a')).toHaveCSS('color', 'red'); });",
    ],
    [
      'a colour scheme',
      "test('t', async ({ page }) => { await page.emulateMedia({ colorScheme: 'dark' }); });",
    ],
  ])('refuses %s in a test without the tag, and takes it with the tag', (why, body) => {
    expect(found(body)).toEqual([
      `a.e2e.ts:1 “t” looks at the screen (${why}): end its title with @look`,
    ]);
    expect(found(body.replace("'t'", "'t @look'"))).toEqual([]);
  });

  test.each([
    [
      'a helper of the file, through another',
      "const ink = (e) => getComputedStyle(e);\nconst read = () => ink(1);\ntest('t', async () => { read(); });",
      {},
    ],
    [
      'a helper of another file, under another name',
      "import { ink as read } from './paint';\ntest('t', async () => { read(); });",
      { 'paint.ts': 'export const ink = (e) => getComputedStyle(e);' },
    ],
    [
      'a hook of the block around it',
      "test.describe('d', () => {\n  test.beforeEach(async ({ expectNoAxe }) => { await expectNoAxe(); });\n  test('t', async () => {});\n});",
      {},
    ],
    [
      'the options of the block around it',
      "test.describe('d', () => {\n  test.use({ colorScheme: 'dark' });\n  test('t', async () => {});\n});",
      {},
    ],
    [
      'a loop that makes the tests',
      'for (const w of [1, 2]) {\n  test(`t ${w}`, async ({ expectNoAxe }) => { await expectNoAxe(); });\n}',
      {},
    ],
  ])('sees through %s', (_what, body, helpers) => {
    expect(found(body, helpers)).toHaveLength(1);
  });

  test('refuses the tag on a test that does not look, so that it does not spread', () => {
    expect(found("test('t @look', async ({ page }) => { await page.goto('/'); });")).toEqual([
      'a.e2e.ts:1 “t @look” has @look and nothing in it looks at the screen: take the tag off',
    ]);
  });

  test('a picture kept for a person, and what a hook of another block does, are not looking', () => {
    expect(
      found(
        "test.describe('d', () => {\n  test.beforeEach(async ({ expectNoAxe }) => { await expectNoAxe(); });\n});\ntest('t', async ({ page }) => { await page.screenshot({ path: 'a.png' }); });",
      ),
    ).toEqual([]);
  });

  test.each([
    ['in the test', "test('t', async ({}, info) => { SKIP });"],
    ['in a hook', "test.beforeAll(async ({}, info) => { SKIP });\ntest('t', async () => {});"],
    [
      'on the block',
      "test.describe('d', () => {\n  test.skip(() => test.info().project.name !== 'PROJECT', 'once');\n  test('t', async () => {});\n});",
    ],
  ])('refuses a test that a skip %s leaves in a project which does not take it', (_where, body) => {
    const only = (project: string): string =>
      body
        .replace('SKIP', "test.skip(info.project.name !== 'PROJECT', 'once');")
        .replace('PROJECT', project);
    expect(found(only('chromium-light'))).toHaveLength(1);
    expect(found(only('chromium-light'))[0]).toContain('runs nowhere');
    for (const name of NAMES) expect(found(only(name))).toEqual([]);
  });
});
