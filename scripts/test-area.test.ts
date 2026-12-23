import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  AREAS,
  areaDirectory,
  areaOfTest,
  needsServices,
  ownerOf,
  parseArea,
  readFloor,
  runsAlone,
  testFilesOnDisk,
  withoutFloor,
} from './test-area';

describe('which area a run is', () => {
  test('no variable, or an empty one, is the whole suite as before', () => {
    expect(parseArea(undefined)).toBeUndefined();
    expect(parseArea('')).toBeUndefined();
  });

  test.each(AREAS)('%s is an area', (area) => {
    expect(parseArea(area)).toBe(area);
  });

  test.each(['Web', 'api ', 'packages', 'all', '1/4', 'web,api'])(
    'refuses "%s": a run that ran everything or nothing would report a pass for the wrong suite',
    (value) => {
      expect(() => parseArea(value)).toThrow(
        'PURLAY_TEST_AREA must be one of web, scripts, api, projects',
      );
    },
  );

  test('an area writes where the check looks, under the git-ignored coverage directory', () => {
    expect(areaDirectory('api')).toBe('coverage/area-api');
    expect(readFileSync('.gitignore', 'utf8')).toMatch(/^coverage\/$/m);
  });

  test('only the web area runs with no service', () => {
    expect(AREAS.filter((area) => !needsServices(area))).toEqual(['web']);
  });
});

describe('who owns a path', () => {
  test.each([
    ['apps/web/src/a.test.tsx', 'web'],
    ['apps/web/scripts/pdf-assets.test.ts', 'web'],
    ['apps/api/src/a.integration.test.ts', 'api'],
    ['apps/api/src/a-new-folder/a.ts', 'api'],
    ['apps/api/src/features/chat/a.ts', 'api'],
    ['apps/api/src/features/projects/a.ts', 'projects'],
    ['packages/markdown/src/engine.ts', 'projects'],
    ['packages/db/src/client.ts', 'projects'],
    ['scripts/ci-gate.test.ts', 'scripts'],
  ] as const)('%s belongs to %s', (path, area) => {
    expect(ownerOf(path)).toBe(area);
  });

  test.each([
    'eslint.config.mjs',
    '../../../../tmp/purlay-mutations-at-x/scripts/mutations/a.ts',
    'apps/other/a.ts',
    'docs/a.test.ts',
  ])('%s belongs to no area, and is judged where it is loaded', (path) => {
    expect(ownerOf(path)).toBeUndefined();
  });
});

/**
 * The suite is divided by area, and the division must leave nothing out and run nothing twice: a test file that
 * belonged to no area would be run by no job, and CI would pass without it.
 */
describe('the areas are the whole suite', () => {
  const files = testFilesOnDisk();
  const of = (area: string): string[] => files.filter((file) => areaOfTest(file) === area);
  /** Every file under a directory that Bun could take for a test: by its language alone, not by how a test is named. */
  const sourcesUnder = (directory: string): string[] =>
    readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      const path = `${directory}/${entry.name}`;
      if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : sourcesUnder(path);
      return /\.[cm]?[jt]sx?$/.test(entry.name) ? [path] : [];
    });

  test('every test file on disk belongs to an area', () => {
    expect(files.filter((file) => areaOfTest(file) === undefined)).toEqual([]);
  });

  test('no test file belongs to two areas, and the areas together are every file', () => {
    const lists = AREAS.map(of);
    const union = lists.flat();
    expect(new Set(union).size).toBe(union.length);
    expect([...union].sort()).toEqual(files);
  });

  test('every area has tests to run', () => {
    for (const area of AREAS) expect(of(area).length).toBeGreaterThan(0);
  });

  test('a test file of an area is run in that area and not in another, wherever it sits', () => {
    expect(of('web')).toContain('apps/web/scripts/pdf-assets.test.ts');
    expect(of('scripts')).not.toContain('apps/web/scripts/pdf-assets.test.ts');
    expect(of('projects')).toContain('packages/markdown/src/engine.test.ts');
    expect(of('scripts')).toContain('scripts/test-area.test.ts');
  });

  // The count that matters is Bun's: it finds the files by its own rules, and the areas must name the same ones. It
  // finds them by name, so it is asked over a tree of empty files with every source’s name: over the real ones it
  // loads each file it finds, fifteen seconds of every suite's imports to count them, past its limit on a slow runner (#2119).
  test('Bun finds exactly as many test files as the areas name', () => {
    const tree = mkdtempSync(join(tmpdir(), 'test-areas-'));
    try {
      const roots = [...new Set(files.map((file) => file.split('/')[0] ?? ''))];
      const sources = roots.flatMap(sourcesUnder);
      for (const directory of new Set(sources.map((name) => dirname(name))))
        mkdirSync(join(tree, directory), { recursive: true });
      for (const name of sources) writeFileSync(join(tree, name), '');
      const found = (args: readonly string[]): string | undefined => {
        const done = Bun.spawnSync(['bun', '--no-env-file', 'test', ...args], {
          cwd: tree,
          env: { PATH: process.env['PATH'] ?? '', HOME: process.env['HOME'] ?? '' },
        });
        return /across (\d+) files/.exec(`${done.stdout.toString()}${done.stderr.toString()}`)?.[1];
      };
      // As CI runs an area, by its files, and as `test:all` runs the whole, by the roots: neither leaves one out.
      expect(found(files)).toBe(String(files.length));
      expect(found(roots)).toBe(String(files.length));
    } finally {
      rmSync(tree, { recursive: true, force: true });
    }
  });
});

