/**
 * Every use the application makes of a size, a space, a line, a radius or a motion is on the proportional scale, or
 * is a debt the allow-list names and counts (D-387).
 *
 * The audit (`@purlay/tokens/scale-audit`) follows each class Tailwind builds and each declaration in the two
 * stylesheets to its token and its value. What it finds is exactly `scale-allowlist.json`: one more is a new
 * deviation, refused with its file and line; one fewer is a list to lower in the same change. CI's static job also
 * refuses a list that grew against the base branch (`scripts/scale-ratchet.ts`), so it only shrinks.
 */
import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import {
  allowListProblems,
  auditScale,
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

describe('the scale (D-387)', () => {
  test('every use is on it, or on the allow-list at exactly its count', async () => {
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
    const findings = auditScale({
      model: readModel(),
      generated: generatedStylesheets(),
      stylesheets: ['index.css', DASHBOARD_STYLESHEET].map((file) => ({
        file,
        text: readFileSync(join(root, file), 'utf8'),
      })),
      classes,
    });
    expect(findings.length).toBeGreaterThan(0);
    expect(allowListProblems(findings, allowList.uses)).toEqual([]);
  });

  test('every numeric constant the lint rule lets through is still there, so that list shrinks too', () => {
    for (const entry of allowList.constants) {
      const [file = '', name = ''] = entry.split(' ');
      const source = readFileSync(join(root, file), 'utf8');
      expect(source, entry).toMatch(new RegExp(`\\bconst ${name} = -?[\\d.]+;`));
    }
  });
});
