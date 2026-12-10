/**
 * Every use the application makes of a size, a space, a line, a radius or a motion is on the proportional scale, or
 * is a debt the allow-list names and counts (D-387).
 *
 * The audit (`@purlay/tokens/scale-audit`) follows each class Tailwind builds and each declaration in the two
 * stylesheets to its token and its value. What it finds is exactly `scale-allowlist.json`: one more is a new
 * deviation, refused with its file and line; one fewer is a list to lower in the same change. CI's static job also
 * refuses a list that grew against the base branch (`bun run scale:ratchet`), so it only shrinks.
 */
import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import {
  allowListProblems,
  auditScale,
  type Finding,
  generatedStylesheets,
  parseAllowList,
  readModel,
  type ClassDeclarations,
} from '@purlay/tokens/scale-audit';
import { MARKERS, classesIn, loadDeclarations, resolveStylesheet } from '@purlay/tokens/vocabulary';

const root = new URL('.', import.meta.url).pathname;
const sources = readdirSync(root, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name))
  .map((entry) => join(entry.parentPath, entry.name))
  .filter((path) => !/\.test\.tsx?$/.test(path) && !relative(root, path).startsWith('testing/'));

/** The Overview dashboard's one class is its stylesheet, which the audit reads as a stylesheet. */
const DASHBOARD_STYLESHEET = 'features/projects/dashboard/dashboard.css';
const DASHBOARD_CLASS = 'work-dash';

const allowList = parseAllowList(
  readFileSync(new URL('../scale-allowlist.json', import.meta.url), 'utf8'),
);

/** The audit of the whole application, run once for the tests that read it. */
const runAudit = async (): Promise<readonly Finding[]> => {
  const declarationsOf = await loadDeclarations(join(root, 'index.css'), resolveStylesheet);
  const classes: ClassDeclarations[] = sources
    .flatMap((path) => classesIn(relative(root, path), readFileSync(path, 'utf8')))
    .filter(
      (use) =>
        use.dynamic !== true && !MARKERS.test(use.candidate) && use.candidate !== DASHBOARD_CLASS,
    )
    .map((use) => ({
      file: use.file,
      line: use.line,
      declarations: declarationsOf(use.candidate),
    }));
  // A check that found nothing proves nothing (CONTRIBUTING §6.4).
  expect(classes.length).toBeGreaterThan(1000);
  return auditScale({
    model: readModel(),
    generated: generatedStylesheets(),
    stylesheets: ['index.css', DASHBOARD_STYLESHEET].map((file) => ({
      file,
      text: readFileSync(join(root, file), 'utf8'),
    })),
    classes,
  });
};
let audited: Promise<readonly Finding[]> | undefined;
const audit = (): Promise<readonly Finding[]> => (audited ??= runAudit());

describe('the scale (D-387)', () => {
  test('every use is on it, or on the allow-list at exactly its count', async () => {
    const findings = await audit();
    expect(findings.length).toBeGreaterThan(0);
    expect(allowListProblems(findings, allowList.uses)).toEqual([]);
  });

  // Migration step 5 (#1694): widths and heights on the 4px grid.
  test('draws every width and height on the grid but two skeletons', async () => {
    const boxes = (await audit())
      .filter((finding) => finding.key.includes(' dimension '))
      .map((finding) => `${finding.file} ${finding.key}`);
    expect([...new Set(boxes)].sort()).toEqual([
      // A skeleton as tall as what it stands for, whose rules and hairlines are 1 and 2px (U1-H4).
      `${DASHBOARD_STYLESHEET} off-scale dimension 206px`,
      `${DASHBOARD_STYLESHEET} off-scale dimension 73px`,
    ]);
  });

  // Migration step 6 (#1694): the 6 and 10px half steps fold onto 4, 8 and 12.
  test('spaces nothing by 6 or 10px but the bleeds whose negative the ratchet cannot move', async () => {
    const halfSteps = (await audit())
      .filter((finding) => / -?(6|10)px$/.test(finding.key) && !finding.key.includes(' radius '))
      .map((finding) => finding.file);
    expect([...new Set(halfSteps)].sort()).toEqual([
      // A fill or a hover drawn past the column its words line up with: the negative and its padding are one pair.
      DASHBOARD_STYLESHEET,
      'features/projects/description-editor.tsx',
      'features/projects/item-comments.tsx',
      'features/projects/item-fields.tsx',
      // The phone crumb drawn up into the page's top padding.
      'features/projects/project-head.tsx',
      // The view options' button drawn into its tab's end.
      'features/projects/views/view-bar.tsx',
    ]);
  });

  test('every numeric constant the lint rule lets through is still there, so that list shrinks too', () => {
    for (const entry of allowList.constants) {
      const [file = '', name = ''] = entry.split(' ');
      const source = readFileSync(join(root, file), 'utf8');
      expect(source, entry).toMatch(new RegExp(`\\bconst ${name} = -?[\\d.]+;`));
    }
  });
});