describe('the coverage floor, which bunfig.toml holds and nothing else does', () => {
  const bunfig = [
    '[test]',
    'preload = ["./a.ts"]',
    '# a comment that mentions coverageThreshold = { lines = 0.1, functions = 0.1 } in prose',
    'coverageThreshold = { lines = 0.96, functions = 0.95 }',
    'coveragePathIgnorePatterns = ["apps/*/src/testing/**"]',
    '',
  ].join('\n');

  test('is read from the line that sets it', () => {
    expect(readFloor(bunfig)).toEqual({ lines: 0.96, functions: 0.95 });
  });

  test('is the one the repository really holds', () => {
    const floor = readFloor(readFileSync('bunfig.toml', 'utf8'));
    expect(floor.lines).toBeGreaterThan(0.9);
    expect(floor.functions).toBeGreaterThan(0.9);
  });

  test('a configuration without the line is refused, never read as "no floor"', () => {
    expect(() => readFloor('[test]\npreload = []\n')).toThrow('has no `coverageThreshold');
    expect(() => withoutFloor('[test]\npreload = []\n')).toThrow('has no `coverageThreshold');
  });

  test('an area runs under the same configuration with only the floor at zero', () => {
    const open = withoutFloor(bunfig);
    expect(readFloor(open)).toEqual({ lines: 0, functions: 0 });
    const lines = (text: string): string[] => text.split('\n');
    const differing = lines(bunfig).filter((line, at) => line !== lines(open)[at]);
    expect(differing).toEqual(['coverageThreshold = { lines = 0.96, functions = 0.95 }']);
  });

  test('the real configuration keeps its preload and its ignored paths, and its line count', () => {
    const real = readFileSync('bunfig.toml', 'utf8');
    const open = withoutFloor(real);
    expect(open).toContain('preload = ["./packages/db/src/testing-preload.ts"');
    expect(open).toContain('coveragePathIgnorePatterns = ["apps/*/src/testing/**"]');
    expect(open.split('\n').length).toBe(real.split('\n').length);
  });
});

describe('which suites run alone, before the pool', () => {
  test('a solo integration suite does, and no other test file', () => {
    expect(runsAlone('packages/db/src/harness-cost.solo.integration.test.ts')).toBe(true);
    for (const file of [
      'packages/db/src/harness.integration.test.ts',
      'packages/db/src/solo.test.ts',
      'apps/api/src/a.redis.integration.test.ts',
    ]) {
      expect(runsAlone(file)).toBe(false);
    }
  });

  test('the repository has one, the harness cost test', () => {
    expect(testFilesOnDisk().filter(runsAlone)).toEqual([
      'packages/db/src/harness-cost.solo.integration.test.ts',
    ]);
  });
});
